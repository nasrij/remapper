import type { InputOptions, Path, SNode } from './types.ts';
import { inferSchema } from './schema.ts';
import { isObj, own, put } from './util.ts';

function changeAt(v: unknown, path: Path, fn: (x: unknown) => unknown): unknown {
  if (!path.length) return fn(v);
  const [s, ...rest] = path;
  if (s === 0) return Array.isArray(v) ? v.map((x) => changeAt(x, rest, fn)) : v;
  if (!isObj(v) || !Object.hasOwn(v, s)) return v;
  const o = { ...v };
  put(o, s, changeAt(own(v, s), rest, fn));
  return o;
}

const toEntries = (v: unknown) => !isObj(v) ? v : Object.keys(v).map((k) => {
  const x = own(v, k);
  return isObj(x) ? { [Object.hasOwn(x, 'key') ? '_key' : 'key']: k, ...x } : { key: k, value: x };
});

/** A number only if writing it back gives the same text, so 01234 and long IDs stay text. */
const looksNumeric = (s: string) => /^-?\d/.test(s) && s.length < 16 && String(Number(s)) === s;

/** Makes repeated XML elements consistently lists, and optionally turns text into numbers and yes/no. */
function tidy(v: unknown, n: SNode, conv: Map<SNode, 'number' | 'bool' | null>, xml: boolean): unknown {
  if (n.kind === 'list') {
    const list = Array.isArray(v) ? v : v === null || v === undefined || v === '' ? (n.item!.kind === 'value' && v === '' ? [v] : []) : [v];
    return list.map((x) => tidy(x, n.item!, conv, xml));
  }
  if (n.kind === 'object') {
    if (!isObj(v)) return v === '' && xml ? {} : xml && v !== null ? tidy({ '#text': v }, n, conv, xml) : v;
    const o: Record<string, unknown> = {};
    for (const k of Object.keys(v)) put(o, k, n.props.has(k) ? tidy(v[k], n.props.get(k)!, conv, xml) : v[k]);
    return o;
  }
  const c = conv.get(n);
  if (!c || typeof v !== 'string') return v;
  return v === '' ? null : c === 'number' ? Number(v) : v === 'true';
}

function findConversions(v: unknown, n: SNode, state: Map<SNode, { num: boolean; bool: boolean; any: boolean }>) {
  if (n.kind === 'list') { for (const x of Array.isArray(v) ? v : [v]) findConversions(x, n.item!, state); return; }
  if (n.kind === 'object') { if (isObj(v)) for (const k of Object.keys(v)) if (n.props.has(k)) findConversions(v[k], n.props.get(k)!, state); return; }
  if (typeof v !== 'string' || v === '') return;
  let s = state.get(n);
  if (!s) state.set(n, (s = { num: true, bool: true, any: false }));
  s.any = true;
  if (s.num && !looksNumeric(v)) s.num = false;
  if (s.bool && v !== 'true' && v !== 'false') s.bool = false;
}

export function normalize(data: unknown, opts: InputOptions, loose: 'xml' | 'table' | null): unknown {
  for (const p of opts.asEntries ?? []) data = changeAt(data, p, toEntries);
  for (const p of opts.asList ?? []) data = changeAt(data, p, (x) => (Array.isArray(x) ? x : [x]));
  if (!loose) return data;
  const schema = inferSchema(data);
  const conv = new Map<SNode, 'number' | 'bool' | null>();
  if (opts.detectTypes !== false) {
    const state = new Map<SNode, { num: boolean; bool: boolean; any: boolean }>();
    findConversions(data, schema, state);
    for (const [n, s] of state) conv.set(n, s.num ? 'number' : s.bool ? 'bool' : null);
  }
  return tidy(data, schema, conv, loose === 'xml');
}
