import { stringify } from 'yaml';
import type { Format, OutputOptions } from './types.ts';
import { writeJson } from './json.ts';
import { writeXlsx } from './xlsx.ts';
import { isObj, own, put, toText } from './util.ts';

const esc = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s: string) => esc(s).replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
const xmlName = (s: string) => { const n = s.replace(/[^\p{L}\p{N}_.:-]/gu, '_'); return /^[\p{L}_]/u.test(n) ? n : '_' + n; };

export function writeXml(v: unknown, o: OutputOptions = {}): string {
  const tab = ' '.repeat(o.indent ?? 2), nl = tab ? '\n' : '';
  const item = xmlName(o.xmlItem || 'item');
  const el = (name: string, x: unknown, pad: string): string => {
    if (Array.isArray(x)) return `${pad}<${name}>${x.length ? nl + x.map((y) => el(item, y, pad + tab)).join('') + pad : ''}</${name}>${nl}`;
    if (!isObj(x)) { const t = esc(toText(x)); return t ? `${pad}<${name}>${t}</${name}>${nl}` : `${pad}<${name}/>${nl}`; }
    let attrs = '', text = '', kids = '';
    for (const k of Object.keys(x)) {
      const y = x[k];
      if (k.length > 1 && k[0] === '@' && typeof y !== 'object') attrs += ` ${xmlName(k.slice(1))}="${attr(toText(y))}"`;
      else if (k === '#text') text += esc(toText(y));
      else if (Array.isArray(y)) kids += y.map((z) => el(xmlName(k), z, pad + tab)).join('');
      else kids += el(xmlName(k), y, pad + tab);
    }
    if (!text && !kids) return `${pad}<${name}${attrs}/>${nl}`;
    return kids ? `${pad}<${name}${attrs}>${text}${nl}${kids}${pad}</${name}>${nl}` : `${pad}<${name}${attrs}>${text}</${name}>${nl}`;
  };
  const keys = isObj(v) ? Object.keys(v) : [];
  const single = keys.length === 1 && !Array.isArray(own(v as Record<string, unknown>, keys[0])) && !/^[@#]/.test(keys[0]);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${single ? el(xmlName(keys[0]), own(v as Record<string, unknown>, keys[0]), '') : el(xmlName(o.xmlRoot || 'root'), v, '')}`.trimEnd() + '\n';
}

export interface Table { name: string; header: string[]; rows: unknown[][] }

/** Turns nested data into rows and columns: address.street, address.zip, ... */
export function toTable(v: unknown, mode: 'join' | 'rows' = 'join', name = 'Data'): Table {
  const cols = new Map<string, number>();
  const flat = (x: unknown, prefix: string): Record<string, unknown>[] => {
    if (!isObj(x)) return [{ [prefix || 'value']: Array.isArray(x) ? x.map(toText).join('; ') : x }];
    let recs: Record<string, unknown>[] = [{}];
    for (const k of Object.keys(x)) {
      const y = x[k], key = prefix ? `${prefix}.${k}` : k;
      let parts: Record<string, unknown>[];
      if (Array.isArray(y)) parts = mode === 'rows' && y.length ? y.flatMap((z) => flat(z, key)) : [{ [key]: y.map(toText).join('; ') }];
      else parts = isObj(y) ? flat(y, key) : [(() => { const r = {}; put(r, key, y); return r; })()];
      recs = parts.length === 1 ? recs.map((r) => ({ ...r, ...parts[0] })) : recs.flatMap((r) => parts.map((p) => ({ ...r, ...p })));
      if (recs.length > 1e6) throw new Error('This gives more than a million rows. Choose "Join into one cell" for nested lists.');
    }
    return recs;
  };
  const recs = (Array.isArray(v) ? v : v === undefined ? [] : [v]).flatMap((x) => flat(x, ''));
  for (const r of recs) for (const k of Object.keys(r)) if (!cols.has(k)) cols.set(k, cols.size);
  const header = [...cols.keys()];
  return { name, header, rows: recs.map((r) => header.map((k) => own(r, k) ?? null)) };
}

/** An object holding only lists becomes one table per list. */
function tables(v: unknown, o: OutputOptions): Table[] {
  if (isObj(v)) {
    const ks = Object.keys(v);
    if (ks.length && ks.every((k) => Array.isArray(v[k]))) return ks.map((k) => toTable(v[k], o.nestedLists, k));
  }
  return [toTable(v, o.nestedLists)];
}

export function writeCsv(v: unknown, o: OutputOptions = {}): string {
  const all = tables(v, o);
  const t = all.length === 1 ? all[0] : toTable(v, o.nestedLists);
  const d = o.csvDelimiter || ',';
  const cell = (x: unknown) => { const s = toText(x); return s.includes(d) || /["\r\n]|^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [t.header, ...t.rows].map((r) => r.map(cell).join(d)).join('\r\n') + '\r\n';
}

export function writeText(v: unknown, format: Exclude<Format, 'xlsx'>, o: OutputOptions = {}): string {
  if (v === undefined) return '';
  switch (format) {
    case 'json': return writeJson(v, o.indent ?? 2);
    case 'xml': return writeXml(v, o);
    // Quotes values such as "no" and "01234" that some YAML readers would change.
    case 'yaml': return stringify(v, { compat: 'yaml-1.1', indent: o.indent || 2, lineWidth: 0, aliasDuplicateObjects: false });
    case 'csv': return writeCsv(v, o);
  }
}
export const writeExcel = (v: unknown, o: OutputOptions = {}): Uint8Array => writeXlsx(tables(v, o));
