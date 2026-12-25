import type { OutNode, Path, SNode } from './types.ts';
import { type Ast, compare, compile, type Env, isEmpty, run, toBool, toNumber, truthy } from './expr.ts';
import { formatDate, parseDate } from './dates.ts';
import { isObj, own, put, startsWith, samePath, toText } from './util.ts';

/** One level of repetition: which list we are in, and at which item. */
interface Loop { parent: Loop | null; path: Path; item: unknown; pos: number; group?: Loop[] }

export interface Issue { nodeId: string; message: string; count: number; where: string }
export interface Result { value: unknown; issues: Issue[] }

const OMIT = Symbol('omit');

/** The lists that are being repeated inside this list node. */
export const loopsOf = (each: Path): Path[] => [...each.flatMap((s, i) => (s === 0 ? [each.slice(0, i)] : [])), each];

export function evaluate(root: OutNode | null, data: unknown, schema: SNode): Result {
  const issues = new Map<string, Issue>();
  if (!root) return { value: undefined, issues: [] };

  const report = (n: OutNode, e: unknown, at: Loop | null) => {
    const message = e instanceof Error ? e.message : String(e);
    const key = n.id;
    const old = issues.get(key);
    if (old) { old.count++; return; }
    const pos: number[] = [];
    for (let l = at; l; l = l.parent) pos.unshift(l.pos);
    issues.set(key, { nodeId: n.id, message, count: 1, where: pos.length ? `item ${pos.join(', ')}` : '' });
  };

  const walk = (v: unknown, path: Path, from: number): unknown => {
    for (let i = from; i < path.length; i++) {
      const s = path[i];
      if (v === null || v === undefined) return undefined;
      if (s === 0) {
        const items = Array.isArray(v) ? v : [v];
        if (i === path.length - 1) return items;
        const out: unknown[] = [];
        for (const x of items) { const r = walk(x, path, i + 1); if (Array.isArray(r) && path.indexOf(0, i + 1) !== -1) out.push(...r); else if (r !== undefined) out.push(r); }
        return out;
      }
      if (Array.isArray(v)) return v.map((x) => walk(x, path, i)).filter((x) => x !== undefined);
      v = isObj(v) ? own(v, s) : undefined;
    }
    return v;
  };
  const baseFor = (path: Path, at: Loop | null): Loop | null => {
    let l = at;
    while (l && !(path.length > l.path.length && path[l.path.length] === 0 && startsWith(path, l.path))) l = l.parent;
    return l;
  };
  const get = (path: Path, at: Loop | null) => {
    const b = baseFor(path, at);
    return b ? walk(b.item, path, b.path.length + 1) : walk(data, path, 0);
  };

  /** All items of a list, each with the lists around it. */
  const expand = (each: Path, at: Loop | null): Loop[] => {
    for (let l = at; l; l = l.parent) if (samePath(l.path, each) && l.group) return l.group;
    const b = baseFor(each, at);
    let cur: { loop: Loop | null; v: unknown }[] = [{ loop: b ?? null, v: b ? b.item : data }];
    const start = b ? b.path.length + 1 : 0;
    const spread = (path: Path) => {
      const next: typeof cur = [];
      for (const c of cur) {
        if (c.v === null || c.v === undefined) continue;
        (Array.isArray(c.v) ? c.v : [c.v]).forEach((item, k) => next.push({ loop: { parent: c.loop, path, item, pos: k + 1 }, v: item }));
      }
      cur = next;
    };
    for (let i = start; i < each.length; i++) {
      const s = each[i];
      if (s === 0) spread(each.slice(0, i));
      else for (const c of cur) c.v = isObj(c.v) ? own(c.v, s) : undefined;
    }
    spread(each);
    return cur.map((c) => c.loop!);
  };

  const env = (at: Loop | null): Env => ({
    field: (p) => get(p, at),
    group: (p) => {
      let l = at;
      while (l && !l.group) l = l.parent;
      return l ? l.group!.flatMap((m) => { const v = get(p, m); return v === undefined ? [] : [v]; }) : [];
    },
    value: () => (at ? at.item : data),
    position: () => at?.pos ?? 1,
  });

  const cache = new Map<string, Ast | null>();
  /** Runs a formula. A formula that cannot be read is reported once and gives undefined. */
  const calc = (n: OutNode, src: string, loops: Path[], at: Loop | null): unknown => {
    const key = `${n.id}\0${src}`;
    let ast = cache.get(key);
    if (ast === undefined) {
      try { ast = compile(src, { schema, loops }); } catch (e) { ast = null; report(n, e, null); }
      cache.set(key, ast);
    }
    if (!ast) return undefined;
    try { return run(ast, env(at)); } catch (e) { report(n, e, at); return undefined; }
  };

  const convert = (n: OutNode, v: unknown): unknown => {
    if (!n.type || n.type === 'auto' || v === null || v === undefined) return v;
    if (Array.isArray(v)) return v.map((x) => convert(n, x));
    if (n.type === 'text') return toText(v);
    if (v === '') return null;
    if (n.type === 'number') return toNumber(v);
    if (n.type === 'boolean') return toBool(v);
    return formatDate(parseDate(v, n.dateIn || undefined), n.dateOut || 'YYYY-MM-DD');
  };

  const value = (n: OutNode, loops: Path[], at: Loop | null): unknown => {
    let v: unknown;
    if (n.expr !== undefined) v = n.expr.trim() ? calc(n, n.expr, loops, at) : undefined;
    else if (n.source) v = get(n.source, at);
    else v = n.fixed ?? '';
    const fall = () => convert(n, n.fallback ?? '');
    try {
      if (n.missing === 'default' && isEmpty(v)) return fall();
      if (v === undefined) return n.missing === 'null' || n.expr !== undefined ? null : OMIT;
      return convert(n, v);
    } catch (e) { report(n, e, at); return n.missing === 'default' ? n.fallback ?? null : null; }
  };

  const build = (n: OutNode, loops: Path[], at: Loop | null): unknown => {
    if (n.when?.trim() && !truthy(calc(n, n.when, loops, at))) return OMIT;
    if (n.kind === 'value') return value(n, loops, at);
    if (n.kind === 'object') {
      const o: Record<string, unknown> = {};
      for (const c of n.children) { const v = build(c, loops, at); if (v !== OMIT) put(o, c.key, v); }
      return o;
    }
    if (!n.each) return n.children.map((c) => build(c, loops, at)).filter((v) => v !== OMIT);

    const inner = [...loops, ...loopsOf(n.each)];
    let items = expand(n.each, at);
    if (n.filter?.trim()) items = items.filter((l) => truthy(calc(n, n.filter!, inner, l)));
    const sorts = (n.sort ?? []).filter((s) => s.by.trim());
    if (sorts.length) {
      const keyed = items.map((l) => ({ l, k: sorts.map((s) => calc(n, s.by, inner, l)) }));
      keyed.sort((a, b) => {
        for (let i = 0; i < sorts.length; i++) {
          const x = a.k[i], y = b.k[i];
          const c = isEmpty(x) || isEmpty(y) ? Number(isEmpty(x)) - Number(isEmpty(y)) : (sorts[i].desc ? -1 : 1) * compare(x, y);
          if (c) return c;
        }
        return 0;
      });
      items = keyed.map((x) => x.l);
    }
    if (n.groupBy?.trim()) {
      const groups = new Map<string, Loop[]>();
      for (const l of items) {
        const k = toText(calc(n, n.groupBy, inner, l));
        const g = groups.get(k);
        g ? g.push(l) : groups.set(k, [l]);
      }
      items = [...groups.values()].map((g, i) => ({ ...g[0], pos: i + 1, group: g }));
    }
    if (n.limit) items = items.slice(0, n.limit);
    if (n.shape === 'single') items = items.slice(0, 1);

    const tpl = n.children[0];
    if (!tpl) return n.shape === 'keyed' ? {} : n.shape === 'single' ? null : [];
    if (n.shape === 'keyed') {
      const o: Record<string, unknown> = {};
      const by = n.keyBy?.trim();
      if (!by) report(n, new Error('Choose which field becomes the key'), null);
      else for (const l of items) {
        const k = toText(calc(n, by, inner, l));
        const v = build(tpl, inner, l);
        if (v === OMIT) continue;
        const has = Object.hasOwn(o, k);
        if (n.duplicates === 'group') has ? (o[k] as unknown[]).push(v) : put(o, k, [v]);
        else if (!has || n.duplicates === 'last') put(o, k, v);
      }
      return o;
    }
    const out: unknown[] = [];
    for (const l of items) { const v = build(tpl, inner, l); if (v !== OMIT) out.push(v); }
    return n.shape === 'single' ? out[0] ?? null : out;
  };

  const v = build(root, [], null);
  return { value: v === OMIT ? null : v, issues: [...issues.values()] };
}
