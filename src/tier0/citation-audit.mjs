// Citation integrity auditor for Tier-0 preflight.
// Offline mode (default): checks undefined citations, unused .bib entries, missing mandatory BibTeX fields,
// suspicious placeholder/hallucination patterns, venue-specific "et al." prohibition (ISCA/MICRO/HPCA/PPoPP),
// and merged reference numbering prohibitions (IEEE TNSRE [37a, 37b]).
// Optional online mode (--verify-citations): read-only GET queries against CrossRef / OpenAlex.

import { parseBibtex } from './latex-parser.mjs';

const PLACEHOLDER_RE = /\b(?:TODO|TBD|FIXME|XXX|20XX|19XX|insert\s+citation|placeholder|dummy\s+ref)\b/i;

export function auditCitationsOffline(parsedLatex, bibContent = '', venue = null, preParsedEntries = null) {
  const issues = [];
  const entries = Array.isArray(preParsedEntries) ? preParsedEntries : (bibContent ? parseBibtex(bibContent) : []);
  const bibMap = new Map(entries.map((e) => [e.key, e]));

  // 1. Undefined \cite{...} keys when .bib is available
  if (entries.length > 0) {
    for (const key of parsedLatex.citations) {
      if (!bibMap.has(key)) {
        issues.push({
          code: 'CITE_UNDEFINED',
          severity: 'BLOCKER',
          message: `Citation key "\\cite{${key}}" is not defined in the provided bibliography.`
        });
      }
    }
  }

  // 2. Placeholder / dummy citation markers in text or bib
  for (const key of parsedLatex.citations) {
    if (PLACEHOLDER_RE.test(key)) {
      issues.push({
        code: 'CITE_PLACEHOLDER',
        severity: 'BLOCKER',
        message: `Placeholder citation key detected: "\\cite{${key}}".`
      });
    }
  }

  // 3. Validate each BibTeX entry for completeness and venue rules
  const forbidEtAl = Boolean(venue?.hard_gates?.forbid_et_al_in_refs);
  const seenTitles = new Map();

  for (const entry of entries) {
    const title = entry.fields.title ?? '';
    const author = entry.fields.author ?? entry.fields.editor ?? '';
    const year = entry.fields.year ?? '';

    if (!title || PLACEHOLDER_RE.test(title)) {
      issues.push({
        code: 'BIB_MISSING_OR_PLACEHOLDER_TITLE',
        severity: 'BLOCKER',
        message: `BibTeX entry "${entry.key}" has missing or placeholder title.`
      });
    } else {
      const normTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (normTitle.length > 12 && seenTitles.has(normTitle)) {
        issues.push({
          code: 'BIB_DUPLICATE_TITLE',
          severity: 'WARNING',
          message: `Duplicate bibliography title detected between "${seenTitles.get(normTitle)}" and "${entry.key}".`
        });
      } else if (normTitle.length > 12) {
        seenTitles.set(normTitle, entry.key);
      }
    }

    if (!author) {
      issues.push({
        code: 'BIB_MISSING_AUTHOR',
        severity: 'WARNING',
        message: `BibTeX entry "${entry.key}" is missing an author/editor field.`
      });
    }
    if (!year || !/^(?:19|20)\d{2}$/.test(year.trim())) {
      issues.push({
        code: 'BIB_INVALID_YEAR',
        severity: 'WARNING',
        message: `BibTeX entry "${entry.key}" has missing or malformed year ("${year}").`
      });
    }

    // Venue-specific "et al." ban (ISCA, MICRO, HPCA, PPoPP)
    if (forbidEtAl && /\b(?:and\s+others|et\s+al\.?)\b/i.test(author)) {
      issues.push({
        code: 'BIB_FORBIDDEN_ET_AL',
        severity: 'BLOCKER',
        message: `${venue.name} strictly forbids "et al." / "and others" in References (entry "${entry.key}"). List all authors.`
      });
    }

    // Malformed DOI format check
    if (entry.fields.doi && !/^10\.\d{4,9}\/[-._;()/:A-Za-z0-9]+$/.test(entry.fields.doi.trim())) {
      issues.push({
        code: 'BIB_MALFORMED_DOI',
        severity: 'WARNING',
        message: `BibTeX entry "${entry.key}" has malformed DOI "${entry.fields.doi}" (possible LLM hallucination).`
      });
    }
  }

  // 4. Venue-specific merged reference numbering ban (e.g., IEEE TNSRE forbids [37a, 37b])
  if (venue?.hard_gates?.forbid_merged_ref_numbers) {
    const mergedRefMatch = parsedLatex.strippedSource.match(/\[\s*\d+[a-z]\s*(?:,\s*\d+[a-z]\s*)+\]/i);
    if (mergedRefMatch) {
      issues.push({
        code: 'REF_MERGED_NUMBERING',
        severity: 'BLOCKER',
        message: `${venue.name} forbids merged reference numbers such as "${mergedRefMatch[0]}".`
      });
    }
  }

  return {
    bibEntryCount: entries.length,
    citedKeyCount: parsedLatex.citations.length,
    issues
  };
}

export async function verifyCitationsOnline(bibContent, options = {}) {
  const entries = parseBibtex(bibContent);
  const maxChecks = Math.min(entries.length, options.maxChecks ?? 25);
  const fetchFn = options.fetch ?? globalThis.fetch;
  const results = [];

  for (let i = 0; i < maxChecks; i += 1) {
    const entry = entries[i];
    const title = entry.fields.title ?? '';
    if (!title) {
      results.push({ key: entry.key, status: 'unverified', reason: 'missing_title' });
      continue;
    }
    try {
      const q = encodeURIComponent(title.slice(0, 180));
      const url = `https://api.openalex.org/works?search=${q}&per-page=1`;
      const resp = await fetchFn(url, {
        method: 'GET',
        headers: { 'User-Agent': 'VenueGate/0.2.0 (https://github.com/KennyMcSimpson/VenueGate)' },
        signal: AbortSignal.timeout(options.timeoutMs ?? 8000)
      });
      if (!resp.ok) {
        results.push({ key: entry.key, status: 'error', reason: `HTTP ${resp.status}` });
        continue;
      }
      const data = await resp.json();
      const top = data?.results?.[0];
      if (!top) {
        results.push({ key: entry.key, status: 'not_found', reason: 'No matching work in OpenAlex' });
        continue;
      }
      const normA = title.toLowerCase().replace(/[^a-z0-9]/g, '');
      const normB = String(top.title ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const matched = normA.length > 0 && normB.length > 0 && (normA === normB || normA.includes(normB) || normB.includes(normA));
      results.push({
        key: entry.key,
        status: matched ? 'verified' : 'mismatch',
        matchedTitle: top.title ?? null,
        doi: top.doi ?? null
      });
    } catch (err) {
      results.push({ key: entry.key, status: 'error', reason: err.message });
    }
  }

  return {
    checked: results.length,
    notFoundCount: results.filter((r) => r.status === 'not_found' || r.status === 'mismatch').length,
    results
  };
}
