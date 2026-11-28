// Zero-dependency editorial single-file HTML review report & zero-leak SVG readiness badge generator.
// Editorial Warm Paper (#f8f6f1) / Deep Charcoal (#141311) aesthetic with 4-tab zero-fatigue architecture:
//   Tab 1: Action Plan (deduplicated prioritized P0/P1/P2 revision checklist with interactive check-off boxes)
//   Tab 2: Preflight Gate ($0) (smart grouped collapsible Tier-0 rows — collapses 50+ duplicates to 3-5 clean rows)
//   Tab 3: Blind Panel & Rubric (compact 2-column 10-dimension floor + clean reviewer cards)
//   Tab 4: Retarget & Audit Trail (alternative venue comparison + SHA-256 provenance & budget receipt)
// Security invariant: ZERO innerHTML / outerHTML / insertAdjacentHTML / document.write anywhere.

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonForScriptTag(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const ABORTED_OR_SPECIAL_STATUSES = new Set([
  'HALTED_BUDGET_CAP',
  'BLOCKED_NO_REVIEWER_SHOPPING',
  'DRY_RUN_ESTIMATE',
  'PARTIAL_CACHE_MISS_HALTED',
  'EARLY_EXIT_TIER0_HOLD'
]);

const WARN_STATUSES = new Set([
  'DRY_RUN_ESTIMATE',
  'PARTIAL_CACHE_MISS_HALTED'
]);

const TIER0_REMEDIATION_HINTS = {
  PAGE_LIMIT_EXCEEDED: 'Trim prose, move secondary ablations/proofs to the appendix (if allowed), or condense oversized figures without altering template margins.',
  PAGE_LIMIT_BELOW_MINIMUM: 'Expand technical methodology and experimental depth to meet the minimum page requirement.',
  WORD_LIMIT_EXCEEDED: 'Tighten prose and move auxiliary details to supplementary material to comply with the word limit.',
  APPENDIX_FORBIDDEN: 'Move appendix material into a separate supplementary file or remove it from the main PDF.',
  FORBIDDEN_LATEX_PACKAGE: 'Remove the disallowed LaTeX packages from the preamble and recompile using the official venue style.',
  FORBIDDEN_CLASS_OPTION: 'Update the \\documentclass options to match the official submission template.',
  LAYOUT_TAMPERING: 'Remove negative \\vspace, \\linespread, or manual margin adjustments to avoid automatic desk rejection.',
  DOUBLE_BLIND_AUTHOR_LEAK: 'Enable the template anonymous/review option and remove explicit author names and affiliations.',
  DOUBLE_BLIND_GRANT_LEAK: 'Delete funding and grant acknowledgments until the camera-ready version.',
  DOUBLE_BLIND_NON_ANON_URL: 'Replace personal/lab repository URLs with an anonymized mirror (e.g., Anonymous GitHub / Zenodo) or omit until camera-ready.',
  DOUBLE_BLIND_FIRST_PERSON_SELF_CITE: 'Rewrite first-person prior-work references into neutral third-person citations.',
  EXTERNAL_LINKS_FORBIDDEN: 'Remove all external URLs from the initial review PDF as required by this venue.',
  SINGLE_BLIND_ACCIDENTAL_ANONYMIZATION: 'Restore author names and affiliations on page 1 (this venue uses single-blind review).',
  RETRACTED_DATASET_DETECTED: 'Replace the withdrawn/banned dataset with an ethically compliant alternative and re-run evaluations.',
  RESIDUAL_PLACEHOLDER: 'Remove all TODO, TBD, FIXME, or placeholder text markers before submission.',
  CREDENTIAL_IN_MANUSCRIPT: 'Remove embedded API keys or secret tokens immediately and rotate any exposed credentials.',
  STATCHECK_DECISION_ERROR: 'Recompute the reported test statistic and p-value from raw outputs; the stated significance crosses the p = 0.05 boundary.',
  STATCHECK_INCONSISTENCY: 'Verify and correct the reported test statistic, degrees of freedom, or exact p-value.',
  BIB_DUPLICATE_TITLE: 'Deduplicate repeated bibliography entries in your .bib file and standardize citation keys.',
  CITE_UNDEFINED: 'Add the missing BibTeX entry or fix the misspelled \\cite{} key.',
  CITE_PLACEHOLDER: 'Replace placeholder citation keys (e.g., TODO/20XX) with verified published references.',
  BIB_MISSING_OR_PLACEHOLDER_TITLE: 'Complete or repair missing/placeholder paper titles in your .bib file.',
  BIB_MISSING_AUTHOR: 'Add the complete author or editor list to each BibTeX entry.',
  BIB_INVALID_YEAR: 'Provide a valid 4-digit publication year for each BibTeX entry.',
  BIB_FORBIDDEN_ET_AL: 'Expand all "et al." / "and others" reference author lists to full author names as required by this venue.',
  BIB_MALFORMED_DOI: 'Verify and repair malformed DOIs in your .bib file (remove hallucinated or broken identifiers).',
  REF_MERGED_NUMBERING: 'Split merged reference numbers (e.g., [37a, 37b]) into separate numbered citations.',
  BROKEN_CROSS_REFERENCE: 'Fix the mismatched \\ref{} / \\label{} identifier so no "??" markers appear in the compiled PDF.',
  TEMPLATE_CLASS_MISMATCH: 'Compile the submission with the venue official LaTeX class before uploading.',
  LEAK_FIT_BEFORE_SPLIT: 'Move scaler/encoder fit_transform() strictly inside the training fold after train/test splitting.',
  LEAK_NON_GROUPED_SPLIT: 'Replace random split with GroupKFold / GroupShuffleSplit grouped by subject or patient ID.',
  LEAK_SLICE_SPLIT: 'Split volumetric/medical data strictly at the patient level before slicing into 2D frames or windows.',
  LEAK_TEMPORAL_RANDOM_SPLIT: 'Use chronological or expanding-window time-series splits instead of random shuffling.',
  LEAK_FIT_ON_TEST: 'Never fit preprocessors or models on test/validation splits; use transform() only on held-out data.',
  LATEX_COMPILE_ERROR: 'Resolve the fatal LaTeX compilation error reported in the build log before generating the submission PDF.',
  CONFERENCE_EXTENSION_FORBIDDEN: 'Do not submit an extension of a published conference paper to this venue; target a venue that permits journal extensions.',
  MISSING_EXTENSION_DISCLOSURE: 'Add an explicit Summary of Differences citing the prior conference version and documenting >=30% substantial new technical content.'
};

function humanizeCode(code) {
  const raw = String(code ?? 'CHECK');
  if (raw.startsWith('MISSING_MANDATORY_')) {
    const sec = raw.replace('MISSING_MANDATORY_', '').toLowerCase().replace(/_/g, ' ');
    return `Missing Mandatory "${sec.replace(/\b\w/g, (c) => c.toUpperCase())}" Section`;
  }
  return raw
    .toLowerCase()
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function remediationForTier0(code, message) {
  if (TIER0_REMEDIATION_HINTS[code]) return TIER0_REMEDIATION_HINTS[code];
  if (String(code).startsWith('MISSING_MANDATORY_')) {
    const sec = String(code).replace('MISSING_MANDATORY_', '').toLowerCase().replace(/_/g, ' ');
    return `Add a dedicated "${sec}" section or declaration matching the venue CFP instructions.`;
  }
  return `Address this preflight issue (${String(message ?? '').slice(0, 120)}) before submission.`;
}

export function groupTier0Findings(findings) {
  const list = Array.isArray(findings) ? findings : [];
  const map = new Map();
  for (const f of list) {
    const sev = String(f?.severity ?? 'INFO').toUpperCase();
    const code = String(f?.code ?? 'CHECK');
    const key = `${sev}:${code}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        code,
        title: humanizeCode(code),
        severity: sev,
        check: f?.check ?? 'preflight',
        count: 0,
        sampleMessage: f?.message ?? '',
        remediation: remediationForTier0(code, f?.message ?? ''),
        items: []
      });
    }
    const grp = map.get(key);
    grp.count += 1;
    grp.items.push({
      message: f?.message ?? '',
      check: f?.check ?? 'preflight'
    });
  }
  const rank = { BLOCKER: 0, WARNING: 1, INFO: 2 };
  return [...map.values()].sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9) || b.count - a.count || a.code.localeCompare(b.code));
}

export function buildRevisionPlan(report) {
  const mustFix = [];
  const majorUpgrades = [];
  const minorPolish = [];
  const seenKeys = new Map();

  const normalizeKey = (text) => String(text ?? '')
    .toLowerCase()
    .replace(/\[[^\]]+\]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 88);

  const pushItem = (bucket, item) => {
    const norm = normalizeKey(item.dedupeKey || item.title || item.detail);
    if (norm && seenKeys.has(norm)) {
      const existing = seenKeys.get(norm);
      for (const src of item.sources) {
        if (!existing.sources.includes(src)) existing.sources.push(src);
      }
      for (const anc of item.anchors) {
        if (anc && !existing.anchors.includes(anc)) existing.anchors.push(anc);
      }
      return;
    }
    const entry = {
      id: `REV-${mustFix.length + majorUpgrades.length + minorPolish.length + 1}`,
      priority: item.priority,
      category: item.category,
      title: item.title,
      detail: item.detail,
      remediation: item.remediation,
      anchors: item.anchors.filter(Boolean),
      sources: item.sources.filter(Boolean),
      occurrences: item.occurrences ?? 1
    };
    if (norm) seenKeys.set(norm, entry);
    bucket.push(entry);
  };

  // 1. Grouped Tier-0 Blockers -> Must Fix (skip raw duplicates already summarized cleanly)
  const tier0Groups = groupTier0Findings(report?.tier0?.findings ?? []);
  for (const grp of tier0Groups) {
    if (grp.severity === 'BLOCKER') {
      pushItem(mustFix, {
        priority: 'P0',
        category: 'Desk-Reject Blocker',
        dedupeKey: `tier0 ${grp.code}`,
        title: grp.count > 1 ? `${grp.title} (${grp.count} occurrences)` : grp.title,
        detail: grp.sampleMessage,
        remediation: grp.remediation,
        anchors: ['[TIER0]'],
        sources: ['Preflight Gate ($0)'],
        occurrences: grp.count
      });
    }
  }

  // 2. Blind Panel findings -> sort strictly by P0 -> P1 -> P2 BEFORE deduplication so low-priority notes never shadow P0
  const seats = Array.isArray(report?.decision?.seats) ? report.decision.seats : [];
  const sevOrder = { P0: 0, P1: 1, P2: 2 };
  const panelFindings = [];
  for (const s of seats) {
    const seatLabel = s.role || s.seatId || 'Reviewer';
    const findings = Array.isArray(s.ballot?.findings) ? s.ballot.findings : [];
    for (const f of findings) {
      if (!f || f.resolved === true) continue;
      const sev = String(f.severity ?? 'P2').toUpperCase();
      panelFindings.push({ f, seatLabel, sev, rank: sevOrder[sev] ?? 2 });
    }
  }
  panelFindings.sort((a, b) => a.rank - b.rank);

  for (const { f, seatLabel, sev } of panelFindings) {
    const rawSummary = String(f.summary ?? '').trim();
    // Skip mock Tier-0 echo if already covered cleanly by Tier-0 group above
    if (f.evidence_anchor === '[TIER0]' && tier0Groups.some((g) => g.severity === 'BLOCKER' && rawSummary.startsWith(`${g.code}:`))) {
      const matched = tier0Groups.find((g) => g.severity === 'BLOCKER' && rawSummary.startsWith(`${g.code}:`));
      const existing = seenKeys.get(normalizeKey(`tier0 ${matched.code}`));
      if (existing && !existing.sources.includes(seatLabel)) existing.sources.push(seatLabel);
      continue;
    }
    const targetBucket = sev === 'P0' ? mustFix : (sev === 'P1' ? majorUpgrades : minorPolish);
    pushItem(targetBucket, {
      priority: sev === 'P0' ? 'P0' : (sev === 'P1' ? 'P1' : 'P2'),
      category: sev === 'P0' ? 'Fatal Scientific Flaw' : (sev === 'P1' ? 'Major Scientific Upgrade' : 'Polish & Strengthening'),
      dedupeKey: rawSummary,
      title: rawSummary.length > 104 ? `${rawSummary.slice(0, 101)}...` : rawSummary,
      detail: rawSummary.length > 104 ? rawSummary : '',
      remediation: f.remediation || 'Tighten the manuscript section cited by this anchor and verify claims against experimental evidence.',
      anchors: [f.evidence_anchor || '[MANUSCRIPT]'],
      sources: [seatLabel]
    });
  }

  // 3. Tier-0 Warnings -> Minor Polish (grouped cleanly so 39 BibTeX warnings become 1 actionable line)
  for (const grp of tier0Groups) {
    if (grp.severity === 'WARNING') {
      pushItem(minorPolish, {
        priority: 'P2',
        category: 'Preflight Warning',
        dedupeKey: `tier0 ${grp.code}`,
        title: grp.count > 1 ? `${grp.title} (${grp.count} occurrences)` : grp.title,
        detail: grp.sampleMessage,
        remediation: grp.remediation,
        anchors: ['[TIER0]'],
        sources: ['Preflight Gate ($0)'],
        occurrences: grp.count
      });
    }
  }

  return {
    totalItems: mustFix.length + majorUpgrades.length + minorPolish.length,
    mustFixCount: mustFix.length,
    majorUpgradesCount: majorUpgrades.length,
    minorPolishCount: minorPolish.length,
    mustFix,
    majorUpgrades,
    minorPolish
  };
}

export function renderReadinessBadgeSvg(report) {
  const venueLabel = String(report?.venue?.name ?? 'VenueGate').slice(0, 26);
  const statusRaw = typeof report?.status === 'string' ? report.status : '';
  const isSpecialStatus = ABORTED_OR_SPECIAL_STATUSES.has(statusRaw);
  const verdictRaw = isSpecialStatus
    ? statusRaw
    : (report?.decision?.verdict ?? report?.tier0?.verdict ?? 'CHECKED');
  const isPass = !isSpecialStatus && (verdictRaw === 'ACCEPT' || verdictRaw === 'PASS_CLEAN' || verdictRaw === 'MINOR_REVISION');
  const isWarn = WARN_STATUSES.has(verdictRaw) ||
    (!isSpecialStatus && (verdictRaw === 'PASS_WITH_WARNINGS' || verdictRaw === 'MAJOR_REVISION' || verdictRaw === 'CONDITIONAL_INCOMPLETE_PACKAGE'));
  const accent = isPass ? '#266948' : (isWarn ? '#9e5d19' : '#a63226');
  const statusText = `${verdictRaw.replace(/_/g, ' ')} (${report?.venue?.edition_verified ?? '2026'})`;

  const leftW = Math.max(108, venueLabel.length * 7.2 + 24);
  const rightW = Math.max(138, statusText.length * 6.8 + 24);
  const totalW = Math.round(leftW + rightW);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="28" viewBox="0 0 ${totalW} 28" role="img" aria-label="VenueGate ${escapeXml(venueLabel)}: ${escapeXml(statusText)}">`,
    `  <rect width="${Math.round(leftW)}" height="28" rx="4" fill="#181715"/>`,
    `  <rect x="${Math.round(leftW - 4)}" width="${Math.round(rightW + 4)}" height="28" rx="4" fill="${accent}"/>`,
    `  <rect x="${Math.round(leftW - 4)}" width="4" height="28" fill="${accent}"/>`,
    `  <text x="${Math.round(leftW / 2)}" y="18" fill="#f8f6f1" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="11.5" font-weight="600" text-anchor="middle">${escapeXml(venueLabel)}</text>`,
    `  <text x="${Math.round(leftW + rightW / 2)}" y="18" fill="#ffffff" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="11.5" font-weight="600" text-anchor="middle">${escapeXml(statusText)}</text>`,
    '</svg>'
  ].join('\n');
}

export function renderHtmlReport(report) {
  const revisionPlan = buildRevisionPlan(report);
  const tier0Groups = groupTier0Findings(report?.tier0?.findings ?? []);

  // Never embed raw manuscript text in HTML report — only structured findings, metrics, and sanitized metadata
  const safePayload = {
    runId: report.runId ?? 'tier0-only',
    status: report.status ?? 'COMPLETED',
    code: report.code ?? null,
    reason: report.reason ?? null,
    tier: report.tier ?? 'tier0',
    paperTitle: report.tier0?.parsedMetrics?.title || report.paperTitle || '',
    venue: report.venue ?? {},
    tier0: report.tier0 ?? null,
    tier0Groups,
    revisionPlan,
    dossier: report.dossier ?? null,
    decision: report.decision ?? null,
    arbitration: report.arbitration ?? null,
    tripwireNotice: report.tripwireNotice ?? null,
    budget: report.budget ?? { actualCostUsd: 0, callsMade: 0 },
    rubberStampHealth: report.rubberStampHealth ?? null,
    seal: report.seal ?? null,
    alternatives: Array.isArray(report.alternatives) ? report.alternatives : []
  };

  const title = `VenueGate Report — ${escapeXml(safePayload.venue.name ?? 'Manuscript Audit')}`;
  const payloadJson = safeJsonForScriptTag(safePayload);

  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title}</title>
<style>
  :root {
    --bg: #f8f6f1;
    --surface: #ffffff;
    --surface-alt: #f1eee6;
    --ink: #181715;
    --muted: #635e55;
    --border: #e3ded3;
    --accent: #b85a3a;
    --accent-soft: #f7ebe6;
    --ok: #266948;
    --ok-bg: #ebf5ef;
    --warn: #9e5d19;
    --warn-bg: #fdf4e7;
    --bad: #a63226;
    --bad-bg: #fceeed;
    --shadow: 0 1px 2px rgba(24, 23, 21, 0.04), 0 6px 20px rgba(24, 23, 21, 0.04);
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --serif: Georgia, "Iowan Old Style", "Times New Roman", serif;
  }
  [data-theme="dark"] {
    --bg: #141311;
    --surface: #1d1c19;
    --surface-alt: #262420;
    --ink: #f2eee6;
    --muted: #a39c90;
    --border: #322f29;
    --accent: #dc8462;
    --accent-soft: #2e201a;
    --ok: #59b385;
    --ok-bg: #172b21;
    --warn: #e09c4d;
    --warn-bg: #2e2214;
    --bad: #e66b5e;
    --bad-bg: #321917;
    --shadow: 0 1px 2px rgba(0, 0, 0, 0.25), 0 8px 24px rgba(0, 0, 0, 0.28);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--sans);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
    padding: 28px 20px 72px;
  }
  .wrap { max-width: 1020px; margin: 0 auto; }
  .topbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
    margin-bottom: 24px;
  }
  .brand-row { display: flex; align-items: center; gap: 10px; }
  .brand-dot {
    width: 10px; height: 10px; border-radius: 99px; background: var(--accent);
    display: inline-block; flex-shrink: 0;
  }
  .brand-name { font-family: var(--serif); font-size: 18px; font-weight: 700; letter-spacing: -0.01em; }
  .brand-meta { font-size: 13px; color: var(--muted); }
  .btn {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    padding: 7px 14px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, color 0.15s;
  }
  .btn:hover { border-color: var(--accent); color: var(--accent); }
  .hero {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 26px 28px;
    box-shadow: var(--shadow);
    margin-bottom: 22px;
  }
  .hero-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 20px;
    flex-wrap: wrap;
  }
  .hero-eyebrow {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 10px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    padding: 3px 10px;
    border-radius: 999px;
    background: var(--surface-alt);
    color: var(--muted);
  }
  .pill.ok { background: var(--ok-bg); color: var(--ok); }
  .pill.warn { background: var(--warn-bg); color: var(--warn); }
  .pill.bad { background: var(--bad-bg); color: var(--bad); }
  .pill.accent { background: var(--accent-soft); color: var(--accent); }
  .verdict-pill {
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.03em;
    padding: 5px 12px;
  }
  .hero-title {
    font-family: var(--serif);
    font-size: 24px;
    line-height: 1.3;
    letter-spacing: -0.02em;
    margin: 0 0 8px;
  }
  .hero-takeaway {
    color: var(--muted);
    font-size: 15px;
    margin: 0;
    max-width: 68ch;
  }
  .hero-metrics {
    display: grid;
    grid-template-columns: repeat(4, minmax(120px, 1fr));
    gap: 12px;
    margin-top: 22px;
    padding-top: 18px;
    border-top: 1px solid var(--border);
  }
  .metric-label { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .metric-val { font-size: 20px; font-weight: 700; font-family: var(--mono); margin-top: 2px; }
  .metric-val.ok { color: var(--ok); }
  .metric-val.warn { color: var(--warn); }
  .metric-val.bad { color: var(--bad); }
  .notice-banner {
    background: var(--bad-bg);
    color: var(--bad);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px 16px;
    font-size: 13.5px;
    margin-bottom: 18px;
  }
  .tabs {
    display: flex;
    gap: 6px;
    border-bottom: 1px solid var(--border);
    margin-bottom: 22px;
    overflow-x: auto;
  }
  .tab-btn {
    border: none;
    background: transparent;
    color: var(--muted);
    font-size: 14px;
    font-weight: 600;
    padding: 10px 16px;
    cursor: pointer;
    border-bottom: 2px solid transparent;
    white-space: nowrap;
  }
  .tab-btn:hover { color: var(--ink); }
  .tab-btn.active { color: var(--ink); border-bottom-color: var(--accent); }
  .tab-count {
    font-family: var(--mono);
    font-size: 11.5px;
    padding: 1px 6px;
    border-radius: 99px;
    background: var(--surface-alt);
    margin-left: 6px;
    color: var(--muted);
  }
  .tab-panel { display: none; }
  .tab-panel.active { display: block; }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px 22px;
    margin-bottom: 16px;
  }
  .progress-bar-wrap {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 20px;
  }
  .progress-track {
    flex: 1;
    height: 8px;
    background: var(--surface-alt);
    border-radius: 99px;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: var(--ok);
    width: 0%;
    transition: width 0.2s ease;
  }
  .group-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin: 22px 0 10px;
  }
  .group-heading:first-child { margin-top: 0; }
  .dot { width: 8px; height: 8px; border-radius: 99px; display: inline-block; }
  .dot.bad { background: var(--bad); }
  .dot.warn { background: var(--warn); }
  .dot.muted { background: var(--muted); }
  .todo-item {
    display: flex;
    gap: 14px;
    align-items: flex-start;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 15px 18px;
    margin-bottom: 10px;
    transition: opacity 0.15s;
  }
  .todo-item.done { opacity: 0.55; }
  .todo-item.done .todo-title { text-decoration: line-through; }
  .todo-check {
    margin-top: 3px;
    width: 17px;
    height: 17px;
    accent-color: var(--ok);
    cursor: pointer;
    flex-shrink: 0;
  }
  .todo-body { flex: 1; min-width: 0; }
  .todo-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
  .todo-title { font-weight: 600; font-size: 14.5px; color: var(--ink); }
  .todo-detail { font-size: 13.5px; color: var(--muted); margin: 4px 0 0; }
  .todo-fix {
    margin-top: 8px;
    padding: 9px 12px;
    border-radius: 8px;
    background: var(--surface-alt);
    font-size: 13px;
    color: var(--ink);
  }
  .todo-fix-label { font-weight: 700; color: var(--accent); margin-right: 6px; }
  .mono-pill {
    font-family: var(--mono);
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 5px;
    background: var(--surface-alt);
    color: var(--muted);
  }
  .filters { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 14px; }
  .filter-btn {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--muted);
    padding: 5px 12px;
    border-radius: 99px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .filter-btn.active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
  .t0-group {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    margin-bottom: 10px;
    overflow: hidden;
  }
  .t0-head {
    width: 100%;
    border: none;
    background: transparent;
    color: inherit;
    text-align: left;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 18px;
    cursor: pointer;
  }
  .t0-head:hover { background: var(--surface-alt); }
  .t0-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
  .t0-title { font-weight: 600; font-size: 14px; }
  .t0-body {
    display: none;
    padding: 0 18px 16px;
    border-top: 1px solid var(--border);
  }
  .t0-group.open .t0-body { display: block; }
  .t0-list { list-style: none; padding: 0; margin: 12px 0 0; }
  .t0-list li {
    font-size: 13px;
    color: var(--muted);
    padding: 6px 0;
    border-bottom: 1px dashed var(--border);
  }
  .t0-list li:last-child { border-bottom: none; }
  .dims-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px 24px;
  }
  .dim-item { display: flex; flex-direction: column; gap: 5px; }
  .dim-head { display: flex; justify-content: space-between; font-size: 13px; }
  .dim-track { height: 7px; border-radius: 99px; background: var(--surface-alt); overflow: hidden; }
  .dim-bar { height: 100%; background: var(--ok); border-radius: 99px; }
  .dim-bar.mid { background: var(--warn); }
  .dim-bar.zero { background: var(--bad); }
  .seat-card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 20px 22px;
    margin-bottom: 14px;
  }
  .seat-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; margin-bottom: 10px; }
  .seat-role { font-size: 15.5px; font-weight: 700; }
  .seat-summary { font-size: 14px; color: var(--muted); margin: 0 0 12px; }
  .seat-sublist { margin: 8px 0 0; padding-left: 18px; font-size: 13.5px; color: var(--ink); }
  .seat-sublist li { margin-bottom: 4px; }
  .alt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px; }
  .alt-card {
    background: var(--surface-alt);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 14px 16px;
  }
  .kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .kv-label { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  .kv-val { font-family: var(--mono); font-size: 13px; margin-top: 2px; word-break: break-all; }
  .empty-ok {
    background: var(--ok-bg);
    color: var(--ok);
    border-radius: 10px;
    padding: 16px 18px;
    font-weight: 600;
    font-size: 14px;
  }
  footer {
    margin-top: 32px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
    font-size: 12.5px;
    color: var(--muted);
    display: flex;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  @media (max-width: 720px) {
    .hero-metrics { grid-template-columns: repeat(2, 1fr); }
    .dims-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="wrap">
  <div class="topbar">
    <div class="brand-row">
      <span class="brand-dot"></span>
      <span class="brand-name">VenueGate</span>
      <span class="brand-meta" id="hdr-sub">Editorial Peer-Review Report</span>
    </div>
    <button type="button" class="btn" id="theme-toggle">Dark Mode</button>
  </div>

  <div class="hero" id="hero-card"></div>
  <div id="notice-slot"></div>

  <nav class="tabs" id="tab-bar" role="tablist"></nav>
  <div id="tab-panels"></div>

  <footer id="footer-meta"></footer>
</div>

<script type="application/json" id="venuegate-data">${payloadJson}</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById('venuegate-data').textContent || '{}');
  var el = function (tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  };

  var themeBtn = document.getElementById('theme-toggle');
  themeBtn.addEventListener('click', function () {
    var root = document.documentElement;
    var isDark = root.getAttribute('data-theme') === 'dark';
    root.setAttribute('data-theme', isDark ? 'light' : 'dark');
    themeBtn.textContent = isDark ? 'Dark Mode' : 'Light Mode';
  });

  var venue = data.venue || {};
  var venueName = venue.name || 'Target Venue';
  var edition = venue.edition_verified || '2026';
  document.getElementById('hdr-sub').textContent = venueName + ' (' + edition + ') · ' + (data.tier || 'tier0').toUpperCase();

  var specialStatuses = {
    HALTED_BUDGET_CAP: 'bad',
    BLOCKED_NO_REVIEWER_SHOPPING: 'bad',
    EARLY_EXIT_TIER0_HOLD: 'bad',
    DRY_RUN_ESTIMATE: 'warn',
    PARTIAL_CACHE_MISS_HALTED: 'warn'
  };
  var isSpecial = Boolean(data.status && specialStatuses[data.status]);
  var verdictRaw = isSpecial
    ? data.status
    : ((data.decision && data.decision.verdict) || (data.tier0 && data.tier0.verdict) || 'CHECKED');
  var vTone = isSpecial
    ? specialStatuses[data.status]
    : ((verdictRaw === 'ACCEPT' || verdictRaw === 'PASS_CLEAN' || verdictRaw === 'MINOR_REVISION')
      ? 'ok'
      : ((verdictRaw === 'MAJOR_REVISION' || verdictRaw === 'PASS_WITH_WARNINGS' || verdictRaw === 'CONDITIONAL_INCOMPLETE_PACKAGE') ? 'warn' : 'bad'));

  var plan = data.revisionPlan || { totalItems: 0, mustFixCount: 0, majorUpgradesCount: 0, minorPolishCount: 0, mustFix: [], majorUpgrades: [], minorPolish: [] };
  var t0Groups = data.tier0Groups || [];
  var seats = (data.decision && data.decision.seats) ? data.decision.seats : [];

  // Build Hero Card
  var hero = document.getElementById('hero-card');
  var heroTop = el('div', 'hero-top');
  var heroLeft = el('div', '');
  var eyebrow = el('div', 'hero-eyebrow');
  eyebrow.appendChild(el('span', 'pill verdict-pill ' + vTone, verdictRaw.replace(/_/g, ' ')));
  eyebrow.appendChild(el('span', 'pill accent', venueName + ' · ' + edition));
  if (venue.kind) eyebrow.appendChild(el('span', 'pill', venue.kind));
  if (venue.domain) eyebrow.appendChild(el('span', 'pill', venue.domain));
  heroLeft.appendChild(eyebrow);

  var titleStr = data.paperTitle || ('Audit for ' + (venue.full_name || venueName));
  heroLeft.appendChild(el('h1', 'hero-title', titleStr));

  var takeaway = '';
  if (isSpecial) {
    takeaway = data.reason || 'Run ended early with status ' + verdictRaw.replace(/_/g, ' ') + '.';
  } else if (plan.mustFixCount > 0) {
    takeaway = 'Focus on ' + plan.mustFixCount + ' must-fix blocker(s) first' +
      (plan.majorUpgradesCount > 0 ? ', then address ' + plan.majorUpgradesCount + ' major scientific upgrade(s)' : '') +
      ' before submitting to ' + venueName + '.';
  } else if (plan.majorUpgradesCount > 0) {
    takeaway = 'No desk-reject blockers found. Completing ' + plan.majorUpgradesCount + ' major scientific upgrade(s) will substantially strengthen your ' + venueName + ' submission.';
  } else {
    takeaway = 'Strong baseline compliance for ' + venueName + ' with ' + plan.minorPolishCount + ' minor polish suggestion(s).';
  }
  heroLeft.appendChild(el('p', 'hero-takeaway', takeaway));
  heroTop.appendChild(heroLeft);
  hero.appendChild(heroTop);

  var metricsRow = el('div', 'hero-metrics');
  var metricItems = [
    {
      label: 'Must-Fix Items',
      val: String(plan.mustFixCount),
      cls: plan.mustFixCount > 0 ? 'bad' : 'ok'
    },
    {
      label: 'Mean Panel Score',
      val: data.decision && data.decision.meanEffectiveScore !== undefined ? (data.decision.meanEffectiveScore > 0 ? '+' : '') + String(data.decision.meanEffectiveScore) + ' / 3' : 'Preflight',
      cls: data.decision ? (data.decision.meanEffectiveScore >= 1 ? 'ok' : (data.decision.meanEffectiveScore >= -1 ? 'warn' : 'bad')) : ''
    },
    {
      label: 'Weakest Dim (D_min)',
      val: data.decision && data.decision.globalDMin !== undefined ? String(data.decision.globalDMin) + ' / 3' : 'N/A',
      cls: data.decision && data.decision.globalDMin !== undefined ? (data.decision.globalDMin < 1 ? 'bad' : 'ok') : ''
    },
    {
      label: 'Actual API Cost',
      val: '$' + Number((data.budget && data.budget.actualCostUsd) || 0).toFixed(4),
      cls: ''
    }
  ];
  metricItems.forEach(function (m) {
    var box = el('div', '');
    box.appendChild(el('div', 'metric-label', m.label));
    box.appendChild(el('div', 'metric-val ' + m.cls, m.val));
    metricsRow.appendChild(box);
  });
  hero.appendChild(metricsRow);

  if (data.reason || (data.tripwireNotice && data.tripwireNotice.message)) {
    var nb = el('div', 'notice-banner', (data.code ? '[' + data.code + '] ' : '') + (data.reason || data.tripwireNotice.message));
    document.getElementById('notice-slot').appendChild(nb);
  }

  // 4 Clean Tabs
  var tabs = [
    { id: 'plan', label: 'Action Plan', count: plan.totalItems },
    { id: 'preflight', label: 'Preflight Gate ($0)', count: t0Groups.length },
    { id: 'panel', label: 'Blind Panel & Rubric', count: seats.length },
    { id: 'audit', label: 'Retarget & Audit Trail', count: (data.alternatives || []).length || null }
  ];
  var tabBar = document.getElementById('tab-bar');
  var tabPanels = document.getElementById('tab-panels');
  var panelMap = {};
  var btnMap = {};

  function activateTab(tabId) {
    Object.keys(panelMap).forEach(function (id) {
      panelMap[id].classList.toggle('active', id === tabId);
      btnMap[id].classList.toggle('active', id === tabId);
    });
  }

  tabs.forEach(function (t, idx) {
    var b = el('button', 'tab-btn' + (idx === 0 ? ' active' : ''));
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.appendChild(document.createTextNode(t.label));
    if (t.count !== null && t.count !== undefined) {
      b.appendChild(el('span', 'tab-count', String(t.count)));
    }
    b.addEventListener('click', function () { activateTab(t.id); });
    tabBar.appendChild(b);
    btnMap[t.id] = b;

    var p = el('div', 'tab-panel' + (idx === 0 ? ' active' : ''));
    p.id = 'panel-' + t.id;
    tabPanels.appendChild(p);
    panelMap[t.id] = p;
  });

  // --- TAB 1: Action Plan (Prioritized Revision Checklist) ---
  var pPlan = panelMap.plan;
  var checkedIds = {};
  var progText = el('span', 'brand-meta', '0 of ' + plan.totalItems + ' resolved');
  var progFill = el('div', 'progress-fill');

  function updateProgress() {
    var doneCount = Object.keys(checkedIds).filter(function (k) { return checkedIds[k]; }).length;
    progText.textContent = doneCount + ' of ' + plan.totalItems + ' resolved';
    var pct = plan.totalItems > 0 ? Math.round((doneCount / plan.totalItems) * 100) : 100;
    progFill.style.width = pct + '%';
  }

  if (plan.totalItems === 0) {
    pPlan.appendChild(el('div', 'empty-ok', 'Zero open action items — this manuscript cleared all active checks for ' + venueName + '.'));
  } else {
    var progWrap = el('div', 'card');
    var pwInner = el('div', 'progress-bar-wrap');
    pwInner.style.marginBottom = '0';
    pwInner.appendChild(el('strong', '', 'Revision Progress'));
    var track = el('div', 'progress-track');
    track.appendChild(progFill);
    pwInner.appendChild(track);
    pwInner.appendChild(progText);
    progWrap.appendChild(pwInner);
    pPlan.appendChild(progWrap);

    function renderBucket(heading, dotCls, items) {
      if (!items || items.length === 0) return;
      var h = el('div', 'group-heading');
      h.appendChild(el('span', 'dot ' + dotCls));
      h.appendChild(document.createTextNode(heading + ' (' + items.length + ')'));
      pPlan.appendChild(h);

      items.forEach(function (item) {
        var row = el('div', 'todo-item');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'todo-check';
        cb.setAttribute('aria-label', 'Mark resolved: ' + item.title);
        cb.addEventListener('change', function () {
          checkedIds[item.id] = cb.checked;
          row.classList.toggle('done', cb.checked);
          updateProgress();
        });
        row.appendChild(cb);

        var body = el('div', 'todo-body');
        var head = el('div', 'todo-head');
        head.appendChild(el('span', 'pill ' + (item.priority === 'P0' ? 'bad' : (item.priority === 'P1' ? 'warn' : '')), item.priority + ' · ' + item.category));
        (item.anchors || []).forEach(function (a) { head.appendChild(el('span', 'mono-pill', a)); });
        if (item.sources && item.sources.length) {
          head.appendChild(el('span', 'brand-meta', item.sources.join(', ')));
        }
        body.appendChild(head);
        body.appendChild(el('div', 'todo-title', item.title));
        if (item.detail && item.detail !== item.title) {
          body.appendChild(el('div', 'todo-detail', item.detail));
        }
        if (item.remediation) {
          var fixBox = el('div', 'todo-fix');
          fixBox.appendChild(el('span', 'todo-fix-label', 'How to fix:'));
          fixBox.appendChild(document.createTextNode(item.remediation));
          body.appendChild(fixBox);
        }
        row.appendChild(body);
        pPlan.appendChild(row);
      });
    }

    renderBucket('Must Fix Before Submission', 'bad', plan.mustFix);
    renderBucket('Major Scientific Upgrades', 'warn', plan.majorUpgrades);
    renderBucket('Polish & Advisory Refinements', 'muted', plan.minorPolish);
    updateProgress();
  }

  // --- TAB 2: Preflight Gate ($0) — Smart Grouped Collapsible Rows ---
  var pPre = panelMap.preflight;
  if (data.tier0 && data.tier0.summary) {
    var s = data.tier0.summary;
    var statsCard = el('div', 'card');
    var kv = el('div', 'kv-grid');
    [
      { k: 'Preflight Status', v: (data.tier0.verdict || '').replace(/_/g, ' ') },
      { k: 'Est. Body Length', v: String(s.estimatedBodyPages) + ' pages (' + String(s.bodyWords) + ' words)' },
      { k: 'Blockers / Warnings', v: String(s.blockers) + ' blockers · ' + String(s.warnings) + ' warnings' },
      { k: 'Statcheck Audit', v: String(s.statInconsistencies) + ' error(s) in ' + String(s.statChecksRun) + ' test(s)' }
    ].forEach(function (pair) {
      var cell = el('div', '');
      cell.appendChild(el('div', 'kv-label', pair.k));
      cell.appendChild(el('div', 'kv-val', pair.v));
      kv.appendChild(cell);
    });
    statsCard.appendChild(kv);
    pPre.appendChild(statsCard);
  }

  var t0Filter = 'ALL';
  var filterRow = el('div', 'filters');
  var t0Container = el('div', '');
  pPre.appendChild(filterRow);
  pPre.appendChild(t0Container);

  function renderTier0Groups() {
    while (t0Container.firstChild) t0Container.removeChild(t0Container.firstChild);
    var shown = t0Groups.filter(function (g) { return t0Filter === 'ALL' || g.severity === t0Filter; });
    if (shown.length === 0) {
      t0Container.appendChild(el('div', 'empty-ok', 'No Tier-0 preflight findings in this filter.'));
      return;
    }
    shown.forEach(function (g) {
      var box = el('div', 't0-group');
      var head = el('button', 't0-head');
      head.type = 'button';
      var left = el('div', 't0-left');
      left.appendChild(el('span', 'pill ' + (g.severity === 'BLOCKER' ? 'bad' : 'warn'), g.severity));
      left.appendChild(el('span', 't0-title', g.title));
      if (g.count > 1) {
        left.appendChild(el('span', 'mono-pill', 'x' + String(g.count)));
      }
      head.appendChild(left);
      var toggleLbl = el('span', 'brand-meta', 'Details');
      head.appendChild(toggleLbl);

      var body = el('div', 't0-body');
      var fix = el('div', 'todo-fix');
      fix.style.marginTop = '12px';
      fix.appendChild(el('span', 'todo-fix-label', 'Recommendation:'));
      fix.appendChild(document.createTextNode(g.remediation));
      body.appendChild(fix);

      var ul = el('ul', 't0-list');
      (g.items || []).slice(0, 25).forEach(function (it) {
        ul.appendChild(el('li', '', it.message));
      });
      if ((g.items || []).length > 25) {
        ul.appendChild(el('li', '', '... and ' + String(g.items.length - 25) + ' additional occurrence(s).'));
      }
      body.appendChild(ul);

      head.addEventListener('click', function () {
        var open = box.classList.toggle('open');
        toggleLbl.textContent = open ? 'Hide' : 'Details';
      });
      box.appendChild(head);
      box.appendChild(body);
      t0Container.appendChild(box);
    });
  }

  ['ALL', 'BLOCKER', 'WARNING'].forEach(function (lvl) {
    var b = el('button', 'filter-btn' + (lvl === 'ALL' ? ' active' : ''), lvl === 'ALL' ? 'All Groups (' + t0Groups.length + ')' : lvl);
    b.type = 'button';
    b.addEventListener('click', function () {
      t0Filter = lvl;
      Array.prototype.forEach.call(filterRow.children, function (c) { c.classList.remove('active'); });
      b.classList.add('active');
      renderTier0Groups();
    });
    filterRow.appendChild(b);
  });
  renderTier0Groups();

  // --- TAB 3: Blind Panel & 10-Dimension Rubric ---
  var pPanel = panelMap.panel;
  var floors = (data.decision && data.decision.dimensionFloors) ? data.decision.dimensionFloors : null;
  if (floors) {
    var dimCard = el('div', 'card');
    dimCard.appendChild(el('div', 'group-heading', '10-Dimension Charter Weakest-Link Floor (Required: D_min >= 1)'));
    var dGrid = el('div', 'dims-grid');
    Object.keys(floors).forEach(function (dim) {
      var val = floors[dim];
      var item = el('div', 'dim-item');
      var dh = el('div', 'dim-head');
      dh.appendChild(el('span', '', dim.replace(/_/g, ' ')));
      dh.appendChild(el('span', 'mono-pill', String(val) + ' / 3'));
      item.appendChild(dh);
      var track = el('div', 'dim-track');
      var bar = el('div', 'dim-bar' + (val === 0 ? ' zero' : (val === 1 ? ' mid' : '')));
      bar.style.width = String(Math.round((Math.max(0, val) / 3) * 100)) + '%';
      track.appendChild(bar);
      item.appendChild(track);
      dGrid.appendChild(item);
    });
    dimCard.appendChild(dGrid);
    pPanel.appendChild(dimCard);
  }

  if (seats.length === 0) {
    pPanel.appendChild(el('div', 'card', 'No blind panel seats were executed in this run (Tier-0 preflight only or early exit).'));
  } else {
    seats.forEach(function (s) {
      var sc = el('div', 'seat-card');
      var st = el('div', 'seat-top');
      var left = el('div', '');
      left.appendChild(el('div', 'seat-role', s.role || s.seatId));
      left.appendChild(el('div', 'brand-meta', 'Seat ID: ' + s.seatId + ' · Model: ' + (s.model || 'unknown')));
      st.appendChild(left);

      var badges = el('div', 'hero-eyebrow');
      badges.style.marginBottom = '0';
      var eff = s.audit ? s.audit.effectiveScore : '?';
      var raw = s.audit ? s.audit.rawScore : eff;
      var sTone = eff >= 1 ? 'ok' : (eff >= -1 ? 'warn' : 'bad');
      badges.appendChild(el('span', 'pill ' + sTone, 'Score: ' + (eff > 0 ? '+' : '') + String(eff)));
      var wasClamped = s.audit && (s.audit.clamped || (s.audit.rawScore !== undefined && s.audit.effectiveScore !== s.audit.rawScore));
      if (wasClamped) {
        badges.appendChild(el('span', 'pill warn', 'Capped from ' + String(raw)));
      }
      st.appendChild(badges);
      sc.appendChild(st);

      if (s.ballot && s.ballot.summary) {
        sc.appendChild(el('p', 'seat-summary', s.ballot.summary));
      }
      if (s.ballot && Array.isArray(s.ballot.strengths) && s.ballot.strengths.length > 0) {
        sc.appendChild(el('div', 'group-heading', 'Strengths'));
        var sul = el('ul', 'seat-sublist');
        s.ballot.strengths.forEach(function (stxt) { sul.appendChild(el('li', '', stxt)); });
        sc.appendChild(sul);
      }
      var sFindings = (s.ballot && Array.isArray(s.ballot.findings)) ? s.ballot.findings : [];
      if (sFindings.length > 0) {
        sc.appendChild(el('div', 'group-heading', 'Key Concerns (' + sFindings.length + ')'));
        sFindings.forEach(function (f) {
          var box = el('div', 'todo-fix');
          box.style.marginTop = '8px';
          var head = el('div', 'todo-head');
          head.appendChild(el('span', 'pill ' + (f.severity === 'P0' ? 'bad' : (f.severity === 'P1' ? 'warn' : '')), f.severity || 'P2'));
          head.appendChild(el('span', 'mono-pill', f.evidence_anchor || '[UNANCHORED]'));
          box.appendChild(head);
          box.appendChild(el('div', '', f.summary || ''));
          if (f.remediation) {
            box.appendChild(el('div', 'brand-meta', 'Fix: ' + f.remediation));
          }
          sc.appendChild(box);
        });
      }
      pPanel.appendChild(sc);
    });
  }

  // --- TAB 4: Retarget & Audit Trail ---
  var pAudit = panelMap.audit;
  if (Array.isArray(data.alternatives) && data.alternatives.length > 0) {
    var altWrap = el('div', 'card');
    altWrap.appendChild(el('div', 'group-heading', 'Alternative Matched Venues'));
    var ag = el('div', 'alt-grid');
    data.alternatives.forEach(function (alt) {
      var ac = el('div', 'alt-card');
      var top = el('div', 'seat-top');
      top.style.marginBottom = '6px';
      top.appendChild(el('strong', '', alt.name + ' (' + alt.kind + ')'));
      top.appendChild(el('span', 'pill ' + (alt.score >= 78 ? 'ok' : 'accent'), String(alt.score) + '% ' + (alt.fitLabel || '')));
      ac.appendChild(top);
      ac.appendChild(el('div', 'brand-meta', alt.full_name || ''));
      if (alt.reasons && alt.reasons[0]) {
        ac.appendChild(el('div', 'todo-detail', alt.reasons[0]));
      }
      ag.appendChild(ac);
    });
    altWrap.appendChild(ag);
    pAudit.appendChild(altWrap);
  }

  var provCard = el('div', 'card');
  provCard.appendChild(el('div', 'group-heading', 'Cryptographic & Budget Audit Trail'));
  var provGrid = el('div', 'kv-grid');
  [
    { k: 'Run ID', v: data.runId || 'local' },
    { k: 'Dossier SHA-256', v: (data.dossier && data.dossier.dossierSha256) ? data.dossier.dossierSha256.slice(0, 24) + '...' : 'n/a' },
    { k: 'Blind Seal SHA-256', v: (data.seal && data.seal.sealSha256) ? data.seal.sealSha256.slice(0, 24) + '...' : 'n/a' },
    { k: 'Calibration Health', v: (data.rubberStampHealth && data.rubberStampHealth.status) || 'UNDETERMINED' },
    { k: 'LLM Calls Made', v: String((data.budget && data.budget.callsMade) || 0) },
    { k: 'Cache Hit Rate', v: String((data.budget && data.budget.cacheHitRatePct) || 0) + '%' }
  ].forEach(function (item) {
    var cell = el('div', '');
    cell.appendChild(el('div', 'kv-label', item.k));
    cell.appendChild(el('div', 'kv-val', item.v));
    provGrid.appendChild(cell);
  });
  provCard.appendChild(provGrid);
  pAudit.appendChild(provCard);

  var foot = document.getElementById('footer-meta');
  foot.appendChild(el('span', '', 'Generated locally by VenueGate · Zero telemetry · 170 verified venues'));
  foot.appendChild(el('span', 'mono-pill', 'Run ' + (data.runId || 'local')));
})();
</script>
</body>
</html>
`;
}
