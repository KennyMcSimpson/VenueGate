#!/usr/bin/env node
// 4-Gate Community Venue Registry CI Verifier:
// Gate 1: Full YAML parse + 3D inheritance resolution across all publishers, souls, venues, and packs
// Gate 2: Mandatory official provenance URL + valid ISO verified_at + non-empty fatal_anti_patterns
// Gate 3: Negative-control mutation tests proving desk-reject gates actually fire and do not false-positive
// Gate 4: Cross-venue soul discrimination matrix proving distinct venues produce distinct diagnostics

import { loadRegistry, findVenue, validateRegistry, runTier0Preflight } from '../src/index.mjs';

const registry = loadRegistry();
const stats = registry.stats();
const validation = validateRegistry(registry);

const failures = [...validation.errors];

// Gate 3: Deterministic negative-control spot checks across distinct venue families
const tenPagePaper = `% venuegate:pages=10
\\documentclass[10pt,twocolumn]{article}
\\usepackage{hyperref}
\\begin{document}
\\begin{abstract}Synthetic neutral study.\\end{abstract}
\\section{Introduction}Body text.
\\end{document}
`;

const neurips = findVenue(registry, 'neurips');
const osdi = findVenue(registry, 'osdi');
const aaai = findVenue(registry, 'aaai');
const acl = findVenue(registry, 'acl');
const tpami = findVenue(registry, 'tpami');

if (!neurips || !osdi || !aaai || !acl || !tpami) {
  failures.push('Core flagship venues (neurips, osdi, aaai, acl, tpami) missing from registry.');
} else {
  const rNeurips = runTier0Preflight(tenPagePaper, neurips);
  const rOsdi = runTier0Preflight(tenPagePaper, osdi);
  const rAaai = runTier0Preflight(tenPagePaper, aaai);
  const rAcl = runTier0Preflight(tenPagePaper, acl);

  if (!rNeurips.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED')) {
    failures.push('Negative control failed: 10-page paper did not trigger PAGE_LIMIT_EXCEEDED at NeurIPS (9p limit).');
  }
  if (rOsdi.findings.some((f) => f.code === 'PAGE_LIMIT_EXCEEDED')) {
    failures.push('False positive detected: 10-page paper triggered PAGE_LIMIT_EXCEEDED at OSDI (12p limit).');
  }
  if (!rAaai.findings.some((f) => f.code === 'FORBIDDEN_LATEX_PACKAGE')) {
    failures.push('Negative control failed: hyperref package did not trigger FORBIDDEN_LATEX_PACKAGE at AAAI.');
  }
  if (!rAcl.findings.some((f) => f.code === 'MISSING_MANDATORY_LIMITATIONS')) {
    failures.push('Negative control failed: missing Limitations section did not trigger blocker at ACL.');
  }

  // Gate 4: Verify soul anti-pattern discrimination across distinct domains
  const sets = [neurips, osdi, acl, findVenue(registry, 'ieee-sp'), findVenue(registry, 'chi')]
    .filter(Boolean)
    .map((v) => new Set(v.soul.fatal_anti_patterns));
  let highOverlapPairs = 0;
  for (let i = 0; i < sets.length; i += 1) {
    for (let j = i + 1; j < sets.length; j += 1) {
      const inter = [...sets[i]].filter((x) => sets[j].has(x)).length;
      const ratio = inter / Math.max(1, Math.min(sets[i].size, sets[j].size));
      if (ratio > 0.6) highOverlapPairs += 1;
    }
  }
  if (highOverlapPairs > 0) {
    failures.push(`Cross-venue soul discrimination failed: ${highOverlapPairs} pair(s) exceeded 60% overlap.`);
  }
}

if (failures.length > 0) {
  process.stderr.write(`REGISTRY_VERIFY_FAILED (${failures.length} error(s)):\n`);
  for (const f of failures) process.stderr.write(`  - ${f}\n`);
  process.exit(1);
}

process.stdout.write(
  `REGISTRY_VERIFY_OK venues=${stats.total} (cs_core=${stats.csCore}, packs=${stats.packs}) publishers=${stats.publishers} souls=${stats.souls} ccf2026_A=${stats.ccf2026A} csrankings=${stats.csrankingsCovered} warnings=${validation.warnings.length}\n`
);
