// Zero-dependency strict YAML subset parser & serializer for VenueGate Registry.
// Hardened against prototype pollution across ALL mapping forms (block, flow, sequence inline),
// rejects tabs, unclosed flow collections, and trailing garbage after quoted strings,
// and supports standard block chomping indicators (|, |-, |+, >, >-, >+).

export class YamlParseError extends Error {
  constructor(message, lineNumber) {
    super(lineNumber ? `YAML parse error at line ${lineNumber}: ${message}` : `YAML parse error: ${message}`);
    this.name = 'YamlParseError';
    this.lineNumber = lineNumber ?? null;
  }
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function safeAssign(obj, key, value, lineNumber) {
  if (FORBIDDEN_KEYS.has(key)) {
    throw new YamlParseError(`Forbidden prototype-pollution key "${key}"`, lineNumber);
  }
  Object.defineProperty(obj, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}

function stripInlineComment(raw) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && raw[i + 1] === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  return raw.trimEnd();
}

function findUnquotedColon(str) {
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let bracketDepth = 0;
  let braceDepth = 0;
  for (let i = 0; i < str.length; i += 1) {
    const ch = str[i];
    if (inDouble) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'" && str[i + 1] === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === '[') bracketDepth += 1;
    else if (ch === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === '{') braceDepth += 1;
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    else if (ch === ':' && bracketDepth === 0 && braceDepth === 0) {
      const next = str[i + 1];
      if (next === undefined || next === ' ' || next === '\t') {
        return i;
      }
    }
  }
  return -1;
}

function splitFlowItems(inner, lineNumber) {
  const items = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  let escaped = false;
  let depth = 0;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (inDouble) {
      cur += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      cur += ch;
      if (ch === "'" && inner[i + 1] === "'") {
        cur += "'";
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      cur += ch;
    } else if (ch === "'") {
      inSingle = true;
      cur += ch;
    } else if (ch === '[' || ch === '{') {
      depth += 1;
      cur += ch;
    } else if (ch === ']' || ch === '}') {
      depth -= 1;
      if (depth < 0) throw new YamlParseError('Unmatched closing bracket/brace', lineNumber);
      cur += ch;
    } else if (ch === ',' && depth === 0) {
      items.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (inSingle || inDouble) throw new YamlParseError('Unterminated quote in flow collection', lineNumber);
  if (depth !== 0) throw new YamlParseError('Unclosed bracket/brace in flow collection', lineNumber);
  if (cur.trim().length > 0) items.push(cur.trim());
  return items;
}

function parseDoubleQuoted(raw, lineNumber) {
  let out = '';
  let closed = false;
  let i = 1;
  for (; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '\\') {
      i += 1;
      if (i >= raw.length) throw new YamlParseError('Trailing backslash in double-quoted string', lineNumber);
      const esc = raw[i];
      switch (esc) {
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'u': {
          const hex = raw.slice(i + 1, i + 5);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) {
            throw new YamlParseError(`Invalid \\u escape: \\u${hex}`, lineNumber);
          }
          out += String.fromCharCode(parseInt(hex, 16));
          i += 4;
          break;
        }
        default:
          out += esc;
      }
      continue;
    }
    if (ch === '"') {
      closed = true;
      i += 1;
      break;
    }
    out += ch;
  }
  if (!closed) throw new YamlParseError('Unterminated double-quoted string', lineNumber);
  if (raw.slice(i).trim().length > 0) {
    throw new YamlParseError(`Unexpected trailing content after double-quoted string: ${raw.slice(i)}`, lineNumber);
  }
  return out;
}

function parseSingleQuoted(raw, lineNumber) {
  let out = '';
  let closed = false;
  let i = 1;
  for (; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === "'") {
      if (raw[i + 1] === "'") {
        out += "'";
        i += 1;
        continue;
      }
      closed = true;
      i += 1;
      break;
    }
    out += ch;
  }
  if (!closed) throw new YamlParseError('Unterminated single-quoted string', lineNumber);
  if (raw.slice(i).trim().length > 0) {
    throw new YamlParseError(`Unexpected trailing content after single-quoted string: ${raw.slice(i)}`, lineNumber);
  }
  return out;
}

function parseKey(rawKey, lineNumber) {
  const k = rawKey.trim();
  if (!k) throw new YamlParseError('Empty mapping key', lineNumber);
  let resolved = k;
  if (k.startsWith('"')) resolved = parseDoubleQuoted(k, lineNumber);
  else if (k.startsWith("'")) resolved = parseSingleQuoted(k, lineNumber);
  if (FORBIDDEN_KEYS.has(resolved)) {
    throw new YamlParseError(`Forbidden prototype-pollution key "${resolved}"`, lineNumber);
  }
  return resolved;
}

function parseScalar(raw, lineNumber) {
  const s = raw.trim();
  if (s === '' || s === 'null' || s === '~') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;

  if (s.startsWith('"')) return parseDoubleQuoted(s, lineNumber);
  if (s.startsWith("'")) return parseSingleQuoted(s, lineNumber);

  if (s.startsWith('[')) {
    if (!s.endsWith(']')) throw new YamlParseError('Unclosed flow sequence "["', lineNumber);
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return splitFlowItems(inner, lineNumber).map((item) => parseScalar(item, lineNumber));
  }
  if (s.startsWith('{')) {
    if (!s.endsWith('}')) throw new YamlParseError('Unclosed flow mapping "{"', lineNumber);
    const inner = s.slice(1, -1).trim();
    if (!inner) return {};
    const obj = {};
    for (const part of splitFlowItems(inner, lineNumber)) {
      const idx = findUnquotedColon(part);
      if (idx === -1) throw new YamlParseError(`Expected key: value in flow mapping: ${part}`, lineNumber);
      const key = parseKey(part.slice(0, idx), lineNumber);
      const val = parseScalar(part.slice(idx + 1), lineNumber);
      safeAssign(obj, key, val, lineNumber);
    }
    return obj;
  }
  if (/^-?(?:0|[1-9]\d*)$/.test(s)) {
    const n = Number(s);
    if (Number.isSafeInteger(n)) return n;
  }
  if (/^-?(?:0|[1-9]\d*)\.\d+(?:[eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n)) return n;
  }
  return s;
}

function isBlockScalarHeader(valStr) {
  return /^(?:\||>)[+-]?$/.test(valStr);
}

function preprocessLines(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = clean.split('\n');
  const lines = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const raw = rawLines[i];
    const lineNumber = i + 1;
    const match = raw.match(/^( *)/);
    const indent = match ? match[1].length : 0;
    if (raw.slice(indent).startsWith('\t')) {
      throw new YamlParseError('Tabs are forbidden in YAML indentation', lineNumber);
    }
    lines.push({ raw, lineNumber, indent });
  }
  return lines;
}

function isBlankOrComment(line) {
  const trimmed = line.raw.trim();
  return trimmed === '' || trimmed.startsWith('#') || trimmed === '---' || trimmed === '...';
}

function parseBlockScalar(lines, startIdx, parentIndent, header) {
  const style = header[0]; // '|' or '>'
  const chomp = header[1] ?? ''; // '', '-', '+'
  const collected = [];
  let blockIndent = null;
  let idx = startIdx;
  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.raw.trim();
    if (trimmed === '') {
      collected.push('');
      idx += 1;
      continue;
    }
    if (blockIndent === null) {
      if (line.indent <= parentIndent) break;
      blockIndent = line.indent;
    } else if (line.indent < blockIndent) {
      break;
    }
    collected.push(line.raw.slice(blockIndent));
    idx += 1;
  }
  if (chomp !== '+') {
    while (collected.length > 0 && collected[collected.length - 1] === '') {
      collected.pop();
    }
  }
  let value = style === '>'
    ? collected.join('\n').replace(/([^\n])\n([^\n])/g, '$1 $2')
    : collected.join('\n');
  if (chomp === '+' && !value.endsWith('\n')) value += '\n';
  return { value, nextIdx: idx };
}

function nextMeaningfulIndex(lines, idx) {
  while (idx < lines.length && isBlankOrComment(lines[idx])) {
    idx += 1;
  }
  return idx;
}

function parseNode(lines, idx, expectedIndent) {
  idx = nextMeaningfulIndex(lines, idx);
  if (idx >= lines.length) return { value: null, nextIdx: idx };

  const first = lines[idx];
  const stripped = stripInlineComment(first.raw.slice(first.indent));
  if (first.indent < expectedIndent) {
    return { value: null, nextIdx: idx };
  }
  const baseIndent = first.indent;

  if (stripped === '-' || stripped.startsWith('- ')) {
    return parseSequence(lines, idx, baseIndent);
  }
  if (findUnquotedColon(stripped) !== -1) {
    return parseMapping(lines, idx, baseIndent);
  }
  return { value: parseScalar(stripped, first.lineNumber), nextIdx: idx + 1 };
}

function parseSequence(lines, idx, seqIndent) {
  const arr = [];
  while (idx < lines.length) {
    idx = nextMeaningfulIndex(lines, idx);
    if (idx >= lines.length) break;
    const line = lines[idx];
    if (line.indent < seqIndent) break;
    if (line.indent > seqIndent) {
      throw new YamlParseError(`Unexpected indentation ${line.indent} in sequence (expected ${seqIndent})`, line.lineNumber);
    }
    const stripped = stripInlineComment(line.raw.slice(line.indent));
    if (!(stripped === '-' || stripped.startsWith('- '))) break;

    const rest = stripped === '-' ? '' : stripped.slice(2).trimStart();
    if (rest === '') {
      const nextIdx = nextMeaningfulIndex(lines, idx + 1);
      if (nextIdx >= lines.length || lines[nextIdx].indent <= seqIndent) {
        arr.push(null);
        idx = nextIdx;
      } else {
        const child = parseNode(lines, nextIdx, lines[nextIdx].indent);
        arr.push(child.value);
        idx = child.nextIdx;
      }
      continue;
    }

    if (isBlockScalarHeader(rest)) {
      const blk = parseBlockScalar(lines, idx + 1, seqIndent, rest);
      arr.push(blk.value);
      idx = blk.nextIdx;
      continue;
    }

    const colonPos = findUnquotedColon(rest);
    if (colonPos !== -1 && !rest.startsWith('{') && !rest.startsWith('[')) {
      const virtualIndent = seqIndent + 2;
      const obj = {};
      const key = parseKey(rest.slice(0, colonPos), line.lineNumber);
      const valStr = rest.slice(colonPos + 1).trim();
      if (isBlockScalarHeader(valStr)) {
        const blk = parseBlockScalar(lines, idx + 1, virtualIndent, valStr);
        safeAssign(obj, key, blk.value, line.lineNumber);
        idx = blk.nextIdx;
      } else if (valStr === '') {
        const nextIdx = nextMeaningfulIndex(lines, idx + 1);
        if (nextIdx < lines.length && lines[nextIdx].indent > virtualIndent) {
          const child = parseNode(lines, nextIdx, lines[nextIdx].indent);
          safeAssign(obj, key, child.value, line.lineNumber);
          idx = child.nextIdx;
        } else {
          safeAssign(obj, key, null, line.lineNumber);
          idx = nextIdx;
        }
      } else {
        safeAssign(obj, key, parseScalar(valStr, line.lineNumber), line.lineNumber);
        idx += 1;
      }
      const siblingIdx = nextMeaningfulIndex(lines, idx);
      if (siblingIdx < lines.length && lines[siblingIdx].indent >= virtualIndent) {
        const extra = parseMapping(lines, siblingIdx, lines[siblingIdx].indent);
        for (const [ek, ev] of Object.entries(extra.value)) {
          safeAssign(obj, ek, ev, line.lineNumber);
        }
        idx = extra.nextIdx;
      }
      arr.push(obj);
      continue;
    }

    arr.push(parseScalar(rest, line.lineNumber));
    idx += 1;
  }
  return { value: arr, nextIdx: idx };
}

function parseMapping(lines, idx, mapIndent) {
  const obj = {};
  while (idx < lines.length) {
    idx = nextMeaningfulIndex(lines, idx);
    if (idx >= lines.length) break;
    const line = lines[idx];
    if (line.indent < mapIndent) break;
    if (line.indent > mapIndent) {
      throw new YamlParseError(`Unexpected indentation ${line.indent} in mapping (expected ${mapIndent})`, line.lineNumber);
    }
    const stripped = stripInlineComment(line.raw.slice(line.indent));
    if (stripped === '-' || stripped.startsWith('- ')) break;

    const colonPos = findUnquotedColon(stripped);
    if (colonPos === -1) {
      throw new YamlParseError(`Expected "key: value" mapping entry, got: ${stripped}`, line.lineNumber);
    }
    const key = parseKey(stripped.slice(0, colonPos), line.lineNumber);
    const valStr = stripped.slice(colonPos + 1).trim();

    if (isBlockScalarHeader(valStr)) {
      const blk = parseBlockScalar(lines, idx + 1, mapIndent, valStr);
      safeAssign(obj, key, blk.value, line.lineNumber);
      idx = blk.nextIdx;
    } else if (valStr === '') {
      const nextIdx = nextMeaningfulIndex(lines, idx + 1);
      if (nextIdx >= lines.length || lines[nextIdx].indent < mapIndent) {
        safeAssign(obj, key, null, line.lineNumber);
        idx = nextIdx;
      } else if (lines[nextIdx].indent === mapIndent) {
        const nextStripped = stripInlineComment(lines[nextIdx].raw.slice(lines[nextIdx].indent));
        if (nextStripped === '-' || nextStripped.startsWith('- ')) {
          const seq = parseSequence(lines, nextIdx, mapIndent);
          safeAssign(obj, key, seq.value, line.lineNumber);
          idx = seq.nextIdx;
        } else {
          safeAssign(obj, key, null, line.lineNumber);
          idx = nextIdx;
        }
      } else {
        const child = parseNode(lines, nextIdx, lines[nextIdx].indent);
        safeAssign(obj, key, child.value, line.lineNumber);
        idx = child.nextIdx;
      }
    } else {
      safeAssign(obj, key, parseScalar(valStr, line.lineNumber), line.lineNumber);
      idx += 1;
    }
  }
  return { value: obj, nextIdx: idx };
}

export function parseYaml(text) {
  if (typeof text !== 'string') {
    throw new YamlParseError('Input must be a string');
  }
  const lines = preprocessLines(text);
  const start = nextMeaningfulIndex(lines, 0);
  if (start >= lines.length) return {};
  const { value, nextIdx } = parseNode(lines, start, lines[start].indent);
  const trailing = nextMeaningfulIndex(lines, nextIdx);
  if (trailing < lines.length) {
    throw new YamlParseError('Unexpected trailing YAML content', lines[trailing].lineNumber);
  }
  return value;
}

function needsQuotes(str) {
  if (str === '') return true;
  if (/^(?:true|false|null|~|-?(?:0|[1-9]\d*)(?:\.\d+)?)$/i.test(str)) return true;
  if (/^[\s\-?:,\[\]{}#&*!|>'"%@`]/.test(str)) return true;
  if (/[\n\r\t:#]/.test(str) || /\s$/.test(str)) return true;
  return false;
}

function formatKey(k) {
  return /^[A-Za-z0-9_.-]+$/.test(k) ? k : JSON.stringify(k);
}

function formatScalar(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const s = String(val);
  return needsQuotes(s) ? JSON.stringify(s) : s;
}

function isSimpleInlineArray(arr) {
  return arr.length <= 6 && arr.every((v) => v === null || (typeof v !== 'object' && String(v).length < 40 && !String(v).includes('\n')));
}

export function stringifyYaml(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (value === null || value === undefined || typeof value !== 'object') {
    return formatScalar(value);
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (isSimpleInlineArray(value)) {
      return `[${value.map(formatScalar).join(', ')}]`;
    }
    return value.map((item) => {
      if (Array.isArray(item)) {
        if (item.length === 0) return `${pad}- []`;
        if (isSimpleInlineArray(item)) return `${pad}- [${item.map(formatScalar).join(', ')}]`;
        return `${pad}-\n${stringifyYaml(item, indent + 2)}`;
      }
      if (item !== null && typeof item === 'object') {
        const entries = Object.entries(item).filter(([, v]) => v !== undefined);
        if (entries.length === 0) return `${pad}- {}`;
        const renderEntry = ([k, v], first) => {
          const prefix = first ? `${pad}- ` : `${pad}  `;
          const fk = formatKey(k);
          if (v === null || typeof v !== 'object') return `${prefix}${fk}: ${formatScalar(v)}`;
          if (Array.isArray(v)) {
            if (v.length === 0) return `${prefix}${fk}: []`;
            if (isSimpleInlineArray(v)) return `${prefix}${fk}: [${v.map(formatScalar).join(', ')}]`;
            return `${prefix}${fk}:\n${stringifyYaml(v, indent + 4)}`;
          }
          if (Object.keys(v).length === 0) return `${prefix}${fk}: {}`;
          return `${prefix}${fk}:\n${stringifyYaml(v, indent + 4)}`;
        };
        return entries.map((e, i) => renderEntry(e, i === 0)).join('\n');
      }
      return `${pad}- ${formatScalar(item)}`;
    }).join('\n');
  }
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';
  return entries.map(([k, v]) => {
    const keyOut = formatKey(k);
    if (v === null || typeof v !== 'object') {
      return `${pad}${keyOut}: ${formatScalar(v)}`;
    }
    if (Array.isArray(v)) {
      if (v.length === 0) return `${pad}${keyOut}: []`;
      if (isSimpleInlineArray(v)) return `${pad}${keyOut}: [${v.map(formatScalar).join(', ')}]`;
      return `${pad}${keyOut}:\n${stringifyYaml(v, indent + 2)}`;
    }
    if (Object.keys(v).length === 0) return `${pad}${keyOut}: {}`;
    return `${pad}${keyOut}:\n${stringifyYaml(v, indent + 2)}`;
  }).join('\n');
}
