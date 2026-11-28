// Static ML/biomedical/SE data-leakage scanner for accompanying code repositories.
// Zero external binaries or LLM calls. Scans .py, .r, .jl, .mjs, .js, .ts, .ipynb (code cells only).

import fs from 'node:fs';
import path from 'node:path';

const CODE_EXTS = new Set(['.py', '.r', '.R', '.jl', '.mjs', '.js', '.ts', '.ipynb']);
const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'dist', 'build', '.pytest_cache']);
const MAX_FILES = 250;
const MAX_FILE_BYTES = 512 * 1024;

function extractSourceLines(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  if (filePath.endsWith('.ipynb')) {
    try {
      const nb = JSON.parse(raw);
      const lines = [];
      for (const cell of nb.cells ?? []) {
        if (cell.cell_type !== 'code') continue;
        const src = Array.isArray(cell.source) ? cell.source.join('') : String(cell.source ?? '');
        lines.push(...src.split(/\r?\n/));
      }
      return lines;
    } catch {
      return [];
    }
  }
  return raw.split(/\r?\n/);
}

function scanCodeContent(relFile, lines) {
  const findings = [];
  const joined = lines.join('\n');

  // 1. Preprocessing / feature selection fit_transform() called BEFORE train_test_split() / KFold
  const fitTransformLines = [];
  const splitLines = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    if (/\b(?:scaler|StandardScaler|MinMaxScaler|RobustScaler|TfidfVectorizer|CountVectorizer|PCA|SMOTE|SelectKBest|SimpleImputer|ICA|CSP)[\w.()=,\s]*\.fit_transform\s*\(\s*(?:X|data|df|features|signals)\b/i.test(line) ||
        /\b\w+\.fit_transform\s*\(\s*(?:X|X_all|features|full_data)\s*[,)]/.test(line)) {
      fitTransformLines.push(i + 1);
    }
    if (/\b(?:train_test_split|KFold|StratifiedKFold|GroupKFold|TimeSeriesSplit)\s*\(/.test(line)) {
      splitLines.push(i + 1);
    }
  }
  if (fitTransformLines.length > 0 && splitLines.length > 0 && fitTransformLines[0] < splitLines[0]) {
    findings.push({
      code: 'LEAK_FIT_BEFORE_SPLIT',
      severity: 'BLOCKER',
      file: relFile,
      line: fitTransformLines[0],
      message: `fit_transform() on full feature matrix (line ${fitTransformLines[0]}) appears before data split (line ${splitLines[0]}), causing train/test statistics leakage.`
    });
  }

  // 2. Subject / Patient / Session ID present alongside random split without Group-aware splitter
  const hasGroupIdentifier = /\b(?:subject_id|patient_id|participant_id|session_id|hospital_id|center_id|donor_id)\b/i.test(joined);
  const hasGroupSplitter = /\b(?:GroupKFold|StratifiedGroupKFold|LeaveOneGroupOut|GroupShuffleSplit|PredefinedSplit)\b/.test(joined);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    if (hasGroupIdentifier && !hasGroupSplitter && /\b(?:train_test_split|(?<!Group)KFold|(?<!Group)StratifiedKFold)\s*\(/.test(line)) {
      findings.push({
        code: 'LEAK_GROUP_RANDOM_SPLIT',
        severity: 'BLOCKER',
        file: relFile,
        line: i + 1,
        message: `Group identifier (subject/patient/session) detected in ${relFile}, but non-grouped splitter is used at line ${i + 1} without GroupKFold/LeaveOneGroupOut.`
      });
      break;
    }
  }

  // 3. Medical 3D slice-level split instead of patient/volume-level split
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    if (/\btrain_test_split\s*\([^)]*(?:slices|all_slices|img_slices|patches|windows|epochs)\b/i.test(line)) {
      findings.push({
        code: 'LEAK_SLICE_OR_WINDOW_SPLIT',
        severity: 'BLOCKER',
        file: relFile,
        line: i + 1,
        message: `Splitting at slice/patch/window/epoch level (${line.trim().slice(0, 80)}) risks placing adjacent samples from the same patient/recording in both train and test.`
      });
    }
  }

  // 4. Temporal data with random split (shuffle=True on timestamp/date dataset)
  const hasTemporalCol = /\b(?:timestamp|commit_date|created_at|event_time|date_col)\b/i.test(joined);
  if (hasTemporalCol && !/\bTimeSeriesSplit\b/.test(joined)) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (/^\s*#/.test(line)) continue;
      if (/\btrain_test_split\s*\(/.test(line) && !/shuffle\s*=\s*False/.test(line)) {
        findings.push({
          code: 'LEAK_TEMPORAL_RANDOM_SPLIT',
          severity: 'WARNING',
          file: relFile,
          line: i + 1,
          message: `Temporal column detected with random train_test_split (shuffle not set to False) at line ${i + 1}; risks future-to-past temporal leakage.`
        });
        break;
      }
    }
  }

  // 5. Fitting scaler/encoder directly on test set (X_test.fit / fit_transform(X_test))
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    if (/\.fit(?:_transform)?\s*\(\s*(?:X_test|test_x|test_data|val_data|X_val)\b/i.test(line)) {
      findings.push({
        code: 'LEAK_FIT_ON_TEST',
        severity: 'BLOCKER',
        file: relFile,
        line: i + 1,
        message: `Preprocessor fit/fit_transform called directly on test/validation split at line ${i + 1}.`
      });
    }
  }

  // 6. Test-set tuning / early stopping on test set
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*#/.test(line)) continue;
    if (/(?:eval_set|validation_data)\s*=\s*[\[(]\s*(?:\(\s*)?(?:X_test|test_loader|test_ds|test_data)\b/i.test(line)) {
      findings.push({
        code: 'LEAK_TEST_AS_VALIDATION',
        severity: 'BLOCKER',
        file: relFile,
        line: i + 1,
        message: `Test split passed directly as validation/eval_set at line ${i + 1} (test-set hyperparameter/checkpoint leakage).`
      });
    }
  }

  return findings;
}

export function scanCodeForLeakage(codeDir) {
  if (!codeDir || !fs.existsSync(codeDir)) {
    return { scannedFiles: 0, findings: [] };
  }
  const root = path.resolve(codeDir);
  const findings = [];
  let scannedFiles = 0;

  function walk(dir) {
    if (scannedFiles >= MAX_FILES) return;
    const stat = fs.lstatSync(dir);
    if (stat.isSymbolicLink()) return;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (scannedFiles >= MAX_FILES) break;
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && CODE_EXTS.has(path.extname(entry.name))) {
        const size = fs.statSync(full).size;
        if (size > MAX_FILE_BYTES) continue;
        scannedFiles += 1;
        const rel = path.relative(root, full).replace(/\\/g, '/');
        const lines = extractSourceLines(full);
        findings.push(...scanCodeContent(rel, lines));
      }
    }
  }

  walk(root);
  return { scannedFiles, findings };
}

export function scanCodeStringForLeakage(codeString, virtualName = 'inline.py') {
  const lines = String(codeString ?? '').split(/\r?\n/);
  return {
    scannedFiles: 1,
    findings: scanCodeContent(virtualName, lines)
  };
}
