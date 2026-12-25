import type { OutNode, Path, SNode } from './types.ts';
import { loopsOf } from './evaluate.ts';
import { compile, refFor, type Scope } from './expr.ts';
import { samePath, startsWith } from './util.ts';

// Every function returns a new tree, so undo is just keeping the old one.

let counter = 0;
export const newId = () => `n${Date.now().toString(36)}${(counter++).toString(36)}`;
export const make = (n: Partial<OutNode> & Pick<OutNode, 'kind'>): OutNode => ({ id: newId(), key: '', children: [], ...n });
export const clone = (n: OutNode): OutNode => ({ ...n, id: newId(), children: n.children.map(clone) });

export interface Found { node: OutNode; parent: OutNode | null; index: number; loops: Path[] }
/** Finds a node, with the lists that are repeated around it (not its own). */
export function find(root: OutNode | null, id: string, loops: Path[] = [], parent: OutNode | null = null, index = 0): Found | null {
  if (!root) return null;
  if (root.id === id) return { node: root, parent, index, loops };
  const inner = root.each ? [...loops, ...loopsOf(root.each)] : loops;
  for (let i = 0; i < root.children.length; i++) {
    const f = find(root.children[i], id, inner, root, i);
    if (f) return f;
  }
  return null;
}
export const innerLoops = (f: Found): Path[] => (f.node.each ? [...f.loops, ...loopsOf(f.node.each)] : f.loops);

export function change(root: OutNode, id: string, fn: (n: OutNode) => OutNode): OutNode {
  if (root.id === id) return fn(root);
  let hit = false;
  const children = root.children.map((c) => { const x = change(c, id, fn); if (x !== c) hit = true; return x; });
  return hit ? { ...root, children } : root;
}
export const patch = (root: OutNode, id: string, p: Partial<OutNode>) => change(root, id, (n) => ({ ...n, ...p }));

export function remove(root: OutNode, id: string): OutNode | null {
  if (root.id === id) return null;
  const f = find(root, id);
  if (!f?.parent) return root;
  // The item template of a repeating list is never missing: it becomes an empty object.
  if (f.parent.each) return change(root, f.parent.id, (p) => ({ ...p, children: [make({ kind: 'object' })] }));
  return change(root, f.parent.id, (p) => ({ ...p, children: p.children.filter((c) => c.id !== id) }));
}

export function uniqueKey(key: string, siblings: OutNode[]): string {
  const taken = new Set(siblings.map((s) => s.key));
  let k = key || 'field';
  for (let i = 2; taken.has(k); i++) k = `${key || 'field'}${i}`;
  return k;
}

/** For lists and objects: the node whose children receive new parts. */
export function container(n: OutNode): OutNode {
  return n.kind === 'list' && n.each && n.children[0]?.kind === 'object' ? n.children[0] : n;
}

export function insert(root: OutNode | null, targetId: string | null, index: number, node: OutNode): OutNode {
  if (!root) return { ...node, key: '' };
  let t = find(root, targetId ?? root.id)!.node;
  if (t.kind === 'list' && t.each) {
    const item = t.children[0];
    if (item?.kind !== 'object') {
      // A list of plain values gets a second part: its items become objects.
      const first = item ? [{ ...item, key: item.key || nameOf(item) }] : [];
      const obj = make({ kind: 'object', children: first });
      root = change(root, t.id, (n) => ({ ...n, children: [obj] }));
      t = obj;
      index = obj.children.length;
    } else t = item;
  }
  const inList = t.kind === 'list';
  return change(root, t.id, (p) => {
    const c = [...p.children];
    c.splice(Math.max(0, Math.min(index, c.length)), 0, { ...node, key: inList ? '' : uniqueKey(node.key || nameOf(node), c) });
    return { ...p, children: c };
  });
}

export function nameOf(n: OutNode): string {
  const p = n.source ?? n.each;
  const s = p?.filter((x): x is string => x !== 0).at(-1);
  return s ? s.replace(/^[@#]/, '') : n.kind === 'list' ? 'items' : n.kind === 'object' ? 'group' : 'value';
}

export const contains = (n: OutNode, id: string): boolean => n.id === id || n.children.some((c) => contains(c, id));

export function move(root: OutNode, id: string, targetId: string, index: number): OutNode {
  const f = find(root, id);
  if (!f?.parent || contains(f.node, targetId)) return root;
  const t = container(find(root, targetId)!.node);
  if (t.id === f.parent.id && f.index < index) index--;
  const without = remove(root, id)!;
  return insert(without, targetId, index, f.node);
}

// ---------------------------------------------------------------- from input fields

const inLoops = (path: Path, loops: Path[]) => loops.reduce((n, l) => (path.length > l.length && path[l.length] === 0 && startsWith(path, l) ? Math.max(n, l.length + 1) : n), 0);

/**
 * Turns a dragged input field into output parts. Fields inside a list that is not
 * being repeated yet get that list around them.
 */
export function fromField(s: SNode, loops: Path[], keepAttributes = false): OutNode {
  const last = s.path.filter((x): x is string => x !== 0).at(-1) ?? '';
  const key = keepAttributes ? last : last === '#text' ? 'text' : last.replace(/^@/, '');
  const from = inLoops(s.path, loops);
  const lastList = s.path.lastIndexOf(0);
  if (s.kind !== 'list' && lastList >= from) {
    const each = s.path.slice(0, lastList);
    return make({ kind: 'list', key, each, children: [{ ...fromField(s, [...loops, ...loopsOf(each)], keepAttributes), key: '' }] });
  }
  if (s.kind === 'object') return make({ kind: 'object', key, children: [...s.props.values()].map((p) => fromField(p, loops, keepAttributes)) });
  if (s.kind === 'list') {
    const item = s.item!;
    const inner = [...loops, ...loopsOf(s.path)];
    return make({ kind: 'list', key, each: s.path, children: [{ ...(item.count ? fromField(item, inner, keepAttributes) : make({ kind: 'value', source: item.path })), key: '' }] });
  }
  return make({ kind: 'value', key, source: s.path });
}

/** The first field dropped on an empty output: keep the list of records it came from. */
export function firstDrop(s: SNode, keepAttributes = false): OutNode {
  const node = fromField(s, [], keepAttributes);
  if (node.kind === 'list' && s.kind !== 'list') {
    const item = node.children[0];
    if (item.kind === 'value') return { ...node, key: '', children: [make({ kind: 'object', children: [{ ...item, key: node.key }] })] };
    return { ...node, key: '' };
  }
  if (node.kind === 'value') return make({ kind: 'object', children: [node] });
  return { ...node, key: '' };
}

// ---------------------------------------------------------------- changing shape

const asFormula = (n: OutNode, scope: Scope): string =>
  n.expr !== undefined ? n.expr : n.source ? refFor(n.source, scope) : JSON.stringify(n.fixed ?? '');

/** Drop a value on a value: join them. */
export function joinWith(root: OutNode, id: string, extra: OutNode, schema: SNode, sep = ' '): OutNode {
  const f = find(root, id)!;
  const scope = { schema, loops: f.loops };
  const add = asFormula(extra, scope);
  const old = f.node.expr?.match(/^JOIN\((.*)\)$/s);
  const whole = old && compileOk(f.node.expr!, scope);
  const expr = whole ? `JOIN(${old![1]}, ${add})` : `JOIN(${JSON.stringify(sep)}, ${asFormula(f.node, scope)}, ${add})`;
  return patch(root, id, { expr, source: undefined, fixed: undefined, type: undefined });
}
const compileOk = (src: string, scope: Scope) => { try { const a = compile(src, scope); return a.t === 'call' && a.name === 'JOIN'; } catch { return false; } };

const swap = (root: OutNode, id: string, fn: (n: OutNode) => OutNode) => change(root, id, (n) => ({ ...fn(n), key: n.key }));

export const wrapInObject = (root: OutNode, id: string) => swap(root, id, (n) => make({ kind: 'object', when: n.when, children: [{ ...n, when: undefined, key: n.key || nameOf(n) }] }));
export const wrapInList = (root: OutNode, id: string) => swap(root, id, (n) => make({ kind: 'list', children: [{ ...n, key: '' }] }));

/** Moves the fields of an object one level up. */
export function flatten(root: OutNode, id: string, prefix: boolean): OutNode {
  const f = find(root, id)!;
  if (!f.parent || f.parent.kind !== 'object') return root;
  return change(root, f.parent.id, (p) => {
    const others = p.children.filter((c) => c.id !== id);
    const kids: OutNode[] = [];
    for (const c of f.node.children) {
      const when = f.node.when ? (c.when ? `(${f.node.when}) AND (${c.when})` : f.node.when) : c.when;
      kids.push({ ...c, when, key: uniqueKey(prefix ? `${f.node.key}_${c.key}` : c.key, [...others, ...kids]) });
    }
    return { ...p, children: p.children.flatMap((c) => (c.id === id ? kids : [c])) };
  });
}

/** { a: 1, b: 2 } to [1, 2], or to [{ key: "a", value: 1 }, ...] */
export const objectToList = (root: OutNode, id: string, pairs: boolean) =>
  swap(root, id, (n) => make({
    kind: 'list', when: n.when,
    children: n.children.map((c) => (pairs
      ? make({ kind: 'object', when: c.when, children: [make({ kind: 'value', key: 'key', fixed: c.key }), { ...c, when: undefined, key: 'value' }] })
      : { ...c, key: '' })),
  }));

/** Fixed list to an object with named fields. */
export const listToObject = (root: OutNode, id: string) =>
  swap(root, id, (n) => {
    const kids: OutNode[] = [];
    for (const c of n.children) kids.push({ ...c, key: uniqueKey(nameOf(c), kids) });
    return make({ kind: 'object', when: n.when, children: kids });
  });

/** List of objects to a list of one of its fields. */
export const itemsToValue = (root: OutNode, id: string, childId?: string) =>
  change(root, id, (n) => {
    const item = n.children[0];
    const pick = item?.children.find((c) => c.id === childId) ?? item?.children[0];
    return pick ? { ...n, children: [{ ...pick, key: '' }] } : n;
  });
export const itemsToObject = (root: OutNode, id: string) =>
  change(root, id, (n) => { const c = n.children[0]; return c ? { ...n, children: [make({ kind: 'object', children: [{ ...c, key: nameOf(c) }] })] } : n; });

/** Groups a list: every group gets the group value and a list with its original items. */
export function groupList(root: OutNode, id: string, by: Path, schema: SNode): OutNode {
  const f = find(root, id)!;
  const n = f.node;
  const expr = refFor(by, { schema, loops: innerLoops(f) });
  const field = make({ kind: 'value', source: by });
  const name = nameOf(field);
  const items = make({ kind: 'list', key: uniqueKey('items', [{ ...field, key: name }]), each: n.each, children: n.children });
  return patch(root, id, { groupBy: expr, children: [make({ kind: 'object', children: [{ ...field, key: name }, items] })] });
}
export function ungroup(root: OutNode, id: string): OutNode {
  return change(root, id, (n) => {
    const inner = n.children[0]?.children.find((c) => c.kind === 'list' && c.each && n.each && samePath(c.each, n.each));
    return { ...n, groupBy: undefined, children: inner ? inner.children : n.children };
  });
}

/** Input fields the output uses, to mark them in the input panel. */
export function usedPaths(root: OutNode | null, schema: SNode): Set<string> {
  const out = new Set<string>();
  const go = (n: OutNode, loops: Path[]) => {
    const inner = n.each ? [...loops, ...loopsOf(n.each)] : loops;
    const add = (p: Path) => out.add(JSON.stringify(p));
    if (n.source) add(n.source);
    for (const [src, l] of [[n.expr, loops], [n.when, loops], [n.filter, inner], [n.groupBy, inner], [n.keyBy, inner], ...(n.sort ?? []).map((s) => [s.by, inner] as const)] as [string | undefined, Path[]][]) {
      if (!src) continue;
      try {
        const visit = (a: any) => { if (!a || typeof a !== 'object') return; if ((a.t === 'field' || a.t === 'group') && a.path) add(a.path); Object.values(a).forEach((x) => (Array.isArray(x) ? x.forEach(visit) : visit(x))); };
        visit(compile(src, { schema, loops: l }));
      } catch { /* shown as an error on the part itself */ }
    }
    n.children.forEach((c) => go(c, inner));
  };
  if (root) go(root, []);
  return out;
}

/** Lists the mapping relies on. In XML one element and many elements look different, so the reader needs to know. */
export function listPaths(root: OutNode | null): Path[] {
  const out = new Map<string, Path>();
  const add = (p: Path) => { if (p.length) out.set(JSON.stringify(p), p); };
  const go = (n: OutNode) => {
    for (const p of [n.each, n.source]) p?.forEach((s, i) => { if (s === 0) add(p.slice(0, i)); });
    if (n.each) add(n.each);
    n.children.forEach(go);
  };
  if (root) go(root);
  return [...out.values()].sort((a, b) => a.length - b.length);
}
