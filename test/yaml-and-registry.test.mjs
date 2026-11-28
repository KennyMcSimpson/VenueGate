import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseYaml,
  stringifyYaml,
  YamlParseError,
  loadRegistry,
  findVenue,
  listVenues,
  validateRegistry,
  hasUnsafePathTraits,
  resolveContainedPath
} from '../src/index.mjs';

describe('Zero-dependency YAML parser & serializer', () => {
  it('parses nested mappings, block/flow sequences, scalars, comments, and block text', () => {
    const sample = `
# Top comment
id: test-venue
limit: 9
ratio: 0.25
active: true
optional: null
tags: [ml, "double-blind", 'open-review']
meta: { a: 1, b: "x: y" }
notes:
  - first item # trailing comment
  - key: nested
    val: 42
block: |
  line one
  line two
`;
    const out = parseYaml(sample);
    assert.equal(out.id, 'test-venue');
    assert.equal(out.limit, 9);
    assert.equal(out.ratio, 0.25);
    assert.equal(out.active, true);
    assert.equal(out.optional, null);
    assert.deepEqual(out.tags, ['ml', 'double-blind', 'open-review']);
    assert.deepEqual(out.meta, { a: 1, b: 'x: y' });
    assert.equal(out.notes[0], 'first item');
    assert.deepEqual(out.notes[1], { key: 'nested', val: 42 });
    assert.equal(out.block, 'line one\nline two');

    const roundTrip = parseYaml(stringifyYaml({ id: 'rt', nums: [1, 2, 3], nested: { ok: true } }));
    assert.deepEqual(roundTrip, { id: 'rt', nums: [1, 2, 3], nested: { ok: true } });
  });

  it('negative control: rejects tabs, prototype pollution across block/flow/sequence forms, and malformed YAML syntax', () => {
    assert.throws(() => parseYaml('a:\n\tb: 1\n'), YamlParseError);
    assert.throws(() => parseYaml('__proto__:\n  polluted: true\n'), YamlParseError);
    assert.throws(() => parseYaml('constructor: bad\n'), YamlParseError);
    // P0-4: flow mappings and sequence-item mappings must also reject prototype keys
    assert.throws(() => parseYaml('meta: { __proto__: { polluted: true } }\n'), YamlParseError);
    assert.throws(() => parseYaml('meta: { constructor: 1 }\n'), YamlParseError);
    assert.throws(() => parseYaml('items:\n  - __proto__: 1\n'), YamlParseError);
    assert.throws(() => parseYaml('items:\n  - prototype: bad\n'), YamlParseError);
    assert.equal(({}).polluted, undefined);

    // P2-1: unclosed flow brackets & trailing garbage after quoted strings
    assert.throws(() => parseYaml('tags: [a, b\n'), YamlParseError);
    assert.throws(() => parseYaml('meta: { a: 1\n'), YamlParseError);
    assert.throws(() => parseYaml('title: "hello" trailing_garbage\n'), YamlParseError);

    // P2-1: block scalar chomp indicators + serializer escaping & nested arrays
    const chomped = parseYaml('a: |-\n  line1\n  line2\nb: >-\n  fold1\n  fold2\n');
    assert.equal(chomped.a, 'line1\nline2');
    assert.equal(chomped.b, 'fold1 fold2');
    const serialized = stringifyYaml({ 'a: b': 1, matrix: [[1, 2], [3, 4]] });
    assert.deepEqual(parseYaml(serialized), { 'a: b': 1, matrix: [[1, 2], [3, 4]] });
    // R2-P2-1: quoted mapping key inside sequence item round-trips cleanly
    const seqQuoted = stringifyYaml([{ 'a: b': 1 }, { plain: 'x: y' }]);
    assert.deepEqual(parseYaml(seqQuoted), [{ 'a: b': 1 }, { plain: 'x: y' }]);
  });

  it('path-safety rejects mixed-slash UNC, dangling junctions/symlinks, and allows ..foo filenames', () => {
    assert.equal(hasUnsafePathTraits('/\\127.0.0.1\\c$'), 'unc_network_path');
    assert.equal(hasUnsafePathTraits('\\/127.0.0.1/c$'), 'unc_network_path');
    assert.equal(hasUnsafePathTraits('\\\\?\\C:\\Windows'), 'windows_device_prefix');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-path-'));
    // Legitimate filename starting with two dots inside workspace must be allowed (P2-8)
    const okDotFile = resolveContainedPath(tmpDir, '..hidden-notes.tex');
    assert.ok(okDotFile.endsWith('..hidden-notes.tex'));
    // Traversal outside workspace must throw
    assert.throws(() => resolveContainedPath(tmpDir, '../outside.tex'));

    // R2-P1-2: dangling symlink/junction pointing to a non-existent external directory must throw
    const box = path.join(tmpDir, 'box');
    fs.mkdirSync(box, { recursive: true });
    const ghostOutside = path.join(tmpDir, 'ghost-outside-dir-does-not-exist');
    const danglingLink = path.join(box, 'dangling-link');
    fs.symlinkSync(ghostOutside, danglingLink, process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => resolveContainedPath(box, 'dangling-link/evil.txt'), /Dangling symlink|escapes workspace root/);
  });
});

describe('Living 3D Orthogonal Venue Registry (170 verified venues)', () => {
  const registry = loadRegistry();

  it('loads all 170 verified venues (162 CS core + 8 life-med pack), 10 publishers, and 18 souls with zero errors', () => {
    const stats = registry.stats();
    assert.equal(stats.total, 170);
    assert.equal(stats.csCore, 162);
    assert.equal(stats.packs, 8);
    assert.equal(stats.publishers, 10);
    assert.equal(stats.souls, 18);
    assert.ok(stats.ccf2026A >= 90, `Expected >=90 CCF-2026 A venues, got ${stats.ccf2026A}`);
    assert.ok(stats.csrankingsCovered >= 75, `Expected >=75 CSRankings venues, got ${stats.csrankingsCovered}`);

    const validation = validateRegistry(registry, { now: '2026-11-28T00:00:00Z' });
    assert.equal(validation.ok, true, `Validation errors: ${validation.errors.join('; ')}`);
    assert.equal(validation.warnings.length, 0);
  });

  it('reflects verified 2025-2026 CCF 7th Edition and institutional shifts accurately', () => {
    assert.equal(findVenue(registry, 'iclr').rankings.ccf_2026, 'A');
    assert.equal(findVenue(registry, 'ndss').rankings.ccf_2026, 'A');
    assert.equal(findVenue(registry, 'ieee-tmm').rankings.ccf_2026, 'A');
    assert.equal(findVenue(registry, 'hpdc').rankings.ccf_2026, 'A');
    assert.equal(findVenue(registry, 'ijcai').rankings.ccf_2026, 'B');
    assert.equal(findVenue(registry, 'wine').rankings.ccf_2026, 'B');
    assert.equal(findVenue(registry, 'usenix-atc').id, 'acm-sigops-atc');
    assert.equal(findVenue(registry, 'ICLR 2026').id, 'iclr');
    assert.equal(findVenue(registry, 'iclr2026').hard_gates.page_limit, 9);
    assert.equal(findVenue(registry, 'ieee-tse').hard_gates.blinding, 'single_blind');
    assert.equal(findVenue(registry, 'icassp').hard_gates.blinding, 'single_blind');
    assert.equal(findVenue(registry, 'interspeech').hard_gates.blinding, 'double_blind');
    assert.equal(findVenue(registry, 'ieee-tro').hard_gates.blinding, 'soft_double_blind');
  });

  it('negative control: flags expired provenance TTL when clock advances past 180 days', () => {
    const futureCheck = validateRegistry(registry, { now: '2028-01-01T00:00:00Z' });
    assert.equal(futureCheck.warnings.length, 170);
  });

  it('filters venues cleanly by kind, CCF tier, and domain query, and rejects punctuation-only lookup', () => {
    const ccfA = listVenues(registry, { ccf: 'A' });
    assert.ok(ccfA.length >= 90);
    assert.ok(ccfA.every((v) => v.rankings.ccf_2026 === 'A'));
    const journals = listVenues(registry, { kind: 'journal' });
    assert.equal(journals.length, 67); // 59 CS journals + 8 life-med pack journals
    assert.equal(findVenue(registry, '---'), null);
    assert.equal(findVenue(registry, ''), null);
  });
});
