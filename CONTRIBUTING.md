# Contributing to VenueGate (Community Venue Registry)

We welcome pull requests adding new conferences, journals, and annual edition updates to the **Living 3D Venue Registry**.

## Adding a New Venue in ~25 Lines of YAML

1. Choose the appropriate publisher base in `registry/publishers/` and domain review soul(s) in `registry/souls/`.
2. Add your venue delta entry under `registry/venues/<domain>.yaml` (or under `registry/packs/` for non-CS disciplines).
3. Include **at least one official URL** in `provenance.sources` (official Call for Papers, Author Guidelines, or publisher portal) along with `edition_verified` and ISO `verified_at`.
4. Add venue-specific `soul_delta.fatal_anti_patterns` only for quirks unique to this venue (keep shared traits in `registry/souls/`).

## 4-Gate Automated CI Checks

Every PR must pass `npm run check`:
1. **Public Hygiene Scan (`scripts/public-scan.mjs`)**: pure English, UTF-8 without BOM, zero personal paths or secrets, zero unsafe APIs.
2. **Schema & Provenance Gate (`scripts/verify-registry.mjs`)**: valid YAML, valid inheritance references, valid `https://` provenance URLs, and fresh TTL.
3. **Negative-Control Mutation Gate**: proves deterministic Tier-0 desk-reject checks fire on injected violations without false-positiving compliant manuscripts.
4. **Cross-Venue Discrimination Gate**: ensures distinct domain profiles do not collapse into generic boilerplate (>60% anti-pattern overlap fails CI).
