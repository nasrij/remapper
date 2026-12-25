import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { XMLParser } from 'fast-xml-parser';
import { DataError } from './types.ts';
import { toText } from './util.ts';

type X = Record<string, any>;
const lists = new Set(['sheet', 'Relationship', 'si', 'r', 'row', 'c', 'xf', 'numFmt']);
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false, parseAttributeValue: false,
  trimValues: false, removeNSPrefix: true, isArray: (name) => lists.has(name),
});
const textOf = (t: any): string => (t === undefined ? '' : typeof t === 'object' ? toText(t['#text']) : String(t));
const richText = (s: X) => (s?.r ? s.r.map((r: X) => textOf(r.t)).join('') : textOf(s?.t));
const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function serialToIso(n: number, base1904: boolean): string {
  const iso = new Date(Math.round((n + (base1904 ? 1462 : 0) - 25569) * 86400) * 1000).toISOString();
  return Number.isInteger(n) ? iso.slice(0, 10) : n < 1 ? iso.slice(11, 19) : iso.slice(0, 19);
}

export function readXlsx(bytes: Uint8Array): { name: string; rows: unknown[][] }[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.(xml|rels)$/.test(f.name) && f.originalSize < 300e6 });
  } catch { throw new DataError('This is not a readable .xlsx file'); }
  const xml = (p: string): X | undefined => (files[p] ? parser.parse(strFromU8(files[p])) : undefined);
  const wb = xml('xl/workbook.xml')?.workbook;
  if (!wb) throw new DataError('This is not a readable .xlsx file');
  const rels: X[] = xml('xl/_rels/workbook.xml.rels')?.Relationships?.Relationship ?? [];
  const shared: string[] = (xml('xl/sharedStrings.xml')?.sst?.si ?? []).map(richText);
  const styles = xml('xl/styles.xml')?.styleSheet;
  const custom = new Map<string, string>((styles?.numFmts?.numFmt ?? []).map((f: X) => [f['@numFmtId'], f['@formatCode']]));
  const isDate: boolean[] = (styles?.cellXfs?.xf ?? []).map((x: X) => {
    const id = Number(x['@numFmtId']);
    const code = custom.get(x['@numFmtId']);
    return code ? /[ymdhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')) : (id >= 14 && id <= 22) || (id >= 45 && id <= 47);
  });
  const base1904 = ['1', 'true'].includes(wb.workbookPr?.['@date1904']);
  return (wb.sheets?.sheet ?? []).map((s: X) => {
    const target: string = rels.find((r) => r['@Id'] === s['@id'])?.['@Target'] ?? '';
    const sheet = xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target)?.worksheet;
    const rows: unknown[][] = [];
    for (const r of (sheet?.sheetData?.row ?? []) as X[]) {
      const row: unknown[] = [];
      let next = 0;
      for (const c of (r.c ?? []) as X[]) {
        const col = c['@r'] ? colIndex(c['@r']) : next;
        next = col + 1;
        const t = c['@t'], v = c.v === undefined ? undefined : textOf(c.v);
        row[col] = t === 's' ? shared[Number(v)] : t === 'inlineStr' ? richText(c.is) : v === undefined ? null
          : t === 'b' ? v === '1' : t === 'str' || t === 'd' ? v : t === 'e' ? null
          : isDate[Number(c['@s'] ?? 0)] ? serialToIso(Number(v), base1904) : Number(v);
      }
      rows.push(Array.from(row, (x) => x ?? null));
    }
    return { name: s['@name'] as string, rows };
  });
}

const esc = (s: string) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const NS = 'http://schemas.openxmlformats.org';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

export function writeXlsx(sheets: { name: string; header: string[]; rows: unknown[][] }[]): Uint8Array {
  const used = new Set<string>();
  const names = sheets.map((s) => {
    const base = s.name.replace(/[\\/?*[\]:]/g, ' ').replace(/^'|'$/g, '').trim().slice(0, 31) || 'Data';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base.slice(0, 27)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
  const cell = (v: unknown, r: number, c: number, style = '') => {
    const ref = `${colName(c)}${r}`;
    if (v === null || v === undefined || v === '') return '';
    if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}"${style}><v>${v}</v></c>`;
    if (typeof v === 'boolean') return `<c r="${ref}"${style} t="b"><v>${v ? 1 : 0}</v></c>`;
    return `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${esc(toText(v)).slice(0, 32767)}</t></is></c>`;
  };
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`${HEAD}<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`${HEAD}<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`${HEAD}<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`${HEAD}<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(`${HEAD}<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>`),
  };
  sheets.forEach((s, i) => {
    const rows = [
      `<row r="1">${s.header.map((h, c) => cell(h, 1, c, ' s="1"')).join('')}</row>`,
      ...s.rows.map((r, k) => `<row r="${k + 2}">${r.map((v, c) => cell(v, k + 2, c)).join('')}</row>`),
    ];
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`${HEAD}<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${rows.join('')}</sheetData></worksheet>`);
  });
  return zipSync(files);
}
