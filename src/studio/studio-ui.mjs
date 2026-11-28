// Zero-dependency VenueGate Review Studio frontend assets (HTML, CSS, JS).
// Served via separate /app.css and /app.js routes so CSP forbids 'unsafe-inline' completely.
// Security invariant: ZERO innerHTML / outerHTML / insertAdjacentHTML / document.write anywhere.

export function renderStudioHtml() {
  return `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>VenueGate Studio — Match Venues, Review &amp; Revise</title>
<link rel="icon" type="image/svg+xml" href="/logo.svg" />
<link rel="stylesheet" href="/app.css" />
</head>
<body>
<div class="shell">
  <header class="topbar">
    <div class="brand-group">
      <img src="/logo.svg" alt="VenueGate" class="brand-logo" width="28" height="28" />
      <span class="brand-title">VenueGate Studio</span>
      <span class="pill subtle" id="venue-count-pill">170 Verified Venues</span>
    </div>
    <button type="button" class="btn ghost" id="theme-toggle">Dark Mode</button>
  </header>

  <nav class="stepper" aria-label="Review workflow steps">
    <button type="button" class="step-pill active" id="nav-step-1" data-step="1">
      <span class="step-num">1</span>
      <span>Add Paper</span>
    </button>
    <span class="step-sep" aria-hidden="true"></span>
    <button type="button" class="step-pill" id="nav-step-2" data-step="2">
      <span class="step-num">2</span>
      <span>Pick or Match Venue</span>
    </button>
    <span class="step-sep" aria-hidden="true"></span>
    <button type="button" class="step-pill" id="nav-step-3" data-step="3" disabled>
      <span class="step-num">3</span>
      <span>Review &amp; Fix Plan</span>
    </button>
  </nav>

  <div id="global-toast" class="toast hidden" role="status" aria-live="polite"></div>

  <!-- STEP 1: DROP OR PASTE MANUSCRIPT -->
  <main id="view-step-1" class="stage narrow">
    <div class="hero-intro">
      <h1>Drop your manuscript. Know where it fits and what to fix.</h1>
      <p>Runs locally with zero telemetry. Auto-match across 170 CS conferences and journals at $0, then inspect a clear, prioritized revision roadmap.</p>
    </div>

    <div class="card drop-card">
      <div id="dropzone" class="dropzone" tabindex="0" role="button" aria-label="Drop or select manuscript files or archives">
        <div class="drop-title">Drop your paper, PDF, Word doc, or project archive (.zip / .tar.gz)</div>
        <div class="drop-sub">Click to browse or drop multiple files together — unpacked 100% locally in memory</div>
        <div class="format-pills" aria-label="Supported formats">
          <span class="pill">.zip / .tar.gz</span>
          <span class="pill">.pdf</span>
          <span class="pill">.docx</span>
          <span class="pill">.tex</span>
          <span class="pill">.md / .txt</span>
          <span class="pill">.ipynb</span>
          <span class="pill">+.bib / .py / .log</span>
        </div>
        <input type="file" id="file-input" class="sr-only" multiple accept=".tex,.latex,.zip,.tar.gz,.tgz,.tar,.pdf,.docx,.md,.markdown,.txt,.rst,.html,.htm,.rtf,.ipynb,.bib,.log,.py,.r" />
      </div>

      <div id="ingest-banner" class="ingest-banner hidden"></div>

      <div class="attach-row">
        <div class="attach-left">
          <button type="button" class="btn small" id="bib-btn">Attach .bib (optional)</button>
          <input type="file" id="bib-input" class="sr-only" accept=".bib,.txt" />
          <span id="bib-status" class="muted-sm">No bibliography attached</span>
          <button type="button" class="link-btn hidden" id="bib-clear">Remove</button>
        </div>
        <span id="paper-live-stats" class="mono-sm">0 words · ~0 pages</span>
      </div>

      <label class="field-label" for="manuscript-input">Manuscript Text (Auto-Extracted or Paste Directly)</label>
      <textarea id="manuscript-input" class="paper-textarea" rows="10" placeholder="Drop a .zip / .tar.gz / .pdf / .docx / .tex / .md / .ipynb above, or paste your manuscript text here..."></textarea>

      <div class="samples-row">
        <span class="muted-sm">Try a realistic sample:</span>
        <div id="sample-pills" class="pill-row"></div>
      </div>

      <div class="cta-row">
        <button type="button" class="btn primary large" id="btn-auto-match">Auto-Match Best Venues ($0)</button>
        <button type="button" class="btn large" id="btn-direct-pick">I Know My Target Venue</button>
      </div>
    </div>
  </main>

  <!-- STEP 2: PICK OR AUTO-MATCH VENUE -->
  <section id="view-step-2" class="stage hidden">
    <div class="step2-head">
      <div class="segmented" role="tablist">
        <button type="button" class="seg-btn active" id="mode-match-btn">Recommended for This Paper</button>
        <button type="button" class="seg-btn" id="mode-browse-btn">Browse All 170 Venues</button>
      </div>
      <button type="button" class="btn ghost small" id="btn-back-step1">Edit Paper</button>
    </div>

    <div class="card config-bar">
      <div class="config-field">
        <label for="cfg-tier">Review Depth</label>
        <select id="cfg-tier" class="select-input">
          <option value="standard" selected>Standard · 3 Blind Seats</option>
          <option value="fast">Fast · 1 Triage Seat</option>
          <option value="deep">Deep · 5 Blind Seats</option>
          <option value="tier0">Preflight Gate Only ($0)</option>
        </select>
      </div>
      <div class="config-field">
        <label for="cfg-model">Review Engine</label>
        <select id="cfg-model" class="select-input"></select>
      </div>
      <div class="config-field hidden" id="cfg-custom-model-wrap">
        <label for="cfg-custom-model">Model Spec</label>
        <input type="text" id="cfg-custom-model" class="text-input" value="ollama/qwen3:14b" placeholder="ollama/qwen3:14b" />
      </div>
      <div class="config-field hidden" id="cfg-budget-wrap">
        <label for="cfg-max-budget">Max Budget (USD)</label>
        <input type="number" id="cfg-max-budget" class="text-input" value="0.50" min="0" max="25" step="0.05" />
      </div>
      <label class="check-inline">
        <input type="checkbox" id="cfg-force-panel" checked />
        <span>Run panel even if Tier-0 flags blockers</span>
      </label>
    </div>

    <!-- Mode A: Auto-Match Results -->
    <div id="pane-match">
      <div id="paper-profile-card" class="card profile-banner"></div>
      <div class="toolbar-row">
        <div class="pill-row" id="match-kind-filters">
          <button type="button" class="chip active" data-kind="all">All Venues</button>
          <button type="button" class="chip" data-kind="conference">Conferences</button>
          <button type="button" class="chip" data-kind="journal">Journals</button>
        </div>
        <span id="match-meta-label" class="muted-sm"></span>
      </div>
      <div id="match-grid" class="venue-grid"></div>
    </div>

    <!-- Mode B: Browse All 170 Venues -->
    <div id="pane-browse" class="hidden">
      <div class="browse-bar">
        <input type="search" id="venue-search" class="search-input" placeholder="Search 170 venues by name, alias, or domain (e.g. ICLR, TPAMI, OSDI, security, medical)..." />
        <div class="pill-row" id="browse-filters">
          <button type="button" class="chip active" data-filter="all">All (170)</button>
          <button type="button" class="chip" data-filter="conference">Conferences</button>
          <button type="button" class="chip" data-filter="journal">Journals</button>
          <button type="button" class="chip" data-filter="ccf-a">CCF-A</button>
        </div>
      </div>
      <div id="browse-count" class="muted-sm browse-count"></div>
      <div id="browse-grid" class="venue-grid"></div>
    </div>
  </section>

  <!-- STEP 3: EDITORIAL REVIEW & REVISION ROADMAP -->
  <section id="view-step-3" class="stage hidden">
    <div class="step3-actions">
      <div class="pill-row">
        <button type="button" class="btn ghost small" id="btn-change-venue">Switch Venue</button>
        <button type="button" class="btn ghost small" id="btn-edit-paper-3">Edit Paper</button>
      </div>
      <div class="pill-row">
        <button type="button" class="btn small" id="btn-download-html">Download Report (.html)</button>
        <button type="button" class="btn small" id="btn-download-svg">Download Badge (.svg)</button>
      </div>
    </div>

    <div id="result-hero" class="hero-card"></div>
    <div id="result-notice"></div>

    <nav class="tabs" id="result-tabs" role="tablist"></nav>
    <div id="result-panels"></div>
  </section>

  <footer class="footer">
    <span>VenueGate Local Studio · Zero dependencies · Zero telemetry · 127.0.0.1 only</span>
    <span class="mono-sm">v0.2.1</span>
  </footer>
</div>

<script src="/app.js" defer></script>
</body>
</html>
`;
}

export function renderStudioCss() {
  return `:root {
  --bg: #f8f6f1;
  --surface: #ffffff;
  --surface-alt: #f1eee6;
  --ink: #181715;
  --muted: #635e55;
  --border: #e3ded3;
  --accent: #b85a3a;
  --accent-hover: #9f4b2e;
  --accent-soft: #f7ebe6;
  --ok: #266948;
  --ok-bg: #ebf5ef;
  --warn: #9e5d19;
  --warn-bg: #fdf4e7;
  --bad: #a63226;
  --bad-bg: #fceeed;
  --shadow: 0 1px 2px rgba(24, 23, 21, 0.04), 0 8px 24px rgba(24, 23, 21, 0.045);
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
  --accent-hover: #e79676;
  --accent-soft: #2e201a;
  --ok: #59b385;
  --ok-bg: #172b21;
  --warn: #e09c4d;
  --warn-bg: #2e2214;
  --bad: #e66b5e;
  --bad-bg: #321917;
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.28), 0 10px 28px rgba(0, 0, 0, 0.3);
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--sans);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
.hidden { display: none !important; }
.sr-only {
  position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
}
.shell {
  max-width: 1060px;
  margin: 0 auto;
  padding: 22px 22px 64px;
}
.topbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 22px;
}
.brand-group { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.brand-logo { border-radius: 6px; display: block; }
.brand-title { font-family: var(--serif); font-size: 19px; font-weight: 700; letter-spacing: -0.01em; }
.stepper {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 28px;
  flex-wrap: wrap;
}
.step-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}
.step-pill:disabled { opacity: 0.45; cursor: not-allowed; }
.step-pill.active {
  border-color: var(--accent);
  color: var(--ink);
  background: var(--accent-soft);
}
.step-pill.done { color: var(--ok); border-color: var(--border); }
.step-num {
  width: 20px; height: 20px; border-radius: 99px;
  display: inline-flex; align-items: center; justify-content: center;
  font-family: var(--mono); font-size: 11.5px; font-weight: 700;
  background: var(--surface-alt); color: var(--muted);
}
.step-pill.active .step-num { background: var(--accent); color: #fff; }
.step-sep { width: 24px; height: 1px; background: var(--border); }
.stage { animation: fadeIn 0.18s ease; }
.stage.narrow { max-width: 820px; margin: 0 auto; }
@keyframes fadeIn { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
.hero-intro { text-align: center; margin-bottom: 24px; }
.hero-intro h1 {
  font-family: var(--serif);
  font-size: 30px;
  line-height: 1.25;
  letter-spacing: -0.02em;
  margin: 0 0 10px;
}
.hero-intro p { color: var(--muted); font-size: 15px; max-width: 60ch; margin: 0 auto; }
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 22px 24px;
  box-shadow: var(--shadow);
  margin-bottom: 18px;
}
.dropzone {
  border: 1.5px dashed var(--border);
  background: var(--surface-alt);
  border-radius: 12px;
  padding: 28px 20px;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.dropzone:hover, .dropzone.drag-over {
  border-color: var(--accent);
  background: var(--accent-soft);
}
.drop-title { font-weight: 700; font-size: 15.5px; margin-bottom: 4px; }
.drop-sub { font-size: 13px; color: var(--muted); }
.format-pills {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 12px;
}
.format-pills .pill {
  background: var(--surface);
  border: 1px solid var(--border);
  font-family: var(--mono);
  font-size: 11px;
  padding: 2px 8px;
}
.ingest-banner {
  margin-top: 12px;
  padding: 10px 14px;
  border-radius: 9px;
  background: var(--ok-bg);
  color: var(--ok);
  font-size: 13px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.ingest-banner.warn { background: var(--warn-bg); color: var(--warn); }
.attach-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 14px 0 16px;
}
.attach-left { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.field-label { display: block; font-size: 12.5px; font-weight: 700; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px; }
.paper-textarea {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--mono);
  font-size: 12.5px;
  line-height: 1.55;
  padding: 14px;
  resize: vertical;
}
.paper-textarea:focus { outline: none; border-color: var(--accent); }
.samples-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 14px;
}
.pill-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cta-row {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
}
.btn {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  padding: 8px 15px;
  border-radius: 9px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s, color 0.15s;
}
.btn:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn.primary { background: var(--accent); border-color: var(--accent); color: #ffffff; }
.btn.primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); color: #ffffff; }
.btn.ghost { background: transparent; }
.btn.small { padding: 6px 12px; font-size: 12.5px; }
.btn.large { padding: 11px 20px; font-size: 14.5px; }
.link-btn { border: none; background: transparent; color: var(--accent); font-size: 12.5px; font-weight: 600; cursor: pointer; padding: 0; }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  font-weight: 600;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--surface-alt);
  color: var(--muted);
}
.pill.subtle { font-size: 12px; }
.pill.ok { background: var(--ok-bg); color: var(--ok); }
.pill.warn { background: var(--warn-bg); color: var(--warn); }
.pill.bad { background: var(--bad-bg); color: var(--bad); }
.pill.accent { background: var(--accent-soft); color: var(--accent); }
.chip {
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}
.chip:hover { border-color: var(--accent); color: var(--ink); }
.chip.active { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.muted-sm { font-size: 13px; color: var(--muted); }
.mono-sm { font-family: var(--mono); font-size: 12px; color: var(--muted); }
.toast {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 3px solid var(--accent);
  border-radius: 10px;
  padding: 11px 16px;
  margin-bottom: 18px;
  font-size: 13.5px;
}
.toast.error { border-left-color: var(--bad); background: var(--bad-bg); color: var(--bad); }
.step2-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}
.segmented {
  display: inline-flex;
  background: var(--surface-alt);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 3px;
  gap: 3px;
}
.seg-btn {
  border: none;
  background: transparent;
  color: var(--muted);
  padding: 7px 14px;
  border-radius: 8px;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}
.seg-btn.active { background: var(--surface); color: var(--ink); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); }
.config-bar {
  display: flex;
  align-items: flex-end;
  gap: 16px;
  flex-wrap: wrap;
  padding: 15px 18px;
}
.config-field { display: flex; flex-direction: column; gap: 4px; min-width: 190px; }
.config-field label { font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
.select-input, .text-input, .search-input {
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--sans);
  font-size: 13.5px;
  padding: 7px 11px;
}
.search-input { width: 100%; padding: 10px 14px; font-size: 14px; background: var(--surface); }
.select-input:focus, .text-input:focus, .search-input:focus { outline: none; border-color: var(--accent); }
.check-inline {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 13px; color: var(--muted); cursor: pointer; padding-bottom: 7px;
}
.check-inline input { accent-color: var(--accent); }
.profile-banner {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
  background: var(--surface);
  padding: 18px 22px;
}
.profile-title { font-family: var(--serif); font-size: 19px; font-weight: 700; margin: 4px 0 6px; }
.toolbar-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.browse-bar { display: flex; flex-direction: column; gap: 12px; margin-bottom: 14px; }
.browse-count { margin-bottom: 12px; }
.venue-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.venue-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 13px;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  box-shadow: var(--shadow);
  transition: border-color 0.15s;
}
.venue-card:hover { border-color: var(--accent); }
.venue-card-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.venue-name { font-size: 17px; font-weight: 700; }
.venue-full { font-size: 13px; color: var(--muted); margin-top: 2px; }
.score-pill {
  font-family: var(--mono);
  font-size: 12.5px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  white-space: nowrap;
}
.venue-bullets { margin: 4px 0 0; padding-left: 17px; font-size: 13px; color: var(--ink); }
.venue-bullets li { margin-bottom: 3px; }
.venue-gap-line {
  font-size: 12.5px;
  color: var(--warn);
  background: var(--warn-bg);
  border-radius: 7px;
  padding: 6px 10px;
}
.venue-gap-line.clean { color: var(--ok); background: var(--ok-bg); }
.venue-card-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
.step3-actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.hero-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 24px 26px;
  box-shadow: var(--shadow);
  margin-bottom: 18px;
}
.hero-title { font-family: var(--serif); font-size: 23px; line-height: 1.3; margin: 10px 0 6px; }
.hero-takeaway { font-size: 14.5px; color: var(--muted); margin: 0; max-width: 70ch; }
.hero-metrics {
  display: grid;
  grid-template-columns: repeat(4, minmax(110px, 1fr));
  gap: 14px;
  margin-top: 20px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.metric-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.metric-val { font-family: var(--mono); font-size: 19px; font-weight: 700; margin-top: 2px; }
.metric-val.ok { color: var(--ok); }
.metric-val.warn { color: var(--warn); }
.metric-val.bad { color: var(--bad); }
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 20px;
  overflow-x: auto;
}
.tab-btn {
  border: none;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
  font-weight: 600;
  padding: 10px 15px;
  border-bottom: 2px solid transparent;
  cursor: pointer;
  white-space: nowrap;
}
.tab-btn:hover { color: var(--ink); }
.tab-btn.active { color: var(--ink); border-bottom-color: var(--accent); }
.tab-count {
  font-family: var(--mono);
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 99px;
  background: var(--surface-alt);
  margin-left: 6px;
}
.tab-panel { display: none; }
.tab-panel.active { display: block; }
.progress-wrap { display: flex; align-items: center; gap: 14px; }
.progress-track { flex: 1; height: 8px; background: var(--surface-alt); border-radius: 99px; overflow: hidden; }
.progress-fill { height: 100%; background: var(--ok); width: 0%; transition: width 0.2s ease; }
.group-heading {
  display: flex; align-items: center; gap: 8px;
  font-size: 12.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  color: var(--muted); margin: 20px 0 10px;
}
.group-heading:first-child { margin-top: 0; }
.dot { width: 8px; height: 8px; border-radius: 99px; display: inline-block; }
.dot.bad { background: var(--bad); }
.dot.warn { background: var(--warn); }
.dot.muted { background: var(--muted); }
.todo-item {
  display: flex; gap: 14px; align-items: flex-start;
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 11px; padding: 15px 18px; margin-bottom: 10px;
  transition: opacity 0.15s;
}
.todo-item.done { opacity: 0.55; }
.todo-item.done .todo-title { text-decoration: line-through; }
.todo-check { margin-top: 3px; width: 17px; height: 17px; accent-color: var(--ok); cursor: pointer; flex-shrink: 0; }
.todo-body { flex: 1; min-width: 0; }
.todo-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px; }
.todo-title { font-weight: 600; font-size: 14.5px; }
.todo-detail { font-size: 13.5px; color: var(--muted); margin-top: 3px; }
.todo-fix {
  margin-top: 8px; padding: 9px 12px; border-radius: 8px;
  background: var(--surface-alt); font-size: 13px;
}
.todo-fix-label { font-weight: 700; color: var(--accent); margin-right: 6px; }
.mono-pill { font-family: var(--mono); font-size: 11px; padding: 2px 7px; border-radius: 5px; background: var(--surface-alt); color: var(--muted); }
.t0-group {
  background: var(--surface); border: 1px solid var(--border);
  border-radius: 10px; margin-bottom: 10px; overflow: hidden;
}
.t0-head {
  width: 100%; border: none; background: transparent; color: inherit;
  text-align: left; display: flex; justify-content: space-between; align-items: center;
  gap: 12px; padding: 13px 18px; cursor: pointer;
}
.t0-head:hover { background: var(--surface-alt); }
.t0-body { display: none; padding: 0 18px 16px; border-top: 1px solid var(--border); }
.t0-group.open .t0-body { display: block; }
.t0-list { list-style: none; padding: 0; margin: 10px 0 0; }
.t0-list li { font-size: 13px; color: var(--muted); padding: 6px 0; border-bottom: 1px dashed var(--border); }
.t0-list li:last-child { border-bottom: none; }
.dims-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px 24px; }
.dim-head { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 4px; }
.dim-track { height: 7px; border-radius: 99px; background: var(--surface-alt); overflow: hidden; }
.dim-bar { height: 100%; background: var(--ok); border-radius: 99px; }
.dim-bar.mid { background: var(--warn); }
.dim-bar.zero { background: var(--bad); }
.seat-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; flex-wrap: wrap; margin-bottom: 10px; }
.seat-role { font-size: 15.5px; font-weight: 700; }
.kv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; }
.kv-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
.kv-val { font-family: var(--mono); font-size: 13px; margin-top: 2px; word-break: break-all; }
.retarget-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 14px; }
.empty-ok { background: var(--ok-bg); color: var(--ok); border-radius: 10px; padding: 14px 18px; font-weight: 600; font-size: 14px; }
.footer {
  margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--border);
  font-size: 12.5px; color: var(--muted);
  display: flex; justify-content: space-between; flex-wrap: wrap; gap: 8px;
}
@media (max-width: 760px) {
  .venue-grid, .dims-grid { grid-template-columns: 1fr; }
  .hero-metrics { grid-template-columns: repeat(2, 1fr); }
}
`;
}

export function renderStudioJs() {
  return `(function () {
  'use strict';

  var state = {
    step: 1,
    step2Mode: 'match',
    venues: [],
    samples: [],
    providers: {},
    bibContent: '',
    bibFilename: '',
    logContent: '',
    codeFiles: [],
    ingestSummary: null,
    matchKind: 'all',
    matchResult: null,
    browseFilter: 'all',
    browseQuery: '',
    reviewPayload: null,
    diffResult: null
  };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearEl(node) {
    while (node && node.firstChild) node.removeChild(node.firstChild);
  }

  function showToast(msg, isError) {
    var t = document.getElementById('global-toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' error' : '');
  }

  function hideToast() {
    document.getElementById('global-toast').className = 'toast hidden';
  }

  function setStep(num) {
    state.step = num;
    [1, 2, 3].forEach(function (n) {
      var view = document.getElementById('view-step-' + n);
      var nav = document.getElementById('nav-step-' + n);
      view.classList.toggle('hidden', n !== num);
      nav.classList.toggle('active', n === num);
      nav.classList.toggle('done', n < num);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setStep2Mode(mode) {
    state.step2Mode = mode;
    document.getElementById('mode-match-btn').classList.toggle('active', mode === 'match');
    document.getElementById('mode-browse-btn').classList.toggle('active', mode === 'browse');
    document.getElementById('pane-match').classList.toggle('hidden', mode !== 'match');
    document.getElementById('pane-browse').classList.toggle('hidden', mode !== 'browse');
    if (mode === 'browse') renderBrowseGrid();
  }

  function updatePaperStats() {
    var text = document.getElementById('manuscript-input').value || '';
    var cleaned = text.replace(/\\\\[A-Za-z@]+/g, ' ').replace(/[{}%$]/g, ' ').trim();
    var words = cleaned ? cleaned.split(/\\s+/).filter(Boolean).length : 0;
    var pages = words > 0 ? Math.max(1, (words / 620)).toFixed(1) : '0';
    document.getElementById('paper-live-stats').textContent = words.toLocaleString() + ' words · ~' + pages + ' pages';
  }

  function getSelectedModel() {
    var sel = document.getElementById('cfg-model').value;
    if (sel === 'ollama/custom') {
      var custom = document.getElementById('cfg-custom-model').value.trim();
      return custom || 'ollama/qwen3:14b';
    }
    return sel;
  }

  async function apiJson(url, opts) {
    var resp = await fetch(url, opts);
    var data = await resp.json().catch(function () { return {}; });
    if (!resp.ok) {
      throw new Error(data.error || ('Request failed (HTTP ' + resp.status + ')'));
    }
    return data;
  }

  function populateModelOptions(providers) {
    var sel = document.getElementById('cfg-model');
    clearEl(sel);
    var choices = [
      { value: 'mock/deterministic', label: 'Calibrated Offline Panel ($0 · Instant)' },
      { value: 'ollama/custom', label: 'Local Private Ollama ($0 · Custom Model)' },
      { value: 'openai/gpt-5', label: 'OpenAI GPT-5 ' + (providers.openai ? '(ENV Key Ready)' : '(Needs OPENAI_API_KEY)') },
      { value: 'anthropic/claude-sonnet-4.6', label: 'Anthropic Claude Sonnet 4.6 ' + (providers.anthropic ? '(ENV Key Ready)' : '(Needs ANTHROPIC_API_KEY)') },
      { value: 'gemini/gemini-2.5-pro', label: 'Google Gemini 2.5 Pro ' + (providers.gemini ? '(ENV Key Ready)' : '(Needs GEMINI_API_KEY)') },
      { value: 'deepseek/deepseek-chat', label: 'DeepSeek V3.2 ' + (providers.deepseek ? '(ENV Key Ready)' : '(Needs DEEPSEEK_API_KEY)') }
    ];
    choices.forEach(function (c) {
      var opt = document.createElement('option');
      opt.value = c.value;
      opt.textContent = c.label;
      sel.appendChild(opt);
    });
  }

  function renderSamplePills() {
    var row = document.getElementById('sample-pills');
    clearEl(row);
    state.samples.forEach(function (s) {
      var btn = el('button', 'chip', s.label);
      btn.type = 'button';
      btn.title = s.hint;
      btn.addEventListener('click', function () {
        document.getElementById('manuscript-input').value = s.manuscript;
        state.bibContent = s.bibContent || '';
        state.bibFilename = s.bibContent ? 'sample-refs.bib' : '';
        state.logContent = '';
        state.codeFiles = [];
        state.ingestSummary = null;
        renderIngestBanner();
        updateBibUi();
        updatePaperStats();
        showToast('Loaded "' + s.label + '" (' + s.hint + '). Click "Auto-Match Best Venues ($0)" to continue.', false);
      });
      row.appendChild(btn);
    });
  }

  function updateBibUi() {
    var st = document.getElementById('bib-status');
    var clr = document.getElementById('bib-clear');
    if (state.bibContent) {
      st.textContent = 'Attached: ' + (state.bibFilename || 'references.bib');
      clr.classList.remove('hidden');
    } else {
      st.textContent = 'No bibliography attached';
      clr.classList.add('hidden');
    }
  }

  function renderIngestBanner() {
    var box = document.getElementById('ingest-banner');
    clearEl(box);
    var info = state.ingestSummary;
    if (!info) {
      box.className = 'ingest-banner hidden';
      return;
    }
    var hasWarn = Array.isArray(info.warnings) && info.warnings.length > 0;
    box.className = 'ingest-banner' + (hasWarn ? ' warn' : '');
    var parts = [info.sourceFormat + ' · ' + info.entryFile];
    if (info.pageCountOverride) parts.push(String(info.pageCountOverride) + ' exact pages');
    if (info.counts && info.counts.bibFiles > 0) parts.push('+' + String(info.counts.bibFiles) + ' .bib');
    if (info.counts && info.counts.codeFiles > 0) parts.push('+' + String(info.counts.codeFiles) + ' code file(s) ready for leakage scan');
    if (info.counts && info.counts.logFiles > 0) parts.push('+' + String(info.counts.logFiles) + ' build .log');
    box.appendChild(el('strong', '', 'Loaded: ' + parts.join(' · ')));
    if (hasWarn) {
      box.appendChild(el('span', 'mono-sm', info.warnings[0]));
    }
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || '');
        var comma = res.indexOf(',');
        resolve(comma !== -1 ? res.slice(comma + 1) : '');
      };
      reader.onerror = function () { reject(new Error('Failed to read "' + file.name + '"')); };
      reader.readAsDataURL(file);
    });
  }

  async function ingestSelectedFiles(fileList) {
    var arr = Array.prototype.slice.call(fileList || []);
    if (!arr.length) return;
    // If the user dropped ONLY a standalone .bib file while a manuscript already exists, attach it cleanly
    if (arr.length === 1 && arr[0].name.toLowerCase().endsWith('.bib')) {
      var bibReader = new FileReader();
      bibReader.onload = function () {
        state.bibContent = String(bibReader.result || '');
        state.bibFilename = arr[0].name;
        updateBibUi();
        showToast('Attached bibliography "' + arr[0].name + '".', false);
      };
      bibReader.readAsText(arr[0]);
      return;
    }

    var totalBytes = arr.reduce(function (acc, f) { return acc + (f.size || 0); }, 0);
    if (totalBytes > 14 * 1024 * 1024) {
      showToast('Uploaded files exceed the 14 MiB Studio limit. Remove heavy media/figures or upload the .tex/.pdf directly.', true);
      return;
    }

    var dzTitle = document.querySelector('#dropzone .drop-title');
    var prevTitle = dzTitle ? dzTitle.textContent : '';
    if (dzTitle) dzTitle.textContent = 'Extracting ' + (arr.length === 1 ? arr[0].name : String(arr.length) + ' files') + '...';
    hideToast();

    try {
      var payloadFiles = [];
      for (var i = 0; i < arr.length; i += 1) {
        var b64 = await readFileAsBase64(arr[i]);
        payloadFiles.push({ name: arr[i].name, contentBase64: b64 });
      }
      var res = await apiJson('/api/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: payloadFiles })
      });
      document.getElementById('manuscript-input').value = res.manuscript || '';
      if (res.bibContent) {
        state.bibContent = res.bibContent;
        state.bibFilename = res.counts && res.counts.bibFiles > 1
          ? String(res.counts.bibFiles) + ' .bib files from archive'
          : 'extracted.bib';
      } else {
        state.bibContent = '';
        state.bibFilename = '';
      }
      state.logContent = res.logContent || '';
      state.codeFiles = Array.isArray(res.codeFiles) ? res.codeFiles : [];
      state.ingestSummary = res;
      renderIngestBanner();
      updateBibUi();
      updatePaperStats();
      showToast('Extracted ' + res.sourceFormat + ' (' + res.entryFile + '). Click "Auto-Match Best Venues ($0)" or pick a target venue.', false);
    } catch (err) {
      showToast(err.message, true);
    } finally {
      if (dzTitle) dzTitle.textContent = prevTitle;
    }
  }

  async function runAutoMatch(kind) {
    var manuscript = document.getElementById('manuscript-input').value.trim();
    if (manuscript.length < 20) {
      showToast('Drop a manuscript file, paste your text, or click one of the 4 sample drafts first.', true);
      return;
    }
    hideToast();
    state.matchKind = kind || state.matchKind || 'all';
    var btn = document.getElementById('btn-auto-match');
    var origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Matching 170 Venues...';
    try {
      var data = await apiJson('/api/match', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manuscript: manuscript,
          bibContent: state.bibContent,
          kind: state.matchKind,
          topK: 6
        })
      });
      state.matchResult = data;
      setStep(2);
      setStep2Mode('match');
      renderMatchResults();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function renderMatchResults() {
    var res = state.matchResult;
    if (!res) return;

    var prof = document.getElementById('paper-profile-card');
    clearEl(prof);
    var p = res.paperProfile || {};
    var left = el('div', '');
    var tags = el('div', 'pill-row');
    tags.appendChild(el('span', 'pill accent', p.detectedArea || 'Computer Science'));
    if (p.secondaryArea) tags.appendChild(el('span', 'pill', 'Secondary: ' + p.secondaryArea));
    tags.appendChild(el('span', 'pill', 'Recommended: ' + (p.recommendedKind === 'journal' ? 'Archival Journal' : 'Conference Track')));
    left.appendChild(tags);
    left.appendChild(el('div', 'profile-title', p.title || 'Untitled Manuscript'));
    var sigText = (p.topSignals && p.topSignals.length) ? 'Key topic signals: ' + p.topSignals.join(', ') : 'Analyzed across all 170 venues.';
    left.appendChild(el('div', 'muted-sm', sigText));
    prof.appendChild(left);

    var right = el('div', 'mono-sm');
    right.textContent = String(p.estimatedBodyPages || 1) + ' est. pages · ' + String(p.bodyWords || 0) + ' body words';
    prof.appendChild(right);

    document.getElementById('match-meta-label').textContent =
      'Scored ' + String(res.totalVenuesEvaluated) + ' venues at $0.00 · Showing top ' + String((res.recommendations || []).length);

    var grid = document.getElementById('match-grid');
    clearEl(grid);
    (res.recommendations || []).forEach(function (rec) {
      var card = el('div', 'venue-card');
      var topWrap = el('div', '');
      var top = el('div', 'venue-card-top');
      var nameBox = el('div', '');
      nameBox.appendChild(el('div', 'venue-name', rec.name));
      nameBox.appendChild(el('div', 'venue-full', rec.full_name));
      top.appendChild(nameBox);

      var tone = rec.score >= 78 ? 'ok' : (rec.score >= 62 ? 'accent' : 'warn');
      top.appendChild(el('span', 'score-pill pill ' + tone, String(rec.score) + '% · ' + rec.fitLabel));
      topWrap.appendChild(top);

      var metaPills = el('div', 'pill-row');
      metaPills.style.marginTop = '8px';
      metaPills.appendChild(el('span', 'pill', rec.kind));
      if (rec.rankings && rec.rankings.ccf_2026) metaPills.appendChild(el('span', 'pill', 'CCF-' + rec.rankings.ccf_2026));
      if (rec.rankings && rec.rankings.csrankings) metaPills.appendChild(el('span', 'pill', 'CSRankings'));
      metaPills.appendChild(el('span', 'pill', rec.pageLimit ? (String(rec.pageLimit) + 'p cap') : (rec.wordLimit ? (String(rec.wordLimit) + 'w cap') : 'Unbounded')));
      topWrap.appendChild(metaPills);

      if (rec.reasons && rec.reasons.length) {
        var ul = el('ul', 'venue-bullets');
        rec.reasons.slice(0, 2).forEach(function (r) { ul.appendChild(el('li', '', r)); });
        topWrap.appendChild(ul);
      }
      card.appendChild(topWrap);

      var bottomWrap = el('div', '');
      if (rec.tier0Blockers === 0 && (!rec.gaps || rec.gaps.length === 0)) {
        bottomWrap.appendChild(el('div', 'venue-gap-line clean', 'Passes Tier-0 desk-reject gate with 0 blockers'));
      } else {
        var gapTxt = (rec.tier0Blockers > 0 ? (String(rec.tier0Blockers) + ' blocker(s): ') : 'Notes: ') +
          (rec.gaps && rec.gaps.length ? rec.gaps.slice(0, 2).join(' · ') : 'Review formatting requirements');
        bottomWrap.appendChild(el('div', 'venue-gap-line', gapTxt));
      }

      var foot = el('div', 'venue-card-foot');
      foot.style.marginTop = '10px';
      foot.appendChild(el('span', 'mono-sm', rec.blinding.replace(/_/g, ' ')));
      var runBtn = el('button', 'btn primary small', 'Review for ' + rec.name);
      runBtn.type = 'button';
      runBtn.addEventListener('click', function () { runReviewForVenue(rec.venueId, runBtn); });
      foot.appendChild(runBtn);
      bottomWrap.appendChild(foot);

      card.appendChild(bottomWrap);
      grid.appendChild(card);
    });
  }

  function renderBrowseGrid() {
    var q = (state.browseQuery || '').trim().toLowerCase();
    var flt = state.browseFilter;
    var filtered = state.venues.filter(function (v) {
      if (flt === 'conference' && v.kind !== 'conference' && v.kind !== 'rolling_system') return false;
      if (flt === 'journal' && v.kind !== 'journal') return false;
      if (flt === 'ccf-a' && (!v.rankings || v.rankings.ccf_2026 !== 'A')) return false;
      if (!q) return true;
      return v.id.toLowerCase().includes(q) ||
        v.name.toLowerCase().includes(q) ||
        v.full_name.toLowerCase().includes(q) ||
        v.domain.toLowerCase().includes(q) ||
        (v.aliases || []).some(function (a) { return a.toLowerCase().includes(q); });
    });

    document.getElementById('browse-count').textContent =
      'Showing ' + String(Math.min(filtered.length, 48)) + ' of ' + String(filtered.length) + ' matching venue(s)' +
      (filtered.length > 48 ? ' (narrow with search to see more)' : '');

    var grid = document.getElementById('browse-grid');
    clearEl(grid);
    filtered.slice(0, 48).forEach(function (v) {
      var card = el('div', 'venue-card');
      var top = el('div', 'venue-card-top');
      var nb = el('div', '');
      nb.appendChild(el('div', 'venue-name', v.name));
      nb.appendChild(el('div', 'venue-full', v.full_name));
      top.appendChild(nb);
      top.appendChild(el('span', 'pill', v.kind));
      card.appendChild(top);

      var pills = el('div', 'pill-row');
      if (v.rankings && v.rankings.ccf_2026) pills.appendChild(el('span', 'pill accent', 'CCF-' + v.rankings.ccf_2026));
      pills.appendChild(el('span', 'pill', v.domain));
      pills.appendChild(el('span', 'pill', v.page_limit ? (String(v.page_limit) + 'p') : (v.word_limit ? (String(v.word_limit) + 'w') : 'Unbounded')));
      pills.appendChild(el('span', 'pill', v.blinding.replace(/_/g, ' ')));
      card.appendChild(pills);

      var foot = el('div', 'venue-card-foot');
      var reqTxt = (v.mandatory_sections && v.mandatory_sections.length)
        ? 'Requires: ' + v.mandatory_sections.slice(0, 3).join(', ')
        : 'Standard venue sections';
      foot.appendChild(el('span', 'muted-sm', reqTxt));
      var btn = el('button', 'btn primary small', 'Review Here');
      btn.type = 'button';
      btn.addEventListener('click', function () { runReviewForVenue(v.id, btn); });
      foot.appendChild(btn);
      card.appendChild(foot);
      grid.appendChild(card);
    });
  }

  async function runReviewForVenue(venueId, triggerBtn) {
    var manuscript = document.getElementById('manuscript-input').value.trim();
    if (manuscript.length < 20) {
      showToast('Please add your manuscript text in Step 1 first.', true);
      setStep(1);
      return;
    }
    hideToast();
    var origLabel = triggerBtn ? triggerBtn.textContent : '';
    if (triggerBtn) {
      triggerBtn.disabled = true;
      triggerBtn.textContent = 'Reviewing...';
    }
    try {
      var modelSpec = getSelectedModel();
      var isCloudModel = !modelSpec.startsWith('mock/') && !modelSpec.startsWith('ollama/');
      var budgetInput = document.getElementById('cfg-max-budget');
      var rawBudget = isCloudModel && budgetInput ? budgetInput.value.trim() : '';
      var maxBudgetUsd = rawBudget !== '' ? Number(rawBudget) : undefined;
      var data = await apiJson('/api/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manuscript: manuscript,
          bibContent: state.bibContent,
          logContent: state.logContent,
          codeFiles: state.codeFiles,
          venueId: venueId,
          tier: document.getElementById('cfg-tier').value,
          model: modelSpec,
          maxBudgetUsd: Number.isFinite(maxBudgetUsd) ? maxBudgetUsd : undefined,
          forcePastTier0: document.getElementById('cfg-force-panel').checked
        })
      });
      state.reviewPayload = data;
      state.diffResult = null;
      document.getElementById('nav-step-3').disabled = false;
      setStep(3);
      renderReviewStep();
    } catch (err) {
      showToast(err.message, true);
    } finally {
      if (triggerBtn) {
        triggerBtn.disabled = false;
        triggerBtn.textContent = origLabel;
      }
    }
  }

  function renderReviewStep() {
    var payload = state.reviewPayload;
    if (!payload) return;
    var report = payload.report || {};
    var plan = payload.revisionPlan || { totalItems: 0, mustFixCount: 0, majorUpgradesCount: 0, minorPolishCount: 0, mustFix: [], majorUpgrades: [], minorPolish: [] };
    var t0Groups = payload.tier0Groups || [];
    var alternatives = payload.alternatives || [];
    var venue = report.venue || {};
    var venueName = venue.name || 'Venue';
    var seats = (report.decision && report.decision.seats) ? report.decision.seats : [];

    var special = {
      HALTED_BUDGET_CAP: 'bad',
      BLOCKED_NO_REVIEWER_SHOPPING: 'bad',
      EARLY_EXIT_TIER0_HOLD: 'bad',
      DRY_RUN_ESTIMATE: 'warn',
      PARTIAL_CACHE_MISS_HALTED: 'warn'
    };
    var isSpec = Boolean(report.status && special[report.status]);
    var verdictRaw = isSpec
      ? report.status
      : ((report.decision && report.decision.verdict) || (report.tier0 && report.tier0.verdict) || 'CHECKED');
    var vTone = isSpec
      ? special[report.status]
      : ((verdictRaw === 'ACCEPT' || verdictRaw === 'PASS_CLEAN' || verdictRaw === 'MINOR_REVISION')
        ? 'ok'
        : ((verdictRaw === 'MAJOR_REVISION' || verdictRaw === 'PASS_WITH_WARNINGS' || verdictRaw === 'CONDITIONAL_INCOMPLETE_PACKAGE') ? 'warn' : 'bad'));

    // Hero Card
    var hero = document.getElementById('result-hero');
    clearEl(hero);
    var pills = el('div', 'pill-row');
    pills.appendChild(el('span', 'pill ' + vTone, verdictRaw.replace(/_/g, ' ')));
    pills.appendChild(el('span', 'pill accent', venueName + ' (' + (venue.edition_verified || '2026') + ')'));
    if (venue.kind) pills.appendChild(el('span', 'pill', venue.kind));
    if (venue.domain) pills.appendChild(el('span', 'pill', venue.domain));
    hero.appendChild(pills);

    var paperTitle = (report.tier0 && report.tier0.parsedMetrics && report.tier0.parsedMetrics.title) || ('Review for ' + (venue.full_name || venueName));
    hero.appendChild(el('h2', 'hero-title', paperTitle));

    var takeaway;
    if (isSpec) {
      takeaway = report.reason || 'Review halted early with status ' + verdictRaw.replace(/_/g, ' ') + '.';
    } else if (plan.mustFixCount > 0) {
      takeaway = 'Resolve ' + plan.mustFixCount + ' must-fix blocker(s) first' +
        (plan.majorUpgradesCount > 0 ? ', then complete ' + plan.majorUpgradesCount + ' major scientific upgrade(s)' : '') +
        ' before submitting to ' + venueName + '.';
    } else if (plan.majorUpgradesCount > 0) {
      takeaway = 'Zero desk-reject blockers found. Addressing ' + plan.majorUpgradesCount + ' major scientific upgrade(s) will meaningfully lift your ' + venueName + ' score.';
    } else {
      takeaway = 'Clean submission readiness for ' + venueName + ' with ' + plan.minorPolishCount + ' minor polish suggestion(s).';
    }
    hero.appendChild(el('p', 'hero-takeaway', takeaway));

    var metrics = el('div', 'hero-metrics');
    [
      { label: 'Must-Fix Items', val: String(plan.mustFixCount), cls: plan.mustFixCount > 0 ? 'bad' : 'ok' },
      {
        label: 'Mean Panel Score',
        val: report.decision && report.decision.meanEffectiveScore !== undefined
          ? (report.decision.meanEffectiveScore > 0 ? '+' : '') + String(report.decision.meanEffectiveScore) + ' / 3'
          : 'Preflight',
        cls: report.decision ? (report.decision.meanEffectiveScore >= 1 ? 'ok' : (report.decision.meanEffectiveScore >= -1 ? 'warn' : 'bad')) : ''
      },
      {
        label: 'Weakest Dim (D_min)',
        val: report.decision && report.decision.globalDMin !== undefined ? String(report.decision.globalDMin) + ' / 3' : 'N/A',
        cls: report.decision && report.decision.globalDMin !== undefined ? (report.decision.globalDMin < 1 ? 'bad' : 'ok') : ''
      },
      {
        label: 'Actual Cost',
        val: '$' + Number((report.budget && report.budget.actualCostUsd) || 0).toFixed(4),
        cls: ''
      }
    ].forEach(function (m) {
      var box = el('div', '');
      box.appendChild(el('div', 'metric-label', m.label));
      box.appendChild(el('div', 'metric-val ' + m.cls, m.val));
      metrics.appendChild(box);
    });
    hero.appendChild(metrics);

    var noticeSlot = document.getElementById('result-notice');
    clearEl(noticeSlot);
    if (report.reason || (report.tripwireNotice && report.tripwireNotice.message)) {
      noticeSlot.appendChild(el('div', 'toast error', report.reason || report.tripwireNotice.message));
    }

    // 4 Clean Tabs
    var tabDefs = [
      { id: 'plan', label: 'Action Plan', count: plan.totalItems },
      { id: 'preflight', label: 'Preflight Gate ($0)', count: t0Groups.length },
      { id: 'panel', label: 'Blind Panel & Rubric', count: seats.length },
      { id: 'retarget', label: 'Switch Venue & Retarget', count: alternatives.length }
    ];
    var tabBar = document.getElementById('result-tabs');
    var panelsHost = document.getElementById('result-panels');
    clearEl(tabBar);
    clearEl(panelsHost);
    var pMap = {};
    var bMap = {};

    function activate(id) {
      Object.keys(pMap).forEach(function (k) {
        pMap[k].classList.toggle('active', k === id);
        bMap[k].classList.toggle('active', k === id);
      });
    }

    tabDefs.forEach(function (td, i) {
      var b = el('button', 'tab-btn' + (i === 0 ? ' active' : ''));
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.appendChild(document.createTextNode(td.label));
      b.appendChild(el('span', 'tab-count', String(td.count)));
      b.addEventListener('click', function () { activate(td.id); });
      tabBar.appendChild(b);
      bMap[td.id] = b;

      var p = el('div', 'tab-panel' + (i === 0 ? ' active' : ''));
      p.id = 'rpanel-' + td.id;
      panelsHost.appendChild(p);
      pMap[td.id] = p;
    });

    // TAB 1: Action Plan
    var checked = {};
    var progText = el('span', 'muted-sm', '0 of ' + plan.totalItems + ' resolved');
    var progFill = el('div', 'progress-fill');
    function updateProg() {
      var n = Object.keys(checked).filter(function (k) { return checked[k]; }).length;
      progText.textContent = n + ' of ' + plan.totalItems + ' resolved';
      progFill.style.width = (plan.totalItems > 0 ? Math.round((n / plan.totalItems) * 100) : 100) + '%';
    }

    if (plan.totalItems === 0) {
      pMap.plan.appendChild(el('div', 'empty-ok', 'Zero open action items — ready for ' + venueName + '!'));
    } else {
      var pc = el('div', 'card');
      var pw = el('div', 'progress-wrap');
      pw.appendChild(el('strong', '', 'Revision Checklist'));
      var tr = el('div', 'progress-track');
      tr.appendChild(progFill);
      pw.appendChild(tr);
      pw.appendChild(progText);
      pc.appendChild(pw);
      pMap.plan.appendChild(pc);

      var renderBucket = function (title, dotCls, items) {
        if (!items || !items.length) return;
        var gh = el('div', 'group-heading');
        gh.appendChild(el('span', 'dot ' + dotCls));
        gh.appendChild(document.createTextNode(title + ' (' + items.length + ')'));
        pMap.plan.appendChild(gh);

        items.forEach(function (it) {
          var row = el('div', 'todo-item');
          var cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.className = 'todo-check';
          cb.addEventListener('change', function () {
            checked[it.id] = cb.checked;
            row.classList.toggle('done', cb.checked);
            updateProg();
          });
          row.appendChild(cb);

          var body = el('div', 'todo-body');
          var head = el('div', 'todo-head');
          head.appendChild(el('span', 'pill ' + (it.priority === 'P0' ? 'bad' : (it.priority === 'P1' ? 'warn' : '')), it.priority + ' · ' + it.category));
          (it.anchors || []).forEach(function (a) { head.appendChild(el('span', 'mono-pill', a)); });
          if (it.sources && it.sources.length) head.appendChild(el('span', 'muted-sm', it.sources.join(', ')));
          body.appendChild(head);
          body.appendChild(el('div', 'todo-title', it.title));
          if (it.detail && it.detail !== it.title) body.appendChild(el('div', 'todo-detail', it.detail));
          if (it.remediation) {
            var fb = el('div', 'todo-fix');
            fb.appendChild(el('span', 'todo-fix-label', 'How to fix:'));
            fb.appendChild(document.createTextNode(it.remediation));
            body.appendChild(fb);
          }
          row.appendChild(body);
          pMap.plan.appendChild(row);
        });
      };

      renderBucket('Must Fix Before Submission', 'bad', plan.mustFix);
      renderBucket('Major Scientific Upgrades', 'warn', plan.majorUpgrades);
      renderBucket('Polish & Advisory Refinements', 'muted', plan.minorPolish);
      updateProg();
    }

    // TAB 2: Preflight Gate ($0) — Grouped Collapsible Rows
    if (report.tier0 && report.tier0.summary) {
      var s = report.tier0.summary;
      var sc = el('div', 'card');
      var kv = el('div', 'kv-grid');
      [
        { k: 'Gate Status', v: (report.tier0.verdict || '').replace(/_/g, ' ') },
        { k: 'Est. Body Length', v: String(s.estimatedBodyPages) + 'p (' + String(s.bodyWords) + ' words)' },
        { k: 'Blockers / Warnings', v: String(s.blockers) + ' blockers · ' + String(s.warnings) + ' warnings' },
        { k: 'Statcheck Audit', v: String(s.statInconsistencies) + ' error(s) in ' + String(s.statChecksRun) + ' test(s)' }
      ].forEach(function (x) {
        var c = el('div', '');
        c.appendChild(el('div', 'kv-label', x.k));
        c.appendChild(el('div', 'kv-val', x.v));
        kv.appendChild(c);
      });
      sc.appendChild(kv);
      pMap.preflight.appendChild(sc);
    }

    var t0Flt = 'ALL';
    var fltRow = el('div', 'pill-row');
    fltRow.style.marginBottom = '14px';
    var t0List = el('div', '');
    pMap.preflight.appendChild(fltRow);
    pMap.preflight.appendChild(t0List);

    function drawT0() {
      clearEl(t0List);
      var shown = t0Groups.filter(function (g) { return t0Flt === 'ALL' || g.severity === t0Flt; });
      if (!shown.length) {
        t0List.appendChild(el('div', 'empty-ok', 'No Tier-0 preflight findings in this filter.'));
        return;
      }
      shown.forEach(function (g) {
        var box = el('div', 't0-group');
        var head = el('button', 't0-head');
        head.type = 'button';
        var left = el('div', 'pill-row');
        left.appendChild(el('span', 'pill ' + (g.severity === 'BLOCKER' ? 'bad' : 'warn'), g.severity));
        left.appendChild(el('strong', '', g.title));
        if (g.count > 1) left.appendChild(el('span', 'mono-pill', 'x' + String(g.count)));
        head.appendChild(left);
        var tog = el('span', 'muted-sm', 'Show details');
        head.appendChild(tog);

        var body = el('div', 't0-body');
        var rec = el('div', 'todo-fix');
        rec.style.marginTop = '12px';
        rec.appendChild(el('span', 'todo-fix-label', 'How to fix:'));
        rec.appendChild(document.createTextNode(g.remediation));
        body.appendChild(rec);
        var ul = el('ul', 't0-list');
        (g.items || []).slice(0, 25).forEach(function (it) { ul.appendChild(el('li', '', it.message)); });
        body.appendChild(ul);

        head.addEventListener('click', function () {
          var open = box.classList.toggle('open');
          tog.textContent = open ? 'Hide details' : 'Show details';
        });
        box.appendChild(head);
        box.appendChild(body);
        t0List.appendChild(box);
      });
    }

    ['ALL', 'BLOCKER', 'WARNING'].forEach(function (lvl) {
      var b = el('button', 'chip' + (lvl === 'ALL' ? ' active' : ''), lvl === 'ALL' ? 'All Groups (' + t0Groups.length + ')' : lvl);
      b.type = 'button';
      b.addEventListener('click', function () {
        t0Flt = lvl;
        Array.prototype.forEach.call(fltRow.children, function (c) { c.classList.remove('active'); });
        b.classList.add('active');
        drawT0();
      });
      fltRow.appendChild(b);
    });
    drawT0();

    // TAB 3: Blind Panel & 10-Dimension Rubric
    var floors = report.decision && report.decision.dimensionFloors;
    if (floors) {
      var dc = el('div', 'card');
      dc.appendChild(el('div', 'group-heading', '10-Dimension Charter Weakest-Link Floor (Required: D_min >= 1)'));
      var dg = el('div', 'dims-grid');
      Object.keys(floors).forEach(function (dim) {
        var val = floors[dim];
        var item = el('div', '');
        var dh = el('div', 'dim-head');
        dh.appendChild(el('span', '', dim.replace(/_/g, ' ')));
        dh.appendChild(el('span', 'mono-pill', String(val) + ' / 3'));
        item.appendChild(dh);
        var tr = el('div', 'dim-track');
        var bar = el('div', 'dim-bar' + (val === 0 ? ' zero' : (val === 1 ? ' mid' : '')));
        bar.style.width = String(Math.round((Math.max(0, val) / 3) * 100)) + '%';
        tr.appendChild(bar);
        item.appendChild(tr);
        dg.appendChild(item);
      });
      dc.appendChild(dg);
      pMap.panel.appendChild(dc);
    }

    if (!seats.length) {
      pMap.panel.appendChild(el('div', 'card', 'No blind panel seats executed (Preflight-only mode or early Tier-0 exit).'));
    } else {
      seats.forEach(function (s) {
        var card = el('div', 'card');
        var top = el('div', 'seat-top');
        var left = el('div', '');
        left.appendChild(el('div', 'seat-role', s.role || s.seatId));
        left.appendChild(el('div', 'muted-sm', s.seatId + ' · ' + (s.model || 'offline')));
        top.appendChild(left);

        var right = el('div', 'pill-row');
        var eff = s.audit ? s.audit.effectiveScore : '?';
        var st = eff >= 1 ? 'ok' : (eff >= -1 ? 'warn' : 'bad');
        right.appendChild(el('span', 'pill ' + st, 'Score: ' + (eff > 0 ? '+' : '') + String(eff)));
        var wasClamped = s.audit && (s.audit.clamped || (s.audit.rawScore !== undefined && s.audit.effectiveScore !== s.audit.rawScore));
        if (wasClamped) right.appendChild(el('span', 'pill warn', 'Capped from ' + String(s.audit.rawScore)));
        top.appendChild(right);
        card.appendChild(top);

        if (s.ballot && s.ballot.summary) card.appendChild(el('div', 'muted-sm', s.ballot.summary));
        var sf = (s.ballot && Array.isArray(s.ballot.findings)) ? s.ballot.findings : [];
        sf.forEach(function (f) {
          var fb = el('div', 'todo-fix');
          var fh = el('div', 'todo-head');
          fh.appendChild(el('span', 'pill ' + (f.severity === 'P0' ? 'bad' : (f.severity === 'P1' ? 'warn' : '')), f.severity || 'P2'));
          fh.appendChild(el('span', 'mono-pill', f.evidence_anchor || '[MANUSCRIPT]'));
          fb.appendChild(fh);
          fb.appendChild(el('div', '', f.summary || ''));
          if (f.remediation) fb.appendChild(el('div', 'muted-sm', 'Fix: ' + f.remediation));
          card.appendChild(fb);
        });
        pMap.panel.appendChild(card);
      });
    }

    // TAB 4: Switch Venue, Retarget Diff & Audit Trail
    var retCard = el('div', 'card');
    retCard.appendChild(el('div', 'group-heading', 'Compare & Retarget to Another Venue'));
    var retRow = el('div', 'retarget-row');
    retRow.appendChild(el('span', 'muted-sm', 'From ' + venueName + ' to:'));
    var targetSel = el('select', 'select-input');
    targetSel.id = 'retarget-select';
    var orderedTargets = alternatives.map(function (a) { return a.venueId; });
    state.venues.forEach(function (v) {
      if (v.id === venue.id) return;
      var opt = document.createElement('option');
      opt.value = v.id;
      var altObj = alternatives.find(function (a) { return a.venueId === v.id; });
      opt.textContent = v.name + ' (' + v.kind + ')' + (altObj ? ' — ' + altObj.score + '% match' : '');
      targetSel.appendChild(opt);
    });
    if (orderedTargets.length > 0) targetSel.value = orderedTargets[0];
    retRow.appendChild(targetSel);

    var diffBtn = el('button', 'btn small', 'Compare Requirements');
    diffBtn.type = 'button';
    var rerunBtn = el('button', 'btn primary small', 'Review for Target Venue');
    rerunBtn.type = 'button';
    retRow.appendChild(diffBtn);
    retRow.appendChild(rerunBtn);
    retCard.appendChild(retRow);

    var diffOut = el('div', '');
    retCard.appendChild(diffOut);

    diffBtn.addEventListener('click', async function () {
      var toId = targetSel.value;
      if (!toId) return;
      diffBtn.disabled = true;
      diffBtn.textContent = 'Comparing...';
      try {
        var d = await apiJson('/api/diff', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fromVenueId: venue.id, toVenueId: toId })
        });
        clearEl(diffOut);
        diffOut.appendChild(el('div', 'group-heading', d.from.name + ' -> ' + d.to.name + ' (' + d.changeCount + ' structural changes)'));
        if (d.migrationChecklist && d.migrationChecklist.length) {
          var ul = el('ul', 'venue-bullets');
          d.migrationChecklist.forEach(function (item) { ul.appendChild(el('li', '', item)); });
          diffOut.appendChild(ul);
        } else {
          diffOut.appendChild(el('div', 'empty-ok', 'No structural formatting differences between these two venues.'));
        }
        if (d.targetUniqueAntiPatterns && d.targetUniqueAntiPatterns.length) {
          diffOut.appendChild(el('div', 'group-heading', 'New Fatal Anti-Patterns Unique to ' + d.to.name));
          var aul = el('ul', 'venue-bullets');
          d.targetUniqueAntiPatterns.slice(0, 4).forEach(function (ap) { aul.appendChild(el('li', '', ap)); });
          diffOut.appendChild(aul);
        }
      } catch (err) {
        showToast(err.message, true);
      } finally {
        diffBtn.disabled = false;
        diffBtn.textContent = 'Compare Requirements';
      }
    });

    rerunBtn.addEventListener('click', function () {
      if (targetSel.value) runReviewForVenue(targetSel.value, rerunBtn);
    });

    pMap.retarget.appendChild(retCard);

    if (alternatives.length > 0) {
      var altBox = el('div', 'card');
      altBox.appendChild(el('div', 'group-heading', 'Top Alternative Matched Venues'));
      var ag = el('div', 'venue-grid');
      alternatives.forEach(function (alt) {
        var ac = el('div', 'venue-card');
        var top = el('div', 'venue-card-top');
        var nb = el('div', '');
        nb.appendChild(el('div', 'venue-name', alt.name));
        nb.appendChild(el('div', 'venue-full', alt.full_name));
        top.appendChild(nb);
        top.appendChild(el('span', 'score-pill pill ' + (alt.score >= 78 ? 'ok' : 'accent'), String(alt.score) + '% · ' + alt.fitLabel));
        ac.appendChild(top);
        if (alt.reasons && alt.reasons[0]) ac.appendChild(el('div', 'muted-sm', alt.reasons[0]));
        var ft = el('div', 'venue-card-foot');
        ft.appendChild(el('span', 'mono-sm', alt.kind));
        var swBtn = el('button', 'btn small', 'Review for ' + alt.name);
        swBtn.type = 'button';
        swBtn.addEventListener('click', function () { runReviewForVenue(alt.venueId, swBtn); });
        ft.appendChild(swBtn);
        ac.appendChild(ft);
        ag.appendChild(ac);
      });
      altBox.appendChild(ag);
      pMap.retarget.appendChild(altBox);
    }

    var prov = el('div', 'card');
    prov.appendChild(el('div', 'group-heading', 'Cryptographic & Budget Audit Trail'));
    var pgrid = el('div', 'kv-grid');
    [
      { k: 'Run ID', v: report.runId || 'local' },
      { k: 'Dossier SHA-256', v: (report.dossier && report.dossier.dossierSha256) ? report.dossier.dossierSha256.slice(0, 24) + '...' : 'n/a' },
      { k: 'Blind Seal SHA-256', v: (report.seal && report.seal.sealSha256) ? report.seal.sealSha256.slice(0, 24) + '...' : 'n/a' },
      { k: 'Calibration Health', v: (report.rubberStampHealth && report.rubberStampHealth.status) || 'UNDETERMINED' }
    ].forEach(function (x) {
      var c = el('div', '');
      c.appendChild(el('div', 'kv-label', x.k));
      c.appendChild(el('div', 'kv-val', x.v));
      pgrid.appendChild(c);
    });
    prov.appendChild(pgrid);
    pMap.retarget.appendChild(prov);
  }

  function triggerDownload(filename, content, mimeType) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function bindEvents() {
    var themeBtn = document.getElementById('theme-toggle');
    themeBtn.addEventListener('click', function () {
      var root = document.documentElement;
      var isDark = root.getAttribute('data-theme') === 'dark';
      root.setAttribute('data-theme', isDark ? 'light' : 'dark');
      themeBtn.textContent = isDark ? 'Dark Mode' : 'Light Mode';
    });

    [1, 2, 3].forEach(function (n) {
      document.getElementById('nav-step-' + n).addEventListener('click', function () {
        if (n === 3 && !state.reviewPayload) return;
        setStep(n);
      });
    });

    // Dropzone + multi-format file inputs (.zip, .tar.gz, .pdf, .docx, .tex, .md, .ipynb, etc.)
    var dz = document.getElementById('dropzone');
    var fi = document.getElementById('file-input');
    dz.addEventListener('click', function () { fi.click(); });
    dz.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fi.click(); }
    });
    fi.addEventListener('change', function () {
      if (fi.files && fi.files.length) {
        ingestSelectedFiles(fi.files);
        fi.value = '';
      }
    });
    dz.addEventListener('dragover', function (ev) { ev.preventDefault(); dz.classList.add('drag-over'); });
    dz.addEventListener('dragleave', function () { dz.classList.remove('drag-over'); });
    dz.addEventListener('drop', function (ev) {
      ev.preventDefault();
      dz.classList.remove('drag-over');
      var files = ev.dataTransfer && ev.dataTransfer.files;
      if (!files || !files.length) return;
      ingestSelectedFiles(files);
    });

    var bibBtn = document.getElementById('bib-btn');
    var bibInput = document.getElementById('bib-input');
    bibBtn.addEventListener('click', function () { bibInput.click(); });
    bibInput.addEventListener('change', function () {
      var f = bibInput.files && bibInput.files[0];
      if (!f) return;
      var r = new FileReader();
      r.onload = function () {
        state.bibContent = String(r.result || '');
        state.bibFilename = f.name;
        updateBibUi();
      };
      r.readAsText(f);
    });
    document.getElementById('bib-clear').addEventListener('click', function () {
      state.bibContent = '';
      state.bibFilename = '';
      bibInput.value = '';
      updateBibUi();
    });

    document.getElementById('manuscript-input').addEventListener('input', updatePaperStats);
    document.getElementById('btn-auto-match').addEventListener('click', function () { runAutoMatch('all'); });
    document.getElementById('btn-direct-pick').addEventListener('click', function () {
      var manuscript = document.getElementById('manuscript-input').value.trim();
      if (manuscript.length < 20) {
        showToast('Drop a manuscript file, paste your text, or try a sample draft first.', true);
        return;
      }
      hideToast();
      setStep(2);
      setStep2Mode('browse');
    });

    document.getElementById('mode-match-btn').addEventListener('click', function () {
      if (!state.matchResult) runAutoMatch(state.matchKind);
      else setStep2Mode('match');
    });
    document.getElementById('mode-browse-btn').addEventListener('click', function () { setStep2Mode('browse'); });
    document.getElementById('btn-back-step1').addEventListener('click', function () { setStep(1); });
    document.getElementById('btn-change-venue').addEventListener('click', function () { setStep(2); });
    document.getElementById('btn-edit-paper-3').addEventListener('click', function () { setStep(1); });

    document.getElementById('cfg-model').addEventListener('change', function (ev) {
      var val = ev.target.value;
      document.getElementById('cfg-custom-model-wrap').classList.toggle('hidden', val !== 'ollama/custom');
      var isCloud = val !== 'mock/deterministic' && val !== 'ollama/custom';
      document.getElementById('cfg-budget-wrap').classList.toggle('hidden', !isCloud);
    });

    document.querySelectorAll('#match-kind-filters .chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('#match-kind-filters .chip').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        runAutoMatch(btn.getAttribute('data-kind'));
      });
    });

    document.getElementById('venue-search').addEventListener('input', function (ev) {
      state.browseQuery = ev.target.value;
      renderBrowseGrid();
    });
    document.querySelectorAll('#browse-filters .chip').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('#browse-filters .chip').forEach(function (b) { b.classList.remove('active'); });
        btn.classList.add('active');
        state.browseFilter = btn.getAttribute('data-filter');
        renderBrowseGrid();
      });
    });

    document.getElementById('btn-download-html').addEventListener('click', function () {
      if (!state.reviewPayload || !state.reviewPayload.htmlReport) return;
      var rawId = (state.reviewPayload.report && state.reviewPayload.report.venue && state.reviewPayload.report.venue.id) || 'report';
      var vId = String(rawId).replace(/[^a-z0-9._-]/gi, '_');
      triggerDownload('venuegate-' + vId + '-report.html', state.reviewPayload.htmlReport, 'text/html;charset=utf-8');
    });
    document.getElementById('btn-download-svg').addEventListener('click', function () {
      if (!state.reviewPayload || !state.reviewPayload.badgeSvg) return;
      var rawId = (state.reviewPayload.report && state.reviewPayload.report.venue && state.reviewPayload.report.venue.id) || 'badge';
      var vId = String(rawId).replace(/[^a-z0-9._-]/gi, '_');
      triggerDownload('venuegate-' + vId + '-badge.svg', state.reviewPayload.badgeSvg, 'image/svg+xml;charset=utf-8');
    });
  }

  async function init() {
    bindEvents();
    try {
      var meta = await apiJson('/api/venues');
      state.venues = meta.venues || [];
      state.samples = meta.samples || [];
      state.providers = meta.providers || {};
      var total = (meta.stats && meta.stats.total) || state.venues.length;
      document.getElementById('venue-count-pill').textContent = String(total) + ' Verified Venues';
      populateModelOptions(state.providers);
      renderSamplePills();
    } catch (err) {
      showToast('Failed to initialize VenueGate Studio: ' + err.message, true);
    }
  }

  init();
})();
`;
}
