import { DataError, type Format, type Mapping, type OutNode, type Path } from './types.ts';
import { parseJson, writeJson } from './json.ts';
import { newId } from './edit.ts';
import { isObj } from './util.ts';

const FORMATS: Format[] = ['json', 'xml', 'yaml', 'csv', 'xlsx'];
const isPath = (p: unknown): p is Path => Array.isArray(p) && p.every((s) => typeof s === 'string' || s === 0);
const text = ['when', 'filter', 'groupBy', 'keyBy', 'expr', 'fixed', 'dateIn', 'dateOut', 'fallback'] as const;
const choices = {
  shape: ['list', 'keyed', 'single'], duplicates: ['first', 'last', 'group'],
  type: ['auto', 'text', 'number', 'boolean', 'date'], missing: ['omit', 'null', 'default'],
} as const;

/** Reads only what we know, so a damaged or edited file cannot break the app. */
function readNode(x: unknown, depth = 0): OutNode {
  if (!isObj(x) || depth > 100 || !['object', 'list', 'value'].includes(x.kind as string)) throw new DataError('This mapping file is damaged');
  const n: OutNode = { id: newId(), key: typeof x.key === 'string' ? x.key : '', kind: x.kind as OutNode['kind'], children: [] };
  if (Array.isArray(x.children) && n.kind !== 'value') n.children = x.children.map((c) => readNode(c, depth + 1));
  const any = n as unknown as Record<string, unknown>;
  for (const k of text) if (typeof x[k] === 'string') any[k] = x[k];
  for (const [k, allowed] of Object.entries(choices)) if ((allowed as readonly unknown[]).includes(x[k])) any[k] = x[k];
  if (isPath(x.each) && n.kind === 'list') { n.each = x.each; n.children = n.children.slice(0, 1); }
  if (isPath(x.source) && n.kind === 'value') n.source = x.source;
  if (typeof x.limit === 'number' && x.limit > 0) n.limit = Math.floor(x.limit);
  if (Array.isArray(x.sort)) n.sort = x.sort.filter((s) => isObj(s) && typeof s.by === 'string').map((s) => ({ by: s.by, desc: s.desc === true }));
  return n;
}

export function readMapping(source: string): Mapping {
  const m = parseJson(source);
  if (!isObj(m) || (m.remapper !== 1 && m.dataMapper !== 1)) throw new DataError('This is not a Remapper mapping file');
  // Files made before the rename say dataMapper.
  const side = (s: unknown) => {
    const o = isObj(s) ? s : {};
    return { format: FORMATS.includes(o.format as Format) ? (o.format as Format) : 'json', options: (isObj(o.options) ? o.options : {}) as Record<string, any> };
  };
  const input = side(m.input), output = side(m.output);
  for (const k of ['asList', 'asEntries']) if (!Array.isArray(input.options[k]) || !input.options[k].every(isPath)) delete input.options[k];
  return { remapper: 1, input, output, root: m.root ? readNode(m.root) : null };
}

/** Leaves out ids and empty settings, so the file is easy to read and compare in Git. */
export function writeMapping(m: Mapping): string {
  const tidy = (n: OutNode): Record<string, unknown> => {
    const { id: _id, children, key, kind, ...rest } = n;
    const o: Record<string, unknown> = key ? { key, kind } : { kind };
    // A fixed order keeps Git differences small.
    for (const [k, v] of Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1))) if (v !== undefined && !(Array.isArray(v) && !v.length && k !== 'each' && k !== 'source')) o[k] = v;
    if (kind !== 'value') o.children = children.map(tidy);
    return o;
  };
  return writeJson({ ...m, root: m.root ? tidy(m.root) : null }) + '\n';
}
