#!/usr/bin/env node
// VenueGate CLI — Zero-dependency living academic venue registry, $0 Tier-0 preflight,
// cross-venue retargeting diff, and blind multi-seat peer-review engine.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadRegistry,
  findVenue,
  listVenues,
  diffVenues,
  validateRegistry,
  matchVenuesForManuscript,
  runTier0Preflight,
  verifyCitationsOnline,
  runCouncilReview,
  inspectRegistryFreshness,
  renderHtmlReport,
  renderReadinessBadgeSvg,
  startStudioServer,
  installPlugin
} from '../src/index.mjs';
import { writeFileAtomicNoDelete } from '../src/core/path-safety.mjs';
import { defaultLedgerPath } from '../src/council/ledger.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_PATH = path.resolve(__dirname, '..', 'package.json');
const PKG_VERSION = JSON.parse(fs.readFileSync(PKG_PATH, 'utf8')).version;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === '-h') {
      flags.help = true;
    } else if (arg === '-v') {
      flags.version = true;
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function parseNonNegNumberFlag(flags, name) {
  if (flags[name] === undefined) return { ok: true, value: undefined };
  if (flags[name] === true || String(flags[name]).trim() === '') {
    return { ok: false, error: `Flag --${name} requires a finite non-negative numeric value.` };
  }
  const n = Number(flags[name]);
  if (!Number.isFinite(n) || n < 0) {
    return { ok: false, error: `Invalid numeric value for --${name}: "${flags[name]}". Must be finite and >= 0.` };
  }
  return { ok: true, value: n };
}

function validateOptionalPathFlag(flags, name, kind) {
  if (flags[name] === undefined) return { ok: true, value: undefined };
  if (flags[name] === true || String(flags[name]).trim() === '') {
    return { ok: false, error: `Flag --${name} requires a ${kind} path.` };
  }
  const p = path.resolve(String(flags[name]));
  if (!fs.existsSync(p)) {
    return { ok: false, error: `Path for --${name} does not exist: ${flags[name]}` };
  }
  const st = fs.statSync(p);
  if (kind === 'file' && !st.isFile()) {
    return { ok: false, error: `Path for --${name} is not a file: ${flags[name]}` };
  }
  if (kind === 'directory' && !st.isDirectory()) {
    return { ok: false, error: `Path for --${name} is not a directory: ${flags[name]}` };
  }
  return { ok: true, value: p };
}

function printHelp() {
  process.stdout.write(`VenueGate v${PKG_VERSION} — Living CS Venue Registry & Blind Multi-Seat Academic Reviewer

Usage:
  venuegate studio [--port 43925] [--json]
  venuegate match <paper.tex|.zip|.tar.gz|.pdf|.docx|.md|.ipynb> [--kind all|conference|journal] [--top 6] [--bib <refs.bib>] [--json]
  venuegate list [--domain <d>] [--kind conference|journal] [--ccf A] [--tier S|A] [--query <q>] [--json]
  venuegate info <venue> [--json]
  venuegate diff <from-venue> <to-venue> [--json]
  venuegate diff --from <from-venue> --to <to-venue> [--json]
  venuegate check <paper.tex|.zip|.tar.gz|.pdf|.docx|.md|.ipynb> --venue <venue> [--bib <refs.bib>] [--log <build.log>] [--code <dir>] [--verify-citations] [--extension] [--json] [--html <out.html>] [--badge <out.svg>]
  venuegate review <paper.tex|.zip|.tar.gz|.pdf|.docx|.md|.ipynb> --venue <venue> [--tier fast|standard|deep|delta] [--model <provider/model>] [--weak-model <provider/model>] [--max-budget-usd <n>] [--daily-cap-usd <n>] [--dry-run] [--revision-of <sha>] [--allow-recheck] [--force-past-tier0] [--confirm-non-confidential] [--html <out.html>] [--badge <out.svg>] [--json]
  venuegate demo [--venue <venue>] [--html <out.html>] [--json]
  venuegate sync [--online] [--json]
  venuegate doctor [--json]
  venuegate install <antigravity|claude-code> [--target-dir <dir>] [--data-dir <dir>]

Examples:
  venuegate studio
  venuegate match paper.tex --kind conference --top 5
  venuegate list --ccf A
  venuegate diff neurips tpami
  venuegate check paper.tex --venue iclr --code ./src
  venuegate review paper.tex --venue iclr --tier standard --model openai/gpt-5 --dry-run
  venuegate demo --venue osdi
`);
}

function printJson(obj) {
  process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
}

const DEMO_MANUSCRIPT = `% venuegate:pages=10
\\documentclass[10pt,twocolumn]{article}
\\usepackage{hyperref}
\\usepackage{graphicx}
\\title{Synthetic Study A: Evaluating Distributed Scheduling Under Load}
\\author{Jane Researcher, State University}
\\begin{document}
\\begin{abstract}
We present Synthetic Study A, an empirical study of scheduling heuristics evaluated on synthetic microbenchmark only workloads.
We report average latency only and find a significant improvement, t(28) = 1.42, p < 0.01.
\\end{abstract}
\\section{Introduction}
In our previous work \\cite{prior2025}, we studied small queues. Our implementation is hosted at https://github.com/example-lab/sched-proto.
This work was supported by Grant No. NSF-0000000.
\\section{Evaluation}
We evaluate on DukeMTMC and toy workload microbenchmarks. TODO: add ablation table.
\\bibliography{refs}
\\end{document}
`;

const DEMO_BIB = `@inproceedings{prior2025,
  title={Earlier Queue Study},
  author={Alice Researcher and others},
  year={2025}
}
`;

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  if (flags.version) {
    process.stdout.write(`${PKG_VERSION}\n`);
    return;
  }
  const cmd = positionals[0];
  if (!cmd || flags.help) {
    printHelp();
    return;
  }

  if (cmd === 'install') {
    const host = positionals[1] ?? 'antigravity';
    const res = installPlugin(host, {
      targetDir: typeof flags['target-dir'] === 'string' ? flags['target-dir'] : null,
      dataDir: typeof flags['data-dir'] === 'string' ? flags['data-dir'] : null
    });
    if (flags.json) printJson(res);
    else process.stdout.write(`Installed VenueGate for ${res.host} -> ${res.targetDir} (${res.filesCopied} files, ${res.bytesCopied} bytes, 0 symlinks)\n`);
    return;
  }

  const registry = loadRegistry({
    registryRoot: typeof flags.registry === 'string' ? flags.registry : undefined
  });

  if (cmd === 'studio') {
    const portFlag = parseNonNegNumberFlag(flags, 'port');
    if (!portFlag.ok || (portFlag.value !== undefined && (!Number.isInteger(portFlag.value) || portFlag.value > 65535))) {
      process.stderr.write('Flag --port must be an integer between 0 and 65535.\n');
      process.exitCode = 2;
      return;
    }
    const port = portFlag.value ?? 43925;
    const handle = await startStudioServer({ registry, port });
    if (flags.json) {
      printJson({ ok: true, url: handle.url, host: handle.host, port: handle.port });
    } else {
      process.stdout.write(`VenueGate Studio running at ${handle.url} (127.0.0.1 only; press Ctrl+C to stop)\n`);
    }
    await new Promise((resolve) => {
      const stop = () => handle.close().then(resolve);
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
    });
    return;
  }

  if (cmd === 'match') {
    const file = positionals[1];
    if (!file) {
      process.stderr.write('Usage: venuegate match <manuscript.tex> [--kind all|conference|journal] [--top 6] [--bib <refs.bib>] [--json]\n');
      process.exitCode = 2;
      return;
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      process.stderr.write(`Manuscript file not found: ${file}\n`);
      process.exitCode = 2;
      return;
    }
    const bibFlag = validateOptionalPathFlag(flags, 'bib', 'file');
    if (!bibFlag.ok) {
      process.stderr.write(`${bibFlag.error}\n`);
      process.exitCode = 2;
      return;
    }
    const topFlag = parseNonNegNumberFlag(flags, 'top');
    if (!topFlag.ok || (topFlag.value !== undefined && (!Number.isInteger(topFlag.value) || topFlag.value < 1 || topFlag.value > 170))) {
      process.stderr.write('Flag --top must be an integer between 1 and 170.\n');
      process.exitCode = 2;
      return;
    }
    const validKinds = new Set(['all', 'conference', 'journal']);
    if (flags.kind !== undefined && (typeof flags.kind !== 'string' || !validKinds.has(flags.kind.toLowerCase()))) {
      process.stderr.write(`Invalid value for --kind: "${String(flags.kind)}". Use all, conference, or journal.\n`);
      process.exitCode = 2;
      return;
    }
    const bibContent = bibFlag.value ? fs.readFileSync(bibFlag.value, 'utf8') : '';
    const res = matchVenuesForManuscript(file, registry, {
      isFilePath: true,
      bibContent,
      kind: typeof flags.kind === 'string' ? flags.kind.toLowerCase() : 'all',
      topK: topFlag.value ?? 6
    });
    if (flags.json) printJson(res);
    else {
      const p = res.paperProfile;
      process.stdout.write(`VenueGate Auto-Match [$0.00] — ${p.title}\n`);
      process.stdout.write(`Detected Area: ${p.detectedArea} | Est. Length: ${p.estimatedBodyPages}p (${p.bodyWords} words) | Recommended: ${p.recommendedKind}\n\n`);
      for (const r of res.recommendations) {
        const ccf = r.rankings?.ccf_2026 ? `CCF-${r.rankings.ccf_2026}` : '—';
        process.stdout.write(`  ${String(r.score).padStart(3)}% [${r.fitLabel.padEnd(12)}] ${r.name.padEnd(16)} ${r.kind.padEnd(10)} ${ccf.padEnd(6)} blockers=${r.tier0Blockers}\n`);
        if (r.reasons[0]) process.stdout.write(`       Why: ${r.reasons[0]}\n`);
        if (r.gaps[0]) process.stdout.write(`       Gap: ${r.gaps[0]}\n`);
      }
    }
    return;
  }

  if (cmd === 'doctor') {
    const validation = validateRegistry(registry);
    const stats = registry.stats();
    const out = {
      ok: validation.ok,
      version: PKG_VERSION,
      node: process.version,
      stats,
      validationErrors: validation.errors.length,
      validationWarnings: validation.warnings.length,
      errors: validation.errors.slice(0, 10),
      warnings: validation.warnings.slice(0, 10)
    };
    if (flags.json) printJson(out);
    else {
      process.stdout.write(`VenueGate Doctor v${PKG_VERSION} (Node ${process.version})\n`);
      process.stdout.write(`Registry: ${stats.total} venues (${stats.csCore} CS core + ${stats.packs} packs) | ${stats.publishers} publishers | ${stats.souls} souls | CCF-2026 A: ${stats.ccf2026A} | CSRankings: ${stats.csrankingsCovered}\n`);
      process.stdout.write(`Validation: ${validation.ok ? 'PASS' : 'FAIL'} (errors=${validation.errors.length}, warnings=${validation.warnings.length})\n`);
    }
    if (!validation.ok) process.exitCode = 1;
    return;
  }

  if (cmd === 'list') {
    const items = listVenues(registry, {
      domain: typeof flags.domain === 'string' ? flags.domain : undefined,
      kind: typeof flags.kind === 'string' ? flags.kind : undefined,
      ccf: typeof flags.ccf === 'string' ? flags.ccf : undefined,
      tier: typeof flags.tier === 'string' ? flags.tier : undefined,
      pack: typeof flags.pack === 'string' ? flags.pack : undefined,
      query: typeof flags.query === 'string' ? flags.query : undefined
    });
    if (flags.json) {
      printJson({ count: items.length, venues: items.map((v) => ({ id: v.id, name: v.name, kind: v.kind, domain: v.domain, ccf_2026: v.rankings.ccf_2026, csrankings: v.rankings.csrankings, page_limit: v.hard_gates.page_limit ?? null, blinding: v.hard_gates.blinding })) });
    } else {
      process.stdout.write(`Found ${items.length} venue(s):\n`);
      for (const v of items) {
        const ccf = v.rankings.ccf_2026 ? `CCF-${v.rankings.ccf_2026}` : '—';
        const pages = v.hard_gates.page_limit ? `${v.hard_gates.page_limit}p` : (v.hard_gates.word_limit ? `${v.hard_gates.word_limit}w` : 'unbounded');
        process.stdout.write(`  ${v.id.padEnd(20)} ${v.name.padEnd(18)} ${v.kind.padEnd(11)} ${ccf.padEnd(6)} ${pages.padEnd(10)} ${v.domain}\n`);
      }
    }
    return;
  }

  if (cmd === 'info') {
    const query = positionals[1];
    const v = findVenue(registry, query);
    if (!v) {
      process.stderr.write(`Unknown venue: ${query}\n`);
      process.exitCode = 2;
      return;
    }
    if (flags.json) printJson(v);
    else {
      process.stdout.write(`${v.name} — ${v.full_name} (${v.id})\n`);
      process.stdout.write(`Kind: ${v.kind} | Domain: ${v.domain} | Tier: ${v.tier} | CCF-2026: ${v.rankings.ccf_2026 ?? 'N/A'} | CSRankings: ${v.rankings.csrankings ?? 'N/A'}\n`);
      process.stdout.write(`Format: template=${v.hard_gates.template ?? 'custom'}, pages=${v.hard_gates.page_limit ?? 'unbounded'} (${v.hard_gates.page_count_policy ?? 'body_only'}), blinding=${v.hard_gates.blinding}\n`);
      process.stdout.write(`Mandatory sections: ${(v.hard_gates.mandatory_sections ?? []).join(', ') || 'none'}\n`);
      process.stdout.write(`AI policy: ${v.ai_policy.summary ?? v.ai_policy.disclosure_location ?? 'see publisher policy'}\n`);
      process.stdout.write(`Fatal anti-patterns:\n`);
      for (const a of v.soul.fatal_anti_patterns.slice(0, 6)) {
        process.stdout.write(`  - ${a}\n`);
      }
      process.stdout.write(`Provenance (${v.provenance.edition_verified}, verified ${v.provenance.verified_at}): ${v.provenance.sources.map((s) => typeof s === 'string' ? s : s.url).join(', ')}\n`);
    }
    return;
  }

  if (cmd === 'diff') {
    const fromQ = typeof flags.from === 'string' ? flags.from : positionals[1];
    const toQ = typeof flags.to === 'string' ? flags.to : positionals[2];
    if (!fromQ || !toQ) {
      process.stderr.write('Usage: venuegate diff <from-venue> <to-venue> (or --from <from> --to <to>)\n');
      process.exitCode = 2;
      return;
    }
    const res = diffVenues(registry, fromQ, toQ);
    if (flags.json) printJson(res);
    else {
      process.stdout.write(`Retargeting Diff: ${res.from.name} (${res.from.id}) -> ${res.to.name} (${res.to.id})\n`);
      process.stdout.write(`Detected ${res.changeCount} structural change(s).\n\nMigration Checklist:\n`);
      for (const act of res.migrationChecklist) {
        process.stdout.write(`  [ ] ${act}\n`);
      }
      if (res.targetUniqueAntiPatterns.length > 0) {
        process.stdout.write(`\nNew Fatal Anti-Patterns Unique to ${res.to.name}:\n`);
        for (const ap of res.targetUniqueAntiPatterns.slice(0, 5)) {
          process.stdout.write(`  ! ${ap}\n`);
        }
      }
    }
    return;
  }

  if (cmd === 'sync') {
    const res = await inspectRegistryFreshness(registry, { online: Boolean(flags.online) });
    if (flags.json) printJson(res);
    else {
      process.stdout.write(`Registry Freshness (${res.online ? 'ONLINE' : 'OFFLINE'}): ${res.totalVenues} venues, ${res.staleCount} stale (>TTL).\n`);
      if (res.openReviewSchemas.length > 0) {
        for (const s of res.openReviewSchemas) {
          process.stdout.write(`  OpenReview ${s.id}: ${s.status} (${s.fields.length} fields)\n`);
        }
      }
    }
    return;
  }

  if (cmd === 'check') {
    const file = positionals[1];
    const venueQ = typeof flags.venue === 'string' ? flags.venue : null;
    if (!file || !venueQ) {
      process.stderr.write('Usage: venuegate check <manuscript.tex> --venue <venue>\n');
      process.exitCode = 2;
      return;
    }
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
      process.stderr.write(`Manuscript file not found: ${file}\n`);
      process.exitCode = 2;
      return;
    }
    const venue = findVenue(registry, venueQ);
    if (!venue) {
      process.stderr.write(`Unknown venue: ${venueQ}\n`);
      process.exitCode = 2;
      return;
    }
    const bibFlag = validateOptionalPathFlag(flags, 'bib', 'file');
    const logFlag = validateOptionalPathFlag(flags, 'log', 'file');
    const codeFlag = validateOptionalPathFlag(flags, 'code', 'directory');
    for (const chk of [bibFlag, logFlag, codeFlag]) {
      if (!chk.ok) {
        process.stderr.write(`${chk.error}\n`);
        process.exitCode = 2;
        return;
      }
    }
    const bibContent = bibFlag.value ? fs.readFileSync(bibFlag.value, 'utf8') : '';
    const logContent = logFlag.value ? fs.readFileSync(logFlag.value, 'utf8') : '';
    const report = runTier0Preflight(file, venue, {
      isFilePath: true,
      bibContent,
      logContent,
      codeDir: codeFlag.value,
      isConferenceExtension: Boolean(flags.extension)
    });
    if (flags['verify-citations']) {
      report.onlineCitations = bibContent
        ? await verifyCitationsOnline(bibContent)
        : { checked: 0, notFoundCount: 0, results: [], note: 'Pass --bib <refs.bib> to verify references online against OpenAlex.' };
    }
    if (typeof flags.html === 'string') {
      writeFileAtomicNoDelete(path.resolve(flags.html), renderHtmlReport({ tier: 'tier0', venue: report.venue, tier0: report }));
    }
    if (typeof flags.badge === 'string') {
      writeFileAtomicNoDelete(path.resolve(flags.badge), renderReadinessBadgeSvg({ venue: report.venue, tier0: report }));
    }
    if (flags.json) printJson(report);
    else {
      process.stdout.write(`Tier-0 Preflight [$0.00] — ${report.venue.name} (${report.venue.edition_verified}) => ${report.verdict}\n`);
      process.stdout.write(`Blockers: ${report.summary.blockers} | Warnings: ${report.summary.warnings} | Est. Body Pages: ${report.summary.estimatedBodyPages} | Statcheck: ${report.summary.statInconsistencies}/${report.summary.statChecksRun} errors\n`);
      for (const f of report.findings) {
        process.stdout.write(`  [${f.severity}] (${f.code}) ${f.message}\n`);
      }
      if (report.onlineCitations) {
        process.stdout.write(`Online Citations (OpenAlex): checked=${report.onlineCitations.checked}, unverified/mismatch=${report.onlineCitations.notFoundCount}\n`);
      }
    }
    if (report.earlyExitHold) process.exitCode = 1;
    return;
  }

  if (cmd === 'review' || cmd === 'demo') {
    const isDemo = cmd === 'demo';
    const venueQ = typeof flags.venue === 'string' ? flags.venue : (isDemo ? 'iclr' : null);
    const file = isDemo ? null : positionals[1];
    if (!venueQ || (!isDemo && !file)) {
      process.stderr.write('Usage: venuegate review <manuscript.tex> --venue <venue> [--tier standard] [--model mock/deterministic]\n');
      process.exitCode = 2;
      return;
    }
    if (!isDemo && (!fs.existsSync(file) || !fs.statSync(file).isFile())) {
      process.stderr.write(`Manuscript file not found: ${file}\n`);
      process.exitCode = 2;
      return;
    }
    const venue = findVenue(registry, venueQ);
    if (!venue) {
      process.stderr.write(`Unknown venue: ${venueQ}\n`);
      process.exitCode = 2;
      return;
    }
    const maxBudgetFlag = parseNonNegNumberFlag(flags, 'max-budget-usd');
    const dailyCapFlag = parseNonNegNumberFlag(flags, 'daily-cap-usd');
    const bibFlag = isDemo ? { ok: true, value: undefined } : validateOptionalPathFlag(flags, 'bib', 'file');
    const logFlag = isDemo ? { ok: true, value: undefined } : validateOptionalPathFlag(flags, 'log', 'file');
    const codeFlag = isDemo ? { ok: true, value: undefined } : validateOptionalPathFlag(flags, 'code', 'directory');
    for (const chk of [maxBudgetFlag, dailyCapFlag, bibFlag, logFlag, codeFlag]) {
      if (!chk.ok) {
        process.stderr.write(`${chk.error}\n`);
        process.exitCode = 2;
        return;
      }
    }
    const manuscript = isDemo ? DEMO_MANUSCRIPT : file;
    const bibContent = isDemo ? DEMO_BIB : (bibFlag.value ? fs.readFileSync(bibFlag.value, 'utf8') : '');
    const logContent = isDemo ? '' : (logFlag.value ? fs.readFileSync(logFlag.value, 'utf8') : '');
    const res = await runCouncilReview({
      manuscript,
      venue,
      options: {
        isFilePath: !isDemo,
        bibContent,
        logContent,
        codeDir: codeFlag.value,
        tier: typeof flags.tier === 'string' ? flags.tier : 'standard',
        model: typeof flags.model === 'string' ? flags.model : 'mock/deterministic',
        weakModel: typeof flags['weak-model'] === 'string' ? flags['weak-model'] : undefined,
        maxBudgetUsd: maxBudgetFlag.value,
        dailyCapUsd: dailyCapFlag.value,
        dryRun: Boolean(flags['dry-run']),
        forcePastTier0: isDemo ? true : Boolean(flags['force-past-tier0']),
        allowRecheck: isDemo ? true : Boolean(flags['allow-recheck']),
        confirmNonConfidential: Boolean(flags['confirm-non-confidential']),
        revisionOf: typeof flags['revision-of'] === 'string' ? flags['revision-of'] : undefined,
        ledgerPath: isDemo ? null : (typeof flags.ledger === 'string' ? flags.ledger : defaultLedgerPath(process.cwd())),
        redactTerms: typeof flags['redact-terms'] === 'string' ? flags['redact-terms'].split(',') : [],
        redactAffiliations: typeof flags['redact-affiliations'] === 'string' ? flags['redact-affiliations'].split(',') : []
      }
    });
    if (typeof flags.html === 'string') {
      writeFileAtomicNoDelete(path.resolve(flags.html), renderHtmlReport(res));
    }
    if (typeof flags.badge === 'string') {
      writeFileAtomicNoDelete(path.resolve(flags.badge), renderReadinessBadgeSvg(res));
    }
    if (flags.json) printJson(res);
    else {
      process.stdout.write(`VenueGate ${isDemo ? 'Demo ' : ''}Review — ${venue.name} (${venue.provenance.edition_verified}) | Status: ${res.status}\n`);
      if (res.status === 'DRY_RUN_ESTIMATE') {
        process.stdout.write(`Seats: ${res.seats.join(', ')} | Expected: $${res.bounds.expectedCostUsd.toFixed(4)} | Worst-Case (0% cache): $${res.bounds.worstCaseCostUsd.toFixed(4)} | Cache Savings: ${res.bounds.cacheSavingsPct}%\n`);
      } else if (res.decision) {
        process.stdout.write(`Verdict: ${res.decision.verdict} | Mean Effective Score: ${res.decision.meanEffectiveScore} | D_min: ${res.decision.globalDMin ?? 'n/a'} | Cost: $${Number(res.budget?.actualCostUsd ?? 0).toFixed(4)}\n`);
        if (res.decision.blockReasons?.length) {
          process.stdout.write(`Block Reasons: ${res.decision.blockReasons.join(', ')}\n`);
        }
        process.stdout.write(`Tier-0 Findings: ${res.tier0?.summary?.blockers ?? 0} blocker(s), ${res.tier0?.summary?.warnings ?? 0} warning(s)\n`);
        for (const s of res.decision.seats ?? []) {
          process.stdout.write(`  - [${s.seatId}] score=${s.audit.effectiveScore} (raw=${s.audit.rawScore}) findings=${(s.ballot?.findings ?? []).length}\n`);
        }
      } else if (res.reason) {
        process.stdout.write(`Reason: ${res.reason}\n`);
      }
    }
    return;
  }

  process.stderr.write(`Unknown command: ${cmd}. Run "venuegate --help".\n`);
  process.exitCode = 2;
}

main().catch((err) => {
  process.stderr.write(`VenueGate error: ${err.message}\n`);
  process.exitCode = 1;
});
