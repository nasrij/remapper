import Papa from 'papaparse';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { isScalar, parseAllDocuments, visit } from 'yaml';
import { DataError, type Format, type InputOptions, type SNode } from './types.ts';
import { parseJson } from './json.ts';
import { readXlsx } from './xlsx.ts';
import { normalize } from './normalize.ts';
import { inferSchema } from './schema.ts';
import { put } from './util.ts';

function parseXml(text: string): unknown {
  const ok = XMLValidator.validate(text, { allowBooleanAttributes: true });
  if (ok !== true) throw new DataError(`${ok.err.msg.replace(/\.$/, '')} (line ${ok.err.line}, column ${ok.err.col})`, ok.err.line, ok.err.col);
  return new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text', parseTagValue: false,
    parseAttributeValue: false, trimValues: true, ignoreDeclaration: true, ignorePiTags: true,
  }).parse(text);
}

function parseYaml(text: string): unknown {
  const docs = parseAllDocuments(text, { merge: true, intAsBigInt: true });
  if (!Array.isArray(docs)) return null;
  const out = (docs as Exclude<typeof docs, { empty: true }>).map((d) => {
    const e = d.errors[0];
    if (e) {
      const p = e.linePos?.[0];
      throw new DataError(`${e.message.split('\n')[0].replace(/ at line .*$/, '')}${p ? ` (line ${p.line}, column ${p.col})` : ''}`, p?.line, p?.col);
    }
    visit(d as any, {
      Scalar(_k, s) {
        if (!isScalar(s)) return;
        // 01234 is a zip code or an ID, not the number 1234.
        if (typeof s.value === 'bigint') s.value = /^[-+]?0\d/.test(s.source ?? '') ? s.source! : Number.isSafeInteger(Number(s.value)) ? Number(s.value) : s.value;
      },
    });
    return d.toJS();
  });
  return out.length === 1 ? out[0] : out;
}

/** Rows to objects, using the first row as field names. */
function table(rows: unknown[][], header: boolean): unknown[] {
  rows = rows.filter((r) => r.some((c) => c !== null && c !== ''));
  const width = rows.reduce((w, r) => Math.max(w, r.length), 0);
  const seen = new Map<string, number>();
  const names = Array.from({ length: width }, (_, i) => {
    const base = (header && rows[0]?.[i] != null && String(rows[0][i]).trim()) || `column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} ${n}` : base;
  });
  return (header ? rows.slice(1) : rows).map((r) => {
    const o: Record<string, unknown> = {};
    names.forEach((k, i) => put(o, k, r[i] === '' || r[i] === undefined ? null : r[i]));
    return o;
  });
}

function parseCsv(text: string, o: InputOptions): unknown {
  const r = Papa.parse<string[]>(text, { delimiter: o.csvDelimiter ?? '', skipEmptyLines: true } as Papa.ParseConfig<string[]>);
  const quote = r.errors.find((e) => e.type === 'Quotes');
  if (quote) throw new DataError(`A quoted value is not closed correctly (row ${(quote.row ?? 0) + 1})`);
  return table(r.data, o.csvHeader !== false);
}

const extensions: Record<string, Format> = {
  json: 'json', jsonl: 'json', ndjson: 'json', geojson: 'json', xml: 'xml', xsd: 'xml', svg: 'xml', rss: 'xml',
  yaml: 'yaml', yml: 'yaml', csv: 'csv', tsv: 'csv', xlsx: 'xlsx', xlsm: 'xlsx',
};
export const formatFromName = (name: string): Format | undefined => extensions[name.split('.').pop()!.toLowerCase()];

/** Works out the format from the text itself. */
export function detectFormat(text: string): Exclude<Format, 'xlsx'> {
  const t = text.replace(/^\ufeff/, '').trimStart();
  if (t.startsWith('<')) return 'xml';
  if (/^[{[]/.test(t)) {
    try { parseJson(t); return 'json'; } catch { /* maybe YAML such as {a: 1} */ }
    try { parseYaml(t); return 'yaml'; } catch { return 'json'; }
  }
  const lines = t.slice(0, 20000).split(/\r?\n/).filter((l) => l.trim() && !l.trimStart().startsWith('#'));
  const yamlish = /^(---|-\s|-$|(?:"[^"]*"|'[^']*'|[^,;\t|"']+?):(?:\s|$))/.test(lines[0] ?? '');
  if (yamlish) { try { if (typeof parseYaml(t) === 'object') return 'yaml'; } catch { /* fall through */ } }
  const rows = Papa.parse<string[]>(lines.slice(0, 20).join('\n'), { skipEmptyLines: true });
  const w = rows.data[0]?.length ?? 0;
  if (w > 1 && rows.data.slice(0, -1).every((r) => r.length === w)) return 'csv';
  if (yamlish) return 'yaml';
  try { parseJson(t); return 'json'; } catch { /* not JSON */ }
  if (lines.length > 1 && !lines.some((l) => /[{}<>]/.test(l))) return 'csv';
  throw new DataError('This does not look like JSON, XML, YAML or CSV. Choose the format yourself if it is one of these.');
}

export interface Parsed { format: Format; data: unknown; schema: SNode }

export function readData(input: string | Uint8Array, format: Format, opts: InputOptions = {}): Parsed {
  let raw: unknown;
  if (format === 'xlsx') {
    if (typeof input === 'string') throw new DataError('Open Excel data as a file, or paste the cells as text');
    const sheets = readXlsx(input).map((s) => ({ name: s.name, data: table(s.rows, opts.csvHeader !== false) })).filter((s) => s.data.length);
    if (sheets.length < 2) raw = sheets[0]?.data ?? [];
    else { raw = {}; for (const s of sheets) put(raw as Record<string, unknown>, s.name, s.data); }
  } else {
    const text = (typeof input === 'string' ? input : new TextDecoder().decode(input)).replace(/^\ufeff/, '');
    raw = format === 'json' ? parseJson(text) : format === 'xml' ? parseXml(text) : format === 'yaml' ? parseYaml(text) : parseCsv(text, opts);
  }
  const data = normalize(raw, opts, format === 'xml' ? 'xml' : format === 'csv' ? 'table' : null);
  return { format, data, schema: inferSchema(data) };
}
