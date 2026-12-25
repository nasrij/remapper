import type { Path, SNode } from './types.ts';
import { isObj } from './util.ts';

interface Acc { obj: number; list: number; val: number; types: Set<string>; props: Map<string, Acc>; item?: Acc; samples: unknown[] }
const acc = (): Acc => ({ obj: 0, list: 0, val: 0, types: new Set(), props: new Map(), samples: [] });

const typeName = (v: unknown) =>
  v === null ? 'empty' : typeof v === 'string' ? 'text' : typeof v === 'boolean' ? 'yes/no' : 'number';

function visit(v: unknown, a: Acc) {
  if (Array.isArray(v)) {
    a.list++;
    a.item ??= acc();
    for (const x of v) visit(x, a.item);
  } else if (isObj(v)) {
    a.obj++;
    for (const k of Object.keys(v)) {
      let p = a.props.get(k);
      if (!p) a.props.set(k, (p = acc()));
      visit(v[k], p);
    }
  } else {
    a.val++;
    a.types.add(typeName(v));
    if (a.samples.length < 3 && v !== null && v !== '' && !a.samples.includes(v)) a.samples.push(v);
  }
}

function merge(a: Acc, b: Acc): Acc {
  a.obj += b.obj; a.list += b.list; a.val += b.val;
  b.types.forEach((t) => a.types.add(t));
  a.samples = [...a.samples, ...b.samples].slice(0, 3);
  for (const [k, p] of b.props) a.props.has(k) ? merge(a.props.get(k)!, p) : a.props.set(k, p);
  if (b.item) a.item = a.item ? merge(a.item, b.item) : b.item;
  return a;
}

function finish(a: Acc, path: Path, outOf: number): SNode {
  const count = a.obj + a.list + a.val;
  const node: SNode = { path, kind: 'value', types: [...a.types], props: new Map(), samples: a.samples, count, outOf };
  if (a.list) {
    // Sometimes a list, sometimes a single object: treat the object as a list of one.
    let item = a.item ?? acc();
    if (a.obj) item = merge(item, { ...acc(), obj: a.obj, props: a.props });
    node.kind = 'list';
    node.item = finish(item, [...path, 0], item.obj + item.list + item.val);
  } else if (a.obj) {
    node.kind = 'object';
    for (const [k, p] of a.props) node.props.set(k, finish(p, [...path, k], a.obj));
  } else if (node.types.length > 1) {
    node.types = node.types.filter((t) => t !== 'empty');
  }
  return node;
}

export function inferSchema(data: unknown): SNode {
  const a = acc();
  visit(data, a);
  return finish(a, [], 1);
}

export function schemaAt(root: SNode, path: Path): SNode | undefined {
  let n: SNode | undefined = root;
  for (const s of path) n = s === 0 ? n?.item : n?.props.get(s);
  return n;
}
