---
name: venuegate
description: Zero-daemon living academic venue registry (170+ verified CS conferences & journals + life-med pack), $0 deterministic Desk-Reject preflight, cross-venue retargeting diff, and blind multi-seat peer-review engine with mathematical score caps and hard USD budget ceilings.
---

# VenueGate Skill

Use this skill whenever the user asks to:
- Launch the interactive local **Review Studio** (`venuegate studio`) for a guided drop-paper -> auto-match venue -> review -> prioritized revision checklist workflow;
- **Auto-match the best target venues** across 170 CS conferences and journals (`venuegate match <manuscript.tex>`) when unsure where to submit;
- Check a LaTeX paper draft for **Desk-Reject risks** against a specific CS conference or journal (NeurIPS, ICLR, ICML, CVPR, ACL/ARR, OSDI, SOSP, SIGCOMM, IEEE S&P, USENIX Security, ICSE, FSE, POPL, CHI, RSS, ICRA, STOC, IEEE TPAMI, IEEE TMI, Nature, etc.);
- Compare submission rules or plan a **resubmission / retargeting migration** between two venues (`diff --from A --to B`);
- Look up up-to-date 2025-2026 venue policies (page caps, blinding posture, mandatory sections, AI disclosure rules, rebuttal/revision rules, CCF-2026 & CSRankings status);
- Run a **blind multi-seat peer review** with SHA-256 anti-injection envelopes, 10-dimension charter floor (`D_min >= 1`), Severity Score Caps, and hard USD budget caps (`--dry-run` first, or `$0` local Ollama / deterministic `--demo`).

## Resolving `<pluginRoot>` Dynamically

Never hardcode machine-specific paths. Locate the VenueGate CLI relative to this `SKILL.md` file:
- `<pluginRoot>` is the grandparent directory of this `skills/venuegate/SKILL.md` file (i.e. `../..`).
- The CLI entry point is `<pluginRoot>/bin/venuegate.mjs` (or global `venuegate` if installed via npm).

## Standard Operating Workflow

0. **Launch Interactive Local Studio or Auto-Match Best Venues (`$0.00`)**:
   ```bash
   node "<pluginRoot>/bin/venuegate.mjs" studio --port 43925
   node "<pluginRoot>/bin/venuegate.mjs" match "<manuscript.tex>" [--kind all|conference|journal] [--top 6] [--json]
   ```
   - Use `match` when the user drops a paper (`.tex`, `.zip`, `.tar.gz`, `.pdf`, `.docx`, `.md`, `.ipynb`, `.html`, `.rtf`) without knowing the best target conference or journal.
   - Use `studio` when the user wants a calm visual browser workflow to drop files or project archives, pick/match a venue, check off revision items, and compare retargeting diffs.

1. **Always start at Tier 0 (`$0.00`, zero LLM tokens)**:
   ```bash
   node "<pluginRoot>/bin/venuegate.mjs" check "<manuscript.tex>" --venue <venue-id> [--bib "<refs.bib>"] [--code "<code-dir>"] [--json]
   ```
   - Catches page/word overflows, forbidden LaTeX packages (e.g., AAAI blacklist), missing mandatory sections (`Limitations`, `Ethics`, `Open Science`, `Data Availability`, `Highlights`), double-blind leaks vs accidental single-blind anonymization, retracted CV datasets, `statcheck` p-value errors, and static Python/R data leakage (`fit_transform` before split, slice/subject leakage).
   - If `earlyExitHold` is `true`, stop and report all `BLOCKER` findings to the user before spending any LLM tokens.

2. **Cross-Venue Retargeting (`diff`)**:
   ```bash
   node "<pluginRoot>/bin/venuegate.mjs" diff <from-venue> <to-venue>
   ```
   - Outputs an exact structural migration checklist (template, columns, page-count policy, blinding flip, AI disclosure move, conference-to-journal extension rules, and new fatal anti-patterns).

3. **Estimate Cost Before Paid Multi-Seat Review (`--dry-run`)**:
   ```bash
   node "<pluginRoot>/bin/venuegate.mjs" review "<manuscript.tex>" --venue <venue-id> --tier standard --model <provider/model> --dry-run
   ```
   - Always preview expected vs worst-case 0%-cache USD bounds first.
   - Supported providers: `mock/deterministic` (`$0`), `ollama/<model>` (`$0` local private), `openai/*`, `anthropic/*`, `gemini/*`, `deepseek/*`, `openrouter/*`.
   - API keys are read strictly from environment variables and never persisted to disk.

4. **Generate Interactive Single-File HTML Report & Readiness Badge**:
   - Append `--html "<report.html>" --badge "<badge.svg>"` to `check`, `review`, or `demo`.

5. **Inspect Registry & Freshness**:
   ```bash
   node "<pluginRoot>/bin/venuegate.mjs" list --ccf A
   node "<pluginRoot>/bin/venuegate.mjs" info <venue-id>
   node "<pluginRoot>/bin/venuegate.mjs" doctor
   node "<pluginRoot>/bin/venuegate.mjs" sync [--online]
   ```
