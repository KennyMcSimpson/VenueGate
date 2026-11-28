# Changelog

All notable changes to VenueGate are documented in this file.

## [0.2.1] - 2026-11-29

### Added
- **Zero-Dependency Multi-Format & Archive Ingestion (`src/core/ingest.mjs`, Studio `POST /api/ingest`)**: drop or pass Overleaf/arXiv `.zip` & `.tar.gz`/`.tgz`/`.tar` bundles (auto-detects root `.tex`, flattens `\input`/`\include` in memory, extracts `.bib`, `.log`, and runs static data-leakage scanning on bundled `.py`/`.r`/`.ipynb` code), compiled `.pdf` (exact page count + ToUnicode CMap & `/FlateDecode` extraction), Word `.docx`, Jupyter `.ipynb`, `.html`, `.rtf`, `.md`, `.txt`, or multiple files together — protected by Zip-Slip rejection and `node:zlib` `maxOutputLength` Zip-Bomb caps.
- **Non-LaTeX Section & Abstract Anchoring**: `analyzeLatexDocument` and `buildFrozenDossier` now detect Markdown, DOCX, and PDF section headings and abstracts so mandatory section checks and `[SEC:...]` reviewer anchors work natively across all formats.

## [0.2.0] - 2026-11-29

### Added
- **Interactive Local Review Studio (`venuegate studio`)**: zero-dependency, 127.0.0.1-only 3-step editorial workspace (`1. Add Paper -> 2. Pick or Auto-Match Venue -> 3. Review & Fix Plan`) with drag-and-drop `.tex`/`.md`/`.bib`, 4 realistic built-in sample drafts, one-click venue retargeting diff, downloadable standalone `.html` reports & `.svg` badges, strict non-inline CSP, and Host/Origin CSRF & 2 MiB payload guards.
- **Zero-Cost 170-Venue Auto-Matcher (`venuegate match`)**: deterministically ranks all 170 conferences and journals across 4 transparent axes (Domain/Topic Fit, Length/Format Readiness, Exact Tier-0 Gate Survival on shortlist, and Prestige Calibration) with plain-English fit reasons and concrete pre-submission gaps.
- **Zero-Fatigue Editorial HTML Reports**: redesigned Warm Paper / Deep Charcoal 4-tab standalone report (`Action Plan`, `Preflight Gate ($0)`, `Blind Panel & Rubric`, `Retarget & Audit Trail`) featuring a deduplicated, checkable P0/P1/P2 revision checklist and smart collapsible grouping for repeated Tier-0 findings.

### Changed
- **Adaptive Long-Paper Dossier Budget**: raised default dossier excerpt caps from `32k` to `64k` chars for conferences and `96k` chars for archival journals (`src/council/dossier.mjs`), eliminating premature truncation on full-length papers.
- **Clean LaTeX Title Extraction**: added `cleanLatexTitle` in `src/tier0/latex-parser.mjs` to strip display sizing macros (`\Huge`, `\textbf`, `\textit`, `\\`, `\thanks`) while keeping readable titles intact.

## [0.1.0] - 2026-11-28

### Added
- **Living 3D Orthogonal Venue Registry**: 10 publisher compliance bases, 18 domain review souls, and 170 verified venue profiles (162 CS conferences & journals covering 100% of CCF 7th Edition A-tier and all 27 CSRankings areas, plus an 8-journal Life/Clinical Sciences extension pack) with mandatory official URL provenance and 180-day TTL tracking.
- **Tier-0 Deterministic Preflight (`$0.00`)**: 10 local check families including cycle-safe LaTeX `\input` flattening, page/word/reference caps, forbidden package blacklists, mandatory sections, adaptive double/single-blind audits, retracted dataset detection, zero-dependency `statcheck`, static Python/R/Jupyter data-leakage scanning, citation integrity auditing, and compile log diagnostics.
- **Cross-Venue Retargeting (`venuegate diff`)**: deterministic structural migration checklists and target-unique anti-pattern diffs between any two venues.
- **Clean-Room Blind Multi-Seat Council Engine**: SHA-256 anti-injection dossier envelope, zero-excluded 6-point scale (`{-3,-2,-1,+1,+2,+3}`), 10-dimension charter bucket floor (`D_min >= 1`), prose-safe Severity Score Cap, anti-reviewer-shopping ledger, Tier-3 Delta revision wakeup, binomial rubber-stamp detector (`N_min = 14`), prefix-inverted 1+N cache warmup, and 5 hard USD budget circuit breakers.
- **Model-Agnostic BYOK & Local Ollama Providers**: OpenAI, Anthropic, Gemini, DeepSeek, OpenRouter, `$0` Ollama serial KV reuse, and deterministic `$0` Mock demo provider.
- **Interactive Editorial HTML Report & Zero-Leak SVG Badge**: light/dark toggle with zero `innerHTML` sinks.
- **Cross-Host Skill & Pure-Copy Installer**: zero-symlink installation for Antigravity and Claude Code.
