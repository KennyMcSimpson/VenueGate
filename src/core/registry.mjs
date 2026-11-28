// Three-dimensional orthogonal Venue Registry loader, resolver, search & cross-venue diff engine.
// Layer 1: publishers/*.yaml  (100% official_policy compliance baselines)
// Layer 2: souls/*.yaml       (official_rubric + community_heuristic review souls)
// Layer 3: venues/**/*.yaml   (thin edition-versioned venue/track deltas with provenance & TTL)
// Optional packs: packs/**/*.yaml (e.g., life-med CNS/clinical extension pack)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_REGISTRY_ROOT = path.resolve(__dirname, '..', '..', 'registry');

function isPlainObject(val) {
  return val !== null && typeof val === 'object' && !Array.isArray(val);
}

function deepMerge(base, override) {
  if (override === undefined) return structuredClone(base);
  if (override === null || !isPlainObject(override) || !isPlainObject(base)) {
    return structuredClone(override);
  }
  const out = structuredClone(base);
  for (const [key, val] of Object.entries(override)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    if (Array.isArray(val)) {
      out[key] = structuredClone(val);
    } else if (isPlainObject(val) && isPlainObject(out[key])) {
      out[key] = deepMerge(out[key], val);
    } else if (val !== undefined) {
      out[key] = structuredClone(val);
    }
  }
  return out;
}

function walkYamlFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkYamlFiles(full));
    } else if (entry.isFile() && (entry.name.endsWith('.yaml') || entry.name.endsWith('.yml'))) {
      results.push(full);
    }
  }
  return results;
}

function loadYamlDirMap(dir, rootDir) {
  const map = new Map();
  for (const file of walkYamlFiles(dir)) {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = parseYaml(raw);
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    if (!parsed || typeof parsed !== 'object' || !parsed.id) {
      throw new Error(`Registry file missing required "id": ${rel}`);
    }
    if (map.has(parsed.id)) {
      throw new Error(`Duplicate registry id "${parsed.id}" in ${rel}`);
    }
    map.set(parsed.id, { data: parsed, file: rel });
  }
  return map;
}

function resolvePublisherChain(pubId, publishersMap, seen = new Set()) {
  if (!pubId) return {};
  if (seen.has(pubId)) {
    throw new Error(`Circular publisher inheritance detected at "${pubId}"`);
  }
  const entry = publishersMap.get(pubId);
  if (!entry) {
    throw new Error(`Unknown publisher base "${pubId}"`);
  }
  seen.add(pubId);
  const parent = entry.data.extends ? resolvePublisherChain(entry.data.extends, publishersMap, seen) : {};
  const merged = deepMerge(parent, entry.data);
  delete merged.extends;
  return merged;
}

function resolveSoulChain(soulIds, soulsMap) {
  const ids = Array.isArray(soulIds) ? soulIds : (soulIds ? [soulIds] : []);
  let merged = {
    review_dimensions: [],
    what_wins: [],
    fatal_anti_patterns: [],
    domain_method_checks: [],
    heuristic_flags: []
  };
  for (const sid of ids) {
    const entry = soulsMap.get(sid);
    if (!entry) {
      throw new Error(`Unknown soul base "${sid}"`);
    }
    const d = entry.data;
    merged = {
      ...deepMerge(merged, d),
      review_dimensions: dedupeList([...(merged.review_dimensions ?? []), ...(d.review_dimensions ?? [])]),
      what_wins: dedupeList([...(merged.what_wins ?? []), ...(d.what_wins ?? [])]),
      fatal_anti_patterns: dedupeList([...(merged.fatal_anti_patterns ?? []), ...(d.fatal_anti_patterns ?? [])]),
      domain_method_checks: dedupeList([...(merged.domain_method_checks ?? []), ...(d.domain_method_checks ?? [])]),
      heuristic_flags: dedupeList([...(merged.heuristic_flags ?? []), ...(d.heuristic_flags ?? [])])
    };
  }
  return merged;
}

function dedupeList(items) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const key = typeof item === 'string' ? item : JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

export function loadRegistry(options = {}) {
  const rootDir = path.resolve(options.registryRoot ?? DEFAULT_REGISTRY_ROOT);
  const includePacks = options.includePacks !== false;

  const publishers = loadYamlDirMap(path.join(rootDir, 'publishers'), rootDir);
  const souls = loadYamlDirMap(path.join(rootDir, 'souls'), rootDir);
  const venues = new Map();
  const aliasIndex = new Map();

  const venueFiles = [
    ...walkYamlFiles(path.join(rootDir, 'venues')),
    ...(includePacks ? walkYamlFiles(path.join(rootDir, 'packs')) : [])
  ];

  for (const file of venueFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = parseYaml(raw);
    const rel = path.relative(rootDir, file).replace(/\\/g, '/');
    const isPack = rel.startsWith('packs/');
    const packName = isPack ? rel.split('/')[1] : 'cs-core';
    // Support both single-venue files and multi-venue catalog files (venues: [...])
    const records = Array.isArray(parsed.venues) ? parsed.venues : [parsed];
    for (const rec of records) {
      if (!rec || !rec.id) {
        throw new Error(`Venue record missing "id" in ${rel}`);
      }
      const id = String(rec.id).toLowerCase();
      if (venues.has(id)) {
        throw new Error(`Duplicate venue id "${id}" in ${rel}`);
      }
      const pubResolved = resolvePublisherChain(rec.publisher, publishers);
      const rawSouls = rec.souls ?? rec.soul;
      const soulIds = Array.isArray(rawSouls) ? rawSouls : (rawSouls ? [rawSouls] : []);
      const soulResolved = resolveSoulChain(soulIds, souls);

      const resolved = {
        id,
        name: rec.name ?? id.toUpperCase(),
        full_name: rec.full_name ?? rec.name ?? id,
        kind: rec.kind ?? 'conference', // conference | journal | rolling_system
        domain: rec.domain ?? 'cs-general',
        pack: packName,
        tier: rec.tier ?? 'A',
        aliases: (rec.aliases ?? []).map((a) => String(a)),
        rankings: {
          ccf_2022: rec.rankings?.ccf_2022 ?? null,
          ccf_2026: rec.rankings?.ccf_2026 ?? null,
          csrankings: rec.rankings?.csrankings ?? null,
          icore_2026: rec.rankings?.icore_2026 ?? null
        },
        publisher_id: rec.publisher ?? null,
        soul_ids: soulIds,
        hard_gates: deepMerge(pubResolved.hard_gates ?? {}, rec.hard_gates ?? {}),
        ai_policy: deepMerge(pubResolved.ai_policy ?? {}, rec.ai_policy ?? {}),
        review_process: deepMerge(pubResolved.review_process ?? {}, rec.review_process ?? {}),
        rubric: deepMerge(soulResolved.rubric ?? {}, rec.rubric ?? {}),
        soul: {
          review_dimensions: dedupeList([...(rec.soul_delta?.review_dimensions ?? []), ...(soulResolved.review_dimensions ?? [])]),
          what_wins: dedupeList([...(rec.soul_delta?.what_wins ?? []), ...(soulResolved.what_wins ?? [])]),
          fatal_anti_patterns: dedupeList([...(rec.soul_delta?.fatal_anti_patterns ?? []), ...(soulResolved.fatal_anti_patterns ?? [])]),
          domain_method_checks: dedupeList([...(rec.soul_delta?.domain_method_checks ?? []), ...(soulResolved.domain_method_checks ?? [])]),
          heuristic_flags: dedupeList([...(rec.soul_delta?.heuristic_flags ?? []), ...(soulResolved.heuristic_flags ?? [])]),
          delta_notes: rec.soul_delta?.notes ?? []
        },
        openreview_venue_id: rec.openreview_venue_id ?? null,
        provenance: {
          edition_verified: rec.provenance?.edition_verified ? String(rec.provenance.edition_verified) : null,
          verified_at: rec.provenance?.verified_at ?? null,
          verification_method: rec.provenance?.verification_method ?? 'official_cfp',
          confidence: rec.provenance?.confidence ?? 'verified',
          ttl_days: Number(rec.provenance?.ttl_days ?? 180),
          sources: Array.isArray(rec.provenance?.sources) ? rec.provenance.sources : []
        },
        source_file: rel
      };

      venues.set(id, resolved);
      aliasIndex.set(id, id);
      const nameKey = resolved.name.toLowerCase();
      if (!aliasIndex.has(nameKey)) aliasIndex.set(nameKey, id);
      for (const alias of resolved.aliases) {
        const ak = alias.toLowerCase();
        if (!aliasIndex.has(ak)) aliasIndex.set(ak, id);
      }
    }
  }

  return {
    rootDir,
    publishers,
    souls,
    venues,
    aliasIndex,
    stats() {
      const all = [...venues.values()];
      const csCore = all.filter((v) => v.pack === 'cs-core');
      return {
        total: all.length,
        csCore: csCore.length,
        packs: all.length - csCore.length,
        conferences: all.filter((v) => v.kind === 'conference' || v.kind === 'rolling_system').length,
        journals: all.filter((v) => v.kind === 'journal').length,
        publishers: publishers.size,
        souls: souls.size,
        ccf2026A: all.filter((v) => v.rankings.ccf_2026 === 'A').length,
        csrankingsCovered: all.filter((v) => Boolean(v.rankings.csrankings)).length
      };
    }
  };
}

function normalizeLookupKey(query) {
  return String(query ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/(?:202[4-9]|2030)$/, '')
    .replace(/-+$/, '');
}

export function findVenue(registry, query) {
  if (!query) return null;
  const exact = String(query).trim().toLowerCase();
  if (registry.aliasIndex.has(exact)) {
    return registry.venues.get(registry.aliasIndex.get(exact));
  }
  const normalized = normalizeLookupKey(query);
  if (registry.aliasIndex.has(normalized)) {
    return registry.venues.get(registry.aliasIndex.get(normalized));
  }
  const compact = normalized.replace(/[^a-z0-9]/g, '');
  if (!compact) return null;
  for (const [alias, id] of registry.aliasIndex.entries()) {
    if (alias.replace(/[^a-z0-9]/g, '') === compact) {
      return registry.venues.get(id);
    }
  }
  return null;
}

export function listVenues(registry, filter = {}) {
  let list = [...registry.venues.values()];
  if (typeof filter.kind === 'string' && filter.kind) list = list.filter((v) => v.kind === filter.kind);
  if (typeof filter.domain === 'string' && filter.domain) list = list.filter((v) => v.domain.toLowerCase().includes(filter.domain.toLowerCase()));
  if (typeof filter.pack === 'string' && filter.pack) list = list.filter((v) => v.pack === filter.pack);
  if (typeof filter.ccf === 'string' && filter.ccf) list = list.filter((v) => v.rankings.ccf_2026 === filter.ccf.toUpperCase());
  if (typeof filter.tier === 'string' && filter.tier) list = list.filter((v) => v.tier.toUpperCase() === filter.tier.toUpperCase());
  if (typeof filter.query === 'string' && filter.query) {
    const q = filter.query.toLowerCase();
    list = list.filter((v) =>
      v.id.includes(q) ||
      v.name.toLowerCase().includes(q) ||
      v.full_name.toLowerCase().includes(q) ||
      v.domain.toLowerCase().includes(q) ||
      v.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }
  return list.sort((a, b) => a.id.localeCompare(b.id));
}

export function diffVenues(registry, fromQuery, toQuery) {
  const from = typeof fromQuery === 'string' ? findVenue(registry, fromQuery) : fromQuery;
  const to = typeof toQuery === 'string' ? findVenue(registry, toQuery) : toQuery;
  if (!from) throw new Error(`Unknown source venue: ${fromQuery}`);
  if (!to) throw new Error(`Unknown target venue: ${toQuery}`);

  const changes = [];
  const actions = [];

  const compareField = (category, label, a, b, actionFn) => {
    const sa = JSON.stringify(a ?? null);
    const sb = JSON.stringify(b ?? null);
    if (sa !== sb) {
      changes.push({ category, field: label, from: a ?? null, to: b ?? null });
      if (actionFn) {
        const msg = actionFn(a, b);
        if (msg) actions.push(msg);
      }
    }
  };

  compareField('format', 'template', from.hard_gates.template, to.hard_gates.template, (a, b) =>
    `Switch LaTeX/document template from "${a ?? 'unspecified'}" to "${b ?? 'unspecified'}".`
  );
  compareField('format', 'columns', from.hard_gates.columns, to.hard_gates.columns, (a, b) =>
    `Re-layout manuscript from ${a ?? 'unspecified'}-column to ${b ?? 'unspecified'}-column format.`
  );
  compareField('length', 'page_limit', from.hard_gates.page_limit, to.hard_gates.page_limit, (a, b) =>
    b ? `Adjust body length from ${a ?? 'unbounded'} to ${b} pages (policy: ${to.hard_gates.page_count_policy ?? 'body_only'}).`
      : `Target venue has no strict page cap (previous limit: ${a} pages); ensure archival completeness.`
  );
  compareField(
    'length',
    'page_count_policy',
    from.hard_gates.page_count_policy ?? 'body_only',
    to.hard_gates.page_count_policy ?? 'body_only',
    (a, b) => `Verify page-count boundary: "${a}" -> "${b}".`
  );
  compareField('length', 'word_limit', from.hard_gates.word_limit, to.hard_gates.word_limit, (a, b) =>
    b ? `Target enforces a ${b}-word limit (previously ${a ?? 'none'}).` : null
  );
  compareField('blinding', 'anonymity', from.hard_gates.blinding, to.hard_gates.blinding, (a, b) => {
    const aStrictDouble = a && !a.startsWith('single_blind') && !a.startsWith('author_optional') && (a.includes('double') || a === 'triple_blind');
    const bIsSingleDefault = b && (b === 'single_blind' || b.startsWith('single_blind_optional') || b.startsWith('author_optional'));
    const bStrictDouble = b && !b.startsWith('single_blind') && !b.startsWith('author_optional') && (b.includes('double') || b === 'triple_blind');
    if (b === 'single_blind' && aStrictDouble) {
      return `Target "${to.name}" is STRICT SINGLE-BLIND: restore author names, affiliations, and acknowledgments.`;
    }
    if (bIsSingleDefault && aStrictDouble) {
      return `Target "${to.name}" defaults to SINGLE-BLIND (${b}): restore author names/affiliations unless explicitly opting into double-blind.`;
    }
    if (bStrictDouble && (!a || a.startsWith('single_blind'))) {
      return `Target "${to.name}" is ${b.toUpperCase()}: strip author names, affiliations, grant numbers, PDF metadata, and convert self-citations to third person.`;
    }
    return `Update blinding posture from "${a}" to "${b}".`;
  });
  compareField('blinding', 'preprint_anonymity_window', from.hard_gates.preprint_anonymity_window, to.hard_gates.preprint_anonymity_window, (a, b) =>
    b && b !== 'none' ? `Target enforces preprint anonymity window (${b}); freeze non-anonymous arXiv updates/promotion.` : null
  );
  compareField('ai_policy', 'disclosure_location', from.ai_policy.disclosure_location, to.ai_policy.disclosure_location, (a, b) =>
    `Move/update Generative AI disclosure to "${b ?? 'venue-specified section'}" (was "${a ?? 'none'}").`
  );
  compareField('review', 'rebuttal', from.review_process.rebuttal, to.review_process.rebuttal, (a, b) =>
    b === false || b === 'none'
      ? `Target "${to.name}" has NO interactive rebuttal — eliminate every ambiguity in the initial draft.`
      : `Prepare for target rebuttal/revision flow: "${b}".`
  );
  compareField('review', 'major_revision', from.review_process.major_revision, to.review_process.major_revision);
  compareField('citations', 'forbid_et_al_in_refs', from.hard_gates.forbid_et_al_in_refs, to.hard_gates.forbid_et_al_in_refs, (a, b) =>
    b ? `Expand all "et al." author lists in References (strictly forbidden at ${to.name}).` : null
  );

  // Required sections diff
  const fromReq = new Set(from.hard_gates.mandatory_sections ?? []);
  const toReq = new Set(to.hard_gates.mandatory_sections ?? []);
  const addedSections = [...toReq].filter((s) => !fromReq.has(s));
  const removedSections = [...fromReq].filter((s) => !toReq.has(s));
  if (addedSections.length > 0) {
    changes.push({ category: 'sections', field: 'added_mandatory_sections', from: [...fromReq], to: [...toReq] });
    actions.push(`Add mandatory sections/artifacts for ${to.name}: ${addedSections.join(', ')}.`);
  }

  // Forbidden LaTeX packages diff
  const fromForbid = new Set(from.hard_gates.forbidden_packages ?? []);
  const toForbid = new Set(to.hard_gates.forbidden_packages ?? []);
  const newlyForbidden = [...toForbid].filter((p) => !fromForbid.has(p));
  if (newlyForbidden.length > 0) {
    changes.push({ category: 'packages', field: 'newly_forbidden_packages', from: [...fromForbid], to: [...toForbid] });
    actions.push(`Remove newly forbidden LaTeX packages for ${to.name}: ${newlyForbidden.join(', ')}.`);
  }

  // Conference -> Journal extension policy warning
  if (from.kind !== 'journal' && to.kind === 'journal') {
    const ext = to.hard_gates.conference_extension_policy ?? to.review_process.conference_extension_policy;
    if (ext) {
      changes.push({ category: 'extension', field: 'conference_to_journal_policy', from: null, to: ext });
      actions.push(`Conference-to-Journal transition (${from.name} -> ${to.name}): ${ext}`);
    }
  }

  // Soul anti-patterns unique to target
  const fromAnti = new Set(from.soul.fatal_anti_patterns);
  const newAntiPatterns = to.soul.fatal_anti_patterns.filter((p) => !fromAnti.has(p));

  return {
    from: { id: from.id, name: from.name, full_name: from.full_name, kind: from.kind, domain: from.domain },
    to: { id: to.id, name: to.name, full_name: to.full_name, kind: to.kind, domain: to.domain },
    changeCount: changes.length,
    changes,
    addedSections,
    removedSections,
    newlyForbiddenPackages: newlyForbidden,
    targetUniqueAntiPatterns: newAntiPatterns,
    migrationChecklist: actions
  };
}

export function validateRegistry(registry, options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const errors = [];
  const warnings = [];

  for (const venue of registry.venues.values()) {
    if (!venue.full_name) errors.push(`${venue.id}: missing full_name`);
    if (!venue.publisher_id) errors.push(`${venue.id}: missing publisher base`);
    if (venue.soul_ids.length === 0) errors.push(`${venue.id}: missing soul base`);
    if (!venue.provenance?.sources || venue.provenance.sources.length === 0) {
      errors.push(`${venue.id}: provenance.sources must contain at least one official URL`);
    } else {
      for (const src of venue.provenance.sources) {
        const url = typeof src === 'string' ? src : src?.url;
        if (!url || !/^https?:\/\//i.test(url)) {
          errors.push(`${venue.id}: invalid provenance URL "${url}"`);
        }
      }
    }
    if (!venue.provenance?.verified_at) {
      errors.push(`${venue.id}: missing provenance.verified_at`);
    } else {
      const verifiedDate = new Date(venue.provenance.verified_at);
      if (Number.isNaN(verifiedDate.getTime())) {
        errors.push(`${venue.id}: invalid provenance.verified_at "${venue.provenance.verified_at}"`);
      } else {
        const ageDays = Math.floor((now.getTime() - verifiedDate.getTime()) / (86400 * 1000));
        if (ageDays > venue.provenance.ttl_days) {
          warnings.push(`${venue.id}: provenance expired (${ageDays}d > TTL ${venue.provenance.ttl_days}d)`);
        }
      }
    }
    if (venue.soul.fatal_anti_patterns.length < 2) {
      errors.push(`${venue.id}: must have at least 2 fatal_anti_patterns after soul resolution`);
    }
  }

  return {
    ok: errors.length === 0,
    checkedCount: registry.venues.size,
    errors,
    warnings
  };
}
