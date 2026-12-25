import type { Path } from './types.ts';

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Sets an own property safely, also for names such as __proto__. */
export function put(o: Record<string, unknown>, k: string, v: unknown) {
  if (k === '__proto__') Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true });
  else o[k] = v;
}
export const own = (o: Record<string, unknown>, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined);

export const samePath = (a: Path, b: Path) => a.length === b.length && a.every((s, i) => s === b[i]);
export const startsWith = (p: Path, prefix: Path) => prefix.length <= p.length && prefix.every((s, i) => s === p[i]);
export const pathKey = (p: Path) => JSON.stringify(p);

/** Readable form of a path: customers › orders › price */
export const pathLabel = (p: Path) => p.filter((s) => s !== 0).join(' › ') || 'the input';

export function lineCol(text: string, pos: number) {
  let line = 1, last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < pos; i = text.indexOf('\n', i + 1)) { line++; last = i; }
  return { line, column: pos - last };
}

export function toText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? String(x) : x));
  return String(v);
}
