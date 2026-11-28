// Cross-platform Windows & POSIX path safety guards.
// Hardened against traversal, mixed-slash UNC/device prefixes (/\, \/, \\, //),
// NTFS ADS (:), symlink/junction escapes (including non-existent targets under junctioned ancestors),
// Windows reserved names, trailing dots/spaces, and concurrent atomic writes.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WINDOWS_RESERVED_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i;

function isOutsideRoot(rootReal, targetReal) {
  const rel = path.relative(rootReal, targetReal);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

export function hasUnsafePathTraits(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') return 'empty_path';
  if (rawPath.includes('\0')) return 'null_byte';
  if (/^[\\/]{2}[.?][\\/]/.test(rawPath)) return 'windows_device_prefix';
  if (/^[\\/]{2}/.test(rawPath)) return 'unc_network_path';
  const withoutDrive = rawPath.replace(/^[A-Za-z]:/, '');
  if (withoutDrive.includes(':')) return 'ntfs_ads_or_colon';
  if (/^[A-Za-z]:[^\\/]/.test(rawPath)) return 'drive_relative_path';
  const segments = withoutDrive.split(/[\\/]+/).filter(Boolean);
  for (const seg of segments) {
    if (seg === '..') return 'parent_traversal';
    if (WINDOWS_RESERVED_RE.test(seg)) return 'windows_reserved_device_name';
    if (/[.\s]$/.test(seg) && seg !== '.') return 'windows_trailing_dot_or_space';
  }
  return null;
}

export function assertSafeRelativePath(relPath) {
  const trait = hasUnsafePathTraits(relPath);
  if (trait) {
    throw new Error(`Unsafe relative path (${trait}): ${relPath}`);
  }
  if (path.isAbsolute(relPath) || /^[A-Za-z]:/.test(relPath)) {
    throw new Error(`Expected relative path, received absolute path: ${relPath}`);
  }
  return relPath.replace(/\\/g, '/');
}

export function resolveContainedPath(rootDir, targetPath) {
  const rootReal = fs.existsSync(rootDir) ? fs.realpathSync.native(rootDir) : path.resolve(rootDir);
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    throw new Error('Target path must be a non-empty string');
  }
  const trait = hasUnsafePathTraits(targetPath);
  if (trait && trait !== 'parent_traversal') {
    throw new Error(`Unsafe path rejected (${trait}): ${targetPath}`);
  }
  const candidate = path.resolve(rootReal, targetPath);
  if (isOutsideRoot(rootReal, candidate)) {
    throw new Error(`Path escapes workspace root: ${targetPath}`);
  }

  // Walk segment-by-segment from rootReal to block live AND dangling symlinks/junctions
  if (!fs.existsSync(rootReal)) {
    return candidate;
  }
  const relSegments = path.relative(rootReal, candidate).split(path.sep).filter(Boolean);
  let cur = rootReal;
  for (let i = 0; i < relSegments.length; i += 1) {
    const next = path.join(cur, relSegments[i]);
    let lstat;
    try {
      lstat = fs.lstatSync(next);
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
        return path.join(cur, ...relSegments.slice(i));
      }
      throw err;
    }
    if (lstat.isSymbolicLink()) {
      if (!fs.existsSync(next)) {
        throw new Error(`Dangling symlink or junction rejected inside workspace: ${targetPath}`);
      }
      const segReal = fs.realpathSync.native(next);
      if (isOutsideRoot(rootReal, segReal)) {
        throw new Error(`Symlink or junction target escapes workspace root: ${targetPath}`);
      }
      cur = segReal;
    } else {
      cur = next;
    }
  }
  const finalReal = fs.realpathSync.native(cur);
  if (isOutsideRoot(rootReal, finalReal)) {
    throw new Error(`Symlink or junction target escapes workspace root: ${targetPath}`);
  }
  return finalReal;
}

export function isZipSlipEntry(entryName) {
  if (typeof entryName !== 'string' || entryName.length === 0) return true;
  if (entryName.includes('\0')) return true;
  const normalized = entryName.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return true;
  const parts = normalized.split('/');
  if (parts.some((p) => p === '..')) return true;
  return Boolean(hasUnsafePathTraits(normalized));
}

export function writeFileAtomicNoDelete(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const nonce = crypto.randomBytes(6).toString('hex');
  const tmpName = `.${path.basename(filePath)}.tmp.${process.pid}.${Date.now()}.${nonce}`;
  const tmpPath = path.join(dir, tmpName);
  fs.writeFileSync(tmpPath, content, { encoding: 'utf8', flag: 'wx' });
  fs.renameSync(tmpPath, filePath);
}
