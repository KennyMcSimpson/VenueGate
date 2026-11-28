// Pure-copy cross-host plugin installer (zero symlinks / zero junctions / zero delete APIs).
// Supports Antigravity (~/.gemini/config/plugins/venuegate) and Claude Code (~/.claude/skills/venuegate).
// Uses fs.realpathSync.native to work cleanly across Windows directory junctions.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileAtomicNoDelete } from '../core/path-safety.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');

const COPY_ITEMS = [
  'plugin.json',
  'package.json',
  'LICENSE',
  'README.md',
  'bin',
  'src',
  'registry',
  'skills',
  'assets/logo.svg'
];

function copyTreePureFiles(srcPath, dstPath, counters) {
  const stat = fs.lstatSync(srcPath);
  if (stat.isSymbolicLink()) return; // Never copy or create symlinks
  if (stat.isDirectory()) {
    fs.mkdirSync(dstPath, { recursive: true });
    for (const entry of fs.readdirSync(srcPath, { withFileTypes: true })) {
      if (entry.name.startsWith('.local-') || entry.name === '.git' || entry.name === 'node_modules') continue;
      copyTreePureFiles(path.join(srcPath, entry.name), path.join(dstPath, entry.name), counters);
    }
    return;
  }
  if (stat.isFile()) {
    fs.mkdirSync(path.dirname(dstPath), { recursive: true });
    fs.copyFileSync(srcPath, dstPath);
    counters.files += 1;
    counters.bytes += stat.size;
  }
}

export function resolveHostPluginsDir(host, overrideDir = null) {
  if (overrideDir) return path.resolve(overrideDir);
  const home = os.homedir();
  if (host === 'antigravity' || host === 'ag') {
    const base = path.join(home, '.gemini', 'config', 'plugins');
    const resolvedBase = fs.existsSync(base) ? fs.realpathSync.native(base) : base;
    return path.join(resolvedBase, 'venuegate');
  }
  if (host === 'claude-code' || host === 'cc') {
    const base = path.join(home, '.claude', 'skills');
    const resolvedBase = fs.existsSync(base) ? fs.realpathSync.native(base) : base;
    return path.join(resolvedBase, 'venuegate');
  }
  throw new Error(`Unsupported host "${host}". Supported hosts: antigravity, claude-code.`);
}

export function installPlugin(host, options = {}) {
  const targetDir = resolveHostPluginsDir(host, options.targetDir);
  const realPkgRoot = fs.realpathSync.native(PACKAGE_ROOT);
  const targetCompare = fs.existsSync(targetDir) ? fs.realpathSync.native(targetDir) : targetDir;
  const relFromPkg = path.relative(realPkgRoot, targetCompare);
  if (relFromPkg === '' || (!relFromPkg.startsWith('..') && !path.isAbsolute(relFromPkg))) {
    throw new Error(`Refusing to install into package source tree (${targetDir}). Choose an external target directory.`);
  }

  fs.mkdirSync(targetDir, { recursive: true });

  const counters = { files: 0, bytes: 0 };
  for (const rel of COPY_ITEMS) {
    const src = path.join(PACKAGE_ROOT, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(targetDir, rel);
    copyTreePureFiles(src, dst, counters);
  }

  if (host === 'claude-code' || host === 'cc') {
    const srcSkillPath = path.join(PACKAGE_ROOT, 'skills', 'venuegate', 'SKILL.md');
    if (fs.existsSync(srcSkillPath)) {
      const rawSkill = fs.readFileSync(srcSkillPath, 'utf8');
      const adaptedSkill = rawSkill.replace(
        /- `<pluginRoot>` is the grandparent directory of this `skills\/venuegate\/SKILL\.md` file \(i\.e\. `\.\.\/\.\.`\)\./,
        '- `<pluginRoot>` is the directory containing this `SKILL.md` file (i.e. `.`).'
      );
      const dstSkillPath = path.join(targetDir, 'SKILL.md');
      writeFileAtomicNoDelete(dstSkillPath, adaptedSkill);
      counters.files += 1;
      counters.bytes += Buffer.byteLength(adaptedSkill, 'utf8');
    }
  }

  if (options.dataDir) {
    const localCfg = {
      installedAt: new Date().toISOString(),
      host,
      dataDir: path.resolve(options.dataDir),
      sourceRoot: PACKAGE_ROOT
    };
    writeFileAtomicNoDelete(path.join(targetDir, '.local-config.json'), JSON.stringify(localCfg, null, 2) + '\n');
  }

  return {
    ok: true,
    host,
    targetDir,
    filesCopied: counters.files,
    bytesCopied: counters.bytes,
    symlinksCreated: 0
  };
}
