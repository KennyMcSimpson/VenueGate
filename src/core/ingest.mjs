// Zero-dependency multi-format manuscript & archive ingestion engine.
// Supported formats (100% pure Node >= 22 ESM + node:zlib, zero temp files, zero delete APIs):
//   - Archives: .zip (Overleaf/arXiv/code bundles), .tar.gz / .tgz / .tar (arXiv e-print sources)
//   - Rich docs: .pdf (exact page count + ToUnicode CMap & FlateDecode text extraction + optional PATH pdftotext fallback),
//                .docx (Word OOXML document + footnotes + core title), .ipynb (Jupyter markdown + Python code cells),
//                .html / .htm, .rtf
//   - Plain/TeX: .tex, .latex, .md, .markdown, .txt, .rst, .bib, .log, .py, .r
// Security invariants:
//   - Zip-Slip / Tar-Slip rejection via isZipSlipEntry() on every archive member
//   - Overlapping localHeaderOffset ZIP bomb rejection + nested rich-doc count & shared cumulative byte budget
//   - Hard Zip-Bomb protection via node:zlib maxOutputLength, per-entry cap, total extracted cap, and header ops cap
//   - Strictly linear O(n) HTML, RTF, DOCX XML, and PDF stream scanners (zero catastrophic regex backtracking)
//   - Cycle-safe in-memory \input/\include flattener (never touches disk)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { isZipSlipEntry } from './path-safety.mjs';
import {
  extractBalancedMacroCalls,
  isUnsafeTexIncludePath,
  maskVerbatimEnvironments,
  stripLatexComments
} from '../tier0/latex-parser.mjs';

export const SUPPORTED_INGEST_EXTENSIONS = Object.freeze([
  '.tex', '.latex', '.zip', '.tar.gz', '.tgz', '.tar',
  '.pdf', '.docx', '.md', '.markdown', '.txt', '.rst',
  '.html', '.htm', '.rtf', '.ipynb', '.bib', '.log', '.py', '.r'
]);

const MAX_ARCHIVE_ENTRIES = 512;
const MAX_TAR_HEADER_OPS = 1024;
const MAX_TAR_META_HEADER_BYTES = 64 * 1024;
const MAX_SINGLE_ENTRY_BYTES = 4 * 1024 * 1024;     // 4 MiB per uncompressed member
const MAX_TOTAL_EXTRACTED_BYTES = 20 * 1024 * 1024; // 20 MiB cumulative uncompressed budget
const MAX_NESTED_RICH_DOCS = 4;
const MAX_PDF_STREAM_BYTES = 4 * 1024 * 1024;
const MAX_CMAP_ENTRIES = 65536;
const MAX_GZIP_TAR_BYTES = 32 * 1024 * 1024;
const MAX_CODE_FILES = 24;
const MAX_CODE_BYTES_TOTAL = 512 * 1024;
const MAX_INCLUDE_EXPANSIONS = 64;

const TEXT_TEX_EXTS = new Set(['.tex', '.latex', '.ltx']);
const PLAIN_DOC_EXTS = new Set(['.md', '.markdown', '.txt', '.rst']);
const CODE_EXTS = new Set(['.py', '.r']);
const PDF_NUM_STICKY_RE = /-?\d+(?:\.\d+)?/y;
const RTF_SKIP_DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object',
  'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf',
  'listtable', 'listoverridetable', 'revtbl', 'rsidtbl', 'mmathPr', 'themedata', 'colorschememapping', 'datastore'
]);

function lowerExt(name) {
  const lower = String(name ?? '').toLowerCase().trim();
  if (lower.endsWith('.tar.gz')) return '.tar.gz';
  return path.posix.extname(lower.replace(/\\/g, '/'));
}

function safePosixBasename(rawName) {
  const norm = String(rawName ?? 'file.txt').replace(/\\/g, '/');
  return path.posix.basename(norm) || 'file.txt';
}

function shouldSkipArchivePath(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const parts = norm.split('/').filter(Boolean);
  if (parts.length === 0) return true;
  for (const part of parts) {
    const lp = part.toLowerCase();
    if (lp === '__macosx' || lp === '.git' || lp === 'node_modules' || lp === '.venv' || lp === '__pycache__') {
      return true;
    }
  }
  const base = parts[parts.length - 1];
  if (base.startsWith('._')) return true;
  return false;
}

function isUsefulArchiveMember(relPath, mode) {
  const lower = relPath.toLowerCase();
  if (mode === 'docx') {
    return lower === 'word/document.xml' || lower === 'word/footnotes.xml' || lower === 'word/endnotes.xml' || lower === 'docprops/core.xml';
  }
  const ext = lowerExt(lower);
  return TEXT_TEX_EXTS.has(ext) ||
    PLAIN_DOC_EXTS.has(ext) ||
    CODE_EXTS.has(ext) ||
    ext === '.bib' ||
    ext === '.log' ||
    ext === '.ipynb' ||
    ext === '.html' ||
    ext === '.htm' ||
    ext === '.rtf' ||
    ext === '.pdf' ||
    ext === '.docx';
}

// --- 1. Pure Zero-Dependency ZIP Parser (Zip-Slip, Overlap-Bomb & Zip-Bomb guards) ---
export function parseZipArchive(buffer, options = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const mode = options.mode ?? 'project';
  const budget = options.budget ?? { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };
  const warnings = [];
  const files = new Map();

  if (buf.length < 22) {
    throw new Error('Invalid ZIP archive: file is smaller than the minimum ZIP header.');
  }

  // Locate End of Central Directory (0x06054b50) backwards while verifying exact comment length
  const minOffset = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let pos = buf.length - 22; pos >= minOffset; pos -= 1) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(pos + 20);
      if (pos + 22 + commentLen === buf.length) {
        eocdPos = pos;
        break;
      }
    }
  }
  if (eocdPos === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory record not found.');
  }

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);

  if (totalEntries === 0xFFFF || cdSize === 0xFFFFFFFF || cdOffset === 0xFFFFFFFF) {
    throw new Error('ZIP64 archives (>4 GiB or >65,535 entries) are not supported.');
  }
  if (cdOffset + cdSize > eocdPos) {
    throw new Error('Corrupt ZIP archive: Central Directory bounds exceed file length.');
  }

  let cursor = cdOffset;
  let inspected = 0;
  const seenLocalOffsets = new Set();
  const maxEntries = Math.min(totalEntries, MAX_ARCHIVE_ENTRIES);
  if (totalEntries > MAX_ARCHIVE_ENTRIES) {
    warnings.push(`Archive contains ${totalEntries} entries; inspecting the first ${MAX_ARCHIVE_ENTRIES} entries.`);
  }

  while (inspected < maxEntries && cursor + 46 <= cdOffset + cdSize) {
    if (buf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Corrupt ZIP archive: invalid Central Directory file header signature.');
    }
    const flags = buf.readUInt16LE(cursor + 8);
    const method = buf.readUInt16LE(cursor + 10);
    const compressedSize = buf.readUInt32LE(cursor + 20);
    const uncompressedSize = buf.readUInt32LE(cursor + 24);
    const nameLen = buf.readUInt16LE(cursor + 28);
    const extraLen = buf.readUInt16LE(cursor + 30);
    const commentLen = buf.readUInt16LE(cursor + 32);
    const localHeaderOffset = buf.readUInt32LE(cursor + 42);

    const headerEnd = cursor + 46 + nameLen + extraLen + commentLen;
    if (headerEnd > cdOffset + cdSize) {
      throw new Error('Corrupt ZIP archive: Central Directory entry extends past directory end.');
    }

    const rawName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString((flags & 0x0800) ? 'utf8' : 'latin1');
    cursor = headerEnd;
    inspected += 1;

    if (!rawName || rawName.endsWith('/') || rawName.endsWith('\\')) continue;
    const normName = rawName.replace(/\\/g, '/').replace(/^\.\//, '');

    if (isZipSlipEntry(rawName) || isZipSlipEntry(normName)) {
      warnings.push(`Blocked unsafe archive path (Zip-Slip): ${rawName.slice(0, 80)}`);
      continue;
    }
    if (shouldSkipArchivePath(normName)) continue;
    if (!isUsefulArchiveMember(normName, mode)) continue;

    // Reject overlapping local headers (Fifield overlapping ZIP amplification bombs)
    if (seenLocalOffsets.has(localHeaderOffset)) {
      warnings.push(`Blocked overlapping ZIP local header (potential zip-bomb): ${normName}`);
      continue;
    }
    seenLocalOffsets.add(localHeaderOffset);

    if ((flags & 0x0001) !== 0) {
      warnings.push(`Skipped password-encrypted archive member: ${normName}`);
      continue;
    }
    if (method !== 0 && method !== 8) {
      warnings.push(`Skipped unsupported compression method (${method}) for: ${normName}`);
      continue;
    }
    if (uncompressedSize > MAX_SINGLE_ENTRY_BYTES) {
      warnings.push(`Skipped oversized archive member (>4 MiB): ${normName}`);
      continue;
    }
    if (budget.remainingBytes <= 0) {
      warnings.push('Reached 20 MiB cumulative extracted safety cap; skipping remaining members.');
      break;
    }

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      warnings.push(`Skipped member with invalid local header: ${normName}`);
      continue;
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) {
      warnings.push(`Skipped truncated archive member: ${normName}`);
      continue;
    }

    const compressedSlice = buf.subarray(dataStart, dataEnd);
    let outBuf;
    try {
      const remainingBudget = Math.min(MAX_SINGLE_ENTRY_BYTES, budget.remainingBytes);
      if (method === 0) {
        if (compressedSlice.length > remainingBudget) {
          warnings.push(`Skipped member exceeding extraction budget: ${normName}`);
          continue;
        }
        outBuf = Buffer.from(compressedSlice);
      } else {
        outBuf = zlib.inflateRawSync(compressedSlice, { maxOutputLength: remainingBudget });
      }
    } catch (err) {
      warnings.push(`Blocked or failed decompression for ${normName}: ${err.code === 'ERR_BUFFER_TOO_LARGE' ? 'exceeded zip-bomb memory limit' : err.message}`);
      continue;
    }

    budget.remainingBytes = Math.max(0, budget.remainingBytes - outBuf.length);
    files.set(normName, outBuf);
  }

  return { files, warnings };
}

// --- 2. Pure Zero-Dependency TAR / TAR.GZ Parser (arXiv e-print source tarballs) ---
function parseTarOctal(buf, start, len) {
  const raw = buf.subarray(start, start + len).toString('ascii').replace(/\0.*$/, '').trim();
  if (!raw) return 0;
  const val = parseInt(raw, 8);
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

export function parseTarArchive(buffer, isGzipped = false, options = {}) {
  let tarBuf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const budget = options.budget ?? { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };
  const warnings = [];
  const files = new Map();

  if (isGzipped || (tarBuf.length >= 2 && tarBuf[0] === 0x1f && tarBuf[1] === 0x8b)) {
    try {
      tarBuf = zlib.gunzipSync(tarBuf, { maxOutputLength: MAX_GZIP_TAR_BYTES });
    } catch (err) {
      throw new Error(`Failed to decompress gzip archive: ${err.code === 'ERR_BUFFER_TOO_LARGE' ? 'exceeds 32 MiB decompressed safety limit' : err.message}`);
    }
  }

  let offset = 0;
  let inspected = 0;
  let headerOps = 0;
  let nextLongName = null;

  while (offset + 512 <= tarBuf.length && inspected < MAX_ARCHIVE_ENTRIES && headerOps < MAX_TAR_HEADER_OPS) {
    const header = tarBuf.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    headerOps += 1;
    const namePart = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefixPart = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const size = parseTarOctal(header, 124, 12);
    const typeflag = String.fromCharCode(header[156]);
    const dataStart = offset + 512;
    const dataEnd = dataStart + size;
    const nextOffset = dataStart + Math.ceil(size / 512) * 512;

    if (dataEnd > tarBuf.length) {
      warnings.push('Truncated TAR member detected at end of archive.');
      break;
    }

    if (typeflag === 'L' || typeflag === 'x' || typeflag === 'g') {
      if (size > MAX_TAR_META_HEADER_BYTES) {
        warnings.push(`Blocked oversized TAR metadata header (${size} bytes).`);
        offset = nextOffset;
        nextLongName = null;
        continue;
      }
      if (typeflag === 'L') {
        nextLongName = tarBuf.subarray(dataStart, dataEnd).toString('utf8').replace(/\0.*$/, '');
      } else if (typeflag === 'x') {
        const paxText = tarBuf.subarray(dataStart, dataEnd).toString('utf8');
        const pm = paxText.match(/\d+\s+path=([^\n]+)/);
        if (pm) nextLongName = pm[1];
      }
      offset = nextOffset;
      continue;
    }

    const rawName = nextLongName ?? (prefixPart ? `${prefixPart}/${namePart}` : namePart);
    nextLongName = null;
    offset = nextOffset;
    inspected += 1;

    if (typeflag !== '0' && typeflag !== '\0') continue; // Regular files only (blocks symlinks/hardlinks/devices)
    const normName = rawName.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normName || normName.endsWith('/')) continue;

    if (isZipSlipEntry(rawName) || isZipSlipEntry(normName)) {
      warnings.push(`Blocked unsafe TAR member path: ${rawName.slice(0, 80)}`);
      continue;
    }
    if (shouldSkipArchivePath(normName)) continue;
    if (!isUsefulArchiveMember(normName, 'project')) continue;
    if (size > MAX_SINGLE_ENTRY_BYTES) {
      warnings.push(`Skipped oversized TAR member (>4 MiB): ${normName}`);
      continue;
    }
    if (size > budget.remainingBytes) {
      warnings.push('Reached 20 MiB cumulative extracted safety cap; skipping remaining TAR members.');
      break;
    }

    budget.remainingBytes = Math.max(0, budget.remainingBytes - size);
    files.set(normName, Buffer.from(tarBuf.subarray(dataStart, dataEnd)));
  }

  if (headerOps >= MAX_TAR_HEADER_OPS) {
    warnings.push(`TAR header operation limit (${MAX_TAR_HEADER_OPS}) reached; stopping archive scan.`);
  }

  return { files, warnings };
}

// --- 3. Pure Zero-Dependency DOCX Extractor (Linear O(n) OOXML scanner) ---
function decodeXmlEntities(text) {
  return String(text ?? '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const cp = parseInt(hex, 16);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF)
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const cp = parseInt(dec, 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF)
        ? String.fromCodePoint(cp)
        : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractWordXmlParagraphs(xmlText) {
  const src = String(xmlText ?? '');
  const paras = [];
  let pos = 0;

  while (pos < src.length) {
    const pStart = src.indexOf('<w:p', pos);
    if (pStart === -1) break;
    const afterTag = src[pStart + 4];
    if (afterTag !== '>' && afterTag !== ' ' && afterTag !== '\t' && afterTag !== '\n' && afterTag !== '\r' && afterTag !== '/') {
      pos = pStart + 4;
      continue;
    }
    const openEnd = src.indexOf('>', pStart + 4);
    if (openEnd === -1) break;
    if (src[openEnd - 1] === '/') {
      pos = openEnd + 1;
      continue;
    }
    const pClose = src.indexOf('</w:p>', openEnd + 1);
    if (pClose === -1) break;

    const inner = src.slice(openEnd + 1, pClose);
    pos = pClose + 6;

    // Strictly linear <w:pStyle> lookup (avoids O(n^2) backtracking on repeated unclosed tags)
    let style = '';
    const psIdx = inner.indexOf('<w:pStyle');
    if (psIdx !== -1) {
      const psEnd = inner.indexOf('>', psIdx + 9);
      if (psEnd !== -1 && psEnd - psIdx < 512) {
        const styleMatch = inner.slice(psIdx, psEnd).match(/w:val="([^"]{1,64})"/i);
        if (styleMatch) style = styleMatch[1].toLowerCase();
      }
    }

    // Linear scan for <w:t ...>...</w:t>, <w:tab/>, and <w:br/> / <w:cr/>
    const runs = [];
    let c = 0;
    while (c < inner.length) {
      const lt = inner.indexOf('<w:', c);
      if (lt === -1) break;
      const gt = inner.indexOf('>', lt + 3);
      if (gt === -1) break;
      const tagHead = inner.slice(lt + 3, gt);
      if (tagHead.startsWith('tab')) {
        runs.push('    ');
        c = gt + 1;
      } else if (tagHead.startsWith('br') || tagHead.startsWith('cr')) {
        runs.push('\n');
        c = gt + 1;
      } else if (tagHead === 't' || tagHead.startsWith('t ')) {
        if (inner[gt - 1] === '/') {
          c = gt + 1;
        } else {
          const tClose = inner.indexOf('</w:t>', gt + 1);
          if (tClose === -1) break;
          runs.push(decodeXmlEntities(inner.slice(gt + 1, tClose)));
          c = tClose + 6;
        }
      } else {
        c = gt + 1;
      }
    }

    const line = runs.join('').replace(/[ \t]+/g, ' ').trim();
    if (!line) continue;

    if (style === 'title') {
      paras.push(`# ${line}`);
    } else if (style === 'heading1' || style === 'heading 1') {
      paras.push(`## ${line}`);
    } else if (style === 'heading2' || style === 'heading 2' || style === 'heading3' || style === 'heading 3') {
      paras.push(`### ${line}`);
    } else {
      paras.push(line);
    }
  }
  return paras;
}

export function extractDocxText(buffer, options = {}) {
  const budget = options.budget ?? { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };
  const { files, warnings } = parseZipArchive(buffer, { mode: 'docx', budget });
  const docBuf = files.get('word/document.xml') ?? [...files.entries()].find(([k]) => k.toLowerCase() === 'word/document.xml')?.[1];
  if (!docBuf) {
    throw new Error('Invalid .docx file: missing word/document.xml.');
  }

  let titleHint = '';
  const coreBuf = files.get('docProps/core.xml') ?? [...files.entries()].find(([k]) => k.toLowerCase() === 'docprops/core.xml')?.[1];
  if (coreBuf) {
    const coreXml = coreBuf.toString('utf8');
    const tOpen = coreXml.search(/<dc:title\b[^>]*>/i);
    if (tOpen !== -1) {
      const gt = coreXml.indexOf('>', tOpen);
      const tClose = coreXml.toLowerCase().indexOf('</dc:title>', gt + 1);
      if (gt !== -1 && tClose !== -1) {
        titleHint = decodeXmlEntities(coreXml.slice(gt + 1, tClose)).replace(/\s+/g, ' ').trim();
      }
    }
  }

  const paras = extractWordXmlParagraphs(docBuf.toString('utf8'));
  const footBuf = files.get('word/footnotes.xml') ?? [...files.entries()].find(([k]) => k.toLowerCase() === 'word/footnotes.xml')?.[1];
  if (footBuf) {
    const footParas = extractWordXmlParagraphs(footBuf.toString('utf8'));
    if (footParas.length > 0) {
      paras.push('## Footnotes', ...footParas);
    }
  }

  if (titleHint && (paras.length === 0 || !paras[0].toLowerCase().includes(titleHint.toLowerCase().slice(0, 20)))) {
    paras.unshift(`# ${titleHint}`);
  }

  return {
    text: paras.join('\n\n'),
    titleHint,
    warnings
  };
}

// --- 4. Pure Zero-Dependency PDF Page Counter & Text Extractor (ToUnicode CMap + FlateDecode + linear BT/ET) ---
function decodePdfLiteralString(raw) {
  const bytes = [];
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\' && i + 1 < raw.length) {
      const next = raw[i + 1];
      if (next === 'n') { bytes.push(0x0a); i += 1; continue; }
      if (next === 'r') { bytes.push(0x0d); i += 1; continue; }
      if (next === 't') { bytes.push(0x09); i += 1; continue; }
      if (next === 'b') { bytes.push(0x08); i += 1; continue; }
      if (next === 'f') { bytes.push(0x0c); i += 1; continue; }
      if (next === '(' || next === ')' || next === '\\') { bytes.push(next.charCodeAt(0)); i += 1; continue; }
      if (next === '\r' || next === '\n') {
        i += 1;
        if (next === '\r' && raw[i + 1] === '\n') i += 1;
        continue;
      }
      if (/[0-7]/.test(next)) {
        let oct = next;
        let k = i + 2;
        while (k < raw.length && oct.length < 3 && /[0-7]/.test(raw[k])) {
          oct += raw[k];
          k += 1;
        }
        bytes.push(parseInt(oct, 8) & 0xff);
        i = k - 1;
        continue;
      }
    }
    bytes.push(raw.charCodeAt(i) & 0xff);
  }
  return Buffer.from(bytes);
}

function decodePdfBytesToString(buf, cmap) {
  if (!buf || buf.length === 0) return '';
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < buf.length; i += 2) {
      out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
    }
    return out;
  }
  if (cmap && cmap.map && cmap.map.size > 0) {
    let mapped = '';
    let hits = 0;
    let total = 0;
    const step = cmap.has2Byte && buf.length % 2 === 0 ? 2 : 1;
    for (let i = 0; i < buf.length; i += step) {
      const code = step === 2 ? ((buf[i] << 8) | buf[i + 1]) : buf[i];
      total += 1;
      if (cmap.map.has(code)) {
        mapped += cmap.map.get(code);
        hits += 1;
      } else if (step === 1 && code >= 32 && code <= 126) {
        mapped += String.fromCharCode(code);
      }
    }
    if (total > 0 && hits / total >= 0.35) return mapped;
  }
  return buf.toString('latin1');
}

function decodeHexToUnicode(hex) {
  const clean = String(hex ?? '').replace(/\s+/g, '');
  if (!clean || !/^[0-9A-Fa-f]+$/.test(clean)) return '';
  if (clean.length % 4 === 0 && clean.length >= 4) {
    let out = '';
    for (let i = 0; i < clean.length; i += 4) {
      const unit = parseInt(clean.slice(i, i + 4), 16);
      if (Number.isFinite(unit)) out += String.fromCharCode(unit);
    }
    return out;
  }
  if (clean.length === 2) {
    return String.fromCharCode(parseInt(clean, 16));
  }
  return '';
}

function safeFromCodePoint(cp) {
  if (!Number.isFinite(cp) || cp < 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return '';
  return String.fromCodePoint(cp);
}

function parseToUnicodeCMap(text, targetMap) {
  if (targetMap.map.size >= MAX_CMAP_ENTRIES) return;
  let has2Byte = targetMap.has2Byte;

  // Linear scan for beginbfchar ... endbfchar blocks
  let pos = 0;
  while (pos < text.length && targetMap.map.size < MAX_CMAP_ENTRIES) {
    const start = text.indexOf('beginbfchar', pos);
    if (start === -1) break;
    const end = text.indexOf('endbfchar', start + 11);
    if (end === -1) break;
    const blk = text.slice(start + 11, end);
    pos = end + 9;
    const pairRe = /<([0-9A-Fa-f]{1,8})>\s*<([0-9A-Fa-f]{1,32})>/g;
    let m;
    while ((m = pairRe.exec(blk)) !== null && targetMap.map.size < MAX_CMAP_ENTRIES) {
      if (m[1].length >= 4) has2Byte = true;
      const src = parseInt(m[1], 16);
      const dst = decodeHexToUnicode(m[2]);
      if (Number.isFinite(src) && dst) targetMap.map.set(src, dst);
    }
  }

  // Linear scan for beginbfrange ... endbfrange blocks (handles multi-char ligatures & validates code points)
  pos = 0;
  while (pos < text.length && targetMap.map.size < MAX_CMAP_ENTRIES) {
    const start = text.indexOf('beginbfrange', pos);
    if (start === -1) break;
    const end = text.indexOf('endbfrange', start + 12);
    if (end === -1) break;
    const blk = text.slice(start + 12, end);
    pos = end + 10;
    const rRe = /<([0-9A-Fa-f]{1,8})>\s*<([0-9A-Fa-f]{1,8})>\s*<([0-9A-Fa-f]{1,32})>/g;
    let m;
    while ((m = rRe.exec(blk)) !== null && targetMap.map.size < MAX_CMAP_ENTRIES) {
      if (m[1].length >= 4) has2Byte = true;
      const rangeStart = parseInt(m[1], 16);
      const rangeEnd = parseInt(m[2], 16);
      if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart > rangeEnd || rangeEnd - rangeStart > 512) {
        continue;
      }
      const dstHex = m[3];
      if (dstHex.length > 4 && dstHex.length % 4 === 0) {
        // Multi-character UTF-16BE ligature (e.g., <00660069> -> "fi"): increment only the trailing 16-bit code unit
        const prefixStr = decodeHexToUnicode(dstHex.slice(0, -4));
        let tailUnit = parseInt(dstHex.slice(-4), 16);
        for (let c = rangeStart; c <= rangeEnd && targetMap.map.size < MAX_CMAP_ENTRIES; c += 1) {
          const ch = safeFromCodePoint(tailUnit);
          if (ch) targetMap.map.set(c, prefixStr + ch);
          tailUnit += 1;
        }
      } else {
        let dstCode = parseInt(dstHex, 16);
        for (let c = rangeStart; c <= rangeEnd && targetMap.map.size < MAX_CMAP_ENTRIES; c += 1) {
          const ch = safeFromCodePoint(dstCode);
          if (ch) targetMap.map.set(c, ch);
          dstCode += 1;
        }
      }
    }
  }
  targetMap.has2Byte = has2Byte;
}

function isPdfTokenBoundary(ch) {
  return !ch || /[\s()<>[\]{}/%]/.test(ch);
}

function findNextPdfKeyword(text, kw, fromIdx) {
  let pos = fromIdx;
  while (pos < text.length) {
    const idx = text.indexOf(kw, pos);
    if (idx === -1) return -1;
    const before = idx > 0 ? text[idx - 1] : ' ';
    const after = idx + kw.length < text.length ? text[idx + kw.length] : ' ';
    if (isPdfTokenBoundary(before) && isPdfTokenBoundary(after)) {
      return idx;
    }
    pos = idx + kw.length;
  }
  return -1;
}

function extractTextFromPdfStream(streamText, cmap) {
  const parts = [];
  let scanPos = 0;

  while (scanPos < streamText.length) {
    const btIdx = findNextPdfKeyword(streamText, 'BT', scanPos);
    if (btIdx === -1) break;
    const etIdx = findNextPdfKeyword(streamText, 'ET', btIdx + 2);
    if (etIdx === -1) break; // No closing ET anywhere ahead -> exit in strict O(n)

    const block = streamText.slice(btIdx + 2, etIdx);
    scanPos = etIdx + 2;

    let i = 0;
    const len = block.length;
    const lineTokens = [];
    let hasMoreBlockGt = true;
    while (i < len) {
      if (block[i] === '(') {
        let depth = 0;
        const start = i + 1;
        while (i < len) {
          if (block[i] === '\\') { i += 2; continue; }
          if (block[i] === '(') depth += 1;
          else if (block[i] === ')') {
            depth -= 1;
            if (depth === 0) break;
          }
          i += 1;
        }
        const raw = block.slice(start, i);
        i += 1;
        const tail = block.slice(i, i + 16).trimStart();
        if (/^(?:Tj|'|")/.test(tail)) {
          lineTokens.push(decodePdfBytesToString(decodePdfLiteralString(raw), cmap));
        }
        continue;
      }
      if (block[i] === '<' && block[i + 1] !== '<') {
        if (hasMoreBlockGt) {
          const close = block.indexOf('>', i + 1);
          if (close === -1) {
            hasMoreBlockGt = false;
          } else if (close - i < 2048) {
            const hex = block.slice(i + 1, close).replace(/\s+/g, '');
            i = close + 1;
            const tail = block.slice(i, i + 16).trimStart();
            if (/^(?:Tj|'|")/.test(tail) && /^[0-9A-Fa-f]+$/.test(hex)) {
              lineTokens.push(decodePdfBytesToString(Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex'), cmap));
            }
            continue;
          }
        }
      }
      if (block[i] === '[') {
        // Track exact nested parenthesis depth so "[(Figure 1 (a) [results])]" never terminates early
        let arrEnd = i + 1;
        let parenDepth = 0;
        while (arrEnd < len) {
          if (block[arrEnd] === '\\' && parenDepth > 0) { arrEnd += 2; continue; }
          if (block[arrEnd] === '(') parenDepth += 1;
          else if (block[arrEnd] === ')' && parenDepth > 0) parenDepth -= 1;
          else if (parenDepth === 0 && block[arrEnd] === ']') break;
          arrEnd += 1;
        }
        const arrContent = block.slice(i + 1, arrEnd);
        i = arrEnd + 1;
        const tail = block.slice(i, i + 12).trimStart();
        if (tail.startsWith('TJ')) {
          const itemPieces = [];
          let p = 0;
          let hasMoreArrGt = true;
          while (p < arrContent.length) {
            if (arrContent[p] === '(') {
              let d = 0;
              const s = p + 1;
              while (p < arrContent.length) {
                if (arrContent[p] === '\\') { p += 2; continue; }
                if (arrContent[p] === '(') d += 1;
                else if (arrContent[p] === ')') {
                  d -= 1;
                  if (d === 0) break;
                }
                p += 1;
              }
              itemPieces.push(decodePdfBytesToString(decodePdfLiteralString(arrContent.slice(s, p)), cmap));
              p += 1;
              continue;
            }
            if (arrContent[p] === '<') {
              if (hasMoreArrGt) {
                const c = arrContent.indexOf('>', p + 1);
                if (c === -1) {
                  hasMoreArrGt = false;
                } else {
                  const hex = arrContent.slice(p + 1, c).replace(/\s+/g, '');
                  if (/^[0-9A-Fa-f]+$/.test(hex)) {
                    itemPieces.push(decodePdfBytesToString(Buffer.from(hex.length % 2 ? `${hex}0` : hex, 'hex'), cmap));
                  }
                  p = c + 1;
                  continue;
                }
              }
            }
            // Pre-compiled sticky regex avoids O(n^2) string slicing inside large TJ arrays
            PDF_NUM_STICKY_RE.lastIndex = p;
            const numMatch = PDF_NUM_STICKY_RE.exec(arrContent);
            if (numMatch) {
              if (Number(numMatch[0]) <= -160) itemPieces.push(' ');
              p = PDF_NUM_STICKY_RE.lastIndex;
              continue;
            }
            p += 1;
          }
          lineTokens.push(itemPieces.join(''));
        }
        continue;
      }
      if ((block[i] === 'T' && (block[i + 1] === '*' || block[i + 1] === 'd' || block[i + 1] === 'D')) &&
          (i === 0 || /\s/.test(block[i - 1]))) {
        lineTokens.push('\n');
        i += 2;
        continue;
      }
      i += 1;
    }
    const chunk = lineTokens.join('').replace(/[ \t]+/g, ' ').trim();
    if (chunk) parts.push(chunk);
  }
  return parts.join('\n');
}

function normalizeExtractedPdfText(text) {
  return String(text ?? '')
    .replace(/\uFB00/g, 'ff')
    .replace(/\uFB01/g, 'fi')
    .replace(/\uFB02/g, 'fl')
    .replace(/\uFB03/g, 'ffi')
    .replace(/\uFB04/g, 'ffl')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function readableWordScore(text) {
  const words = String(text ?? '').match(/[A-Za-z]{3,}/g);
  return words ? words.length : 0;
}

function tryOptionalPdftotext(buffer) {
  try {
    const out = execFileSync('pdftotext', ['-enc', 'UTF-8', '-', '-'], {
      input: buffer,
      encoding: 'utf8',
      shell: false,
      windowsHide: true,
      timeout: 8000,
      maxBuffer: 12 * 1024 * 1024,
      stdio: ['pipe', 'pipe', 'ignore']
    });
    return normalizeExtractedPdfText(out);
  } catch {
    return '';
  }
}

export function extractPdfText(buffer, options = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const budget = options.budget ?? { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };
  const allowExternalPdftotext = options.allowExternalPdftotext !== false;
  const warnings = [];
  const headStr = buf.subarray(0, Math.min(1024, buf.length)).toString('latin1');
  if (!headStr.includes('%PDF-')) {
    throw new Error('Invalid PDF file: missing %PDF- header.');
  }

  const latin = buf.toString('latin1');

  const pageMatches = latin.match(/\/Type\s*\/Page(?![A-Za-z0-9_])/g);
  let pageCount = pageMatches ? pageMatches.length : 0;
  if (pageCount === 0) {
    const countMatches = [...latin.matchAll(/\/Type\s*\/Pages\b[\s\S]{0,200}?\/Count\s+(\d+)/g)];
    for (const cm of countMatches) {
      pageCount = Math.max(pageCount, Number(cm[1]) || 0);
    }
  }

  let titleHint = '';
  const titleMatch = latin.match(/\/Title\s*\(((?:\\.|[^\\()])*)\)/);
  if (titleMatch) {
    titleHint = decodePdfBytesToString(decodePdfLiteralString(titleMatch[1]), null).replace(/\s+/g, ' ').trim();
  }

  const decodedStreams = [];
  const cmap = { map: new Map(), has2Byte: false };
  let searchPos = 0;
  while (searchPos < latin.length && budget.remainingBytes > 0) {
    const sIdx = latin.indexOf('stream', searchPos);
    if (sIdx === -1) break;
    const prevCh = sIdx > 0 ? latin[sIdx - 1] : '\n';
    if (/[A-Za-z0-9_]/.test(prevCh)) {
      searchPos = sIdx + 6;
      continue;
    }
    let dataStart = sIdx + 6;
    if (buf[dataStart] === 0x0d && buf[dataStart + 1] === 0x0a) dataStart += 2;
    else if (buf[dataStart] === 0x0a || buf[dataStart] === 0x0d) dataStart += 1;
    else {
      searchPos = sIdx + 6;
      continue;
    }
    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx === -1) break;

    const dictWindow = latin.slice(Math.max(0, sIdx - 512), sIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const isImage = /\/Subtype\s*\/Image\b/.test(dictWindow);
    searchPos = endIdx + 9;
    if (isImage) continue;

    let rawSlice = buf.subarray(dataStart, endIdx);
    while (rawSlice.length > 0 && (rawSlice[rawSlice.length - 1] === 0x0a || rawSlice[rawSlice.length - 1] === 0x0d)) {
      rawSlice = rawSlice.subarray(0, rawSlice.length - 1);
    }
    if (rawSlice.length === 0 || rawSlice.length > MAX_PDF_STREAM_BYTES) continue;

    let contentStr = '';
    if (isFlate) {
      const limit = Math.min(MAX_PDF_STREAM_BYTES, budget.remainingBytes);
      try {
        const inflated = zlib.inflateSync(rawSlice, { maxOutputLength: limit });
        budget.remainingBytes = Math.max(0, budget.remainingBytes - inflated.length);
        contentStr = inflated.toString('latin1');
      } catch {
        try {
          const inflated = zlib.inflateRawSync(rawSlice, { maxOutputLength: limit });
          budget.remainingBytes = Math.max(0, budget.remainingBytes - inflated.length);
          contentStr = inflated.toString('latin1');
        } catch {
          continue;
        }
      }
    } else {
      const sliceLen = Math.min(rawSlice.length, budget.remainingBytes);
      budget.remainingBytes = Math.max(0, budget.remainingBytes - sliceLen);
      contentStr = rawSlice.subarray(0, sliceLen).toString('latin1');
    }

    if (contentStr.includes('beginbfchar') || contentStr.includes('beginbfrange')) {
      parseToUnicodeCMap(contentStr, cmap);
    } else if (contentStr.includes('BT') && (contentStr.includes('Tj') || contentStr.includes('TJ'))) {
      decodedStreams.push(contentStr);
    }
  }

  let extracted = normalizeExtractedPdfText(
    decodedStreams.map((s) => extractTextFromPdfStream(s, cmap)).filter(Boolean).join('\n\n')
  );

  if (allowExternalPdftotext && readableWordScore(extracted) < Math.max(40, pageCount * 25)) {
    const alt = tryOptionalPdftotext(buf);
    if (readableWordScore(alt) > readableWordScore(extracted)) {
      extracted = alt;
    }
  }

  if (readableWordScore(extracted) < 12) {
    warnings.push('PDF appears to be image-only or uses non-standard font encoding with minimal extractable text. For best accuracy, upload the .zip/.tex/.docx source or an OCR-searchable PDF.');
  }

  const prefixLines = [];
  if (pageCount > 0) prefixLines.push(`% venuegate:pages=${pageCount}`);
  if (titleHint && !extracted.toLowerCase().includes(titleHint.toLowerCase().slice(0, 24))) {
    prefixLines.push(`# ${titleHint}`);
  }
  const finalText = prefixLines.length > 0 ? `${prefixLines.join('\n')}\n\n${extracted}` : extracted;

  return {
    text: finalText,
    pageCount: pageCount > 0 ? pageCount : null,
    titleHint,
    warnings
  };
}

// --- 5. Strictly Linear O(n) HTML, RTF & Jupyter Notebook (.ipynb) Extractors ---
const HTML_SKIP_BLOCKS = new Set(['script', 'style', 'noscript', 'svg']);
const HTML_BLOCK_BREAKS = new Set(['p', 'div', 'li', 'tr', 'section', 'article', 'blockquote', 'br', 'h1', 'h2', 'h3', 'h4']);

export function extractHtmlText(rawHtml) {
  const src = String(rawHtml ?? '');
  const lower = src.toLowerCase();
  let titleHint = '';
  const chunks = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const lt = src.indexOf('<', i);
    if (lt === -1) {
      chunks.push(src.slice(i));
      break;
    }
    if (lt > i) chunks.push(src.slice(i, lt));

    const gt = src.indexOf('>', lt + 1);
    if (gt === -1) {
      // Unclosed '<' at tail: no more complete tags exist in document -> strict O(n) termination
      break;
    }

    const rawTag = lower.slice(lt + 1, gt).trim();
    i = gt + 1;

    if (rawTag.startsWith('!--')) {
      const commEnd = src.indexOf('-->', lt + 4);
      if (commEnd === -1) break;
      i = commEnd + 3;
      continue;
    }

    const isClosing = rawTag.startsWith('/');
    const nameMatch = (isClosing ? rawTag.slice(1) : rawTag).match(/^([a-z0-9]+)/);
    const tagName = nameMatch ? nameMatch[1] : '';
    if (!tagName) continue;

    if (!isClosing && HTML_SKIP_BLOCKS.has(tagName)) {
      // Skip to closing </tagName ...> allowing trailing whitespace inside close tag (e.g. </script   >)
      let closePos = i;
      let foundClose = -1;
      const needle = `</${tagName}`;
      while (closePos < len) {
        const idx = lower.indexOf(needle, closePos);
        if (idx === -1) break;
        let k = idx + needle.length;
        while (k < len && /\s/.test(lower[k])) k += 1;
        if (lower[k] === '>') {
          foundClose = k + 1;
          break;
        }
        closePos = idx + needle.length;
      }
      if (foundClose === -1) break;
      i = foundClose;
      continue;
    }

    if (!isClosing && tagName === 'title' && !titleHint) {
      const closeTitle = lower.indexOf('</title', i);
      if (closeTitle !== -1) {
        const endGt = lower.indexOf('>', closeTitle + 7);
        if (endGt !== -1) {
          titleHint = decodeXmlEntities(src.slice(i, closeTitle)).replace(/\s+/g, ' ').trim();
          i = endGt + 1;
          continue;
        }
      }
    }

    if (!isClosing && tagName === 'h1') chunks.push('\n# ');
    else if (!isClosing && tagName === 'h2') chunks.push('\n## ');
    else if (!isClosing && tagName === 'h3') chunks.push('\n### ');
    else if (HTML_BLOCK_BREAKS.has(tagName)) chunks.push('\n');
    else chunks.push(' ');
  }

  let out = decodeXmlEntities(chunks.join(''))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (titleHint && !out.toLowerCase().includes(titleHint.toLowerCase().slice(0, 20))) {
    out = `# ${titleHint}\n\n${out}`;
  }
  return { text: out, titleHint };
}

export function extractRtfText(rawRtf) {
  const src = String(rawRtf ?? '');
  const len = src.length;
  const out = [];
  let i = 0;
  let depth = 0;
  let skipDepth = -1;

  while (i < len) {
    const ch = src[i];
    if (ch === '{') {
      depth += 1;
      i += 1;
      if (skipDepth === -1) {
        // Peek destination group: {\*\...} or {\fonttbl ...}
        let p = i;
        while (p < len && /\s/.test(src[p])) p += 1;
        if (src[p] === '\\') {
          if (src[p + 1] === '*') {
            skipDepth = depth;
          } else {
            let k = p + 1;
            while (k < len && /[A-Za-z]/.test(src[k])) k += 1;
            const word = src.slice(p + 1, k).toLowerCase();
            if (RTF_SKIP_DESTINATIONS.has(word)) {
              skipDepth = depth;
            }
          }
        }
      }
      continue;
    }
    if (ch === '}') {
      if (skipDepth === depth) skipDepth = -1;
      if (depth > 0) depth -= 1;
      i += 1;
      continue;
    }
    if (skipDepth !== -1) {
      if (ch === '\\' && i + 1 < len) i += 2;
      else i += 1;
      continue;
    }
    if (ch === '\\' && i + 1 < len) {
      const next = src[i + 1];
      if (next === '{' || next === '}' || next === '\\') {
        out.push(next);
        i += 2;
        continue;
      }
      if (next === '\'' && i + 3 < len && /[0-9a-fA-F]{2}/.test(src.slice(i + 2, i + 4))) {
        out.push(String.fromCharCode(parseInt(src.slice(i + 2, i + 4), 16)));
        i += 4;
        continue;
      }
      if (next === '~') {
        out.push(' ');
        i += 2;
        continue;
      }
      if (next === '\n' || next === '\r') {
        out.push('\n');
        i += 2;
        continue;
      }
      if (/[A-Za-z]/.test(next)) {
        let k = i + 1;
        while (k < len && /[A-Za-z]/.test(src[k])) k += 1;
        const word = src.slice(i + 1, k);
        let numStart = k;
        if (src[k] === '-') k += 1;
        while (k < len && /[0-9]/.test(src[k])) k += 1;
        const numStr = src.slice(numStart, k);
        if (src[k] === ' ') k += 1;

        if (word === 'par') out.push('\n\n');
        else if (word === 'line') out.push('\n');
        else if (word === 'tab') out.push('    ');
        else if (word === 'u' && numStr) {
          let code = Number(numStr);
          if (code < 0) code += 65536;
          const uch = safeFromCodePoint(code);
          if (uch) out.push(uch);
          if (src[k] === '?') k += 1;
        }
        i = k;
        continue;
      }
      i += 2;
      continue;
    }
    if (ch !== '\r' && ch !== '\n') out.push(ch);
    i += 1;
  }

  return {
    text: out.join('')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n[ \t]+/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  };
}

export function extractIpynbContent(rawJson, filename = 'notebook.ipynb') {
  const nb = JSON.parse(String(rawJson ?? '{}'));
  if (!nb || typeof nb !== 'object' || Array.isArray(nb)) {
    throw new Error('Invalid Jupyter notebook: expected a JSON object.');
  }
  const cells = Array.isArray(nb.cells) ? nb.cells : [];
  const mdChunks = [];
  const codeChunks = [];
  let codeBytes = 0;

  for (const cell of cells) {
    if (!cell || typeof cell !== 'object') continue;
    const src = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source ?? '');
    if (!src.trim()) continue;
    if (cell.cell_type === 'markdown' || cell.cell_type === 'raw') {
      mdChunks.push(src.trim());
    } else if (cell.cell_type === 'code') {
      const bLen = Buffer.byteLength(src, 'utf8');
      if (codeBytes + bLen <= MAX_CODE_BYTES_TOTAL) {
        codeChunks.push(src);
        codeBytes += bLen;
      }
    }
  }

  return {
    text: mdChunks.join('\n\n') || codeChunks.join('\n\n'),
    codeContent: codeChunks.join('\n\n'),
    codeFilename: safePosixBasename(filename)
  };
}

// --- 6. In-Memory Multi-File LaTeX Project Flattener ---
function pickMainTexFile(texMap) {
  const entries = [...texMap.entries()];
  if (entries.length === 0) return null;
  if (entries.length === 1) return entries[0][0];

  const scored = entries.map(([relPath, src]) => {
    const stripped = stripLatexComments(src);
    const base = path.posix.basename(relPath).toLowerCase();
    const depth = relPath.split('/').length - 1;
    let score = 0;
    if (stripped.includes('\\begin{document}')) score += 120;
    if (stripped.includes('\\documentclass')) score += 50;
    if (/^(?:main|paper|ms|manuscript|article|draft)\.tex$/.test(base)) score += 25;
    if (stripped.includes('\\title{')) score += 15;
    if (stripped.includes('\\begin{abstract}')) score += 10;
    score -= depth * 6;
    score += Math.min(10, Math.floor(src.length / 2000));
    return { relPath, score };
  });
  scored.sort((a, b) => b.score - a.score || a.relPath.localeCompare(b.relPath));
  return scored[0].relPath;
}

export function flattenVirtualTexProject(texMap, preferredEntry = null) {
  const entry = preferredEntry && texMap.has(preferredEntry) ? preferredEntry : pickMainTexFile(texMap);
  if (!entry) return { entryFile: null, includedFiles: [], source: '', warnings: [] };

  const lowerLookup = new Map();
  for (const key of texMap.keys()) {
    lowerLookup.set(key.toLowerCase(), key);
  }

  const activeStack = new Set();
  const includedFiles = [];
  const warnings = [];
  let expansions = 0;
  let totalChars = 0;

  function resolveVirtualTarget(rawTarget, currentDir) {
    if (isUnsafeTexIncludePath(rawTarget)) {
      warnings.push(`Blocked unsafe \\input/\\include target: ${rawTarget}`);
      return null;
    }
    const cleanTarget = rawTarget.trim().replace(/\\/g, '/').replace(/^\.\//, '');
    const withExt = cleanTarget.endsWith('.tex') ? [cleanTarget] : [cleanTarget, `${cleanTarget}.tex`];
    for (const cand of withExt) {
      const attempts = currentDir
        ? [cand, path.posix.normalize(`${currentDir}/${cand}`)]
        : [cand];
      for (const att of attempts) {
        if (texMap.has(att)) return att;
        const ci = lowerLookup.get(att.toLowerCase());
        if (ci) return ci;
      }
    }
    warnings.push(`Unresolved \\input/\\include file in archive: ${rawTarget}`);
    return null;
  }

  function expand(relPath) {
    if (activeStack.has(relPath)) {
      warnings.push(`Cycle detected in \\input graph at: ${relPath}`);
      return '';
    }
    if (expansions >= MAX_INCLUDE_EXPANSIONS) {
      warnings.push(`Expansion cap (${MAX_INCLUDE_EXPANSIONS}) reached while flattening archive.`);
      return '';
    }
    expansions += 1;
    activeStack.add(relPath);
    includedFiles.push(relPath);

    const raw = String(texMap.get(relPath) ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    totalChars += raw.length;
    if (totalChars > MAX_TOTAL_EXTRACTED_BYTES) {
      warnings.push('Flattened LaTeX exceeded memory cap; truncating further includes.');
      activeStack.delete(relPath);
      return '';
    }

    const rawLines = raw.split('\n');
    const strippedLines = stripLatexComments(raw).split('\n');
    const padded = rawLines.map((rl, idx) => {
      const sl = strippedLines[idx] ?? '';
      return sl.length < rl.length ? sl + ' '.repeat(rl.length - sl.length) : sl;
    }).join('\n');
    const calls = extractBalancedMacroCalls(maskVerbatimEnvironments(padded), ['input', 'include']);
    if (calls.length === 0) {
      activeStack.delete(relPath);
      return raw;
    }

    const curDir = path.posix.dirname(relPath);
    const dirPrefix = curDir === '.' ? '' : curDir;
    let cursor = 0;
    const chunks = [];
    for (const call of calls) {
      chunks.push(raw.slice(cursor, call.index));
      const target = resolveVirtualTarget(call.arg, dirPrefix);
      if (target) {
        chunks.push(`\n% [venuegate:begin ${target}]\n`);
        chunks.push(expand(target));
        chunks.push('\n% [venuegate:end]\n');
      }
      cursor = call.endIndex;
    }
    chunks.push(raw.slice(cursor));
    activeStack.delete(relPath);
    return chunks.join('');
  }

  let source = expand(entry);
  if (!source.includes('\\begin{document}') && includedFiles.length < texMap.size) {
    const incSet = new Set(includedFiles);
    for (const [k, v] of texMap.entries()) {
      if (!incSet.has(k)) {
        source += `\n\n% [venuegate:fragment ${k}]\n${v}`;
        includedFiles.push(k);
      }
    }
  }

  return {
    entryFile: entry,
    includedFiles: [...new Set(includedFiles)],
    source,
    warnings
  };
}

// --- 7. Unified Multi-File / Archive Bundle Assembler (shared cumulative budget & lazy rich-doc parsing) ---
function assembleBundleFromVirtualMap(fileMap, sourceFormatLabel, primaryFilename, initialWarnings = [], sharedBudget = null) {
  const budget = sharedBudget ?? { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };
  const warnings = [...initialWarnings];
  const texMap = new Map();
  const bibChunks = [];
  const logChunks = [];
  const codeFiles = [];
  let codeBytes = 0;
  const fallbackDocs = [];
  const deferredRichMembers = [];
  const extractedFiles = [];

  for (const [relPath, buf] of fileMap.entries()) {
    extractedFiles.push(relPath);
    const ext = lowerExt(relPath);
    if (TEXT_TEX_EXTS.has(ext)) {
      texMap.set(relPath, buf.toString('utf8'));
    } else if (ext === '.bib') {
      bibChunks.push(buf.toString('utf8'));
    } else if (ext === '.log') {
      logChunks.push(buf.toString('utf8'));
    } else if (CODE_EXTS.has(ext)) {
      if (codeFiles.length < MAX_CODE_FILES && codeBytes + buf.length <= MAX_CODE_BYTES_TOTAL) {
        codeFiles.push({ filename: relPath, content: buf.toString('utf8') });
        codeBytes += buf.length;
      }
    } else if (ext === '.ipynb') {
      try {
        const nb = extractIpynbContent(buf.toString('utf8'), relPath);
        if (nb.codeContent && codeFiles.length < MAX_CODE_FILES) {
          const bLen = Buffer.byteLength(nb.codeContent, 'utf8');
          if (codeBytes + bLen <= MAX_CODE_BYTES_TOTAL) {
            codeFiles.push({ filename: relPath, content: nb.codeContent });
            codeBytes += bLen;
          }
        }
        fallbackDocs.push({ kind: 'ipynb', relPath, text: nb.text, titleHint: '' });
      } catch (err) {
        warnings.push(`Failed to parse Jupyter notebook ${relPath}: ${err.message}`);
      }
    } else if (PLAIN_DOC_EXTS.has(ext)) {
      fallbackDocs.push({ kind: ext.slice(1), relPath, text: buf.toString('utf8'), titleHint: '' });
    } else if (ext === '.html' || ext === '.htm') {
      const h = extractHtmlText(buf.toString('utf8'));
      fallbackDocs.push({ kind: 'html', relPath, text: h.text, titleHint: h.titleHint });
    } else if (ext === '.rtf') {
      const r = extractRtfText(buf.toString('utf8'));
      fallbackDocs.push({ kind: 'rtf', relPath, text: r.text, titleHint: '' });
    } else if (ext === '.docx' || ext === '.pdf') {
      // Defer nested DOCX/PDF inflation until we know no .tex files exist (prevents nested zip-bomb amplification)
      deferredRichMembers.push({ ext, relPath, buf });
    }
  }

  let manuscript = '';
  let sourceFormat = sourceFormatLabel;
  let entryFile = primaryFilename;
  let titleHint = '';
  let pageCountOverride = null;

  if (texMap.size > 0) {
    const flat = flattenVirtualTexProject(texMap);
    manuscript = flat.source;
    entryFile = flat.entryFile;
    warnings.push(...flat.warnings);
    sourceFormat = texMap.size > 1 ? `${sourceFormatLabel} (LaTeX x${flat.includedFiles.length})` : `${sourceFormatLabel} (LaTeX)`;
  } else {
    // Parse at most MAX_NESTED_RICH_DOCS nested DOCX/PDF files under shared cumulative byte budget
    if (deferredRichMembers.length > MAX_NESTED_RICH_DOCS) {
      warnings.push(`Archive contains ${deferredRichMembers.length} nested PDF/DOCX files; inspecting the first ${MAX_NESTED_RICH_DOCS}.`);
    }
    for (const item of deferredRichMembers.slice(0, MAX_NESTED_RICH_DOCS)) {
      if (budget.remainingBytes <= 0) {
        warnings.push('Cumulative extraction memory cap reached while scanning nested documents.');
        break;
      }
      if (item.ext === '.docx') {
        try {
          const d = extractDocxText(item.buf, { budget });
          warnings.push(...d.warnings);
          fallbackDocs.push({ kind: 'docx', relPath: item.relPath, text: d.text, titleHint: d.titleHint });
        } catch (err) {
          warnings.push(`Failed to extract ${item.relPath}: ${err.message}`);
        }
      } else if (item.ext === '.pdf') {
        try {
          const p = extractPdfText(item.buf, { budget, allowExternalPdftotext: false });
          warnings.push(...p.warnings);
          fallbackDocs.push({ kind: 'pdf', relPath: item.relPath, text: p.text, titleHint: p.titleHint, pageCount: p.pageCount, rawPdfBuf: item.buf });
        } catch (err) {
          warnings.push(`Failed to extract ${item.relPath}: ${err.message}`);
        }
      }
    }

    if (fallbackDocs.length === 0) {
      throw new Error('No supported manuscript (.tex, .pdf, .docx, .md, .txt, .html, .rtf, .ipynb) was found in the uploaded file(s).');
    }

    const rank = { docx: 4, pdf: 3, md: 2, markdown: 2, ipynb: 2, html: 1, rtf: 1, txt: 1, rst: 1 };
    fallbackDocs.sort((a, b) => (rank[b.kind] ?? 0) - (rank[a.kind] ?? 0) || b.text.length - a.text.length);
    const best = fallbackDocs[0];
    manuscript = best.text;
    // Allow at most ONE external pdftotext fallback for the final selected sparse PDF inside an archive
    if (best.kind === 'pdf' && best.rawPdfBuf && readableWordScore(manuscript) < Math.max(40, (best.pageCount ?? 1) * 25)) {
      const alt = tryOptionalPdftotext(best.rawPdfBuf);
      if (readableWordScore(alt) > readableWordScore(manuscript)) {
        const prefix = best.pageCount ? `% venuegate:pages=${best.pageCount}\n\n` : '';
        manuscript = `${prefix}${alt}`;
      }
    }
    entryFile = best.relPath;
    titleHint = best.titleHint ?? '';
    pageCountOverride = best.pageCount ?? null;
    sourceFormat = `${sourceFormatLabel} (${best.kind.toUpperCase()})`;
  }

  return {
    ok: true,
    sourceFormat,
    entryFile,
    titleHint,
    manuscript,
    bibContent: bibChunks.join('\n\n'),
    logContent: logChunks.join('\n\n'),
    codeFiles,
    pageCountOverride,
    extractedFiles,
    counts: {
      texFiles: texMap.size,
      bibFiles: bibChunks.length,
      logFiles: logChunks.length,
      codeFiles: codeFiles.length,
      totalFiles: extractedFiles.length
    },
    warnings
  };
}

export function ingestManuscriptBuffer({ filename = 'manuscript.tex', buffer }) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer ?? '');
  const cleanName = safePosixBasename(filename);
  const ext = lowerExt(cleanName);
  const budget = { remainingBytes: MAX_TOTAL_EXTRACTED_BYTES };

  const isZipMagic = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && (buf[2] === 0x03 || buf[2] === 0x05);
  const isGzipMagic = buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  const isPdfMagic = buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-';

  if (ext === '.docx') {
    const res = extractDocxText(buf, { budget });
    return {
      ok: true,
      sourceFormat: 'DOCX',
      entryFile: cleanName,
      titleHint: res.titleHint,
      manuscript: res.text,
      bibContent: '',
      logContent: '',
      codeFiles: [],
      pageCountOverride: null,
      extractedFiles: [cleanName],
      counts: { texFiles: 0, bibFiles: 0, logFiles: 0, codeFiles: 0, totalFiles: 1 },
      warnings: res.warnings
    };
  }

  if (ext === '.zip' || (isZipMagic && ext !== '.docx')) {
    const { files, warnings } = parseZipArchive(buf, { mode: 'project', budget });
    return assembleBundleFromVirtualMap(files, 'ZIP', cleanName, warnings, budget);
  }

  if (ext === '.tar.gz' || ext === '.tgz' || ext === '.tar' || isGzipMagic) {
    const { files, warnings } = parseTarArchive(buf, ext !== '.tar' || isGzipMagic, { budget });
    return assembleBundleFromVirtualMap(files, ext === '.tar' ? 'TAR' : 'TAR.GZ', cleanName, warnings, budget);
  }

  if (ext === '.pdf' || isPdfMagic) {
    const res = extractPdfText(buf, { budget });
    return {
      ok: true,
      sourceFormat: 'PDF',
      entryFile: cleanName,
      titleHint: res.titleHint,
      manuscript: res.text,
      bibContent: '',
      logContent: '',
      codeFiles: [],
      pageCountOverride: res.pageCount,
      extractedFiles: [cleanName],
      counts: { texFiles: 0, bibFiles: 0, logFiles: 0, codeFiles: 0, totalFiles: 1 },
      warnings: res.warnings
    };
  }

  if (ext === '.ipynb') {
    const nb = extractIpynbContent(buf.toString('utf8'), cleanName);
    return {
      ok: true,
      sourceFormat: 'IPYNB',
      entryFile: cleanName,
      titleHint: '',
      manuscript: nb.text,
      bibContent: '',
      logContent: '',
      codeFiles: nb.codeContent ? [{ filename: nb.codeFilename, content: nb.codeContent }] : [],
      pageCountOverride: null,
      extractedFiles: [cleanName],
      counts: { texFiles: 0, bibFiles: 0, logFiles: 0, codeFiles: nb.codeContent ? 1 : 0, totalFiles: 1 },
      warnings: []
    };
  }

  if (ext === '.html' || ext === '.htm') {
    const h = extractHtmlText(buf.toString('utf8'));
    return {
      ok: true,
      sourceFormat: 'HTML',
      entryFile: cleanName,
      titleHint: h.titleHint,
      manuscript: h.text,
      bibContent: '',
      logContent: '',
      codeFiles: [],
      pageCountOverride: null,
      extractedFiles: [cleanName],
      counts: { texFiles: 0, bibFiles: 0, logFiles: 0, codeFiles: 0, totalFiles: 1 },
      warnings: []
    };
  }

  if (ext === '.rtf') {
    const r = extractRtfText(buf.toString('utf8'));
    return {
      ok: true,
      sourceFormat: 'RTF',
      entryFile: cleanName,
      titleHint: '',
      manuscript: r.text,
      bibContent: '',
      logContent: '',
      codeFiles: [],
      pageCountOverride: null,
      extractedFiles: [cleanName],
      counts: { texFiles: 0, bibFiles: 0, logFiles: 0, codeFiles: 0, totalFiles: 1 },
      warnings: []
    };
  }

  const formatLabel = TEXT_TEX_EXTS.has(ext) ? 'LaTeX' : (ext ? ext.slice(1).toUpperCase() : 'TEXT');
  return {
    ok: true,
    sourceFormat: formatLabel,
    entryFile: cleanName,
    titleHint: '',
    manuscript: buf.toString('utf8'),
    bibContent: '',
    logContent: '',
    codeFiles: [],
    pageCountOverride: null,
    extractedFiles: [cleanName],
    counts: { texFiles: TEXT_TEX_EXTS.has(ext) ? 1 : 0, bibFiles: 0, logFiles: 0, codeFiles: 0, totalFiles: 1 },
    warnings: []
  };
}

export function ingestMultipleBuffers(fileInputs) {
  const list = Array.isArray(fileInputs) ? fileInputs : [];
  if (list.length === 0) {
    throw new Error('At least one file is required for ingestion.');
  }
  if (list.length === 1) {
    return ingestManuscriptBuffer(list[0]);
  }

  const archiveIdx = list.findIndex((f) => {
    const e = lowerExt(f.filename);
    return e === '.zip' || e === '.tar.gz' || e === '.tgz' || e === '.tar';
  });
  if (archiveIdx !== -1) {
    const primary = ingestManuscriptBuffer(list[archiveIdx]);
    let codeBytes = primary.codeFiles.reduce((acc, cf) => acc + Buffer.byteLength(cf.content, 'utf8'), 0);
    for (let i = 0; i < list.length; i += 1) {
      if (i === archiveIdx) continue;
      const f = list[i];
      const ext = lowerExt(f.filename);
      const buf = Buffer.isBuffer(f.buffer) ? f.buffer : Buffer.from(f.buffer ?? '');
      if (ext === '.bib') {
        primary.bibContent = [primary.bibContent, buf.toString('utf8')].filter(Boolean).join('\n\n');
        primary.counts.bibFiles += 1;
      } else if (ext === '.log') {
        primary.logContent = [primary.logContent, buf.toString('utf8')].filter(Boolean).join('\n\n');
        primary.counts.logFiles += 1;
      } else if (CODE_EXTS.has(ext) && primary.codeFiles.length < MAX_CODE_FILES && codeBytes + buf.length <= MAX_CODE_BYTES_TOTAL) {
        primary.codeFiles.push({ filename: safePosixBasename(f.filename), content: buf.toString('utf8') });
        primary.counts.codeFiles += 1;
        codeBytes += buf.length;
      }
    }
    return primary;
  }

  const virtualMap = new Map();
  for (const f of list) {
    const safeName = String(f.filename ?? 'file.txt').replace(/\\/g, '/').replace(/^\.\//, '');
    if (isZipSlipEntry(safeName)) continue;
    virtualMap.set(safeName, Buffer.isBuffer(f.buffer) ? f.buffer : Buffer.from(f.buffer ?? ''));
  }
  return assembleBundleFromVirtualMap(virtualMap, 'Multi-File', safePosixBasename(list[0].filename), []);
}

export function isRichOrArchiveFilePath(filePath) {
  const ext = lowerExt(filePath);
  return ext === '.zip' || ext === '.tar.gz' || ext === '.tgz' || ext === '.tar' ||
    ext === '.pdf' || ext === '.docx' || ext === '.ipynb' || ext === '.html' || ext === '.htm' || ext === '.rtf';
}

export function ingestManuscriptPath(filePath) {
  const abs = path.resolve(filePath);
  const stat = fs.statSync(abs);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${filePath}`);
  }
  if (stat.size > 32 * 1024 * 1024) {
    throw new Error(`Input file exceeds 32 MiB safety limit: ${filePath}`);
  }
  const buffer = fs.readFileSync(abs);
  return ingestManuscriptBuffer({ filename: path.basename(abs), buffer });
}
