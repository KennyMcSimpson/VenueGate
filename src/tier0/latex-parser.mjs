// Clean-Room zero-dependency LaTeX & BibTeX structural analyzer for Tier-0 preflight.
// Handles:
// - Comment stripping with odd/even backslash parity (preserves \%, catches \\%) while skipping verbatim/lstlisting/\url
// - Cycle-safe \input / \include flattening with activeStack, expansion cap, and TeX injection path guard
// - Balanced-brace macro extraction (multi-line safe, skips optional [...] safely)
// - Package, documentclass, section, abstract, figure/table, label/ref/cite, URL extraction
// - Brace-depth .bib parser (skips @comment/@preamble/@string)
// - Math & environment balance verification (escapes \\ and \$, resets on \section/\end{document})
// - LaTeX compile log diagnostics (stack-based file tracking + -file-line-error & ! fallback)

import fs from 'node:fs';
import path from 'node:path';
import { resolveContainedPath, hasUnsafePathTraits } from '../core/path-safety.mjs';

const FORBIDDEN_TEX_FILENAMES = new Set(['.latexmkrc', 'latexmkrc', 'texmf.cnf', '.git']);
const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim']);
const MAX_INCLUDE_EXPANSIONS = 64;

export function isUnsafeTexIncludePath(rawTarget) {
  if (typeof rawTarget !== 'string' || rawTarget.trim() === '') return true;
  const trimmed = rawTarget.trim();
  if (trimmed.startsWith('-') || trimmed.startsWith('&') || trimmed.startsWith('|')) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('\\') || /^[A-Za-z]:/.test(trimmed) || path.isAbsolute(trimmed)) return true;
  if (hasUnsafePathTraits(trimmed)) return true;
  const parts = trimmed.replace(/\\/g, '/').split('/').filter(Boolean);
  for (const part of parts) {
    if (FORBIDDEN_TEX_FILENAMES.has(part.toLowerCase())) return true;
  }
  return false;
}

export function looksLikeLatex(source) {
  const s = String(source ?? '');
  return /\\(?:documentclass|begin\{document\}|usepackage|RequirePackage|begin\{abstract\}|(?:sub)*section\*?\s*\{|title\s*\{|cite[a-z]*\s*\{|bibliography\s*\{)/.test(s);
}

export function stripNonLatexMetaDirectives(source) {
  return String(source ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/^[ \t]*%[ \t]*venuegate:[a-z0-9_]+[ \t]*=[^\n]*$/gim, '');
}

function findUnescapedCommentStart(line) {
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === '%') {
      // Count preceding consecutive backslashes: even -> real comment, odd -> escaped \%
      let bs = 0;
      let j = i - 1;
      while (j >= 0 && line[j] === '\\') {
        bs += 1;
        j -= 1;
      }
      if (bs % 2 === 0) {
        // Do not truncate inside \url{...} or \href{...} on the same line
        const prefix = line.slice(0, i);
        const inUrl = /\\(?:url|href)\{[^}]*$/.test(prefix);
        if (!inUrl) {
          return i;
        }
      }
    }
  }
  return line.length;
}

function processLatexComments(source, preserveOffsets) {
  const lines = String(source ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let activeVerbEnv = null;
  const out = [];

  for (const line of lines) {
    if (activeVerbEnv) {
      const endTag = `\\end{${activeVerbEnv}}`;
      const endIdx = line.indexOf(endTag);
      if (endIdx !== -1) {
        activeVerbEnv = null;
        const afterEnd = endIdx + endTag.length;
        const tailCut = findUnescapedCommentStart(line.slice(afterEnd));
        const cut = afterEnd + tailCut;
        if (cut < line.length) {
          out.push(preserveOffsets ? line.slice(0, cut) + ' '.repeat(line.length - cut) : line.slice(0, cut));
        } else {
          out.push(line);
        }
      } else {
        out.push(line);
      }
      continue;
    }

    const commentIdx = findUnescapedCommentStart(line);
    const nonCommentPrefix = line.slice(0, commentIdx);
    const beginMatch = nonCommentPrefix.match(/\\begin\{([A-Za-z*]{1,32})\}/);
    if (beginMatch && VERBATIM_ENVS.has(beginMatch[1])) {
      const envName = beginMatch[1];
      const afterBegin = beginMatch.index + beginMatch[0].length;
      const sameLineEndIdx = line.indexOf(`\\end{${envName}}`, afterBegin);
      if (sameLineEndIdx === -1) {
        activeVerbEnv = envName;
        out.push(line);
      } else {
        const afterEnd = sameLineEndIdx + `\\end{${envName}}`.length;
        const tailCut = findUnescapedCommentStart(line.slice(afterEnd));
        const cut = afterEnd + tailCut;
        out.push(cut < line.length
          ? (preserveOffsets ? line.slice(0, cut) + ' '.repeat(line.length - cut) : line.slice(0, cut))
          : line);
      }
      continue;
    }

    if (commentIdx < line.length) {
      out.push(preserveOffsets ? nonCommentPrefix + ' '.repeat(line.length - commentIdx) : nonCommentPrefix);
    } else {
      out.push(line);
    }
  }
  return out.join('\n');
}

export function stripLatexComments(source) {
  return processLatexComments(source, false);
}

export function maskVerbatimEnvironments(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let activeVerbEnv = null;
  const out = [];

  for (const line of lines) {
    if (activeVerbEnv) {
      const endTag = `\\end{${activeVerbEnv}}`;
      const endIdx = line.indexOf(endTag);
      if (endIdx !== -1) {
        const afterEnd = endIdx + endTag.length;
        out.push(' '.repeat(afterEnd) + line.slice(afterEnd));
        activeVerbEnv = null;
      } else {
        out.push(' '.repeat(line.length));
      }
      continue;
    }

    const beginMatch = line.match(/\\begin\{([A-Za-z*]{1,32})\}/);
    if (beginMatch && VERBATIM_ENVS.has(beginMatch[1])) {
      const envName = beginMatch[1];
      const startIdx = beginMatch.index;
      const afterBegin = startIdx + beginMatch[0].length;
      const endTag = `\\end{${envName}}`;
      const sameLineEndIdx = line.indexOf(endTag, afterBegin);
      if (sameLineEndIdx !== -1) {
        const afterEnd = sameLineEndIdx + endTag.length;
        out.push(line.slice(0, startIdx) + ' '.repeat(afterEnd - startIdx) + line.slice(afterEnd));
      } else {
        activeVerbEnv = envName;
        out.push(line.slice(0, startIdx) + ' '.repeat(line.length - startIdx));
      }
      continue;
    }

    // Also mask inline \verb|...| / \verb*+...+ spans while preserving offsets
    const maskedInline = line.replace(/\\verb\*?([^A-Za-z\s])(?:(?!\1).)*\1/g, (m) => ' '.repeat(m.length));
    out.push(maskedInline);
  }
  return out.join('\n');
}

export function extractBalancedMacroCalls(text, macroNames) {
  const names = Array.isArray(macroNames) ? macroNames : [macroNames];
  const escapedNames = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`\\\\(${escapedNames})\\b`, 'g');
  const calls = [];
  let m;

  while ((m = re.exec(text)) !== null) {
    const name = m[1];
    let pos = re.lastIndex;
    const star = text[pos] === '*';
    if (star) pos += 1;

    const optionals = [];
    while (pos < text.length) {
      while (pos < text.length && /\s/.test(text[pos])) pos += 1;
      if (text[pos] !== '[') break;
      let depth = 0;
      const start = pos + 1;
      while (pos < text.length) {
        if (text[pos] === '\\') {
          pos += 2;
          continue;
        }
        if (text[pos] === '[') depth += 1;
        else if (text[pos] === ']') {
          depth -= 1;
          if (depth === 0) break;
        }
        pos += 1;
      }
      if (depth !== 0) break;
      optionals.push(text.slice(start, pos));
      pos += 1;
    }

    while (pos < text.length && /\s/.test(text[pos])) pos += 1;
    if (text[pos] !== '{') continue;

    let braceDepth = 0;
    const argStart = pos + 1;
    while (pos < text.length) {
      if (text[pos] === '\\') {
        pos += 2;
        continue;
      }
      if (text[pos] === '{') braceDepth += 1;
      else if (text[pos] === '}') {
        braceDepth -= 1;
        if (braceDepth === 0) break;
      }
      pos += 1;
    }
    if (braceDepth !== 0) continue;

    const arg = text.slice(argStart, pos);
    calls.push({
      name,
      star,
      optionals,
      arg,
      index: m.index,
      endIndex: pos + 1
    });
  }
  return calls;
}

export function flattenLatexProject(entryFilePath, rootDir = null) {
  const rawEntry = path.resolve(entryFilePath);
  const resolvedEntry = fs.existsSync(rawEntry) ? fs.realpathSync.native(rawEntry) : rawEntry;
  const rawRoot = rootDir ? path.resolve(rootDir) : path.dirname(resolvedEntry);
  const workspaceRoot = fs.existsSync(rawRoot) ? fs.realpathSync.native(rawRoot) : rawRoot;
  const activeStack = new Set();
  const includedFiles = [];
  const warnings = [];
  let expansions = 0;

  function resolveTexTarget(rawTarget, currentFileDir) {
    if (isUnsafeTexIncludePath(rawTarget)) {
      warnings.push(`Blocked unsafe \\input/\\include target: ${rawTarget}`);
      return null;
    }
    const candidates = rawTarget.endsWith('.tex') ? [rawTarget] : [rawTarget, `${rawTarget}.tex`];
    let rejectedByContainment = false;
    for (const cand of candidates) {
      // Search project root first (TeX standard), then current file directory
      for (const base of [workspaceRoot, currentFileDir]) {
        try {
          const full = resolveContainedPath(workspaceRoot, path.relative(workspaceRoot, path.resolve(base, cand)));
          if (fs.existsSync(full) && fs.statSync(full).isFile()) {
            return full;
          }
        } catch {
          rejectedByContainment = true;
        }
      }
    }
    if (rejectedByContainment) {
      warnings.push(`Blocked unsafe \\input/\\include target escaping workspace root: ${rawTarget}`);
    } else {
      warnings.push(`Unresolved \\input/\\include file: ${rawTarget}`);
    }
    return null;
  }

  function expandFile(filePath) {
    const real = fs.realpathSync.native(filePath);
    if (activeStack.has(real)) {
      warnings.push(`Cycle detected in \\input graph at: ${path.relative(workspaceRoot, real)}`);
      return '';
    }
    if (expansions >= MAX_INCLUDE_EXPANSIONS) {
      warnings.push(`Expansion cap (${MAX_INCLUDE_EXPANSIONS}) reached; stopping further \\input expansion.`);
      return '';
    }
    expansions += 1;
    activeStack.add(real);
    includedFiles.push(path.relative(workspaceRoot, real).replace(/\\/g, '/'));

    const raw = fs.readFileSync(real, 'utf8').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Mask comments and verbatim blocks while preserving character offsets so raw comments stay intact in rawSource
    const scanSurface = maskVerbatimEnvironments(processLatexComments(raw, true));
    const calls = extractBalancedMacroCalls(scanSurface, ['input', 'include']);
    if (calls.length === 0) {
      activeStack.delete(real);
      return raw;
    }

    let cursor = 0;
    const chunks = [];
    for (const call of calls) {
      chunks.push(raw.slice(cursor, call.index));
      const target = resolveTexTarget(call.arg.trim(), path.dirname(real));
      if (target) {
        chunks.push(`\n% [venuegate:begin ${path.relative(workspaceRoot, target).replace(/\\/g, '/')}]\n`);
        chunks.push(expandFile(target));
        chunks.push(`\n% [venuegate:end]\n`);
      }
      cursor = call.endIndex;
    }
    chunks.push(raw.slice(cursor));
    activeStack.delete(real);
    return chunks.join('');
  }

  const rawExpanded = expandFile(resolvedEntry);
  const flattened = stripLatexComments(rawExpanded);
  return {
    rootDir: workspaceRoot,
    entryFile: path.relative(workspaceRoot, resolvedEntry).replace(/\\/g, '/'),
    includedFiles: [...new Set(includedFiles)],
    warnings,
    rawSource: rawExpanded,
    source: flattened
  };
}

export function parseBibtex(bibText) {
  const entries = [];
  const text = String(bibText ?? '');
  const re = /@([A-Za-z]{2,32})\s*([{(])/g;
  let m;

  while ((m = re.exec(text)) !== null) {
    const type = m[1].toLowerCase();
    const open = m[2];
    const close = open === '{' ? '}' : ')';
    let pos = re.lastIndex;
    let depth = 1;
    const bodyStart = pos;
    let inQuotes = false;

    while (pos < text.length && depth > 0) {
      const ch = text[pos];
      if (ch === '\\') {
        pos += 2;
        continue;
      }
      if (ch === '"' && open === '{' && depth === 1) {
        inQuotes = !inQuotes;
      } else if (!inQuotes) {
        if (ch === open) depth += 1;
        else if (ch === close) depth -= 1;
      }
      pos += 1;
    }

    if (depth !== 0) break;
    const body = text.slice(bodyStart, pos - 1);
    re.lastIndex = pos;

    if (type === 'comment' || type === 'preamble' || type === 'string') continue;
    const commaIdx = body.indexOf(',');
    if (commaIdx === -1) continue;
    const key = body.slice(0, commaIdx).trim();
    const fieldsRaw = body.slice(commaIdx + 1);
    const fields = parseBibFields(fieldsRaw);
    entries.push({ type, key, fields });
  }
  return entries;
}

function parseBibFields(raw) {
  const fields = {};
  let i = 0;
  while (i < raw.length) {
    while (i < raw.length && /[\s,]/.test(raw[i])) i += 1;
    const nameStart = i;
    while (i < raw.length && /[A-Za-z0-9_-]/.test(raw[i])) i += 1;
    const name = raw.slice(nameStart, i).toLowerCase();
    while (i < raw.length && /\s/.test(raw[i])) i += 1;
    if (!name || raw[i] !== '=') {
      while (i < raw.length && raw[i] !== ',') i += 1;
      continue;
    }
    i += 1;
    while (i < raw.length && /\s/.test(raw[i])) i += 1;
    let value = '';
    if (raw[i] === '{') {
      let depth = 0;
      const start = i + 1;
      while (i < raw.length) {
        if (raw[i] === '\\') { i += 2; continue; }
        if (raw[i] === '{') depth += 1;
        else if (raw[i] === '}') {
          depth -= 1;
          if (depth === 0) break;
        }
        i += 1;
      }
      value = raw.slice(start, i);
      i += 1;
    } else if (raw[i] === '"') {
      const start = i + 1;
      i += 1;
      while (i < raw.length) {
        if (raw[i] === '\\') { i += 2; continue; }
        if (raw[i] === '"') break;
        i += 1;
      }
      value = raw.slice(start, i);
      i += 1;
    } else {
      const start = i;
      while (i < raw.length && raw[i] !== ',' && raw[i] !== '\n') i += 1;
      value = raw.slice(start, i).trim();
    }
    fields[name] = value.replace(/\s+/g, ' ').trim();
  }
  return fields;
}

export function checkMathAndEnvBalance(strippedSource) {
  const issues = [];
  const masked = maskVerbatimEnvironments(strippedSource);
  const lines = masked.split('\n');
  const envStack = [];
  let inDisplayDollar = false;
  let displayDollarLine = 0;
  let inDisplayBracket = false;
  let displayBracketLine = 0;

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const lineNo = lineIdx + 1;
    const line = lines[lineIdx];

    if (/\\(?:section|subsection|chapter|end\{document\})\b/.test(line)) {
      if (inDisplayDollar) {
        issues.push({ line: lineNo, kind: 'unclosed_math_display', detail: `Unclosed $$ display math (opened line ${displayDollarLine}) reset at section boundary` });
        inDisplayDollar = false;
      }
      if (inDisplayBracket) {
        issues.push({ line: lineNo, kind: 'unclosed_math_bracket', detail: `Unclosed \\[ display math (opened line ${displayBracketLine}) reset at section boundary` });
        inDisplayBracket = false;
      }
    }

    // Consume escaped \\ and \$ before checking \[ / $$ so \\[4pt] is never misparsed as \[
    let i = 0;
    while (i < line.length) {
      if (line[i] === '\\') {
        const next = line[i + 1];
        if (next === '\\' || next === '$') {
          i += 2;
          continue;
        }
        if (next === '[') {
          if (!inDisplayBracket) displayBracketLine = lineNo;
          inDisplayBracket = true;
          i += 2;
          continue;
        }
        if (next === ']') {
          if (!inDisplayBracket) {
            issues.push({ line: lineNo, kind: 'unexpected_math_close', detail: 'Closing \\] without matching \\[' });
          }
          inDisplayBracket = false;
          i += 2;
          continue;
        }
      }
      if (line[i] === '$' && line[i + 1] === '$') {
        if (!inDisplayDollar) displayDollarLine = lineNo;
        inDisplayDollar = !inDisplayDollar;
        i += 2;
        continue;
      }
      i += 1;
    }

    const envRe = /\\(begin|end)\{([A-Za-z*]{1,32})\}/g;
    let m;
    while ((m = envRe.exec(line)) !== null) {
      const kind = m[1];
      const envName = m[2];
      if (kind === 'begin') {
        envStack.push({ envName, line: lineNo });
      } else {
        if (envStack.length === 0) {
          issues.push({ line: lineNo, kind: 'unexpected_end_env', detail: `\\end{${envName}} without matching \\begin` });
        } else {
          const top = envStack[envStack.length - 1];
          if (top.envName === envName) {
            envStack.pop();
          } else {
            issues.push({
              line: lineNo,
              kind: 'mismatched_env',
              detail: `Expected \\end{${top.envName}} (opened line ${top.line}), found \\end{${envName}}`
            });
          }
        }
      }
    }
  }

  if (inDisplayDollar) {
    issues.push({ line: displayDollarLine || lines.length, kind: 'unclosed_math_display', detail: `Unclosed $$ display math at end of document (opened line ${displayDollarLine || lines.length})` });
  }
  if (inDisplayBracket) {
    issues.push({ line: displayBracketLine || lines.length, kind: 'unclosed_math_bracket', detail: `Unclosed \\[ display math at end of document (opened line ${displayBracketLine || lines.length})` });
  }
  for (const unclosed of envStack) {
    issues.push({ line: unclosed.line, kind: 'unclosed_env', detail: `Unclosed \\begin{${unclosed.envName}}` });
  }
  return issues;
}

export function diagnoseLatexLog(logText) {
  const diagnostics = [];
  const seen = new Set();
  const lines = String(logText ?? '').replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fle = line.match(/^([^:\s][^:]*\.tex):(\d+):\s*(.+)$/);
    if (fle) {
      const key = `${fle[1]}:${fle[2]}:${fle[3]}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({ severity: 'error', file: fle[1], line: Number(fle[2]), message: fle[3].trim() });
      }
      continue;
    }
    if (line.startsWith('! ')) {
      let errLine = null;
      for (let j = i + 1; j < Math.min(i + 6, lines.length); j += 1) {
        const lm = lines[j].match(/^l\.(\d+)/) || lines[j].match(/on input line (\d+)/);
        if (lm) {
          errLine = Number(lm[1]);
          break;
        }
      }
      const msg = line.slice(2).trim();
      const key = `bang:${errLine}:${msg}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({ severity: 'error', file: null, line: errLine, message: msg });
      }
      continue;
    }
    const warn = line.match(/^LaTeX Warning:\s*(.+)$/);
    if (warn) {
      const msg = warn[1].trim();
      const key = `warn:${msg}`;
      if (!seen.has(key)) {
        seen.add(key);
        diagnostics.push({ severity: 'warning', file: null, line: null, message: msg });
      }
    }
  }
  return diagnostics;
}

function skipBalancedGroup(text, pos, openCh, closeCh) {
  if (pos >= text.length || text[pos] !== openCh) return -1;
  let depth = 0;
  let i = pos;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
      continue;
    }
    if (text[i] === openCh) depth += 1;
    else if (text[i] === closeCh) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return -1;
}

function rewriteBalancedMacros(input, macroSet, argCount, keepArgIdx) {
  let out = '';
  let i = 0;
  const len = input.length;
  let unclosedBracket = false;
  let unclosedBrace = false;

  while (i < len) {
    if (input[i] === '\\') {
      let j = i + 1;
      while (j < len && /[A-Za-z@]/.test(input[j])) j += 1;
      const name = input.slice(i + 1, j);
      if (macroSet.has(name)) {
        let pos = j;
        if (input[pos] === '*') pos += 1;
        while (pos < len) {
          while (pos < len && /\s/.test(input[pos])) pos += 1;
          if (input[pos] !== '[') break;
          if (unclosedBracket) break;
          const nextPos = skipBalancedGroup(input, pos, '[', ']');
          if (nextPos === -1) {
            unclosedBracket = true;
            break;
          }
          pos = nextPos;
        }
        const args = [];
        let ok = !unclosedBrace;
        for (let a = 0; ok && a < argCount; a += 1) {
          while (pos < len && /\s/.test(input[pos])) pos += 1;
          if (input[pos] !== '{') {
            ok = false;
            break;
          }
          const argEnd = skipBalancedGroup(input, pos, '{', '}');
          if (argEnd === -1) {
            unclosedBrace = true;
            ok = false;
            break;
          }
          args.push(input.slice(pos + 1, argEnd - 1));
          pos = argEnd;
        }
        if (ok) {
          // Non-recursive unwrap: outer bounded pass loop expands nested macros safely in O(1) stack depth
          if (keepArgIdx >= 0 && keepArgIdx < args.length) {
            out += ' ' + args[keepArgIdx] + ' ';
          } else {
            out += ' ';
          }
          i = pos;
          continue;
        }
      }
    }
    out += input[i];
    i += 1;
  }
  return out;
}

const TITLE_DROP_1ARG_MACROS = new Set(['thanks', 'footnote', 'footnotemark', 'label', 'vspace', 'hspace']);
const TITLE_UNWRAP_2ARG_MACROS = new Set(['textcolor', 'href', 'texorpdfstring']);
const MAX_TITLE_CLEAN_CHARS = 16384;

export function cleanLatexTitle(rawTitle) {
  let out = String(rawTitle ?? '').slice(0, MAX_TITLE_CLEAN_CHARS);
  // Iteratively strip footnotes/thanks and unwrap 2-arg macros (\textcolor{c}{inner}, \href{url}{inner}) with O(1) stack
  for (let pass = 0; pass < 8; pass += 1) {
    const next = rewriteBalancedMacros(
      rewriteBalancedMacros(out, TITLE_DROP_1ARG_MACROS, 1, -1),
      TITLE_UNWRAP_2ARG_MACROS,
      2,
      1
    );
    if (next === out) break;
    out = next;
  }
  // Replace explicit LaTeX linebreaks (\\ or \\[4pt] or \newline) with spaces
  out = out.replace(/\\\\(?:\*?\s*\[[^\]]*\])?/g, ' ').replace(/\\newline\b/g, ' ');
  // Strip sizing/formatting command names while keeping inner text (\Huge{\textit{Foo}} -> Foo)
  out = out.replace(/\\[A-Za-z@]+\*?(?:\[[^\]]*\])?/g, ' ');
  out = out.replace(/[{}~]/g, ' ').replace(/\s+/g, ' ').trim();
  return out;
}

function stripLatexMarkupForWordCount(text) {
  let out = String(text ?? '')
    .replace(/\\begin\{(?:equation|align|gather|thebibliography)\*?\}[\s\S]*?\\end\{(?:equation|align|gather|thebibliography)\*?\}/g, ' ')
    // Unwrap two-argument text-bearing macros before stripping general commands
    .replace(/\\(?:textcolor|href)\*?(?:\[[^\]]*\])?\{[^{}]*\}\{([^{}]*)\}/g, ' $1 ')
    // Remove structural/non-prose macros together with their metadata brace arguments
    .replace(/\\(?:cite[a-z]*|ref|eqref|autoref|cref|Cref|pageref|label|bibliography|bibliographystyle|usepackage|RequirePackage|documentclass|includegraphics|vspace|hspace|setlength|addtolength|pagestyle|thispagestyle|color|hypersetup|begin|end)\*?(?:\[[^\]]*\])?\{[^{}]*\}/g, ' ');
  // Strip remaining command tokens (e.g. \textit, \textbf, \texttt, \emph, custom text macros) while PRESERVING brace-enclosed prose
  out = out
    .replace(/\\[A-Za-z@]+\*?(?:\[[^\]]*\])?/g, ' ')
    .replace(/[{}~\\$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function analyzeLatexDocument(rawSource, options = {}) {
  const isLatex = looksLikeLatex(rawSource);
  const stripped = isLatex ? stripLatexComments(rawSource) : stripNonLatexMetaDirectives(rawSource);
  const masked = isLatex ? maskVerbatimEnvironments(stripped) : stripped;

  const docClassCalls = extractBalancedMacroCalls(masked, ['documentclass']);
  const docClass = docClassCalls[0]
    ? {
        name: docClassCalls[0].arg.trim(),
        options: docClassCalls[0].optionals.flatMap((opt) => opt.split(',').map((s) => s.trim()).filter(Boolean))
      }
    : null;

  const pkgCalls = extractBalancedMacroCalls(masked, ['usepackage', 'RequirePackage']);
  const packages = [];
  for (const call of pkgCalls) {
    const opts = call.optionals.flatMap((o) => o.split(',').map((s) => s.trim()).filter(Boolean));
    for (const pkg of call.arg.split(',').map((s) => s.trim()).filter(Boolean)) {
      packages.push({ name: pkg, options: opts });
    }
  }

  const titleCall = extractBalancedMacroCalls(masked, ['title'])[0];
  const authorCalls = extractBalancedMacroCalls(masked, ['author', 'icmlauthor', 'affiliation', 'institute']);
  const sectionCalls = extractBalancedMacroCalls(masked, ['section', 'subsection', 'subsubsection', 'paragraph']);
  const sections = sectionCalls.map((c) => ({
    level: c.name,
    title: c.arg.replace(/\s+/g, ' ').trim(),
    index: c.index
  }));

  // Fallback heading & title detection for Markdown, DOCX, PDF, HTML, and plain-text manuscripts
  let fallbackTitle = '';
  if (sections.length === 0) {
    const mdHeadingRe = /^(#{1,3})\s+(.{2,140})$/gm;
    let hm;
    while ((hm = mdHeadingRe.exec(masked)) !== null) {
      const hText = hm[2].replace(/\s*#+\s*$/, '').replace(/\s+/g, ' ').trim();
      if (!fallbackTitle && hm[1].length === 1 && !/^(?:abstract|introduction|references)\b/i.test(hText)) {
        fallbackTitle = hText;
      } else {
        sections.push({
          level: hm[1].length === 1 ? 'section' : (hm[1].length === 2 ? 'subsection' : 'subsubsection'),
          title: hText,
          index: hm.index
        });
      }
    }
    if (sections.length === 0) {
      const plainHeadingRe = /^(?:\d+(?:\.\d+)*\.?\s+)?(Abstract|Introduction|Related Work|Background|Method(?:s|ology)?|Approach|System Design|Experiments?|Evaluation|Results?|Discussion|Limitations?|Threats to Validity|Ethics(?:\s+(?:Statement|Considerations))?|Ethical Considerations|Broader Impact|Impact Statement|Data Availability|Open Science|Reproducibility|Conclusion(?:s)?|References|Acknowledgments?)\s*$/gim;
      let pm;
      while ((pm = plainHeadingRe.exec(masked)) !== null) {
        sections.push({
          level: 'section',
          title: pm[1].replace(/\s+/g, ' ').trim(),
          index: pm.index
        });
      }
    }
  }

  // Separate body vs preamble early so preamble macro definitions (\def\figref#1{\ref{#1}}) never trigger false broken refs
  const beginDocIdx = masked.indexOf('\\begin{document}');
  const endDocIdx = masked.indexOf('\\end{document}');
  const docBody = beginDocIdx !== -1
    ? masked.slice(beginDocIdx + '\\begin{document}'.length, endDocIdx !== -1 ? endDocIdx : masked.length)
    : masked;

  const labelCalls = extractBalancedMacroCalls(docBody, ['label']);
  const refCalls = extractBalancedMacroCalls(docBody, ['ref', 'eqref', 'autoref', 'cref', 'Cref', 'pageref']);
  const citeCalls = extractBalancedMacroCalls(docBody, ['cite', 'citep', 'citet', 'citealp', 'citeauthor', 'autocite', 'parencite', 'textcite']);
  const urlCalls = extractBalancedMacroCalls(masked, ['url', 'href']);
  const bibCalls = extractBalancedMacroCalls(masked, ['bibliography', 'addbibresource']);

  const isMacroParam = (s) => /#\d/.test(s);
  const labels = new Set(labelCalls.map((c) => c.arg.trim()).filter((s) => s && !isMacroParam(s)));
  const refs = refCalls.flatMap((c) => c.arg.split(',').map((s) => s.trim()).filter((s) => s && !isMacroParam(s)));
  const brokenRefs = [...new Set(refs.filter((r) => !labels.has(r)))];

  const citations = [...new Set(citeCalls.flatMap((c) => c.arg.split(',').map((s) => s.trim()).filter((s) => s && !isMacroParam(s))))];

  // Extract raw URLs both inside \url/\href and bare in non-verbatim text
  const urls = new Set(urlCalls.map((c) => c.arg.trim()).filter(Boolean));
  const bareUrlRe = /\bhttps?:\/\/[^\s}\])"'<>]+/gi;
  let um;
  while ((um = bareUrlRe.exec(masked)) !== null) {
    urls.add(um[0].replace(/[.,;]+$/, ''));
  }

  const bibStartMatch = docBody.match(/\\(?:bibliography\{|printbibliography|begin\{thebibliography\})/);
  const appendixMatch = docBody.match(/\\appendix\b|\\section\*?\{\s*Appendix\b/i);
  const refsSplitIdx = bibStartMatch ? bibStartMatch.index : docBody.length;
  const appSplitIdx = appendixMatch ? appendixMatch.index : docBody.length;
  const mainEndIdx = Math.min(refsSplitIdx, appSplitIdx);

  const mainText = docBody.slice(0, mainEndIdx);
  // Body + appendix excludes only bibliography blocks (works whether \appendix is before or after \bibliography)
  const bodyPlusAppendixText = docBody
    .replace(/\\begin\{thebibliography\}[\s\S]*?\\end\{thebibliography\}/g, ' ')
    .replace(/\\(?:bibliography|bibliographystyle)\{[^{}]*\}|\\printbibliography(?:\[[^\]]*\])?/g, ' ');
  const bodyPlusAppAppendixMatch = bodyPlusAppendixText.match(/\\appendix\b|\\section\*?\{\s*Appendix\b/i);
  const appendixOnlyText = bodyPlusAppAppendixMatch
    ? bodyPlusAppendixText.slice(bodyPlusAppAppendixMatch.index)
    : '';

  const abstractMatch = docBody.match(/\\begin\{abstract\}([\s\S]*?)\\end\{abstract\}/);
  let abstractText = abstractMatch ? stripLatexMarkupForWordCount(abstractMatch[1]) : '';
  if (!abstractText) {
    const plainAbs = docBody.match(/(?:^|\n)(?:#{1,3}\s*)?Abstract\s*\n+([\s\S]{30,3000}?)(?=\n(?:#{1,3}\s+|\d+\.?\s+[A-Z]|Introduction\b|Keywords\b)|$)/i);
    if (plainAbs) {
      abstractText = plainAbs[1].replace(/\s+/g, ' ').trim();
    }
  }
  const abstractWords = abstractText ? abstractText.split(/\s+/).filter(Boolean).length : 0;

  const plainMain = stripLatexMarkupForWordCount(mainText);
  const bodyWords = plainMain ? plainMain.split(/\s+/).filter(Boolean).length : 0;
  const plainBodyPlusApp = stripLatexMarkupForWordCount(bodyPlusAppendixText);
  const bodyPlusAppendixWords = plainBodyPlusApp ? plainBodyPlusApp.split(/\s+/).filter(Boolean).length : 0;
  const plainAppendix = stripLatexMarkupForWordCount(appendixOnlyText);
  const appendixWords = plainAppendix ? plainAppendix.split(/\s+/).filter(Boolean).length : 0;
  const plainFull = stripLatexMarkupForWordCount(docBody);
  const totalWords = plainFull ? plainFull.split(/\s+/).filter(Boolean).length : 0;

  // Allow explicit page override (e.g. from PDF / compiled metadata or test fixture comment % venuegate:pages=N)
  const rawStr = String(rawSource ?? '');
  const explicitPageMatch = rawStr.match(/%\s*venuegate:pages\s*=\s*(\d+(?:\.\d+)?)/i);
  const explicitBodyAppPagesMatch = rawStr.match(/%\s*venuegate:body_plus_appendix_pages\s*=\s*(\d+(?:\.\d+)?)/i);
  const explicitRefPagesMatch = rawStr.match(/%\s*venuegate:ref_pages\s*=\s*(\d+(?:\.\d+)?)/i);
  const explicitTotalPagesMatch = rawStr.match(/%\s*venuegate:total_pages\s*=\s*(\d+(?:\.\d+)?)/i);

  const isTwoCol = Boolean(
    docClass?.options.some((o) => /twocolumn|sigconf|acmtog|conference|journal/i.test(o)) ||
    /IEEEtran|cvpr|iccv|icml|aaai|ijcai|usenix|acl|emnlp/i.test(docClass?.name ?? '') ||
    packages.some((p) => /^(?:cvpr|iccv|icml\d*|aaai\d*|ijcai\d*|acl|emnlp|usenix)/i.test(p.name))
  );
  const wordsPerPage = isTwoCol ? 820 : 520;
  const figureCount = (mainText.match(/\\begin\{figure\*?\}/g) ?? []).length;
  const tableCount = (mainText.match(/\\begin\{table\*?\}/g) ?? []).length;
  const appFigureCount = (appendixOnlyText.match(/\\begin\{figure\*?\}/g) ?? []).length;
  const appTableCount = (appendixOnlyText.match(/\\begin\{table\*?\}/g) ?? []).length;

  const estimatedBodyPages = explicitPageMatch
    ? Number(explicitPageMatch[1])
    : Number(Math.max(1, (bodyWords / wordsPerPage) + figureCount * 0.35 + tableCount * 0.3).toFixed(1));

  let estimatedBodyPlusAppendixPages;
  if (explicitBodyAppPagesMatch) {
    estimatedBodyPlusAppendixPages = Number(explicitBodyAppPagesMatch[1]);
  } else if (explicitTotalPagesMatch && explicitRefPagesMatch) {
    estimatedBodyPlusAppendixPages = Number(Math.max(estimatedBodyPages, Number(explicitTotalPagesMatch[1]) - Number(explicitRefPagesMatch[1])).toFixed(1));
  } else if (explicitPageMatch) {
    const appExtra = appendixMatch ? (appendixWords / wordsPerPage) + appFigureCount * 0.35 + appTableCount * 0.3 : 0;
    estimatedBodyPlusAppendixPages = Number((estimatedBodyPages + appExtra).toFixed(1));
  } else {
    estimatedBodyPlusAppendixPages = Number(Math.max(
      estimatedBodyPages,
      (bodyPlusAppendixWords / wordsPerPage) + (figureCount + appFigureCount) * 0.35 + (tableCount + appTableCount) * 0.3
    ).toFixed(1));
  }

  const estimatedTotalPages = explicitTotalPagesMatch
    ? Number(explicitTotalPagesMatch[1])
    : Number(Math.max(estimatedBodyPlusAppendixPages, (totalWords / wordsPerPage) + (figureCount + appFigureCount) * 0.35 + (tableCount + appTableCount) * 0.3).toFixed(1));
  const estimatedRefPages = explicitRefPagesMatch
    ? Number(explicitRefPagesMatch[1])
    : Number(Math.max(0, estimatedTotalPages - estimatedBodyPlusAppendixPages).toFixed(1));

  const balanceIssues = checkMathAndEnvBalance(masked);

  // Detect layout tampering hacks (\vspace{-...}, \baselinestretch, \linespread, negative margin shifts)
  const layoutHacks = [];
  const vspaceRe = /\\vspace\*?\{\s*-\s*([0-9.]+)\s*(pt|mm|cm|in|em|ex)\s*\}/gi;
  let vm;
  while ((vm = vspaceRe.exec(masked)) !== null) {
    const mag = Number(vm[1]);
    const unit = vm[2].toLowerCase();
    if ((unit === 'pt' && mag >= 6) || (unit === 'mm' && mag >= 3) || (unit === 'cm' && mag >= 0.3) || (unit === 'em' && mag >= 0.5)) {
      layoutHacks.push(`Aggressive negative vertical spacing: ${vm[0]}`);
    }
  }
  if (/\\renewcommand\{\\baselinestretch\}\{\s*0?\.[0-8]/.test(masked) || /\\linespread\{\s*0?\.[0-8]/.test(masked)) {
    layoutHacks.push('Line-spacing compression detected (\\baselinestretch / \\linespread < 0.9)');
  }
  if (/\\addtolength\{\\(?:textheight|textwidth|topmargin|oddsidemargin)\}/.test(masked)) {
    layoutHacks.push('Manual page-margin alteration detected (\\addtolength on page dimensions)');
  }

  return {
    docClass,
    packages,
    packageNames: [...new Set(packages.map((p) => p.name))],
    title: titleCall ? cleanLatexTitle(titleCall.arg) : fallbackTitle,
    titleRaw: titleCall ? titleCall.arg.replace(/\s+/g, ' ').trim() : fallbackTitle,
    authorsRaw: authorCalls.map((c) => c.arg.replace(/\s+/g, ' ').trim()).filter(Boolean),
    sections,
    sectionTitlesLower: sections.map((s) => s.title.toLowerCase()),
    abstractText,
    abstractWords,
    bodyWords,
    bodyPlusAppendixWords,
    totalWords,
    figureCount,
    tableCount,
    isTwoCol,
    estimatedBodyPages,
    estimatedBodyPlusAppendixPages,
    estimatedRefPages,
    estimatedTotalPages,
    pageCountSource: (explicitPageMatch || explicitBodyAppPagesMatch || explicitTotalPagesMatch) ? 'explicit_metadata' : 'heuristic_word_figure_estimate',
    labels: [...labels],
    refs: [...new Set(refs)],
    brokenRefs,
    citations,
    bibFiles: bibCalls.flatMap((c) => c.arg.split(',').map((s) => s.trim()).filter(Boolean)),
    urls: [...urls],
    layoutHacks,
    balanceIssues,
    strippedSource: stripped,
    maskedSource: masked,
    plainMainText: plainMain,
    options
  };
}
