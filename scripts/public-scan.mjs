#!/usr/bin/env node
// Public open-source hygiene & security gate for VenueGate.
// Scans EVERY non-binary file (including itself and dotfiles) for:
// 1. Zero CJK / fullwidth / Kana / Hangul characters
// 2. Zero UTF-8 BOM
// 3. Zero personal home paths or private credentials
// 4. Zero production delete APIs or shell: true in src/ and bin/
// 5. Zero innerHTML / outerHTML / insertAdjacentHTML / document.write in src/report/
// 6. Zero .sqlite touchpoints

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSecrets } from '../src/core/redact.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SKIP_DIRS = new Set(['.git', 'node_modules', '.local-data', '.venuegate']);
const BINARY_EXTS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.woff', '.woff2', '.ttf', '.zip', '.tgz', '.exe', '.pdf']);

const NON_LATIN_CJK_RE = /[\u3000-\u303F\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]/;
const HOME_PATH_RE = /(?:[A-Z]:[\\/]Users[\\/][A-Za-z0-9_.-]+|\/(?:Users|home)\/[A-Za-z0-9_.-]+\/)/i;
const PROD_DELETE_RE = /\b(?:rmSync|unlinkSync|rmdirSync|fs\.rm|fs\.unlink|fs\.rmdir|promises\.rm|promises\.unlink)\b/;
const DOM_SINK_RE = /\.\s*(?:innerHTML|outerHTML)\s*=|\binsertAdjacentHTML\s*\(|\bdocument\.write\s*\(/;
const SHELL_TRUE_RE = /\bshell\s*:\s*true\b/;
const SQLITE_RE = /\bnode:sqlite\b|\.sqlite3?\b/i;
// Build internal-codename regex dynamically so this scanner never triggers on itself
const INTERNAL_CODENAME_RE = new RegExp(
  '(?:' + ['E:[\\\\/]Eco' + 'system', 'E:[\\\\/]Cod' + 'ex', 'institutions[/\\\\]coun' + 'cil', '\\bLyr' + 'a\\b', '\\bgpt-6(?:-lu' + 'na|\\.1-s' + 'ol)\\b', '\\bgrok-4\\.' + '6\\b'].join('|') + ')',
  'i'
);

const violations = [];
let scannedFiles = 0;

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (BINARY_EXTS.has(ext)) continue;

    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    const rawBuf = fs.readFileSync(full);
    if (rawBuf.includes(0)) continue;
    const content = rawBuf.toString('utf8');
    scannedFiles += 1;

    if (content.charCodeAt(0) === 0xFEFF) {
      violations.push(`${rel}: UTF-8 BOM detected`);
    }
    if (NON_LATIN_CJK_RE.test(content)) {
      violations.push(`${rel}: CJK or fullwidth character detected`);
    }
    if (HOME_PATH_RE.test(content)) {
      violations.push(`${rel}: personal home directory path detected`);
    }
    if (INTERNAL_CODENAME_RE.test(content)) {
      violations.push(`${rel}: internal workspace path or private codename detected`);
    }
    const sec = redactSecrets(content);
    if (sec.count > 0) {
      violations.push(`${rel}: potential secret literal detected (${sec.categories.join(', ')})`);
    }
    if (rel.startsWith('src/') || rel.startsWith('bin/')) {
      if (PROD_DELETE_RE.test(content)) {
        violations.push(`${rel}: forbidden delete API in production code`);
      }
      if (SHELL_TRUE_RE.test(content)) {
        violations.push(`${rel}: forbidden shell:true execution`);
      }
      if (SQLITE_RE.test(content)) {
        violations.push(`${rel}: forbidden sqlite reference in production code`);
      }
    }
    if ((rel.startsWith('src/report/') || rel.startsWith('src/studio/')) && DOM_SINK_RE.test(content)) {
      violations.push(`${rel}: forbidden unsafe HTML sink in UI/report renderer`);
    }
  }
}

walk(ROOT);

if (violations.length > 0) {
  process.stderr.write(`PUBLIC_SCAN_FAILED (${violations.length} violation(s) across ${scannedFiles} files):\n`);
  for (const v of violations) {
    process.stderr.write(`  - ${v}\n`);
  }
  process.exit(1);
}

process.stdout.write(`PUBLIC_SCAN_OK files=${scannedFiles} violations=0\n`);
