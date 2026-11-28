import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLI = path.join(ROOT, 'bin', 'venuegate.mjs');
const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

function runCli(args, cwd = ROOT) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    shell: false,
    windowsHide: true
  });
}

describe('VenueGate CLI End-to-End & Pure-Copy Installer', () => {
  it('runs --version, doctor --json, list --ccf A --json, info iclr --json, diff neurips tpami --json, and sync --json', () => {
    const ver = runCli(['--version']);
    assert.equal(ver.status, 0);
    assert.equal(ver.stdout.trim(), PKG_VERSION);

    const doc = runCli(['doctor', '--json']);
    assert.equal(doc.status, 0);
    const docJson = JSON.parse(doc.stdout);
    assert.equal(docJson.ok, true);
    assert.equal(docJson.stats.total, 170);

    const list = runCli(['list', '--ccf', 'A', '--json']);
    assert.equal(list.status, 0);
    assert.ok(JSON.parse(list.stdout).count >= 90);

    const info = runCli(['info', 'iclr', '--json']);
    assert.equal(info.status, 0);
    assert.equal(JSON.parse(info.stdout).id, 'iclr');

    const diff = runCli(['diff', 'neurips', 'tpami', '--json']);
    assert.equal(diff.status, 0);
    assert.ok(JSON.parse(diff.stdout).changeCount >= 6);

    const sync = runCli(['sync', '--json']);
    assert.equal(sync.status, 0);
    assert.equal(JSON.parse(sync.stdout).staleCount, 0);
  });

  it('runs demo --venue osdi exporting HTML report and SVG badge with zero API keys', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-demo-'));
    const htmlPath = path.join(tmpDir, 'report.html');
    const badgePath = path.join(tmpDir, 'badge.svg');

    const res = runCli(['demo', '--venue', 'osdi', '--html', htmlPath, '--badge', badgePath, '--json']);
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.status, 'COMPLETED');
    assert.equal(parsed.decision.verdict, 'REJECT');
    assert.equal(fs.existsSync(htmlPath), true);
    assert.equal(fs.existsSync(badgePath), true);
    assert.ok(fs.readFileSync(htmlPath, 'utf8').includes('VenueGate'));
    assert.ok(fs.readFileSync(badgePath, 'utf8').startsWith('<svg '));
  });

  it('runs check on a real LaTeX fixture file and exits 1 on BLOCKER vs 0 on clean pass', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-check-'));
    const badTex = path.join(tmpDir, 'bad.tex');
    fs.writeFileSync(badTex, `% venuegate:pages=12
\\documentclass{article}
\\usepackage{hyperref}
\\begin{document}\\section{Intro}TODO\\end{document}`);
    const badRes = runCli(['check', badTex, '--venue', 'aaai', '--json']);
    assert.equal(badRes.status, 1);
    const badJson = JSON.parse(badRes.stdout);
    assert.equal(badJson.earlyExitHold, true);
    assert.ok(badJson.findings.some((f) => f.code === 'FORBIDDEN_LATEX_PACKAGE'));

    const goodTex = path.join(tmpDir, 'good.tex');
    fs.writeFileSync(goodTex, `% venuegate:pages=7
\\documentclass[anonymous]{article}
\\begin{document}
\\begin{abstract}Synthetic neutral study.\\end{abstract}
\\section{Introduction}Clean neutral study.
\\section{Limitations}Bounded synthetic scope.
\\section{Paper Checklist}Completed checklist.
\\end{document}`);
    const goodRes = runCli(['check', goodTex, '--venue', 'acl', '--json']);
    assert.equal(goodRes.status, 0, goodRes.stdout + goodRes.stderr);
    assert.equal(JSON.parse(goodRes.stdout).earlyExitHold, false);
  });

  it('installs via pure file copy (zero symlinks) to an isolated target directory and passes doctor inside installed copy', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-install-'));
    const targetDir = path.join(tmpDir, 'venuegate-plugin');
    const dataDir = path.join(tmpDir, 'local-data');

    const inst = runCli(['install', 'antigravity', '--target-dir', targetDir, '--data-dir', dataDir, '--json']);
    assert.equal(inst.status, 0, inst.stderr);
    const instJson = JSON.parse(inst.stdout);
    assert.equal(instJson.ok, true);
    assert.equal(instJson.symlinksCreated, 0);
    assert.ok(instJson.filesCopied > 30);
    assert.equal(fs.existsSync(path.join(targetDir, 'plugin.json')), true);
    assert.equal(fs.existsSync(path.join(targetDir, '.local-config.json')), true);
    assert.equal(fs.lstatSync(path.join(targetDir, 'plugin.json')).isSymbolicLink(), false);

    // Run doctor directly from the installed copy
    const installedDoc = spawnSync(process.execPath, [path.join(targetDir, 'bin', 'venuegate.mjs'), 'doctor', '--json'], {
      cwd: targetDir,
      encoding: 'utf8',
      shell: false,
      windowsHide: true
    });
    assert.equal(installedDoc.status, 0, installedDoc.stderr);
    assert.equal(JSON.parse(installedDoc.stdout).stats.total, 170);

    // P1-10: claude-code install writes top-level SKILL.md referencing "." and refuses self-overwrite into PACKAGE_ROOT
    const ccTarget = path.join(tmpDir, 'cc-skill');
    const ccInst = runCli(['install', 'claude-code', '--target-dir', ccTarget, '--json']);
    assert.equal(ccInst.status, 0, ccInst.stderr);
    const rootSkill = path.join(ccTarget, 'SKILL.md');
    assert.equal(fs.existsSync(rootSkill), true);
    assert.ok(fs.readFileSync(rootSkill, 'utf8').includes('(i.e. `.`)'));

    const selfTarget = runCli(['install', 'antigravity', '--target-dir', ROOT]);
    assert.notEqual(selfTarget.status, 0);
    assert.ok(selfTarget.stderr.includes('Refusing to install into package source tree'));

    // P1-11: diff --from/--to works; invalid numeric caps and missing --bib/--code paths exit 2
    const diffFlag = runCli(['diff', '--from', 'neurips', '--to', 'tpami', '--json']);
    assert.equal(diffFlag.status, 0, diffFlag.stderr);
    assert.ok(JSON.parse(diffFlag.stdout).changeCount >= 6);

    const goodTex = path.join(tmpDir, 'good.tex');
    fs.writeFileSync(goodTex, '% venuegate:pages=7\n\\documentclass[anonymous]{article}\n\\begin{document}\\section{Intro}Clean.\\section{AI Disclosure}None.\\end{document}\n');
    assert.equal(runCli(['check', goodTex, '--venue', 'iclr', '--bib', path.join(tmpDir, 'missing.bib')]).status, 2);
    assert.equal(runCli(['check', goodTex, '--venue', 'iclr', '--code', path.join(tmpDir, 'missing-dir')]).status, 2);
    assert.equal(runCli(['review', goodTex, '--venue', 'iclr', '--max-budget-usd', 'abc']).status, 2);
    assert.equal(runCli(['review', goodTex, '--venue', 'iclr', '--max-budget-usd']).status, 2);
  });
});
