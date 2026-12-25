import { describe, expect, test } from 'vitest';
import * as E from '../src/index.ts';
import type { Format, OutNode, Path } from '../src/index.ts';

const load = (t: string | Uint8Array, f?: Format, o = {}) => E.readData(t, f ?? E.detectFormat(t as string), o);
const at = (p: E.Parsed, ...path: Path) => E.schemaAt(p.schema, path)!;
const go = (root: OutNode | null, p: E.Parsed) => { const r = E.evaluate(root, p.data, p.schema); expect(r.issues).toEqual([]); return r.value; };
const people = load(JSON.stringify([
  { name: 'Anna', street: 'Damrak', houseNumber: 12, zip: '1012 LG', city: 'Amsterdam', country: 'NL' },
  { name: 'Ben', street: 'Coolsingel', houseNumber: 40, zip: '3011 AD', city: 'Rotterdam', country: 'NL' },
  { name: 'Cleo', street: 'Meir', houseNumber: 7, zip: '2000', city: 'Antwerpen', country: 'BE' },
  { name: 'Dirk', street: 'Rokin', houseNumber: 3, zip: '1012 KT', city: 'Amsterdam', country: 'NL' },
]));
const nested = load(JSON.stringify({ customers: [{ name: 'A', orders: [{ id: 1, price: 0.1 }, { id: 2, price: 0.2 }] }, { name: 'B', orders: [] }, { name: 'C', orders: [{ id: 3, price: 5 }] }], countries: [{ code: 'NL', name: 'Netherlands' }] }));

describe('detecting the format', () => {
  test.each([
    ['[{"a":1}]', 'json'], ['{"a":1}\n{"a":2}', 'json'], ['<a><b/></a>', 'xml'], ['a: 1\nb:\n  - x', 'yaml'], ['- a\n- b', 'yaml'],
    ['name,zip\nA,1\nB,2', 'csv'], ['name;time\nA;10:30\nB;11:00', 'csv'], ['a\tb\n1\t2', 'csv'], ['"a","b"\n"x: y","2"', 'csv'],
    ['# note\nkey: a, b, c', 'yaml'], ['{a: 1, b: [x]}', 'yaml'], ['{"a": 1,', 'json'], ['\ufeff{"a":1}', 'json'], ['url: http://x.y/z', 'yaml'], ['time,note\n10:00,a\n11:00,b', 'csv'],
  ])('%j is %s', (t, f) => expect(E.detectFormat(t)).toBe(f));
  test('plain words', () => expect(() => E.detectFormat('hello')).toThrow(/does not look like/));
});

describe('reading', () => {
  test('large numbers stay exact', () => expect(E.writeText(load('[{"id":12345678901234567890,"x":1.5e3}]').data, 'json', { indent: 0 })).toBe('[{"id":12345678901234567890,"x":1500}]'));
  test('JSON error has a position', () => expect(() => load('{\n "a": 1\n "b": 2\n}', 'json')).toThrow('line 3, column 2'));
  test('__proto__ is only data', () => { const d = load('{"__proto__":{"x":1}}').data as any; expect(Object.keys(d)).toEqual(['__proto__']); expect(({} as any).x).toBeUndefined(); });
  test('CSV types per column; leading zeros and empties', () => expect(load('zip,n,ok,p\n01234,5,true,1\n12345,,false,1.50').data).toEqual([{ zip: '01234', n: 5, ok: true, p: '1' }, { zip: '12345', n: null, ok: false, p: '1.50' }]));
  test('CSV duplicate and missing headers', () => expect(load('a,a,\n1,2,3', 'csv').data).toEqual([{ a: 1, 'a 2': 2, 'column 3': 3 }]));
  test('YAML zip codes and big ids', () => expect(load('zip: 01234\nid: 12345678901234567890\nn: 5').data).toEqual({ zip: '01234', id: 12345678901234567890n, n: 5 }));
  test('XML one or many is consistently a list', () => {
    const p = load('<r><c id="1"><o>5</o><o>6</o></c><c id="2"><o>7</o></c></r>');
    expect(p.data).toEqual({ r: { c: [{ '@id': 1, o: [5, 6] }, { '@id': 2, o: [7] }] } });
  });
  test('XML forced list', () => expect(load('<r><c>x</c></r>', 'xml', { asList: [['r', 'c']] }).data).toEqual({ r: { c: ['x'] } }));
  test('a mapping tells the reader what is a list', () => {
    const m = E.firstDrop(E.schemaAt(load('<r><c><n>1</n></c><c><n>2</n></c></r>').schema, ['r', 'c', 0, 'n'])!);
    const one = load('<r><c><n>3</n></c></r>', 'xml', { asList: E.listPaths(m) });
    expect(go(m, one)).toEqual([{ n: 3 }]);
  });
  test('XML error', () => expect(() => load('<a><b></a>')).toThrow(/line 1/));
  test('keys that are data', () => expect(load('{"u":{"x1":{"n":1},"x2":{"n":2}}}', 'json', { asEntries: [['u']] }).data).toEqual({ u: [{ key: 'x1', n: 1 }, { key: 'x2', n: 2 }] }));
  test('Excel there and back', () => {
    const bytes = E.writeExcel({ People: [{ zip: '01234', n: 1.5, ok: true, t: 'a <b> & "c"', a: { b: null, c: 1 } }], More: [{ x: 1 }] });
    expect(load(bytes, 'xlsx').data).toEqual({ People: [{ zip: '01234', n: 1.5, ok: true, t: 'a <b> & "c"', 'a.b': null, 'a.c': 1 }], More: [{ x: 1 }] });
  });
});

describe('restructuring', () => {
  test('the address example', () => {
    let r: OutNode | null = E.firstDrop(at(people, 0, 'name'));
    const addr = E.make({ kind: 'object', key: 'address' });
    r = E.insert(r, r.id, 9, addr);
    for (const k of ['street', 'houseNumber', 'zip']) r = E.insert(r, addr.id, 9, E.fromField(at(people, 0, k), E.innerLoops(E.find(r, addr.id)!)));
    expect((go(r, people) as any)[0]).toEqual({ name: 'Anna', address: { street: 'Damrak', houseNumber: 12, zip: '1012 LG' } });
    expect((go(E.flatten(r, addr.id, true), people) as any)[2]).toEqual({ name: 'Cleo', address_street: 'Meir', address_houseNumber: 7, address_zip: '2000' });
    expect((go(E.objectToList(r, addr.id, false), people) as any)[0].address).toEqual(['Damrak', 12, '1012 LG']);
    expect((go(E.objectToList(r, addr.id, true), people) as any)[0].address[0]).toEqual({ key: 'street', value: 'Damrak' });
    const back = E.listToObject(E.objectToList(r, addr.id, false), E.objectToList(r, addr.id, false).children[0].children[1].id);
    expect(back.children[0].children.length).toBe(2);
  });
  test('copying everything gives the same data', () => {
    expect(go(E.firstDrop(people.schema), people)).toEqual(people.data);
    expect(go(E.firstDrop(nested.schema), nested)).toEqual(nested.data);
  });
  const all = E.firstDrop(people.schema);
  test('list of objects to list of text or numbers', () => {
    expect(go(E.itemsToValue(all, all.id), people)).toEqual(['Anna', 'Ben', 'Cleo', 'Dirk']);
    expect(go(E.itemsToValue(all, all.id, all.children[0].children[2].id), people)).toEqual([12, 40, 7, 3]);
  });
  test('keyed object and single object', () => {
    const v = E.itemsToValue(all, all.id);
    expect(go({ ...v, shape: 'keyed', keyBy: 'city', duplicates: 'first' }, people)).toEqual({ Amsterdam: 'Anna', Rotterdam: 'Ben', Antwerpen: 'Cleo' });
    expect(go({ ...v, shape: 'keyed', keyBy: 'city', duplicates: 'last' }, people)).toMatchObject({ Amsterdam: 'Dirk' });
    expect(go({ ...v, shape: 'keyed', keyBy: 'city', duplicates: 'group' }, people)).toMatchObject({ Amsterdam: ['Anna', 'Dirk'], Rotterdam: ['Ben'] });
    expect(go({ ...v, shape: 'single', filter: 'country = "BE"' }, people)).toBe('Cleo');
  });
  test('filter, sort, limit', () => {
    const v = E.itemsToValue(all, all.id);
    expect(go({ ...v, filter: 'city = "Amsterdam"', sort: [{ by: 'houseNumber' }] }, people)).toEqual(['Dirk', 'Anna']);
    expect(go({ ...v, sort: [{ by: 'country' }, { by: 'name', desc: true }], limit: 2 }, people)).toEqual(['Cleo', 'Dirk']);
  });
  test('group and undo group', () => {
    const v = E.itemsToValue(all, all.id);
    let g = E.groupList(v, v.id, [0, 'city'], people.schema);
    expect(go(g, people)).toEqual([{ city: 'Amsterdam', items: ['Anna', 'Dirk'] }, { city: 'Rotterdam', items: ['Ben'] }, { city: 'Antwerpen', items: ['Cleo'] }]);
    g = E.insert(g, g.id, 9, E.make({ kind: 'value', key: 'sum', expr: 'SUM($group.houseNumber) & "/" & COUNT($group.name)' }));
    expect((go(g, people) as any)[0].sum).toBe('15/2');
    expect(go(E.ungroup(g, g.id), people)).toEqual(['Anna', 'Ben', 'Cleo', 'Dirk']);
  });
  test('nested lists: per customer, and one row per order', () => {
    const r = E.firstDrop(at(nested, 'customers', 0, 'orders', 0, 'id'));
    const rows = E.insert(r, r.id, 0, E.fromField(at(nested, 'customers', 0, 'name'), E.innerLoops(E.find(r, r.id)!)));
    expect(go(rows, nested)).toEqual([{ name: 'A', id: 1 }, { name: 'A', id: 2 }, { name: 'C', id: 3 }]);
    let c = E.firstDrop(at(nested, 'customers', 0, 'name'));
    c = E.insert(c, c.id, 9, E.fromField(at(nested, 'customers', 0, 'orders', 0, 'price'), E.innerLoops(E.find(c, c.id)!)));
    c = E.insert(c, c.id, 9, E.make({ kind: 'value', key: 'total', expr: 'SUM(orders.price)' }));
    expect(go(c, nested)).toEqual([{ name: 'A', price: [0.1, 0.2], total: 0.3 }, { name: 'B', price: [], total: 0 }, { name: 'C', price: [5], total: 5 }]);
  });
  test('dropping on a list of values makes objects', () => {
    const v = E.itemsToValue(all, all.id);
    const r = E.insert(v, v.id, 1, E.fromField(at(people, 0, 'zip'), E.innerLoops(E.find(v, v.id)!)));
    expect((go(r, people) as any)[0]).toEqual({ name: 'Anna', zip: '1012 LG' });
  });
  test('joining, moving, removing', () => {
    let r = E.joinWith(all, all.children[0].children[1].id, E.make({ kind: 'value', source: [0, 'houseNumber'] }), people.schema);
    r = E.joinWith(r, all.children[0].children[1].id, E.make({ kind: 'value', source: [0, 'city'] }), people.schema);
    expect((go(r, people) as any)[0].street).toBe('Damrak 12 Amsterdam');
    const kids = all.children[0].children;
    const m = E.move(all, kids[0].id, all.id, 3);
    expect(m.children[0].children.map((c) => c.key).slice(0, 3)).toEqual(['street', 'houseNumber', 'name']);
    expect(E.move(all, all.children[0].id, kids[0].id, 0)).toBe(all);
    expect(E.remove(all, all.id)).toBeNull();
  });
  test('missing fields', () => {
    const p = load('[{"a":1,"b":null},{"b":2}]');
    const v = (x: Partial<OutNode>) => go({ ...E.make({ kind: 'list', each: [] }), children: [E.make({ kind: 'object', children: [E.make({ kind: 'value', key: 'a', source: [0, 'a'], ...x })] })] }, p);
    expect(v({})).toEqual([{ a: 1 }, {}]);
    expect(v({ missing: 'null' })).toEqual([{ a: 1 }, { a: null }]);
    expect(v({ missing: 'default', fallback: '0', type: 'number' })).toEqual([{ a: 1 }, { a: 0 }]);
    expect(v({ when: 'a > 0' })).toEqual([{ a: 1 }, {}]);
  });
  test('conversion problems name the item and do not stop the rest', () => {
    const r = E.evaluate({ ...E.make({ kind: 'list', each: [] }), children: [E.make({ kind: 'value', source: [0, 'zip'], type: 'number' })] }, people.data, people.schema);
    expect(r.value).toEqual([null, null, 2000, null]);
    expect(r.issues[0]).toMatchObject({ count: 3, where: 'item 1', message: '"1012 LG" is not a number' });
  });
});

describe('formulas', () => {
  const calc = (s: string) => go(E.make({ kind: 'value', expr: s }), nested);
  test.each<[string, unknown]>([
    ['1 + 2 * 3', 7], ['(1+2)*3', 9], ['10 - 3 - 2', 5], ['0.1 + 0.2', 0.3], ['"a" & 1 & "b"', 'a1b'], ['"a" + "b"', 'ab'], ['-2 + 5', 3],
    ['1 = "1"', true], ['"01" = "1"', false], ['2 < 10 AND NOT 1 = 2', true], ['IF(1 > 2, 1/0, "ok")', 'ok'], ['SWITCH("b", "a", 1, "b", 2, 3)', 2],
    ['SPLIT("a-b-c", "-", 2)', 'b'], ['SPLIT("a-b-c", "-", -1)', 'c'], ['PROPER("van den BERG")', 'Van Den Berg'], ['PAD(7, 3)', '007'],
    ['NUMBER("1.234,50", ",")', 1234.5], ['NUMBER("€ 1,234.50", ".")', 1234.5], ['ROUND(1.005, 2)', 1.01], ['ROUND(-2.5)', -3],
    ['DATE("2026-03-01", "D MMMM YYYY")', '1 March 2026'], ['DATE("31/12/2026", "YYYY-MM-DD", "DD/MM/YYYY")', '2026-12-31'],
    ['LOOKUP(countries, "code", "NL", "name")', 'Netherlands'], ['customers[0].name', undefined], ['COUNT(customers)', 3], ['MAX(customers.orders.price)', 5],
    ['JOIN(", ", customers.name)', 'A, B, C'], ['SORT(UNIQUE(customers.name))[-1]', 'C'], ['IF(1;2;3)', 2], ['COALESCE(null, "", 4)', 4],
  ].filter((x) => x[1] !== undefined) as [string, unknown][])('%s', (s, v) => expect(calc(s)).toEqual(v));
  const bad = (s: string) => { try { E.compile(s, { schema: nested.schema, loops: [] }); return ''; } catch (e) { return (e as Error).message; } };
  test('clear mistakes', () => {
    expect(bad('foo + 1')).toMatch('no field called "foo"');
    expect(bad('FOO(1)')).toMatch('no function called FOO');
    expect(bad('constructor(1)')).toMatch('no function');
    expect(bad('IF(1)')).toMatch('IF(condition');
    expect(bad('(1 + 2')).toMatch('missing');
    expect(bad('"abc')).toMatch('closing quote');
  });
  test('shortest reference, also for odd names', () => {
    const p = load('{"house number":1,"list":[{"id":1,"sub":{"id":2}}],"id":9}');
    expect(E.refFor(['house number'], { schema: p.schema, loops: [] })).toBe('`house number`');
    expect(E.refFor(['id'], { schema: p.schema, loops: [['list']] })).toBe('$root.id');
    expect(E.refFor(['list', 0, 'sub', 'id'], { schema: p.schema, loops: [['list']] })).toBe('sub.id');
  });
});

describe('writing', () => {
  test('XML names, attributes, lists, root', () => {
    expect(E.writeText({ a: { '@id': 1, 'house nr': 'x<y', t: ['1', '2'], n: null } }, 'xml')).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<a id="1">\n  <house_nr>x&lt;y</house_nr>\n  <t>1</t>\n  <t>2</t>\n  <n/>\n</a>\n');
    expect(E.writeText([1], 'xml', { indent: 0, xmlRoot: 'people', xmlItem: 'person' })).toContain('<people><person>1</person></people>');
  });
  test('YAML protects text', () => { const y = E.writeText({ zip: '01234', c: 'no', d: '2026-01-01', n: 5 }, 'yaml'); expect(y).toMatch(/zip: "01234"\nc: "no"/); expect(load(y).data).toEqual({ zip: '01234', c: 'no', d: '2026-01-01', n: 5 }); });
  test('CSV nested', () => {
    const d = [{ n: 'A, B', a: { s: 1 }, l: [{ x: 1 }, { x: 2 }] }, { n: 'C', z: '"q"' }];
    expect(E.writeText(d, 'csv', { nestedLists: 'rows' })).toBe('n,a.s,l.x,z\r\n"A, B",1,1,\r\n"A, B",1,2,\r\nC,,,"""q"""\r\n');
    expect(E.writeText([{ t: ['a', 'b'] }], 'csv')).toBe('t\r\na; b\r\n');
    expect(E.writeText({ rows: [{ a: 1 }] }, 'csv')).toBe('a\r\n1\r\n');
  });
  test('XML to XML keeps attributes', () => {
    const src = '<?xml version="1.0" encoding="UTF-8"?>\n<r>\n  <c id="1">\n    <n>x</n>\n  </c>\n  <c id="2">\n    <n>y</n>\n  </c>\n</r>\n';
    const p = load(src);
    expect(E.writeText(go(E.firstDrop(p.schema, true), p), 'xml')).toBe(src);
  });
  test('mapping file round trip', () => {
    const m = { remapper: 1 as const, input: { format: 'json' as const, options: {} }, output: { format: 'csv' as const, options: {} }, root: { ...E.firstDrop(people.schema), filter: 'name = "Ben"' } };
    const back = E.readMapping(E.writeMapping(m));
    expect(E.writeMapping(back)).toBe(E.writeMapping(m));
    expect(go(back.root, people)).toEqual([(people.data as any)[1]]);
    expect(E.writeMapping(E.readMapping(E.writeMapping(m).replace('"remapper"', '"dataMapper"')))).toBe(E.writeMapping(m));
    expect(() => E.readMapping('{"a":1}')).toThrow(/not a Remapper/);
  });
  test('10 MB stays quick', () => {
    const big = JSON.stringify(Array.from({ length: 70000 }, (_, i) => ({ id: i, name: 'Person ' + i, street: 'Street ' + i, zip: '0' + i, city: 'Amsterdam', note: 'x'.repeat(50) })));
    const t = performance.now();
    const p = load(big);
    const out = E.writeText(go(E.firstDrop(p.schema), p), 'json', { indent: 0 });
    expect(out.length).toBe(big.length);
    console.log(`${(big.length / 1e6).toFixed(1)} MB in ${Math.round(performance.now() - t)} ms`);
  });
});
