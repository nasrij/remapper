import type { Path, SNode } from './types.ts';
import { schemaAt } from './schema.ts';
import { formatDate, parseDate } from './dates.ts';
import { isObj, own, toText } from './util.ts';

export type Ast =
  | { t: 'lit'; v: unknown }
  | { t: 'field'; path: Path }
  | { t: 'group'; path: Path }
  | { t: 'special'; name: '$value' | '$position'; rest: string[] }
  | { t: 'call'; name: string; args: Ast[] }
  | { t: 'index'; of: Ast; i: Ast }
  | { t: 'un'; op: string; a: Ast }
  | { t: 'bin'; op: string; a: Ast; b: Ast };

/** What a formula can reach while running. */
export interface Env {
  field(path: Path): unknown;
  group(path: Path): unknown[];
  value(): unknown;
  position(): number;
}
/** What a formula can refer to: the input, and the lists being repeated around it (outermost first). */
export interface Scope { schema: SNode; loops: Path[] }

type Tok = { k: 'num' | 'str' | 'name' | 'quoted' | 'op' | 'end'; v: string; at: number };

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /\s+|(\d+(?:\.\d+)?)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|`([^`]+)`|(\$?[\p{L}_@#][\p{L}\p{N}_]*)|(&&|\|\||==|!=|<>|<=|>=|[-+*/%&=<>!(),.[\];])/uy;
  while (re.lastIndex < src.length) {
    const at = re.lastIndex;
    const m = re.exec(src);
    if (!m) throw new Error(/["'`]/.test(src[at]) ? 'A closing quote is missing' : `Unexpected "${src[at]}"`);
    const s = m[2] ?? m[3];
    if (m[1] !== undefined) out.push({ k: 'num', v: m[1], at });
    else if (s !== undefined) out.push({ k: 'str', v: s.replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c)), at });
    else if (m[4] !== undefined) out.push({ k: 'quoted', v: m[4], at });
    else if (m[5] !== undefined) out.push({ k: 'name', v: m[5], at });
    else if (m[6] !== undefined) out.push({ k: 'op', v: m[6], at });
  }
  out.push({ k: 'end', v: '', at: src.length });
  return out;
}

const PREC: Record<string, number> = { OR: 1, '||': 1, AND: 2, '&&': 2, '=': 3, '==': 3, '!=': 3, '<>': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '&': 5, '+': 6, '-': 6, '*': 7, '/': 7, '%': 7 };

export function compile(src: string, scope: Scope): Ast {
  const toks = lex(src);
  let i = 0;
  const is = (v: string) => toks[i].k === 'op' && toks[i].v === v;
  const need = (v: string) => { if (!is(v)) throw new Error(toks[i].k === 'end' ? `A ${v} is missing at the end` : `Expected ${v} before "${toks[i].v}"`); i++; };

  function field(first: string, quoted: boolean): Ast {
    const rest: string[] = [];
    while (is('.')) {
      i++;
      const t = toks[i];
      if (t.k !== 'name' && t.k !== 'quoted') throw new Error('Expected a field name after the dot');
      rest.push(t.v); i++;
    }
    if (!quoted && first === '$position') return { t: 'special', name: '$position', rest };
    if (!quoted && first === '$value') return { t: 'special', name: '$value', rest };
    if (!quoted && first === '$root') return { t: 'field', path: walk([], rest) };
    if (!quoted && first === '$group') {
      const loop = scope.loops.at(-1);
      if (!loop) throw new Error('$group only works in a grouped list');
      return { t: 'group', path: walk([...loop, 0], rest) };
    }
    for (const l of [...scope.loops].reverse()) {
      const p = tryWalk([...l, 0], [first, ...rest]);
      if (p) return { t: 'field', path: p };
    }
    const p = tryWalk([], [first, ...rest]);
    if (p) return { t: 'field', path: p };
    throw new Error(`There is no field called "${[first, ...rest].join('.')}" here`);
  }
  function tryWalk(base: Path, names: string[]): Path | null {
    let n = schemaAt(scope.schema, base);
    for (const name of names) {
      while (n?.kind === 'list') n = n.item;
      n = n?.props.get(name);
      if (!n) return null;
    }
    return n ? n.path : null;
  }
  function walk(base: Path, names: string[]): Path {
    const p = tryWalk(base, names);
    if (!p) throw new Error(`There is no field called "${names.join('.')}" here`);
    return p;
  }

  function primary(): Ast {
    const t = toks[i];
    let a: Ast;
    if (t.k === 'num') { i++; a = { t: 'lit', v: Number(t.v) }; }
    else if (t.k === 'str') { i++; a = { t: 'lit', v: t.v }; }
    else if (t.k === 'quoted') { i++; a = field(t.v, true); }
    else if (t.k === 'name') {
      i++;
      const up = t.v.toUpperCase();
      if (is('(')) {
        const f = own(FUNCTIONS as Record<string, unknown>, up) as Fn | undefined;
        if (!f) throw new Error(`There is no function called ${up}`);
        i++;
        const args: Ast[] = [];
        while (!is(')')) {
          if (args.length) { if (is(';')) i++; else need(','); }
          if (toks[i].k === 'end') throw new Error('A ) is missing at the end');
          args.push(expr(0));
        }
        i++;
        if (args.length < f.min || args.length > (f.max ?? f.min)) throw new Error(`${up} is used as ${f.use}`);
        a = { t: 'call', name: up, args };
      } else if (/^(true|false|null)$/i.test(t.v)) a = { t: 'lit', v: up === 'NULL' ? null : up === 'TRUE' };
      else a = field(t.v, false);
    } else if (is('(')) { i++; a = expr(0); need(')'); }
    else throw new Error(t.k === 'end' ? 'The formula is not finished' : `Unexpected "${t.v}"`);
    while (is('[')) { i++; const x = expr(0); need(']'); a = { t: 'index', of: a, i: x }; }
    return a;
  }
  function unary(): Ast {
    if (is('-') || is('!')) { const op = toks[i++].v; return { t: 'un', op, a: unary() }; }
    if (toks[i].k === 'name' && toks[i].v.toUpperCase() === 'NOT' && !(toks[i + 1].k === 'op' && toks[i + 1].v === '(')) { i++; return { t: 'un', op: '!', a: expr(2) }; }
    return primary();
  }
  function expr(min: number): Ast {
    let a = unary();
    for (;;) {
      const t = toks[i];
      const op = t.k === 'op' ? t.v : t.k === 'name' ? t.v.toUpperCase() : '';
      const p = Object.hasOwn(PREC, op) ? PREC[op] : 0;
      if (!p || p <= min) return a;
      i++;
      a = { t: 'bin', op, a, b: expr(p) };
    }
  }
  const a = expr(0);
  if (toks[i].k !== 'end') throw new Error(`Unexpected "${toks[i].v}"`);
  return a;
}

// ---------------------------------------------------------------- values

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]);
const flat = (vs: unknown[]): unknown[] => vs.flatMap(list);
export const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);
export const truthy = (v: unknown) => !(isEmpty(v) || v === false || v === 0 || v === 'false');
const NUM = /^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/;

export function toNumber(v: unknown): number | bigint {
  if (typeof v === 'number' || typeof v === 'bigint') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string' && NUM.test(v)) return Number(v);
  throw new Error(isEmpty(v) ? 'Expected a number, but the value is empty' : `"${toText(v).slice(0, 40)}" is not a number`);
}
const num = (v: unknown) => Number(toNumber(v));
export function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['true', 'yes', 'y', '1'].includes(s)) return true;
  if (['false', 'no', 'n', '0'].includes(s)) return false;
  throw new Error(`"${toText(v).slice(0, 40)}" is not a yes/no value`);
}

export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (isEmpty(a) && isEmpty(b)) return true;
  if (typeof a === 'object' || typeof b === 'object') return toText(a) === toText(b);
  return toText(a) === toText(b) || (typeof a !== typeof b && NUM.test(toText(a)) && NUM.test(toText(b)) && Number(a) === Number(b));
}
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function compare(a: unknown, b: unknown): number {
  const x = toText(a), y = toText(b);
  if (NUM.test(x) && NUM.test(y)) return Number(x) - Number(y);
  return collator.compare(x, y);
}

const code = (v: number) => (Number.isFinite(v) ? v : (() => { throw new Error('Cannot divide by zero'); })());
/** Removes binary noise such as 0.30000000000000004. */
const clean = (n: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(15)));

export function run(a: Ast, env: Env): unknown {
  switch (a.t) {
    case 'lit': return a.v;
    case 'field': return env.field(a.path);
    case 'group': return env.group(a.path);
    case 'special': {
      let v = a.name === '$position' ? env.position() : env.value();
      for (const k of a.rest) v = isObj(v) ? own(v, k) : undefined;
      return v;
    }
    case 'index': { const v = list(run(a.of, env)); return v.at(num(run(a.i, env))); }
    case 'un': return a.op === '-' ? -num(run(a.a, env)) : !truthy(run(a.a, env));
    case 'call': {
      const f = FUNCTIONS[a.name];
      return f.lazy ? f.lazy(a.args.map((x) => () => run(x, env))) : f.run!(...a.args.map((x) => run(x, env)));
    }
    case 'bin': {
      const x = run(a.a, env);
      if (a.op === 'AND' || a.op === '&&') return truthy(x) && truthy(run(a.b, env));
      if (a.op === 'OR' || a.op === '||') return truthy(x) || truthy(run(a.b, env));
      const y = run(a.b, env);
      switch (a.op) {
        case '=': case '==': return equal(x, y);
        case '!=': case '<>': return !equal(x, y);
        case '<': return !isEmpty(x) && !isEmpty(y) && compare(x, y) < 0;
        case '<=': return !isEmpty(x) && !isEmpty(y) && compare(x, y) <= 0;
        case '>': return !isEmpty(x) && !isEmpty(y) && compare(x, y) > 0;
        case '>=': return !isEmpty(x) && !isEmpty(y) && compare(x, y) >= 0;
        case '&': return toText(x) + toText(y);
        case '+': return (typeof x === 'string' && !NUM.test(x)) || (typeof y === 'string' && !NUM.test(y)) ? toText(x) + toText(y) : clean(num(x) + num(y));
        case '-': return clean(num(x) - num(y));
        case '*': return clean(num(x) * num(y));
        case '/': return clean(code(num(x) / num(y)));
        default: return clean(code(num(x) % num(y)));
      }
    }
  }
}

// ---------------------------------------------------------------- functions

export interface Fn {
  group: 'Logic' | 'Text' | 'Numbers' | 'Lists' | 'Dates';
  use: string;
  help: string;
  min: number;
  max?: number;
  run?: (...a: any[]) => unknown;
  lazy?: (a: (() => unknown)[]) => unknown;
}
const S = toText;
const round = (v: number, d: number, f: (x: number) => number) => { const r = Number(f(Number(v + 'e' + d)) + 'e' + -d); return Number.isNaN(r) ? v : r; };
const field = (x: unknown, k: string) => (isObj(x) ? own(x, k) : undefined);
const today = () => { const d = new Date(); return { Y: d.getFullYear(), M: d.getMonth() + 1, D: d.getDate(), h: d.getHours(), m: d.getMinutes(), s: d.getSeconds() }; };
const MANY = 99;

export const FUNCTIONS: Record<string, Fn> = {
  IF: { group: 'Logic', use: 'IF(condition, then, otherwise)', help: 'Chooses between two values', min: 2, max: 3, lazy: ([c, a, b]) => (truthy(c()) ? a() : b ? b() : null) },
  SWITCH: { group: 'Logic', use: 'SWITCH(value, match1, result1, ..., otherwise)', help: 'Translates codes, such as NL to Netherlands', min: 3, max: MANY, lazy: (a) => { const v = a[0](); let i = 1; for (; i + 1 < a.length; i += 2) if (equal(v, a[i]())) return a[i + 1](); return i < a.length ? a[i]() : null; } },
  COALESCE: { group: 'Logic', use: 'COALESCE(value1, value2, ...)', help: 'The first value that is not empty', min: 1, max: MANY, lazy: (a) => { for (const f of a) { const v = f(); if (!isEmpty(v)) return v; } return null; } },
  ISEMPTY: { group: 'Logic', use: 'ISEMPTY(value)', help: 'True when there is no value', min: 1, run: isEmpty },
  AND: { group: 'Logic', use: 'AND(a, b, ...)', help: 'True when all are true', min: 1, max: MANY, lazy: (a) => a.every((f) => truthy(f())) },
  OR: { group: 'Logic', use: 'OR(a, b, ...)', help: 'True when at least one is true', min: 1, max: MANY, lazy: (a) => a.some((f) => truthy(f())) },
  NOT: { group: 'Logic', use: 'NOT(condition)', help: 'Turns true into false', min: 1, run: (v) => !truthy(v) },

  JOIN: { group: 'Text', use: 'JOIN(separator, value1, value2, ...)', help: 'Joins values and skips empty ones', min: 2, max: MANY, run: (sep, ...v) => flat(v).filter((x) => !isEmpty(x)).map(S).join(S(sep)) },
  SPLIT: { group: 'Text', use: 'SPLIT(text, separator, part)', help: 'Splits text. Part 1 is the first, -1 the last; without it you get a list', min: 2, max: 3, run: (t, sep, n) => { if (isEmpty(t)) return n === undefined ? [] : null; const p = S(t).split(S(sep)); if (n === undefined) return p; const i = num(n); return p.at(i > 0 ? i - 1 : i) ?? null; } },
  UPPER: { group: 'Text', use: 'UPPER(text)', help: 'To capitals', min: 1, run: (t) => S(t).toUpperCase() },
  LOWER: { group: 'Text', use: 'LOWER(text)', help: 'To small letters', min: 1, run: (t) => S(t).toLowerCase() },
  PROPER: { group: 'Text', use: 'PROPER(text)', help: 'Capital first letter for every word', min: 1, run: (t) => S(t).toLowerCase().replace(/(^|[\s-])\p{L}/gu, (x) => x.toUpperCase()) },
  TRIM: { group: 'Text', use: 'TRIM(text)', help: 'Removes extra spaces', min: 1, run: (t) => S(t).trim().replace(/\s+/g, ' ') },
  REPLACE: { group: 'Text', use: 'REPLACE(text, find, replacement)', help: 'Replaces every match', min: 3, run: (t, a, b) => (S(a) ? S(t).split(S(a)).join(S(b)) : S(t)) },
  LEFT: { group: 'Text', use: 'LEFT(text, count)', help: 'The first characters', min: 2, run: (t, n) => S(t).slice(0, Math.max(0, num(n))) },
  RIGHT: { group: 'Text', use: 'RIGHT(text, count)', help: 'The last characters', min: 2, run: (t, n) => (num(n) > 0 ? S(t).slice(-num(n)) : '') },
  MID: { group: 'Text', use: 'MID(text, start, count)', help: 'Characters from the middle; the first is 1', min: 3, run: (t, a, n) => S(t).slice(num(a) - 1, num(a) - 1 + num(n)) },
  PAD: { group: 'Text', use: 'PAD(text, length, character)', help: 'Adds characters in front, such as leading zeros', min: 2, max: 3, run: (t, n, c = '0') => S(t).padStart(Math.min(num(n), 1000), S(c)) },
  LENGTH: { group: 'Text', use: 'LENGTH(text or list)', help: 'Number of characters or items', min: 1, run: (v) => (Array.isArray(v) ? v.length : S(v).length) },
  CONTAINS: { group: 'Text', use: 'CONTAINS(text or list, find)', help: 'True when it is in there (capitals ignored)', min: 2, run: (t, f) => (Array.isArray(t) ? t.some((x) => equal(x, f)) : S(t).toLowerCase().includes(S(f).toLowerCase())) },
  STARTSWITH: { group: 'Text', use: 'STARTSWITH(text, start)', help: 'True when the text starts with this', min: 2, run: (t, f) => S(t).startsWith(S(f)) },
  ENDSWITH: { group: 'Text', use: 'ENDSWITH(text, end)', help: 'True when the text ends with this', min: 2, run: (t, f) => S(t).endsWith(S(f)) },
  TEXT: { group: 'Text', use: 'TEXT(value)', help: 'Turns any value into text', min: 1, run: S },

  NUMBER: { group: 'Numbers', use: 'NUMBER(text, decimal mark)', help: 'Reads a number. Use "," for 1.234,50', min: 1, max: 2, run: (t, d) => { if (isEmpty(t)) return null; if (typeof t !== 'string') return toNumber(t); const s = t.replace(/[\s\u00a0€$£]/g, ''); return toNumber(d === ',' ? s.replace(/\./g, '').replace(',', '.') : d === '.' ? s.replace(/,/g, '') : s); } },
  ROUND: { group: 'Numbers', use: 'ROUND(number, decimals)', help: 'Rounds to a number of decimals', min: 1, max: 2, run: (v, d = 0) => { const n = num(v); return n < 0 ? -round(-n, num(d), Math.round) : round(n, num(d), Math.round); } },
  FLOOR: { group: 'Numbers', use: 'FLOOR(number)', help: 'Rounds down', min: 1, run: (v) => Math.floor(num(v)) },
  CEILING: { group: 'Numbers', use: 'CEILING(number)', help: 'Rounds up', min: 1, run: (v) => Math.ceil(num(v)) },
  ABS: { group: 'Numbers', use: 'ABS(number)', help: 'Without the minus sign', min: 1, run: (v) => Math.abs(num(v)) },
  SUM: { group: 'Numbers', use: 'SUM(list)', help: 'Adds up all numbers', min: 1, max: MANY, run: (...v) => clean(flat(v).filter((x) => !isEmpty(x)).reduce((s: number, x) => s + num(x), 0)) },
  AVERAGE: { group: 'Numbers', use: 'AVERAGE(list)', help: 'The average of all numbers', min: 1, max: MANY, run: (...v) => { const n = flat(v).filter((x) => !isEmpty(x)).map(num); return n.length ? clean(n.reduce((a, b) => a + b, 0) / n.length) : null; } },
  MIN: { group: 'Numbers', use: 'MIN(list)', help: 'The lowest value', min: 1, max: MANY, run: (...v) => flat(v).filter((x) => !isEmpty(x)).reduce((a: unknown, b) => (a === null || compare(b, a) < 0 ? b : a), null) },
  MAX: { group: 'Numbers', use: 'MAX(list)', help: 'The highest value', min: 1, max: MANY, run: (...v) => flat(v).filter((x) => !isEmpty(x)).reduce((a: unknown, b) => (a === null || compare(b, a) > 0 ? b : a), null) },

  COUNT: { group: 'Lists', use: 'COUNT(list)', help: 'How many items there are', min: 1, run: (v) => list(v).length },
  FIRST: { group: 'Lists', use: 'FIRST(list)', help: 'The first item', min: 1, run: (v) => list(v)[0] ?? null },
  LAST: { group: 'Lists', use: 'LAST(list)', help: 'The last item', min: 1, run: (v) => list(v).at(-1) ?? null },
  UNIQUE: { group: 'Lists', use: 'UNIQUE(list)', help: 'Removes duplicates', min: 1, run: (v) => { const seen = new Set<string>(); return list(v).filter((x) => { const k = typeof x + S(x); return !seen.has(k) && seen.add(k); }); } },
  SORT: { group: 'Lists', use: 'SORT(list)', help: 'Puts items in order', min: 1, run: (v) => [...list(v)].sort(compare) },
  LOOKUP: { group: 'Lists', use: 'LOOKUP(list, "match field", value, "result field")', help: 'Finds an item in another list. Without a result field you get the whole item', min: 3, max: 4, run: (l, k, v, r) => { const hit = list(l).find((x) => equal(field(x, S(k)), v)); return hit === undefined ? null : r === undefined ? hit : field(hit, S(r)) ?? null; } },

  DATE: { group: 'Dates', use: 'DATE(value, output pattern, input pattern)', help: 'Rewrites a date, such as DATE(born, "DD-MM-YYYY")', min: 1, max: 3, run: (v, out, inp) => (isEmpty(v) ? null : formatDate(parseDate(v, inp && S(inp)), out && S(out))) },
  YEAR: { group: 'Dates', use: 'YEAR(date)', help: 'The year as a number', min: 1, run: (v) => (isEmpty(v) ? null : parseDate(v).Y) },
  TODAY: { group: 'Dates', use: 'TODAY(pattern)', help: "Today's date", min: 0, max: 1, run: (p) => formatDate(today(), p && S(p)) },
  NOW: { group: 'Dates', use: 'NOW(pattern)', help: 'Date and time now', min: 0, max: 1, run: (p) => formatDate(today(), p ? S(p) : 'YYYY-MM-DDTHH:mm:ss') },
};

/** How to write a field in a formula at this place: the shortest name that still finds it. */
export function refFor(path: Path, scope: Scope): string {
  const q = (s: string) => (/^[\p{L}_@#][\p{L}\p{N}_]*$/u.test(s) && !/^(and|or|not|true|false|null)$/i.test(s) ? s : '`' + s + '`');
  const names = path.filter((s): s is string => s !== 0);
  if (!names.length) return '$value';
  for (let i = names.length - 1; i >= 0; i--) {
    const text = names.slice(i).map(q).join('.');
    try {
      const a = compile(text, scope);
      if (a.t === 'field' && JSON.stringify(a.path) === JSON.stringify(path)) return text;
    } catch { /* needs a longer name */ }
  }
  return '$root.' + names.map(q).join('.');
}
