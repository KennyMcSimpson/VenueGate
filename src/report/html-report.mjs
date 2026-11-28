// Zero-dependency interactive single-file HTML review report & zero-leak SVG readiness badge generator.
// Editorial warm-paper / charcoal-ink aesthetic (light & dark mode toggle).
// Security invariant: ZERO innerHTML / outerHTML / insertAdjacentHTML / document.write anywhere.
// All dynamic DOM nodes are built via createElement + textContent from an escaped JSON script payload.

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
  const accent = isPass ? '#2f6f4e' : (isWarn ? '#a66321' : '#a8382b');
  const statusText = `${verdictRaw.replace(/_/g, ' ')} (${report?.venue?.edition_verified ?? '2026'})`;

  const leftW = Math.max(108, venueLabel.length * 7.2 + 24);
  const rightW = Math.max(138, statusText.length * 6.8 + 24);
  const totalW = Math.round(leftW + rightW);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="28" viewBox="0 0 ${totalW} 28" role="img" aria-label="VenueGate ${escapeXml(venueLabel)}: ${escapeXml(statusText)}">`,
    `  <rect width="${Math.round(leftW)}" height="28" rx="4" fill="#1c1b19"/>`,
    `  <rect x="${Math.round(leftW - 4)}" width="${Math.round(rightW + 4)}" height="28" rx="4" fill="${accent}"/>`,
    `  <rect x="${Math.round(leftW - 4)}" width="4" height="28" fill="${accent}"/>`,
    `  <text x="${Math.round(leftW / 2)}" y="18" fill="#f6f4ee" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="11.5" font-weight="600" text-anchor="middle">${escapeXml(venueLabel)}</text>`,
    `  <text x="${Math.round(leftW + rightW / 2)}" y="18" fill="#ffffff" font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif" font-size="11.5" font-weight="600" text-anchor="middle">${escapeXml(statusText)}</text>`,
    '</svg>'
  ].join('\n');
}

export function renderHtmlReport(report) {
  // Never embed raw manuscript text in HTML report — only structured findings, metrics, and sanitized metadata
  const safePayload = {
    runId: report.runId ?? 'tier0-only',
    status: report.status ?? 'COMPLETED',
    code: report.code ?? null,
    reason: report.reason ?? null,
    tier: report.tier ?? 'tier0',
    venue: report.venue ?? {},
    tier0: report.tier0 ?? null,
    dossier: report.dossier ?? null,
    decision: report.decision ?? null,
    arbitration: report.arbitration ?? null,
    tripwireNotice: report.tripwireNotice ?? null,
    budget: report.budget ?? { actualCostUsd: 0, callsMade: 0 },
    rubberStampHealth: report.rubberStampHealth ?? null,
    seal: report.seal ?? null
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
    --bg: #f6f4ee;
    --surface: #ffffff;
    --surface-alt: #efece3;
    --ink: #1a1917;
    --muted: #5c5851;
    --border: #ddd8cc;
    --accent: #b55939;
    --ok: #2f6f4e;
    --warn: #a66321;
    --bad: #a8382b;
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    --sans: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --serif: Georgia, "Times New Roman", serif;
  }
  [data-theme="dark"] {
    --bg: #171614;
    --surface: #21201d;
    --surface-alt: #2a2824;
    --ink: #f1ede4;
    --muted: #a9a296;
    --border: #36332d;
    --accent: #d47a57;
    --ok: #58a67d;
    --warn: #d8964c;
    --bad: #df6457;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: var(--sans);
    line-height: 1.55;
    padding: 28px 20px 64px;
  }
  .wrap { max-width: 1040px; margin: 0 auto; }
  header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
    border-bottom: 1px solid var(--border);
    padding-bottom: 18px;
    margin-bottom: 24px;
  }
  .brand { font-family: var(--serif); font-size: 26px; font-weight: 700; letter-spacing: -0.02em; margin: 0; }
  .subtitle { color: var(--muted); font-size: 14px; margin-top: 4px; }
  .btn {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--ink);
    padding: 8px 14px;
    border-radius: 6px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); color: var(--accent); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; margin-bottom: 24px; }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 16px 18px;
  }
  .kpi-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .kpi-val { font-size: 24px; font-weight: 700; margin-top: 6px; font-family: var(--mono); }
  .verdict-ok { color: var(--ok); }
  .verdict-warn { color: var(--warn); }
  .verdict-bad { color: var(--bad); }
  section { margin-bottom: 26px; }
  h2 { font-family: var(--serif); font-size: 19px; margin: 0 0 12px; }
  .finding {
    border-left: 3px solid var(--border);
    background: var(--surface);
    border-top: 1px solid var(--border);
    border-right: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    border-radius: 6px;
    padding: 12px 14px;
    margin-bottom: 10px;
  }
  .finding.sev-BLOCKER, .finding.sev-P0 { border-left-color: var(--bad); }
  .finding.sev-WARNING, .finding.sev-P1 { border-left-color: var(--warn); }
  .finding.sev-P2, .finding.sev-INFO { border-left-color: var(--accent); }
  .tag {
    display: inline-block;
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 700;
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--surface-alt);
    margin-right: 8px;
  }
  .dim-row { display: grid; grid-template-columns: 210px 1fr 48px; align-items: center; gap: 10px; margin-bottom: 8px; font-size: 13px; }
  .bar-bg { background: var(--surface-alt); height: 10px; border-radius: 5px; overflow: hidden; }
  .bar-fill { height: 100%; background: var(--accent); }
  .bar-fill.zero { background: var(--bad); }
  .seat-card { background: var(--surface); border: 1px solid var(--border); border-radius: 8px; padding: 16px; margin-bottom: 12px; }
  .seat-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
  .mono { font-family: var(--mono); font-size: 12.5px; color: var(--muted); }
  .filters { display: flex; gap: 8px; margin-bottom: 12px; flex-wrap: wrap; }
  .filters .btn.active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
  footer { margin-top: 36px; padding-top: 16px; border-top: 1px solid var(--border); font-size: 12.5px; color: var(--muted); }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1 class="brand" id="hdr-title">VenueGate Audit Report</h1>
      <div class="subtitle" id="hdr-sub">Loading structured report...</div>
    </div>
    <div>
      <button type="button" class="btn" id="theme-toggle">Switch Theme</button>
    </div>
  </header>

  <div class="grid" id="kpi-grid"></div>

  <section id="sec-tier0">
    <h2>Tier-0 Deterministic Desk-Reject Preflight ($0.00)</h2>
    <div class="filters" id="tier0-filters"></div>
    <div id="tier0-list"></div>
  </section>

  <section id="sec-dims">
    <h2>10-Dimension Charter Weakest-Link Floor (D_min &ge; 1)</h2>
    <div class="card" id="dims-box"></div>
  </section>

  <section id="sec-seats">
    <h2>Blind Multi-Seat Panel &amp; Severity Score Cap Audit</h2>
    <div id="seats-list"></div>
  </section>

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
    var next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
  });

  var venueName = (data.venue && data.venue.name) ? data.venue.name : 'Unknown Venue';
  var edition = (data.venue && data.venue.edition_verified) ? data.venue.edition_verified : '2026';
  document.getElementById('hdr-title').textContent = 'VenueGate Report — ' + venueName;
  document.getElementById('hdr-sub').textContent =
    (data.venue && data.venue.full_name ? data.venue.full_name + ' · ' : '') +
    'Edition ' + edition + ' · Tier: ' + (data.tier || 'tier0') + ' · Run: ' + (data.runId || 'local');

  var specialStatuses = {
    HALTED_BUDGET_CAP: 'verdict-bad',
    BLOCKED_NO_REVIEWER_SHOPPING: 'verdict-bad',
    EARLY_EXIT_TIER0_HOLD: 'verdict-bad',
    DRY_RUN_ESTIMATE: 'verdict-warn',
    PARTIAL_CACHE_MISS_HALTED: 'verdict-warn'
  };
  var isSpecial = Boolean(data.status && specialStatuses[data.status]);
  var verdict = isSpecial
    ? data.status
    : ((data.decision && data.decision.verdict) || (data.tier0 && data.tier0.verdict) || 'UNKNOWN');
  var vClass = isSpecial
    ? specialStatuses[data.status]
    : ((verdict === 'ACCEPT' || verdict === 'PASS_CLEAN' || verdict === 'MINOR_REVISION')
      ? 'verdict-ok'
      : ((verdict === 'MAJOR_REVISION' || verdict === 'PASS_WITH_WARNINGS' || verdict === 'CONDITIONAL_INCOMPLETE_PACKAGE') ? 'verdict-warn' : 'verdict-bad'));

  var kpis = [
    { label: isSpecial ? 'Run Status' : 'Final Verdict', val: verdict, cls: vClass },
    { label: 'Mean Effective Score', val: data.decision && data.decision.meanEffectiveScore !== undefined ? String(data.decision.meanEffectiveScore) + ' / 3' : 'N/A', cls: '' },
    { label: 'Charter Bucket Floor (D_min)', val: data.decision && data.decision.globalDMin !== undefined ? String(data.decision.globalDMin) + ' / 3' : 'N/A', cls: (data.decision && data.decision.globalDMin < 1) ? 'verdict-bad' : (data.decision && data.decision.globalDMin !== undefined ? 'verdict-ok' : '') },
    { label: 'Actual API Cost (USD)', val: '$' + Number((data.budget && data.budget.actualCostUsd) || 0).toFixed(4), cls: '' }
  ];
  var grid = document.getElementById('kpi-grid');
  kpis.forEach(function (k) {
    var c = el('div', 'card');
    c.appendChild(el('div', 'kpi-label', k.label));
    c.appendChild(el('div', 'kpi-val ' + k.cls, k.val));
    grid.appendChild(c);
  });

  if (data.reason || (data.tripwireNotice && data.tripwireNotice.message)) {
    var noticeBox = el('div', 'finding sev-BLOCKER');
    noticeBox.style.marginBottom = '20px';
    noticeBox.appendChild(el('span', 'tag', data.code || data.status || 'NOTICE'));
    noticeBox.appendChild(el('span', '', data.reason || data.tripwireNotice.message));
    grid.parentNode.insertBefore(noticeBox, grid.nextSibling);
  }

  var tier0Findings = (data.tier0 && data.tier0.findings) ? data.tier0.findings : [];
  var activeFilter = 'ALL';
  var filtersBox = document.getElementById('tier0-filters');
  var listBox = document.getElementById('tier0-list');

  function renderTier0() {
    while (listBox.firstChild) listBox.removeChild(listBox.firstChild);
    var shown = tier0Findings.filter(function (f) { return activeFilter === 'ALL' || f.severity === activeFilter; });
    if (shown.length === 0) {
      listBox.appendChild(el('div', 'card', 'No Tier-0 findings in this filter bucket.'));
      return;
    }
    shown.forEach(function (f) {
      var box = el('div', 'finding sev-' + (f.severity || 'INFO'));
      var head = el('div', '');
      head.appendChild(el('span', 'tag', f.severity || 'INFO'));
      head.appendChild(el('span', 'tag', f.code || 'CHECK'));
      head.appendChild(el('span', 'mono', f.check || ''));
      box.appendChild(head);
      box.appendChild(el('div', '', f.message || ''));
      listBox.appendChild(box);
    });
  }

  ['ALL', 'BLOCKER', 'WARNING'].forEach(function (lvl) {
    var b = el('button', 'btn' + (lvl === 'ALL' ? ' active' : ''), lvl);
    b.type = 'button';
    b.addEventListener('click', function () {
      activeFilter = lvl;
      Array.prototype.forEach.call(filtersBox.children, function (c) { c.classList.remove('active'); });
      b.classList.add('active');
      renderTier0();
    });
    filtersBox.appendChild(b);
  });
  renderTier0();

  var dimsBox = document.getElementById('dims-box');
  var floors = (data.decision && data.decision.dimensionFloors) ? data.decision.dimensionFloors : null;
  if (!floors) {
    dimsBox.appendChild(el('div', 'mono', 'Multi-seat charter dimensions not run (Tier-0 only or early exit).'));
  } else {
    Object.keys(floors).forEach(function (dim) {
      var val = floors[dim];
      var row = el('div', 'dim-row');
      row.appendChild(el('div', 'mono', dim));
      var bg = el('div', 'bar-bg');
      var fill = el('div', 'bar-fill' + (val === 0 ? ' zero' : ''));
      fill.style.width = String(Math.round((Math.max(0, val) / 3) * 100)) + '%';
      bg.appendChild(fill);
      row.appendChild(bg);
      row.appendChild(el('div', 'mono', String(val) + '/3'));
      dimsBox.appendChild(row);
    });
  }

  var seatsBox = document.getElementById('seats-list');
  var seats = (data.decision && data.decision.seats) ? data.decision.seats : [];
  if (seats.length === 0) {
    seatsBox.appendChild(el('div', 'card', 'No blind panel seats executed (Tier-0 early exit or dry run).'));
  } else {
    seats.forEach(function (s) {
      var card = el('div', 'seat-card');
      var head = el('div', 'seat-head');
      head.appendChild(el('strong', '', s.role + ' (' + s.seatId + ')'));
      var eff = s.audit ? s.audit.effectiveScore : '?';
      head.appendChild(el('span', 'tag', 'Effective Score: ' + eff + ' · Model: ' + (s.model || 'unknown')));
      card.appendChild(head);
      if (s.ballot && s.ballot.summary) {
        card.appendChild(el('div', '', s.ballot.summary));
      }
      var findings = (s.ballot && s.ballot.findings) ? s.ballot.findings : [];
      findings.forEach(function (f) {
        var fb = el('div', 'finding sev-' + (f.severity || 'P2'));
        fb.style.marginTop = '8px';
        fb.appendChild(el('span', 'tag', f.severity || 'P2'));
        fb.appendChild(el('span', 'tag', f.evidence_anchor || '[UNANCHORED]'));
        fb.appendChild(el('span', '', f.summary || ''));
        if (f.remediation) {
          fb.appendChild(el('div', 'mono', 'Remediation: ' + f.remediation));
        }
        card.appendChild(fb);
      });
      seatsBox.appendChild(card);
    });
  }

  var foot = document.getElementById('footer-meta');
  var hashStr = (data.dossier && data.dossier.dossierSha256) ? data.dossier.dossierSha256.slice(0, 16) : 'n/a';
  var sealStr = (data.seal && data.seal.sealSha256) ? data.seal.sealSha256.slice(0, 16) : 'n/a';
  var rsStatus = (data.rubberStampHealth && data.rubberStampHealth.status) ? data.rubberStampHealth.status : 'UNDETERMINED';
  foot.textContent = 'Dossier SHA-256: ' + hashStr + ' · Blind Seal: ' + sealStr + ' · Panel Calibration Health: ' + rsStatus + ' · Generated locally by VenueGate (zero telemetry).';
})();
</script>
</body>
</html>
`;
}
