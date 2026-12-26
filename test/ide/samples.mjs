// The sample project. All data is made up.
import { writeFileSync } from 'node:fs';
const people = [
  ['Anna de Vries', 'Damrak', 12, '1012 LG', 'Amsterdam', 'NL'], ['Ben Smit', 'Coolsingel', 40, '3011 AD', 'Rotterdam', 'NL'],
  ['Cleo Peeters', 'Meir', 7, '2000', 'Antwerpen', 'BE'], ['Dirk Bakker', 'Rokin', 3, '1012 KT', 'Amsterdam', 'NL'],
].map(([name, street, houseNumber, zip, city, country]) => ({ name, street, houseNumber, zip, city, country }));
const dir = process.argv[2];
writeFileSync(`${dir}/addresses.json`, JSON.stringify(people, null, 2) + '\n');
writeFileSync(`${dir}/people.csv`, ['name,street,houseNumber,zip,city,country', ...people.map((p) => Object.values(p).join(','))].join('\n') + '\n');
writeFileSync(`${dir}/orders.xml`, `<?xml version="1.0"?>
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
</orders>
`);
