import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  loadRegistry,
  findVenue,
  diffVenues,
  matchVenuesForManuscript,
  cleanLatexTitle,
  analyzeLatexDocument,
  buildFrozenDossier,
  validateSeatBallot,
  groupTier0Findings,
  buildRevisionPlan,
  renderHtmlReport,
  startStudioServer
} from '../src/index.mjs';
import { STUDIO_SAMPLES } from '../src/studio/samples.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CLI_PATH = path.resolve(__dirname, '..', 'bin', 'venuegate.mjs');
const registry = loadRegistry();

test('cleanLatexTitle strips nested footnotes, color/href args, formatting macros, and linebreaks cleanly', () => {
  const raw = '\\Huge{\\textit{DemoGen:}}\\\\[4pt]A Synthetic \\textbf{Data} Framework\\thanks{Funded by \\textbf{\\emph{NSF Grant 12345}} and Lab}';
  assert.equal(cleanLatexTitle(raw), 'DemoGen: A Synthetic Data Framework');

  const nestedLink = '\\textcolor{blue}{\\textbf{FlowBridge:}} A \\href{https://evil-or-lab.org}{\\texttt{System}}';
  assert.equal(cleanLatexTitle(nestedLink), 'FlowBridge: A System');

  const doc = analyzeLatexDocument(`\\documentclass{article}\\title{${raw}}\\begin{document}Hello world.\\end{document}`);
  assert.equal(doc.title, 'DemoGen: A Synthetic Data Framework');

  // R2-P1-1 adversarial regressions: 8,000-deep nesting must not stack overflow, 15,000 unclosed brackets must stay linear (< 100ms)
  const deepNested = '\\textcolor{a}{'.repeat(8000) + 'Core' + '}'.repeat(8000);
  const deepOut = cleanLatexTitle(deepNested);
  assert.equal(typeof deepOut, 'string');

  const unclosedBrackets = '\\thanks[x '.repeat(15000);
  const tStart = performance.now();
  cleanLatexTitle(unclosedBrackets);
  const tElapsed = performance.now() - tStart;
  assert.ok(tElapsed < 100, `cleanLatexTitle unclosed brackets took ${tElapsed.toFixed(1)}ms (expected < 100ms)`);
});

test('buildFrozenDossier uses adaptive 96k journal cap vs 64k conference cap', () => {
  const longSection = 'Experimental results demonstrate robust convergence across seeds. '.repeat(1200); // ~75,600 chars
  const paper = `\\documentclass{article}\\title{Adaptive Budget Test}\\begin{document}\\section{Evaluation} ${longSection}\\end{document}`;

  const journalVenue = findVenue(registry, 'tpami');
  const confVenue = findVenue(registry, 'iclr');

  const jDossier = buildFrozenDossier(paper, journalVenue);
  const cDossier = buildFrozenDossier(paper, confVenue);

  assert.ok(jDossier.envelopedText.length > 70000, 'Journal dossier should retain >70k chars under 96k default cap');
  assert.ok(!jDossier.envelopedText.includes('[DOSSIER_BUDGET_CAP]'), 'Journal dossier should not hit cap on 75k manuscript');
  assert.ok(cDossier.envelopedText.length < 70000, 'Conference dossier should stay bounded near 64k default cap');
});

test('matchVenuesForManuscript accurately routes 6 distinct CS & medical domains', () => {
  const cases = [
    {
      name: 'ML Diffusion',
      text: STUDIO_SAMPLES[0].manuscript,
      expectedAny: new Set(['neurips', 'iclr', 'icml', 'tmlr', 'jmlr', 'aistats', 'aaai', 'cvpr'])
    },
    {
      name: 'Distributed Systems',
      text: STUDIO_SAMPLES[1].manuscript,
      expectedAny: new Set(['osdi', 'sosp', 'nsdi', 'eurosys', 'sigcomm', 'acm-sigops-atc', 'fast', 'acm-tocs', 'ieee-tpds'])
    },
    {
      name: 'Medical MRI',
      text: STUDIO_SAMPLES[2].manuscript,
      expectedAny: new Set(['miccai', 'ieee-tmi', 'media'])
    },
    {
      name: 'Systems Security',
      text: STUDIO_SAMPLES[3].manuscript,
      expectedAny: new Set(['ieee-sp', 'usenix-sec', 'acm-ccs', 'ndss', 'ieee-tifs', 'ieee-tdsc', 'acm-tops'])
    },
    {
      name: 'Robotics Manipulation',
      text: '\\documentclass{article}\\title{Sim-to-Real Dexterous Grasping and Quadruped Locomotion with Control Barrier Trajectory Optimization}\\begin{document}\\begin{abstract}We study robotics manipulation, motion planning, visual-inertial SLAM, and teleoperation on physical hardware robots.\\end{abstract}\\section{Method}Our imitation learning visuomotor policy controls the end-effector kinematics.\\end{document}',
      expectedAny: new Set(['rss', 'icra', 'iros', 'corl', 'ieee-tro', 'ijrr', 'ieee-ral', 'science-robotics'])
    },
    {
      name: 'Theory CS',
      text: '\\documentclass{article}\\title{Tight Approximation Algorithms and Circuit Lower Bounds for Streaming Graph Problems}\\begin{document}\\begin{abstract}We prove NP-hard complexity class separations, communication complexity lower bounds, and polynomial time approximation algorithms on expander graphs.\\end{abstract}\\section{Proofs}Our PCP theorem reduction matches information theory channel capacity.\\end{document}',
      expectedAny: new Set(['stoc', 'focs', 'soda', 'lics', 'jacm', 'sicomp', 'ieee-tit'])
    }
  ];

  for (const tc of cases) {
    const res = matchVenuesForManuscript(tc.text, registry, { topK: 5 });
    assert.equal(res.costUsd, 0);
    assert.equal(res.recommendations.length, 5);
    const ids = res.recommendations.map((r) => r.venueId);
    assert.ok(
      ids.some((id) => tc.expectedAny.has(id)),
      `${tc.name} top-5 [${ids.join(', ')}] did not include expected domain venue`
    );
    assert.ok(res.recommendations[0].score >= res.recommendations[4].score, 'Recommendations must be sorted descending');
  }

  // Kind filter verification
  const journalsOnly = matchVenuesForManuscript(STUDIO_SAMPLES[0].manuscript, registry, { kind: 'journal', topK: 6 });
  assert.ok(journalsOnly.recommendations.every((r) => r.kind === 'journal'), 'kind=journal must return only journals');

  const confsOnly = matchVenuesForManuscript(STUDIO_SAMPLES[1].manuscript, registry, { kind: 'conference', topK: 6 });
  assert.ok(confsOnly.recommendations.every((r) => r.kind !== 'journal'), 'kind=conference must exclude journals');
});

test('groupTier0Findings collapses noisy duplicates and buildRevisionPlan prioritizes cleanly', () => {
  const noisyFindings = [
    ...Array.from({ length: 9 }, (_, i) => ({
      check: 'template_packages',
      severity: 'BLOCKER',
      code: 'LAYOUT_TAMPERING',
      message: `Aggressive negative vertical spacing #${i + 1}: \\vspace{-8pt}`
    })),
    ...Array.from({ length: 39 }, (_, i) => ({
      check: 'citations',
      severity: 'WARNING',
      code: 'BIB_DUPLICATE_TITLE',
      message: `Duplicate bib title #${i + 1}`
    }))
  ];

  const groups = groupTier0Findings(noisyFindings);
  assert.equal(groups.length, 2, '48 noisy findings must collapse into 2 grouped entries');
  assert.equal(groups[0].code, 'LAYOUT_TAMPERING');
  assert.equal(groups[0].count, 9);
  assert.equal(groups[1].code, 'BIB_DUPLICATE_TITLE');
  assert.equal(groups[1].count, 39);

  const mockReport = {
    runId: 'test-plan',
    status: 'COMPLETED',
    tier: 'standard',
    venue: { id: 'osdi', name: 'OSDI', full_name: 'OSDI', edition_verified: '2026', kind: 'conference', domain: 'systems-os' },
    tier0: {
      verdict: 'HOLD_DESK_REJECT_RISK',
      summary: { blockers: 9, warnings: 39, estimatedBodyPages: 11, bodyWords: 6400, statChecksRun: 0, statInconsistencies: 0 },
      findings: noisyFindings,
      parsedMetrics: { title: 'Test Paper' }
    },
    decision: {
      verdict: 'REJECT',
      meanEffectiveScore: -2.33,
      globalDMin: 0,
      dimensionFloors: { evidence_grounding: 0, methodological_rigor: 2 },
      seats: [
        {
          seatId: 'methods-rigor',
          role: 'Methods Specialist',
          model: 'mock/deterministic',
          audit: { effectiveScore: -3, rawScore: -3, clamped: false },
          ballot: {
            summary: 'Missing tail latency.',
            strengths: ['Clear system diagram.'],
            findings: [
              { id: 'M1', severity: 'P0', evidence_anchor: '[SEC:EVAL]', summary: 'No P99 tail latency measured.', remediation: 'Measure P99 tail latency.' },
              { id: 'M2', severity: 'P1', evidence_anchor: '[SEC:METHOD]', summary: 'Missing ablation on batch size.', remediation: 'Add batch size ablation.' }
            ]
          }
        },
        {
          seatId: 'skeptic-adversary',
          role: 'Adversarial Skeptic',
          model: 'mock/deterministic',
          audit: { effectiveScore: -3, rawScore: -1, clamped: true },
          ballot: {
            summary: 'Same P99 issue.',
            strengths: [],
            findings: [
              { id: 'S1', severity: 'P0', evidence_anchor: '[SEC:EVAL]', summary: 'No P99 tail latency measured.', remediation: 'Measure P99 tail latency.' },
              { id: 'S2', severity: 'P2', evidence_anchor: '[SEC:INTRO]', summary: 'Clarify Table 1 units.', remediation: 'Add ms units.' }
            ]
          }
        }
      ]
    },
    budget: { actualCostUsd: 0, callsMade: 2, cacheHitRatePct: 80 }
  };

  const plan = buildRevisionPlan(mockReport);
  assert.equal(plan.mustFixCount, 2, '9 LAYOUT_TAMPERING + 2 duplicate P0 findings should deduplicate to 2 must-fix items');
  assert.equal(plan.majorUpgradesCount, 1);
  assert.equal(plan.minorPolishCount, 2, '1 P2 + 1 grouped warning = 2 minor polish items');

  const html = renderHtmlReport(mockReport);
  assert.ok(html.includes('Action Plan'));
  assert.ok(html.includes('Preflight Gate ($0)'));
  assert.ok(!/\.\s*(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write\s*\(/.test(html));
});

test('VenueGate Studio HTTP server passes functional E2E and strict security negative controls', async () => {
  const studio = await startStudioServer({ registry, port: 0 });
  try {
    // 1. Static HTML, CSS, JS with strict zero-unsafe-inline CSP
    const htmlResp = await fetch(studio.url);
    assert.equal(htmlResp.status, 200);
    const csp = htmlResp.headers.get('content-security-policy') || '';
    assert.ok(csp.includes("script-src 'self'"), 'CSP must pin script-src to self');
    assert.ok(!csp.includes('unsafe-inline'), 'Studio CSP must not allow unsafe-inline');
    assert.equal(htmlResp.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(htmlResp.headers.get('x-frame-options'), 'DENY');
    const htmlBody = await htmlResp.text();
    assert.ok(htmlBody.includes('VenueGate Studio'));

    const jsResp = await fetch(`${studio.url}app.js`);
    assert.equal(jsResp.status, 200);
    const jsBody = await jsResp.text();
    assert.ok(!/\.\s*(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write\s*\(/.test(jsBody));

    // 2. GET /api/venues
    const venuesResp = await fetch(`${studio.url}api/venues`);
    assert.equal(venuesResp.status, 200);
    const venuesData = await venuesResp.json();
    assert.equal(venuesData.venues.length, 170);
    assert.equal(venuesData.samples.length, 4);
    for (const val of Object.values(venuesData.providers)) {
      assert.equal(typeof val, 'boolean', 'Provider readiness flags must be strictly booleans, never keys');
    }

    // 3. POST /api/match
    const matchResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${studio.port}` },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[1].manuscript, bibContent: STUDIO_SAMPLES[1].bibContent, topK: 5 })
    });
    assert.equal(matchResp.status, 200);
    const matchData = await matchResp.json();
    assert.equal(matchData.recommendations.length, 5);
    assert.ok(matchData.paperProfile.title.includes('QuorumMesh'));

    // 4. POST /api/review
    const revResp = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${studio.port}` },
      body: JSON.stringify({
        manuscript: STUDIO_SAMPLES[1].manuscript,
        bibContent: STUDIO_SAMPLES[1].bibContent,
        venueId: 'osdi',
        tier: 'standard',
        model: 'mock/deterministic'
      })
    });
    assert.equal(revResp.status, 200);
    const revData = await revResp.json();
    assert.equal(revData.report.venue.id, 'osdi');
    assert.ok(revData.revisionPlan.mustFixCount >= 1);
    assert.ok(revData.alternatives.length >= 1);
    assert.ok(revData.htmlReport.includes('<!DOCTYPE html>'));
    assert.ok(revData.badgeSvg.includes('<svg'));

    // 5. POST /api/diff
    const diffResp = await fetch(`${studio.url}api/diff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: `http://127.0.0.1:${studio.port}` },
      body: JSON.stringify({ fromVenueId: 'neurips', toVenueId: 'tpami' })
    });
    assert.equal(diffResp.status, 200);
    const diffData = await diffResp.json();
    assert.ok(diffData.changeCount > 0);
    assert.ok(Array.isArray(diffData.migrationChecklist));

    // 6. Negative Security Control: Cross-Origin CSRF blocked (403)
    const evilOriginResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript })
    });
    assert.equal(evilOriginResp.status, 403);

    // 7. Negative Security Control: Cross-Site Sec-Fetch-Site blocked (403)
    const evilFetchSiteResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript })
    });
    assert.equal(evilFetchSiteResp.status, 403);

    // 8. Negative Security Control: DNS Rebinding Host header blocked (403)
    const badHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: studio.port,
        path: '/api/venues',
        method: 'GET',
        headers: { Host: 'attacker.example:43925' }
      }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(badHostStatus, 403);

    // 9. Negative Security Control: >2 MiB payload blocked (413)
    const hugeResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manuscript: 'A'.repeat(2_200_000) })
    });
    assert.equal(hugeResp.status, 413);

  // 10. Negative Security Control: Malformed JSON (400) & Unknown Venue (404) & Non-Empty Redacted Error Messages
    const badJsonResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json'
    });
    assert.equal(badJsonResp.status, 400);
    const badJsonData = await badJsonResp.json();
    assert.ok(typeof badJsonData.error === 'string' && badJsonData.error.length > 0, '400 error body must contain non-empty message');

    const unknownVenueResp = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript, venueId: 'nonexistent-venue-xyz' })
    });
    assert.equal(unknownVenueResp.status, 404);
    const unknownVenueData = await unknownVenueResp.json();
    assert.ok(typeof unknownVenueData.error === 'string' && unknownVenueData.error.length > 0);

    // 11. Red-Team Regressions: Host port mismatch (403), non-JSON Content-Type (415), invalid model/budget (400), PRIVACY_GATE 500 error body non-empty
    const wrongPortHostStatus = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port: studio.port,
        path: '/api/venues',
        method: 'GET',
        headers: { Host: 'localhost:9999' }
      }, (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(wrongPortHostStatus, 403, 'Host header with mismatched port must be rejected with 403');

    const wrongCtResp = await fetch(`${studio.url}api/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript })
    });
    assert.equal(wrongCtResp.status, 415);
    const wrongCtData = await wrongCtResp.json();
    assert.ok(wrongCtData.error.includes('application/json'));

    const badModelResp = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript, venueId: 'iclr', model: 'bad model with spaces & ;' })
    });
    assert.equal(badModelResp.status, 400);

    for (const invalidBudget of [-5, false, true, [], '   ']) {
      const badBudgetResp = await fetch(`${studio.url}api/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript, venueId: 'iclr', maxBudgetUsd: invalidBudget })
      });
      assert.equal(badBudgetResp.status, 400, `maxBudgetUsd=${JSON.stringify(invalidBudget)} must be rejected with 400`);
    }

    const privacyGateResp = await fetch(`${studio.url}api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ manuscript: STUDIO_SAMPLES[0].manuscript, venueId: 'iclr', model: 'gemini-free/gemini-2.5-flash' })
    });
    assert.equal(privacyGateResp.status, 500);
    const privacyGateData = await privacyGateResp.json();
    assert.ok(privacyGateData.error.includes('PRIVACY_GATE_BLOCKED'), '500 error body must preserve redacted diagnostic message');

    // 12. Keep-Alive 413 must close socket cleanly and not stall subsequent requests or studio.close()
    const kaAgent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    try {
      const ka413 = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: studio.port,
          path: '/api/match',
          method: 'POST',
          agent: kaAgent,
          headers: { 'Content-Type': 'application/json' }
        }, (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => resolve({ status: res.statusCode, conn: res.headers.connection, body }));
        });
        req.on('error', reject);
        req.end(JSON.stringify({ manuscript: 'B'.repeat(2_200_000) }));
      });
      assert.equal(ka413.status, 413);
      assert.ok(JSON.parse(ka413.body).error.includes('2 MiB'));

      const followUp = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: studio.port,
          path: '/api/venues',
          method: 'GET',
          agent: kaAgent
        }, (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        });
        req.on('error', reject);
        req.end();
      });
      assert.equal(followUp, 200, 'Follow-up request after 413 on keep-alive agent must succeed');

      // Chunked >2 MiB streaming body on keep-alive agent must also return 413 cleanly and preserve follow-up GET 200
      const chunked413 = await new Promise((resolve, reject) => {
        const req = http.request({
          hostname: '127.0.0.1',
          port: studio.port,
          path: '/api/match',
          method: 'POST',
          agent: kaAgent,
          headers: { 'Content-Type': 'application/json', 'Transfer-Encoding': 'chunked' }
        }, (res) => {
          let body = '';
          res.on('data', (c) => { body += c; });
          res.on('end', () => resolve({ status: res.statusCode, body }));
        });
        req.on('error', reject);
        req.write('{"manuscript":"');
        const chunk = 'C'.repeat(262144);
        for (let i = 0; i < 9; i += 1) req.write(chunk);
        req.end('"}');
      });
      assert.equal(chunked413.status, 413);
      assert.ok(JSON.parse(chunked413.body).error.includes('2 MiB'));
    } finally {
      kaAgent.destroy();
    }
  } finally {
    await studio.close();
  }
});

test('Red-team regressions: P2-before-P0 plan priority, validateSeatBallot.clamped, fast 1.5 MiB matcher, diffVenues normalization, CLI match validation', () => {
  // 1. P2 appearing before P0 with identical summary must NOT swallow P0
  const plan = buildRevisionPlan({
    tier0: { findings: [] },
    decision: {
      seats: [
        {
          seatId: 'seat-1',
          role: 'Seat 1',
          ballot: { findings: [{ id: 'F1', severity: 'P2', evidence_anchor: '[SEC:3]', summary: 'Missing ablation on key hyperparameter' }] }
        },
        {
          seatId: 'seat-2',
          role: 'Seat 2',
          ballot: { findings: [{ id: 'F2', severity: 'P0', evidence_anchor: '[SEC:3]', summary: 'Missing ablation on key hyperparameter' }] }
        }
      ]
    }
  });
  assert.equal(plan.mustFixCount, 1, 'P0 must win over earlier P2 with identical summary');
  assert.equal(plan.minorPolishCount, 0);

  // 2. validateSeatBallot sets clamped=true when Severity Score Cap clamps rawScore
  const ballotAudit = validateSeatBallot({
    overall_score: 2,
    confidence: 4,
    dimensions: {
      evidence_grounding: 2, methodological_rigor: 2, statistical_validity: 2, reproducibility: 2,
      scope_venue_fit: 2, novelty_contribution: 2, baseline_fairness: 2, limitations_honesty: 2,
      ethics_compliance: 2, presentation_clarity: 2
    },
    findings: [{ id: 'X1', severity: 'P0', evidence_anchor: '[SEC:4]', summary: 'Fatal data leakage', resolved: false }]
  });
  assert.equal(ballotAudit.rawScore, 2);
  assert.equal(ballotAudit.effectiveScore, -3);
  assert.equal(ballotAudit.clamped, true);

  // 3. diffVenues must not emit no-op "body_only -> body_only"
  const fastToTos = diffVenues(registry, 'fast', 'acm-tos');
  assert.ok(!fastToTos.migrationChecklist.some((x) => x.includes('"body_only" -> "body_only"')));

  // 4. 1.5 MiB manuscript matching stays fast (< 750ms via precompiled regexes + precomputed Tier-0 reuse)
  const bigBody = 'Distributed consensus over RDMA switches and Linux kernel scheduling reduces P99 tail latency. '.repeat(16500);
  const t0 = performance.now();
  const bigMatch = matchVenuesForManuscript(`\\documentclass{article}\\title{Big Systems Study}\\begin{document}${bigBody}\\end{document}`, registry, { topK: 5 });
  const elapsedMs = performance.now() - t0;
  assert.equal(bigMatch.recommendations.length, 5);
  assert.ok(elapsedMs < 750, `1.5 MiB matcher took ${elapsedMs.toFixed(1)}ms (expected < 750ms)`);

  // 5. CLI match honors --top > 25 up to 170 and rejects fractional --top / invalid --kind with exit code 2
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-match-neg-'));
  const texPath = path.join(tmpDir, 'paper.tex');
  fs.writeFileSync(texPath, STUDIO_SAMPLES[0].manuscript, 'utf8');
  const top30 = JSON.parse(execFileSync(process.execPath, [CLI_PATH, 'match', texPath, '--top', '30', '--json'], { encoding: 'utf8', windowsHide: true }));
  assert.equal(top30.recommendations.length, 30, 'CLI match --top 30 must honor requested count without silent 25 cap');
  assert.throws(() => execFileSync(process.execPath, [CLI_PATH, 'match', texPath, '--top', '3.7'], { stdio: 'pipe', windowsHide: true }));
  assert.throws(() => execFileSync(process.execPath, [CLI_PATH, 'match', texPath, '--kind', 'bogus'], { stdio: 'pipe', windowsHide: true }));
});

test('CLI venuegate match outputs valid JSON recommendations', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-match-cli-'));
  const texPath = path.join(tmpDir, 'sample.tex');
  fs.writeFileSync(texPath, STUDIO_SAMPLES[0].manuscript, 'utf8');
  const raw = execFileSync(process.execPath, [CLI_PATH, 'match', texPath, '--top', '4', '--json'], {
    encoding: 'utf8',
    windowsHide: true
  });
  const parsed = JSON.parse(raw);
  assert.equal(parsed.costUsd, 0);
  assert.equal(parsed.recommendations.length, 4);
  assert.ok(parsed.paperProfile.title.includes('FlowBridge'));
});
