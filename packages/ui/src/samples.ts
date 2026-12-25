import { firstDrop, fromField, groupList, innerLoops, find, insert, make, patch, readData, schemaAt, type Format, type OutNode, type SNode } from '../../engine/src/index.ts';

export interface Sample { name: string; format: Format; out: Format; text: string; build(s: SNode): OutNode }

const people = [
  ['Anna de Vries', 'Damrak', 12, '1012 LG', 'Amsterdam', 'NL'], ['Ben Smit', 'Coolsingel', 40, '3011 AD', 'Rotterdam', 'NL'],
  ['Cleo Peeters', 'Meir', 7, '2000', 'Antwerpen', 'BE'], ['Dirk Bakker', 'Rokin', 3, '1012 KT', 'Amsterdam', 'NL'],
].map(([name, street, houseNumber, zip, city, country]) => ({ name, street, houseNumber, zip, city, country }));

export const SAMPLES: Sample[] = [
  {
    name: 'Addresses (JSON)', format: 'json', out: 'json', text: JSON.stringify(people, null, 2),
    build(s) {
      let r = firstDrop(schemaAt(s, [0, 'name'])!);
      const address = make({ kind: 'object', key: 'address' });
      r = insert(r, r.id, 9, address);
      for (const k of ['street', 'houseNumber', 'zip', 'city']) r = insert(r, address.id, 9, fromField(schemaAt(s, [0, k])!, innerLoops(find(r, address.id)!)));
      return r;
    },
  },
  {
    name: 'Orders (XML)', format: 'xml', out: 'json',
    text: `<?xml version="1.0"?>
<orders>
  <order id="1001" date="2026-11-03">
    <customer>Anna</customer>
    <line sku="A-1"><qty>2</qty><price>9.95</price></line>
    <line sku="B-7"><qty>1</qty><price>24.5</price></line>
  </order>
  <order id="1002" date="2026-11-05">
    <customer>Ben</customer>
    <line sku="A-1"><qty>5</qty><price>9.95</price></line>
  </order>
</orders>`,
    build(s) {
      let r = firstDrop(schemaAt(s, ['orders', 'order', 0, '@id'])!);
      const loops = innerLoops(find(r, r.id)!);
      r = insert(r, r.id, 9, { ...fromField(schemaAt(s, ['orders', 'order', 0, '@date'])!, loops), type: 'date', dateOut: 'DD-MM-YYYY' });
      const lines = fromField(schemaAt(s, ['orders', 'order', 0, 'line'])!, loops);
      lines.key = 'lines';
      r = insert(r, r.id, 9, lines);
      return insert(r, lines.id, 9, make({ kind: 'value', key: 'total', expr: 'ROUND(qty * price, 2)' }));
    },
  },
  {
    name: 'People by city (CSV)', format: 'csv', out: 'yaml',
    text: ['name,street,houseNumber,zip,city,country', ...people.map((p) => Object.values(p).join(','))].join('\n'),
    build(s) {
      let r = firstDrop(schemaAt(s, [0, 'name'])!);
      r = groupList(r, r.id, [0, 'city'], s);
      return patch(r, r.id, { sort: [{ by: 'city' }] });
    },
  },
];
export const sampleData = (s: Sample) => readData(s.text, s.format);
