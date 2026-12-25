import { useMemo } from 'preact/hooks';
import { toText, type Format, type Issue, type OutputOptions } from '../../engine/src/index.ts';
import type { Host } from './host.ts';
import { FORMAT_NAMES } from './Input.tsx';

const LIMIT = 60000;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function colour(text: string, f: Format): string {
  if (f === 'json') return text.replace(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:e[-+]?\d+)?|[^"\dtfn-]+|./gi, (m, s, colon) =>
    s ? `<i class="${colon ? 'k' : 's'}">${esc(s)}</i>${colon ?? ''}` : /^(-?\d|true$|false$|null$)/.test(m) ? `<i class="n">${m}</i>` : esc(m));
  if (f === 'xml') return esc(text).replace(/(&lt;[/?]?)([^\s&]+?)(?=\s|\/?&gt;|\?&gt;)/g, '$1<i class="k">$2</i>');
  if (f === 'yaml') return esc(text).replace(/^(\s*(?:- )*)([^\s:"-][^:\n]*|"[^"\n]*")(:)(?=\s|$)/gm, '$1<i class="k">$2</i>$3');
  return esc(text);
}

interface Props {
  text: string; table: { header: string[]; rows: unknown[][] } | null; hasOutput: boolean; error: string | null; format: Format; options: OutputOptions; issues: Issue[]; busy: boolean;
  setFormat(f: Format): void; setOptions(o: OutputOptions): void; copy(): void; download(): void; select(id: string): void; host: Host; canReplace: boolean;
}

export function PreviewPanel(p: Props) {
  const html = useMemo(() => colour(p.text.slice(0, LIMIT), p.format), [p.text, p.format]);
  const o = p.options, tabular = p.format === 'csv' || p.format === 'xlsx';
  return (
    <section class="panel preview" aria-label="Result">
      <header>
        <h2>Result</h2>
        {p.format !== 'xlsx' && <button class="btn" disabled={!p.hasOutput} onClick={p.copy}>Copy</button>}
        <button class="btn main" disabled={!p.hasOutput} onClick={p.download}>{p.host.kind === 'web' ? 'Download' : 'Save as'}</button>
      </header>
      <div class="bar">
        <select id="out-format" aria-label="Output format" value={p.format} onChange={(e) => p.setFormat(e.currentTarget.value as Format)}>{(Object.keys(FORMAT_NAMES) as Format[]).map((f) => <option value={f}>{FORMAT_NAMES[f]}</option>)}</select>
        {!tabular && <select id="out-indent" aria-label="Indentation" value={String(o.indent ?? 2)} onChange={(e) => p.setOptions({ ...o, indent: Number(e.currentTarget.value) })}><option value="2">2 spaces</option><option value="4">4 spaces</option>{p.format !== 'yaml' && <option value="0">Compact</option>}</select>}
        {p.format === 'xml' && <><input id="xml-root" class="tiny" aria-label="Root element" title="Root element" placeholder="root" value={o.xmlRoot ?? ''} onInput={(e) => p.setOptions({ ...o, xmlRoot: e.currentTarget.value })} /><input id="xml-item" class="tiny" aria-label="List item element" title="Element for list items" placeholder="item" value={o.xmlItem ?? ''} onInput={(e) => p.setOptions({ ...o, xmlItem: e.currentTarget.value })} /></>}
        {p.format === 'csv' && <select id="csv-sep" aria-label="Separator" value={o.csvDelimiter ?? ','} onChange={(e) => p.setOptions({ ...o, csvDelimiter: e.currentTarget.value })}><option value=",">Comma</option><option value=";">Semicolon</option><option value={'\t'}>Tab</option></select>}
        {tabular && <select id="nested" aria-label="Lists inside a row" value={o.nestedLists ?? 'join'} onChange={(e) => p.setOptions({ ...o, nestedLists: e.currentTarget.value as 'join' | 'rows' })}><option value="join">Inner lists in one cell</option><option value="rows">Inner lists as extra rows</option></select>}
        {p.hasOutput && p.format !== 'xlsx' && p.host.open && <button class="btn small" onClick={() => p.host.open!(p.text, p.format)}>Open in new tab</button>}
        {p.hasOutput && p.format !== 'xlsx' && p.canReplace && <button class="btn small" onClick={() => p.host.replace!(p.text)}>Replace original</button>}
      </div>
      {p.error && <p class="error" role="alert">{p.error}</p>}
      {p.issues.length > 0 && <div class="issues" role="status">{p.issues.slice(0, 6).map((i) => <button onClick={() => p.select(i.nodeId)}>{i.message}{i.count > 1 ? ` (${i.count.toLocaleString()} times, first at ${i.where})` : i.where ? ` (${i.where})` : ''}</button>)}</div>}
      <div class="scroller result">
        {!p.hasOutput ? <p class="empty">The result appears here as you build.</p>
          : p.table ? <table><thead><tr>{p.table.header.map((h) => <th>{h}</th>)}</tr></thead><tbody>{p.table.rows.slice(0, 100).map((r) => <tr>{r.map((c) => <td>{toText(c)}</td>)}</tr>)}</tbody></table>
          : <pre class="code" id="result" dangerouslySetInnerHTML={{ __html: html }} />}
        {(p.text.length > LIMIT || (p.table?.rows.length ?? 0) > 100) && <p class="empty">Only the start is shown. Copy and download give you everything.</p>}
      </div>
    </section>
  );
}
