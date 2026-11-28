# Security & Privacy Policy

## Local-First, Zero-Telemetry Architecture

- **Tier-0 preflight (`check`)**, **retargeting (`diff`)**, **registry lookup (`list`/`info`/`doctor`)**, and **`demo`** run 100% locally with zero network calls and zero telemetry.
- **API keys** for BYOK cloud providers (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `OPENROUTER_API_KEY`) are read strictly from process environment variables and are never written to disk, reports, or ledgers.
- **Confidential unpublished manuscripts**:
  - Prefer `$0` local Ollama (`--model ollama/<model>`) or zero-data-retention enterprise APIs.
  - Free-tier endpoints (`gemini-free/*`) are blocked by default unless the caller explicitly passes `--confirm-non-confidential`.
  - HTML reports (`--html`) embed only structured findings and metrics — never raw manuscript text — and are rendered with zero `innerHTML`/`outerHTML`/`document.write` sinks.
- **Anti-injection**: manuscript excerpts are stripped of forged envelope tags and bounded by a SHA-256-derived delimiter (`<<<DOSSIER <hash16> BEGIN/END>>>`).
- **Safe filesystem boundaries**: VenueGate uses zero delete APIs in production code, zero `shell: true` execution, zero symlinks in the plugin installer, and strict path containment for `\input` flattening.

## Reporting a Vulnerability

Please open a private security advisory on GitHub rather than posting unpatched exploits in public issues.
