import { DataError } from './types.ts';
import { lineCol, put } from './util.ts';

/**
 * JSON reader that keeps large whole numbers exact (as bigint), gives errors people can act on,
 * and accepts comments, trailing commas and JSON Lines.
 */
export function parseJson(text: string): unknown {
  let i = 0;
  const n = text.length;
  const fail = (msg: string, at = i): never => {
    const { line, column } = lineCol(text, at);
    throw new DataError(`${msg} (line ${line}, column ${column})`, line, column);
  };
  const ws = () => {
    for (;;) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9 || c === 0xfeff) i++;
      else if (c === 47 && text[i + 1] === '/') { const e = text.indexOf('\n', i); i = e < 0 ? n : e; }
      else if (c === 47 && text[i + 1] === '*') { const e = text.indexOf('*/', i + 2); if (e < 0) fail('This comment is never closed'); i = e + 2; }
      else return;
    }
  };
  const str = (): string => {
    const start = i++;
    for (;;) {
      const c = text.charCodeAt(i);
      if (i >= n || c === 10) fail('This text is missing its closing quote', start);
      if (c === 92) i += 2;
      else if (c === 34) { i++; break; }
      else i++;
    }
    const raw = text.slice(start, i);
    if (!raw.includes('\\') && !/[\x00-\x1f]/.test(raw)) return raw.slice(1, -1);
    try { return JSON.parse(raw.replace(/\t/g, '\\t')); } catch { return fail('This text contains an invalid escape', start); }
  };
  const num = /-?(?:0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/y;
  const value = (depth: number): unknown => {
    if (depth > 500) fail('The data is nested too deeply');
    ws();
    if (i >= n) fail('The data ends too early');
    const c = text[i];
    if (c === '{') {
      const o: Record<string, unknown> = {};
      i++; ws();
      while (text[i] !== '}') {
        if (text[i] !== '"') fail(i >= n ? 'A closing } is missing' : 'Expected a field name in double quotes');
        const k = str();
        ws();
        if (text[i] !== ':') fail(`Expected : after "${k}"`);
        i++;
        put(o, k, value(depth + 1));
        ws();
        if (text[i] === ',') { i++; ws(); } else if (text[i] !== '}') fail(i >= n ? 'A closing } is missing' : 'Expected a comma or }');
      }
      i++;
      return o;
    }
    if (c === '[') {
      const a: unknown[] = [];
      i++; ws();
      while (text[i] !== ']') {
        a.push(value(depth + 1));
        ws();
        if (text[i] === ',') { i++; ws(); } else if (text[i] !== ']') fail(i >= n ? 'A closing ] is missing' : 'Expected a comma or ]');
      }
      i++;
      return a;
    }
    if (c === '"') return str();
    for (const [w, v] of [['true', true], ['false', false], ['null', null]] as const)
      if (text.startsWith(w, i)) { i += w.length; return v; }
    num.lastIndex = i;
    const m = num.exec(text);
    if (!m) return fail(`Unexpected "${c}"`);
    i += m[0].length;
    if (/[\w.]/.test(text[i] ?? '')) fail('This number is not valid; text needs double quotes');
    const x = Number(m[0]);
    return !m[1] && !m[2] && !Number.isSafeInteger(x) ? BigInt(m[0]) : x;
  };

  const first = value(0);
  ws();
  if (i >= n) return first;
  // More than one value: JSON Lines.
  if (typeof first !== 'object' || first === null || !/[{[]/.test(text[i])) fail('Unexpected text after the end of the data');
  const all = [first];
  while (i < n) { all.push(value(0)); ws(); }
  return all;
}

export function writeJson(v: unknown, indent = 2): string {
  const nl = indent ? '\n' : '', sp = indent ? ' ' : '';
  const go = (x: unknown, pad: string): string => {
    if (typeof x === 'bigint') return String(x);
    if (typeof x === 'number') return Number.isFinite(x) ? String(x) : 'null';
    if (x === null || typeof x !== 'object') return JSON.stringify(x ?? null);
    const inner = pad + ' '.repeat(indent);
    if (Array.isArray(x)) return x.length ? `[${nl}${x.map((y) => inner + go(y, inner)).join(',' + nl)}${nl}${pad}]` : '[]';
    const ks = Object.keys(x);
    return ks.length ? `{${nl}${ks.map((k) => `${inner}${JSON.stringify(k)}:${sp}${go((x as Record<string, unknown>)[k], inner)}`).join(',' + nl)}${nl}${pad}}` : '{}';
  };
  return go(v, '');
}
