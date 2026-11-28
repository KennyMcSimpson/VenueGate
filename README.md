<p align="center">
  <img src="assets/logo.svg" width="92" height="92" alt="VenueGate Logo" />
</p>

<h1 align="center">VenueGate</h1>

<p align="center">
  <strong>Drop any paper (<code>.zip</code>, <code>.tar.gz</code>, <code>.pdf</code>, <code>.docx</code>, <code>.tex</code>, <code>.ipynb</code>) — auto-match 170 verified CS venues at $0, catch desk-reject blockers locally, and get a rigorous blind-panel revision plan under $0.15.</strong>
</p>

<p align="center">
  <a href="https://github.com/KennyMcSimpson/VenueGate/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/KennyMcSimpson/VenueGate/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <img src="https://img.shields.io/badge/version-0.2.1-181715?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/venues-170%20Verified%20(162%20CS%20%2B%208%20CNS%2FMed)-b85a3a?style=flat-square" alt="Venues" />
  <img src="https://img.shields.io/badge/tests-52%20Passing-266948?style=flat-square" alt="Tests" />
  <img src="https://img.shields.io/badge/runtime-Node%20%3E%3D22%20%C2%B7%20Zero%20Deps-266948?style=flat-square" alt="Zero Dependencies" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-635e55?style=flat-square" alt="MIT License" /></a>
</p>

<p align="center">
  <a href="#local-review-studio">Review Studio</a> ·
  <a href="#10-second-quickstart">Quickstart</a> ·
  <a href="#multi-format--archive-ingestion">Formats &amp; Archives</a> ·
  <a href="#living-3d-venue-registry-170-venues">170+ Venues</a> ·
  <a href="#mathematical-review-gatekeeper">Math Gatekeeper</a> ·
  <a href="#cost-architecture">Cost Caps</a> ·
  <a href="#agent-skill-integration">Agent Skill</a> ·
  <a href="CONTRIBUTING.md">Add a Venue</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/studio-preview-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/studio-preview-light.svg" />
    <img src="assets/studio-preview-light.svg" alt="VenueGate Local Review Studio 3-Step Workflow" width="100%" />
  </picture>
</p>

---

## Local Review Studio

Launch a calm, zero-dependency, `127.0.0.1`-only editorial workspace in one command — no Docker, no npm install, no telemetry, no cloud upload required:

```bash
node bin/venuegate.mjs studio
# -> http://127.0.0.1:43925/
```

1. **Drop Any Manuscript or Project Archive**: drop an Overleaf `.zip`, arXiv `.tar.gz`, compiled `.pdf`, Word `.docx`, Jupyter `.ipynb`, `.tex`, `.md`, `.html`, `.rtf`, or multiple files at once — unpacked strictly in memory with Zip-Slip, overlapping-header ZIP bomb, and `node:zlib` memory guards.
2. **Pick Your Target OR Auto-Match All 170 Venues (`$0.00`)**: unsure whether your paper belongs at OSDI, SOSP, FAST, EuroSys, or ACM TOCS? One click scores all **170 verified conferences & journals** across Domain Fit, Length Readiness, Exact Tier-0 Gate Survival, and Prestige Calibration.
3. **Zero-Fatigue Action Plan & One-Click Retargeting**:
   - **Action Plan Tab** (default): deduplicated, priority-sorted (`Must Fix P0 -> Major Upgrades P1 -> Polish P2`) checklist with interactive check-off progress and concrete `How to fix:` guidance.
   - **Grouped Preflight Gate (`$0`)**: collapses noisy duplicate hits (e.g., 9 `\vspace` hacks + 39 duplicate BibTeX entries) into clean expandable rows.
   - **Blind Panel & 10-Dim Rubric**: 2-column weakest-link floor (`D_min >= 1`) + per-seat strengths, concerns, and Severity Score Cap flags.
   - **Switch Venue & Retarget Diff**: compare structural requirements against top matched alternatives and export standalone single-file `.html` reports & `.svg` badges.

---

## 10-Second Quickstart

Zero third-party dependencies. Zero background daemons. Zero API keys needed to try Studio, Auto-Match, Tier-0 preflight, or the calibrated offline panel.

```bash
# 1. Launch the interactive Local Review Studio (http://127.0.0.1:43925/)
node bin/venuegate.mjs studio

# 2. Auto-match the best target conferences & journals across all 170 venues ($0.00)
node bin/venuegate.mjs match overleaf-export.zip --top 6

# 3. Run $0.00 deterministic Desk-Reject preflight on .zip / .tar.gz / .pdf / .docx / .tex
node bin/venuegate.mjs check paper.pdf --venue iclr
node bin/venuegate.mjs check main.tex --venue osdi --bib refs.bib --code ./src

# 4. Retarget a manuscript from one venue to another (exact structural migration checklist)
node bin/venuegate.mjs diff neurips tpami

# 5. Preview exact USD cost bounds before running a blind multi-seat LLM panel (--dry-run)
node bin/venuegate.mjs review arxiv-source.tar.gz --venue iclr --tier standard --model openai/gpt-5 --dry-run

# 6. Run 100% private local blind review via Ollama ($0.00) or BYOK cloud API
node bin/venuegate.mjs review main.tex --venue iclr --tier standard --model ollama/qwen3:14b --html report.html
```

---

## Multi-Format & Archive Ingestion

Built from scratch in pure Node.js >= 22 (`src/core/ingest.mjs` + `node:zlib`) with zero external binaries required:

| Input Format | What VenueGate Extracts Automatically | Built-In Safety Guarantees |
|---|---|---|
| **Overleaf `.zip` & arXiv `.tar.gz` / `.tgz` / `.tar`** | Detects root `.tex`, flattens `\input`/`\include` in memory, extracts `.bib` + `.log`, and runs static data-leakage scans on bundled `.py`/`.r`/`.ipynb` scripts | Zip-Slip / Tar-Slip rejection, overlapping `localHeaderOffset` bomb guard, `maxOutputLength` Zip-Bomb caps, TAR PAX header limits |
| **Compiled `.pdf`** | Counts exact `/Type /Page` pages for strict Tier-0 page caps + decodes `/FlateDecode` & `ToUnicode CMap` text (with optional silent `PATH` `pdftotext` boost if installed) | Bounded 4 MiB per-stream / 20 MiB cumulative inflate budget, linear `BT...ET` & nested-paren `TJ` scanner |
| **Microsoft Word `.docx`** | Extracts `docProps/core.xml` title, `word/document.xml` headings & paragraphs, and footnotes into structured Markdown anchors | Shared cumulative decompression budget, strict linear `O(n)` XML scanner |
| **Jupyter `.ipynb`** | Extracts Markdown cells as manuscript prose and Python code cells for automatic `fit_transform` / split-leakage auditing | Strict JSON object validation + 512 KiB code cap |
| **`.tex`, `.md`, `.txt`, `.rst`, `.html`, `.rtf` & Multi-File Drop** | Preserves literal `%` in non-LaTeX prose, anchors headings & abstracts for mandatory section checks (`Limitations`, `Ethics`, `Data Availability`) and `[SEC:...]` dossier slices | Linear `O(n)` HTML/RTF stripping, cycle-safe `\input` expansion, strict `127.0.0.1` + non-inline CSP + Host/Origin/Content-Type guards |

---

## Why VenueGate

Most open-source AI paper reviewers suffer from five structural failures:
1. **ML-OpenReview tunnel vision** — calibrated to 5-8 AI conferences while clueless about OSDI, SIGCOMM, IEEE S&amp;P, POPL, CAV, CHI, RSS, IEEE TPAMI, or IEEE TMI.
2. **Stale prompt rot** — rules hardcoded in prose with zero provenance URLs or TTL expiration (missing 2025-2026 shifts like CCF 7th Edition, ACM SIGOPS ATC replacing USENIX ATC, ICLR's 9-page return and even score scale, USENIX Security '26 dropping Major Revision, and automated hallucinated-citation desk rejects).
3. **Soft, sycophantic verdicts** — models flag a fatal flaw in prose and still hand out "Weak Accept".
4. **Token burn** — naive multi-agent review loops spend `$1.50-$3.00` per paper with uncached repeated prompts.
5. **No venue matching or resubmission navigation** — zero tooling for picking the best venue or retargeting a rejected paper (`NeurIPS -> IEEE TPAMI`, `OSDI -> ACM TOCS`).

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/architecture-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/architecture-light.svg" />
    <img src="assets/architecture-light.svg" alt="VenueGate 4-Tier Architecture" width="100%" />
  </picture>
</p>

---

## Living 3D Venue Registry (170 Venues)

Instead of maintaining 170 bloated copy-pasted prompts, VenueGate decomposes every venue into three orthogonal YAML layers:

- **Layer 1 · 10 Publisher Compliance Bases** (`registry/publishers/`): 100% official policy baselines (`pub-acm-2026`, `pub-ieee-pspb`, `pub-ieee-cs`, `pub-ieee-sps`, `pub-ieee-ras`, `pub-ieee-embs`, `pub-usenix`, `pub-springer-nature`, `pub-elsevier`, `pub-open-academic`).
- **Layer 2 · 18 Domain Review Souls** (`registry/souls/`): official rubrics + domain-specific fatal anti-patterns across every CS & Life/Med area.
- **Layer 3 · 170 Edition-Versioned Venue Deltas** (`registry/venues/` + `registry/packs/life-med/`): thin overrides for exact page limits, blinding posture, package blacklists, rebuttal/revision rules, OpenReview invitation IDs, and mandatory URL provenance with 180-day TTL.

| Domain Cluster | Verified Venues | Highlights (2025-2026 Verified Rules) |
|---|---:|---|
| **AI / ML / Theory ML** | 11 | NeurIPS (+ E&amp;D RAI), ICML (AI Disclosure + watermark policy), ICLR (9p + `{0,2,4,6,8,10}` + CCF-A 2026), AAAI (13 forbidden LaTeX pkgs), IJCAI-ECAI, COLT, AISTATS, UAI, ECAI, ALT |
| **CV / Graphics / MedAI** | 12 | CVPR/ICCV (Findings Track + retracted dataset ban), ECCV, SIGGRAPH/Asia (7p+2p figs-only), ACM MM (6-8p+2p), MICCAI (multimedia-only supp + no-new-exp rebuttal), WACV, 3DV, BMVC (14p 2026), IEEE VR, Eurographics |
| **NLP / Speech** | 8 | ARR (preprint anonymity window abolished + 2026 citation hallucination desk-reject), ACL, EMNLP, NAACL, EACL, COLING, Interspeech (4+1 + 1-mo anonymity), ICASSP (4+1 single-blind + 9-paper cap) |
| **DM / IR / Web / DB** | 11 | KDD (Research &amp; ADS), WWW, SIGIR, WSDM (9p 2026), RecSys (no `manuscript`), CIKM, ICDM (10p all-incl triple-blind), SIGMOD (30d revision restored 2026), PVLDB (single-blind One-Shot), ICDE (no appendix), PODS |
| **OS / Net / Arch / EDA / RT / HPC / MLSys** | 27 | SOSP, OSDI ('26 heavyweight shepherding), NSDI, SIGCOMM, EuroSys, ACM SIGOPS ATC (replaced USENIX ATC), FAST, ASPLOS, ISCA/MICRO/HPCA/PPoPP (no `et al.` in refs), SC (mandatory AD), MLSys, MobiCom/MobiSys, INFOCOM, IMC, SIGMETRICS, DAC, ICCAD, RTSS, EMSOFT, RTAS, SenSys, HPDC (CCF-A 2026), ICS |
| **SE / PL / Formal Methods** | 9 | ICSE, FSE &amp; ISSTA (PACMSE 18p + Data Availability), ASE, POPL/PLDI/OOPSLA/ICFP (PACMPL), CAV (track-split blinding + two-stage triage) |
| **Security / Privacy / Crypto** | 7 | IEEE S&amp;P &amp; USENIX Security '26 (Major Revision abolished; mandatory 1p Ethics + 1p Open Science), ACM CCS, NDSS (CCF-A 2026), CRYPTO, EUROCRYPT, PoPETs (LaTeX only) |
| **HCI / Robotics / Theory / Interdisc.** | 18 | CHI (12k words + Alt-text + RTA vs kappa check), UIST (10p 2-col 2026), CSCW, IMWUT, IEEE VIS, RSS (no URLs in review), ICRA (soft double-blind 2026), IROS, CoRL, STOC/FOCS/SODA/LICS, ISMB, RECOMB, ACM EC, WINE, SIGCSE |
| **CS Flagship Journals** | 59 | IEEE TPAMI, IJCV, JMLR, TMLR, AIJ, TACL, CL, NMI, IEEE TIP/TNNLS/TKDE/TCYB/TMM(CCF-A)/TCSVT/TAFFC/TASLP, PR, ACM TOCS/TODS/TOS/TACO/TOSEM/TOPLAS/TOIS/TOPS/TOG/TOCHI/CSUR, VLDBJ, TON, JSAC, TMC, TPDS, TC, TCAD, TSE, TSC, EMSE, TIFS, TDSC, JOC, TVCG, IJHCS, T-RO, IJRR, Science Robotics, RA-L, TMI, MedIA, TBME, TNSRE, JBHI, Bioinformatics, JACM, SICOMP, TIT, IANDC, Proc. IEEE, SCIS |
| **Life &amp; Clinical Pack** (`packs/life-med/`) | 8 | Nature, Science, Cell, Nature Methods, Nature Neuroscience, Nature Communications, NEJM, The Lancet |

---

## Tier-0 Deterministic Preflight (`$0.00`)

Before invoking any LLM, `venuegate check` runs 10 deterministic check families locally:
1. **Exact Length &amp; Boundary Accounting**: `body_only` vs `body_plus_appendix` vs `all_inclusive` (TMI/ICDM/IROS/RA-L) vs `min_pages` (ACM MM 6-8p) vs `ref_page_limit` vs `word_limit` (CHI/NMI/NEJM) + exact PDF page counts.
2. **Template &amp; Forbidden Package Blacklists**: catches AAAI's 13 banned packages (`hyperref`, `geometry`, `times`, etc.), RecSys's banned `manuscript` option, and layout tampering (`\vspace{-...}`, `\linespread`).
3. **Mandatory Sections &amp; Declarations**: `Limitations` (ARR/RSS), `Ethics` (SIGCOMM/S&amp;P/USENIX Sec), `Open Science` (CCS/USENIX Sec), `Data Availability` (SE/Nature/MedIA), `AI Disclosure` (ICML/CIKM/ICDE), `Highlights` (Elsevier), `IRB`.
4. **Adaptive Blinding Audit**: catches double-blind leaks (author names, grants, non-anonymous GitHub URLs, first-person self-citations, RSS external URL ban) **and** warns against accidental anonymization on strict single-blind venues (IEEE TSE/TDSC/TC, ICASSP, PVLDB, MedIA).
5. **Citation Integrity**: catches undefined `\cite{}`, placeholder keys, venue `et al.` bans (ISCA/MICRO/HPCA/PPoPP), merged ref numbers (TNSRE `[37a, 37b]`), malformed DOIs, plus optional `--verify-citations` via OpenAlex.
6. **Retracted / Banned Dataset Guard**: detects `DukeMTMC`, `MS-Celeb-1M`, `80M Tiny Images`, `MegaFace`, `Brainwash`, and uncleaned `LAION-5B`.
7. **Zero-Dependency `statcheck`**: recomputes exact two-tailed (`t`, `r`, `z`) and upper-tail (`F`, `chi2`) p-values (including LaTeX `\times 10^{-k}` notation) and flags numerical and decision-changing errors.
8. **Static Code Data-Leakage Scanner**: scans accompanying or ZIP-bundled `.py`/`.ipynb`/`.r` code for `fit_transform` before split, non-grouped splits on `subject_id`/`patient_id`, 3D slice/window splits, temporal random splits, and fitting on test sets.
9. **LaTeX Structural &amp; Compile Log Diagnostics**: cycle-safe `\input` flattener with TeX injection guards, math/environment balance checker (`\\[4pt]` safe), and `.log` parser.
10. **Journal Extension &amp; Credential Hygiene**: checks conference-to-journal extension rules and 20+ secret/API-key patterns.

---

## Mathematical Review Gatekeeper

Every blind panel review is governed by five mechanical invariants in [`src/council/math-gate.mjs`](src/council/math-gate.mjs) that neither reviewers nor chairs can override with soft prose:

1. **SHA-256 Anti-Injection Dossier Envelope**: adaptive long-paper excerpts (`64k` chars for conferences, `96k` chars for archival journals) are wrapped in `<<<DOSSIER <hash16> BEGIN/END>>>` derived from their own content digest (with pre-existing tags neutralized), preventing prompt injections inside a paper from forging closing boundaries.
2. **Zero-Excluded 6-Point Forced Stance**: `overall_score ∈ {-3, -2, -1, +1, +2, +3}` — neutral `0` hedging is rejected.
3. **10-Dimension Charter Weakest-Link Floor**: all seats score 10 orthogonal dimensions (`0..3`); global `D_min >= 1` is required to pass (`ACCEPT`).
4. **Severity Score Cap (Anti-Soft-Verdict)** with prose-safe parser (immune to `p0.05`, `p1.2 seconds`, `p1-p2 interaction`, `P100 GPU`):
   - Unresolved `P0` caps effective score `<= -3`
   - Unresolved `P1` caps effective score `<= -1`
   - Unresolved `P2` caps effective score `<= +1`
5. **No Reviewer Shopping + Binomial Rubber-Stamp Detector**: identical `(dossier_sha256, venue_id)` rerolls are blocked by default; trailing zero-rejection runs trigger `RUBBER_STAMP_ALERT` at `N_min = 14` (`p0 = 0.20, alpha = 0.05`), honestly reporting `UNDETERMINED` below 14.

---

## Cost Architecture

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/cost-benchmark-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/cost-benchmark-light.svg" />
    <img src="assets/cost-benchmark-light.svg" alt="VenueGate Per-Paper Cost Benchmark" width="100%" />
  </picture>
</p>

Five hard budget circuit breakers protect every paid run:
1. **Pre-Flight Worst-Case Cap** (`--max-budget-usd` checked at 0% cache hit before any call + `--dry-run`);
2. **Zero-Retry Deterministic JSON Repair** (fixes fences/trailing commas locally; never loops LLMs on syntax slips);
3. **Seat-2 Cache-Miss Live Tripwire** (halts remaining seats if a gateway fails to forward prompt cache and uncached projection exceeds cap);
4. **Static DAG Call Ceiling** (`fast=1`, `standard=3`, `deep<=6`, `delta<=2`; zero open-ended tool loops);
5. **Global Daily Cap (`--daily-cap-usd`) + Privacy Gate** (blocks free-tier endpoints like `gemini-free` unless `--confirm-non-confidential` is explicitly passed; supports `$0` local Ollama serial KV reuse).

---

## Agent Skill Integration

VenueGate ships as a zero-daemon native skill (`skills/venuegate/SKILL.md`) and plugin (`plugin.json`) compatible with **Antigravity**, **Claude Code**, and **Codex**:

```bash
# Pure file-copy install (zero symlinks)
node bin/venuegate.mjs install antigravity
node bin/venuegate.mjs install claude-code
```

---

## Verification &amp; Negative Controls

```bash
npm run check
```

Runs syntax verification, full-repo public hygiene scan (`scripts/public-scan.mjs`: 0 CJK, 0 BOM, 0 personal paths, 0 secrets, 0 delete APIs, 0 `innerHTML`, 0 `shell: true`), 4-gate registry verification (`scripts/verify-registry.mjs`), and the full `52`-test `node --test` suite covering archive security, parser anti-DoS, Studio CSRF/CSP, and mathematical review invariants.

## License

[MIT](LICENSE)
