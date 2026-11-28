// Zero-dependency local HTTP server for VenueGate Review Studio (127.0.0.1 only).
// Security invariants:
// - Strictly binds to 127.0.0.1 (never 0.0.0.0)
// - Enforces strict Host (exact bound port), Origin, Sec-Fetch-Site, and Content-Type validation
// - Enforces strict 2 MiB JSON payload cap upfront & streaming (HTTP 413 + Connection: close)
// - Strict CSP with ZERO 'unsafe-inline' (serves /app.css and /app.js separately)
// - Zero server-side arbitrary filesystem reads (manuscript text comes only from browser payload)
// - Redacts any potential credentials via redactSecrets().text before returning error messages

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry, findVenue, diffVenues } from '../core/registry.mjs';
import { matchVenuesForManuscript } from '../core/venue-matcher.mjs';
import { redactSecrets } from '../core/redact.mjs';
import { runTier0Preflight } from '../tier0/preflight.mjs';
import { runCouncilReview } from '../council/engine.mjs';
import { buildRevisionPlan, groupTier0Findings, renderHtmlReport, renderReadinessBadgeSvg } from '../report/html-report.mjs';
import { STUDIO_SAMPLES } from './samples.mjs';
import { renderStudioHtml, renderStudioCss, renderStudioJs } from './studio-ui.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LOGO_PATH = path.resolve(__dirname, '..', '..', 'assets', 'logo.svg');
const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB hard request cap
const VALID_MODEL_RE = /^[a-zA-Z0-9._:/@-]{1,120}$/;

const BASE_SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

function sendText(res, statusCode, contentType, text) {
  res.writeHead(statusCode, {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': contentType,
    'Content-Length': Buffer.byteLength(text)
  });
  res.end(text);
}

function isAllowedHost(hostHeader, actualPort) {
  const normalized = String(hostHeader ?? '').trim().toLowerCase();
  if (!normalized) return false;
  const allowed = new Set([
    `127.0.0.1:${actualPort}`,
    `localhost:${actualPort}`
  ]);
  if (actualPort === 80) {
    allowed.add('127.0.0.1');
    allowed.add('localhost');
  }
  return allowed.has(normalized);
}

function isAllowedOrigin(originHeader, actualPort) {
  if (!originHeader) return true; // Non-browser local callers (curl / tests) may omit Origin
  const allowed = new Set([
    `http://127.0.0.1:${actualPort}`,
    `http://localhost:${actualPort}`
  ]);
  return allowed.has(String(originHeader).trim().toLowerCase());
}

function isJsonContentType(contentTypeHeader) {
  const ct = String(contentTypeHeader ?? '').trim().toLowerCase();
  return ct === 'application/json' || ct.startsWith('application/json;');
}

function truncateEcho(val, maxLen = 64) {
  const s = String(val ?? '');
  return s.length > maxLen ? `${s.slice(0, maxLen)}...` : s;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const contentLength = Number(req.headers['content-length']);
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      const err = new Error('Request payload exceeds the 2 MiB safety limit.');
      err.statusCode = 413;
      err.closeConnection = true;
      req.resume();
      reject(err);
      return;
    }

    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        const err = new Error('Request payload exceeds the 2 MiB safety limit.');
        err.statusCode = 413;
        err.closeConnection = true;
        req.resume();
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('Request body must be a JSON object.');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Malformed JSON payload.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function detectConfiguredProviders() {
  return {
    mock: true,
    ollama: true,
    openai: Boolean(process.env.OPENAI_API_KEY),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    gemini: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
    deepseek: Boolean(process.env.DEEPSEEK_API_KEY),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY)
  };
}

export async function startStudioServer(options = {}) {
  const registry = options.registry ?? loadRegistry({ registryRoot: options.registryRoot });
  const requestedPort = options.port ?? 43925;
  const host = '127.0.0.1';

  const htmlPage = renderStudioHtml();
  const cssAsset = renderStudioCss();
  const jsAsset = renderStudioJs();
  const logoSvg = fs.existsSync(LOGO_PATH) ? fs.readFileSync(LOGO_PATH, 'utf8') : '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"></svg>';

  const compactVenues = [...registry.venues.values()]
    .map((v) => ({
      id: v.id,
      name: v.name,
      full_name: v.full_name,
      kind: v.kind,
      domain: v.domain,
      tier: v.tier,
      pack: v.pack,
      aliases: v.aliases,
      edition_verified: v.provenance?.edition_verified ?? '2026',
      rankings: v.rankings,
      page_limit: v.hard_gates?.page_limit ?? null,
      word_limit: v.hard_gates?.word_limit ?? null,
      page_count_policy: v.hard_gates?.page_count_policy ?? 'body_only',
      blinding: v.hard_gates?.blinding ?? 'double_blind',
      mandatory_sections: v.hard_gates?.mandatory_sections ?? [],
      rebuttal: v.review_process?.rebuttal ?? null
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  let boundPort = requestedPort;

  const server = http.createServer(async (req, res) => {
    try {
      // 1. Strict Host validation against DNS rebinding (exact bound port required)
      const reqHost = String(req.headers.host ?? '');
      if (!isAllowedHost(reqHost, boundPort)) {
        sendJson(res, 403, { error: 'Forbidden Host header. VenueGate Studio accepts exact localhost connections only.' });
        return;
      }

      const method = (req.method ?? 'GET').toUpperCase();
      const urlObj = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`);
      const pathname = urlObj.pathname;

      // 2. Strict CSRF / Origin / Sec-Fetch-Site / Content-Type validation on POST endpoints
      if (method === 'POST') {
        const origin = req.headers.origin;
        const secFetchSite = req.headers['sec-fetch-site'];
        if (!isAllowedOrigin(origin, boundPort)) {
          sendJson(res, 403, { error: 'Cross-origin POST requests are blocked by VenueGate Studio.' });
          return;
        }
        if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
          sendJson(res, 403, { error: 'Cross-site requests are blocked by VenueGate Studio.' });
          return;
        }
        if (!isJsonContentType(req.headers['content-type'])) {
          sendJson(res, 415, { error: 'Unsupported Media Type. POST requests must use Content-Type: application/json.' });
          return;
        }
      }

      // Static UI routes
      if (method === 'GET' && pathname === '/') {
        sendText(res, 200, 'text/html; charset=utf-8', htmlPage);
        return;
      }
      if (method === 'GET' && pathname === '/app.css') {
        sendText(res, 200, 'text/css; charset=utf-8', cssAsset);
        return;
      }
      if (method === 'GET' && pathname === '/app.js') {
        sendText(res, 200, 'application/javascript; charset=utf-8', jsAsset);
        return;
      }
      if (method === 'GET' && pathname === '/logo.svg') {
        sendText(res, 200, 'image/svg+xml; charset=utf-8', logoSvg);
        return;
      }

      // API: Venue catalog + samples + safe provider flags
      if (method === 'GET' && pathname === '/api/venues') {
        sendJson(res, 200, {
          stats: registry.stats(),
          venues: compactVenues,
          samples: STUDIO_SAMPLES,
          providers: detectConfiguredProviders()
        });
        return;
      }

      // API: Zero-cost 170-venue auto-matcher
      if (method === 'POST' && pathname === '/api/match') {
        const body = await readJsonBody(req);
        const manuscript = typeof body.manuscript === 'string' ? body.manuscript : '';
        if (manuscript.trim().length < 20) {
          sendJson(res, 400, { error: 'Please paste or drop a manuscript with at least 20 characters.' });
          return;
        }
        const kind = ['all', 'conference', 'journal'].includes(body.kind) ? body.kind : 'all';
        const topK = Math.max(1, Math.min(12, Number.isInteger(Number(body.topK)) ? Number(body.topK) : 6));
        const bibContent = typeof body.bibContent === 'string' ? body.bibContent : '';
        const matchResult = matchVenuesForManuscript(manuscript, registry, {
          isFilePath: false,
          bibContent,
          kind,
          topK
        });
        sendJson(res, 200, matchResult);
        return;
      }

      // API: Cross-venue migration diff
      if (method === 'POST' && pathname === '/api/diff') {
        const body = await readJsonBody(req);
        const fromV = findVenue(registry, body.fromVenueId);
        const toV = findVenue(registry, body.toVenueId);
        if (!fromV || !toV) {
          sendJson(res, 404, {
            error: `Unknown venue in diff request (from=${truncateEcho(body.fromVenueId)}, to=${truncateEcho(body.toVenueId)}).`
          });
          return;
        }
        sendJson(res, 200, diffVenues(registry, fromV, toV));
        return;
      }

      // API: Run Preflight or Full Blind Panel Review
      if (method === 'POST' && pathname === '/api/review') {
        const body = await readJsonBody(req);
        const manuscript = typeof body.manuscript === 'string' ? body.manuscript : '';
        if (manuscript.trim().length < 20) {
          sendJson(res, 400, { error: 'Please paste or drop a manuscript with at least 20 characters.' });
          return;
        }
        const venue = findVenue(registry, body.venueId);
        if (!venue) {
          sendJson(res, 404, { error: `Unknown target venue: ${truncateEcho(body.venueId)}` });
          return;
        }
        const bibContent = typeof body.bibContent === 'string' ? body.bibContent : '';
        const requestedTier = String(body.tier ?? 'standard').toLowerCase();
        const rawModel = body.model === undefined ? 'mock/deterministic' : String(body.model).trim();
        if (!VALID_MODEL_RE.test(rawModel)) {
          sendJson(res, 400, { error: 'Invalid model identifier format.' });
          return;
        }
        let maxBudgetUsd;
        if (body.maxBudgetUsd !== undefined && body.maxBudgetUsd !== null && body.maxBudgetUsd !== '') {
          const isValidType = typeof body.maxBudgetUsd === 'number' ||
            (typeof body.maxBudgetUsd === 'string' && body.maxBudgetUsd.trim() !== '');
          const parsedCap = isValidType ? Number(body.maxBudgetUsd) : NaN;
          if (!Number.isFinite(parsedCap) || parsedCap < 0 || parsedCap > 25) {
            sendJson(res, 400, { error: 'maxBudgetUsd must be a finite number between 0 and 25.' });
            return;
          }
          maxBudgetUsd = parsedCap;
        }
        const forcePastTier0 = body.forcePastTier0 !== false;

        let report;
        if (requestedTier === 'tier0') {
          const tier0 = runTier0Preflight(manuscript, venue, { isFilePath: false, bibContent });
          report = {
            runId: `vg-t0-${Date.now().toString(36)}`,
            status: 'COMPLETED',
            tier: 'tier0',
            venue: {
              ...tier0.venue,
              kind: venue.kind,
              domain: venue.domain
            },
            tier0,
            budget: { actualCostUsd: 0, callsMade: 0, cacheHitRatePct: 0 }
          };
        } else {
          const tier = ['fast', 'standard', 'deep'].includes(requestedTier) ? requestedTier : 'standard';
          report = await runCouncilReview({
            manuscript,
            venue,
            options: {
              isFilePath: false,
              bibContent,
              tier,
              model: rawModel,
              maxBudgetUsd,
              forcePastTier0,
              allowRecheck: true,
              confirmNonConfidential: Boolean(body.confirmNonConfidential),
              ledgerPath: null
            }
          });
        }

        // Attach Top 4 alternative matched venues for one-click Retargeting exploration
        const altMatch = matchVenuesForManuscript(manuscript, registry, {
          isFilePath: false,
          bibContent,
          kind: 'all',
          topK: 6
        });
        const alternatives = altMatch.recommendations.filter((r) => r.venueId !== venue.id).slice(0, 4);
        report.alternatives = alternatives;

        const revisionPlan = buildRevisionPlan(report);
        const tier0Groups = groupTier0Findings(report.tier0?.findings ?? []);
        const htmlReport = renderHtmlReport(report);
        const badgeSvg = renderReadinessBadgeSvg(report);

        sendJson(res, 200, {
          report,
          revisionPlan,
          tier0Groups,
          alternatives,
          htmlReport,
          badgeSvg
        });
        return;
      }

      sendJson(res, 404, { error: 'Route not found.' });
    } catch (err) {
      const status = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
      const safeMsg = redactSecrets(String(err?.message ?? 'Internal server error')).text || 'Internal server error';
      const extraHeaders = err?.closeConnection || status === 413 ? { Connection: 'close' } : {};
      sendJson(res, status, { error: safeMsg }, extraHeaders);
      if (err?.closeConnection || status === 413) {
        // Gracefully FIN after flushing the 413 response so clients (fetch/undici & keep-alive agents) read the JSON body cleanly without ECONNRESET
        res.once('finish', () => {
          const sock = req.socket;
          if (!sock || sock.destroyed) return;
          sock.end();
          const timer = setTimeout(() => {
            if (!sock.destroyed) sock.destroy();
          }, 250);
          timer.unref?.();
        });
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(requestedPort, host, () => {
      server.removeListener('error', reject);
      const addr = server.address();
      boundPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
      resolve();
    });
  });

  const url = `http://${host}:${boundPort}/`;
  return {
    server,
    host,
    port: boundPort,
    url,
    close: () => new Promise((resolve) => {
      server.closeIdleConnections?.();
      server.close(() => resolve());
      server.closeAllConnections?.();
    })
  };
}
