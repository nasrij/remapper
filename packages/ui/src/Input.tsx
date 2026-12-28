import { useEffect, useMemo, useState } from 'preact/hooks';
import { pathKey, pathLabel, toText, type Format, type InputOptions, type Parsed, type Path, type SNode } from '../../engine/src/index.ts';
import { Icon } from './icons.tsx';
import type { Drag } from './drag.ts';

export const FORMAT_NAMES: Record<Format, string> = { json: 'JSON', xml: 'XML', yaml: 'YAML', csv: 'CSV', xlsx: 'Excel' };

interface Props {
  text: string; file: string | null; format: Format | null; forced: Format | null; parsed: Parsed | null; error: string | null;
  options: InputOptions; used: Set<string>; tab: 'text' | 'fields'; setTab(t: 'text' | 'fields'): void;
  onText(t: string, pasted: boolean): void; onFile(f: File): void; onPaste(): void; onFormat(f: Format | null): void; onOptions(o: InputOptions): void;
  onAdd(s: SNode): void; startDrag(e: PointerEvent, d: Drag): void;
}

function count(p: Parsed): string {
  if (p.format === 'csv' || p.format === 'xlsx') return Array.isArray(p.data) ? `${p.data.length.toLocaleString()} ${p.data.length === 1 ? 'row' : 'rows'}` : `${p.schema.props.size} sheets`;
  return Array.isArray(p.data) ? `${p.data.length.toLocaleString()} ${p.data.length === 1 ? 'item' : 'items'}` : 'one object';
}

export function InputPanel(p: Props) {
  const big = p.text.length > 2e6;
  const xmlish = p.format === 'xml' || p.format === 'csv';
  return (
    <section class="panel input" aria-label="Input">
      <header>
        <h2>Input</h2>
        <div class="seg" role="tablist">
          <button role="tab" id="tab-fields" aria-selected={p.tab === 'fields'} disabled={!p.parsed} onClick={() => p.setTab('fields')}>Fields</button>
          <button role="tab" id="tab-text" aria-selected={p.tab === 'text'} onClick={() => p.setTab('text')}>Text</button>
        </div>
        <button class="btn" title="Paste data from the clipboard" onClick={p.onPaste}>Paste</button>
        <label class="btn file">Open file<input id="open-file" type="file" accept=".json,.jsonl,.ndjson,.xml,.yaml,.yml,.csv,.tsv,.xlsx,.xlsm,.txt" onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) p.onFile(f); e.currentTarget.value = ''; }} /></label>
      </header>
      <div class="bar">
        <select id="in-format" aria-label="Input format" value={p.forced ?? ''} disabled={p.format === 'xlsx'} onChange={(e) => p.onFormat((e.currentTarget.value || null) as Format | null)}>
          <option value="">{p.format ? `Detected: ${FORMAT_NAMES[p.format]}` : 'Detect format'}</option>
          {(['json', 'xml', 'yaml', 'csv'] as Format[]).map((f) => <option value={f}>{FORMAT_NAMES[f]}</option>)}
        </select>
        {p.parsed && <span class="dim">{p.file ? `${p.file}, ` : ''}{count(p.parsed)}</span>}
        {xmlish && <label class="check"><input id="opt-types" type="checkbox" checked={p.options.detectTypes !== false} onChange={(e) => p.onOptions({ ...p.options, detectTypes: e.currentTarget.checked })} />Detect numbers</label>}
        {(p.format === 'csv' || p.format === 'xlsx') && <label class="check"><input id="opt-header" type="checkbox" checked={p.options.csvHeader !== false} onChange={(e) => p.onOptions({ ...p.options, csvHeader: e.currentTarget.checked })} />First row has names</label>}
      </div>
      {p.error && <p class="error" role="alert">{p.error}</p>}
      {p.tab === 'text' || !p.parsed
        ? p.format === 'xlsx' || big
          ? <p class="empty">{big ? 'This data is too large to edit here, but you can map it as usual.' : 'Excel files cannot be edited here. The fields are in the Fields tab.'}<button class="btn" onClick={() => p.onText('', false)}>Clear</button></p>
          : <textarea id="in-text" class="code" spellcheck={false} aria-label="Input data" placeholder={'Paste JSON, XML, YAML or CSV here, or drop a file.\n\nThe format is detected for you.'} value={p.text}
              onPaste={(e) => { if (!e.currentTarget.value || e.currentTarget.selectionEnd! - e.currentTarget.selectionStart! === e.currentTarget.value.length) { e.preventDefault(); p.onText(e.clipboardData!.getData('text'), true); } }}
              onInput={(e) => p.onText(e.currentTarget.value, false)} />
        : <Fields {...p} parsed={p.parsed} />}
    </section>
  );
}

const children = (s: SNode): SNode[] => {
  if (s.kind === 'object') return [...s.props.values()];
  if (s.kind === 'list' && s.item) return s.item.kind === 'value' ? [] : s.item.kind === 'object' ? [...s.item.props.values()] : [s.item];
  return [];
};
const label = (s: SNode) => { const l = s.path.at(-1); return l === undefined ? 'Everything' : l === 0 ? 'each item' : l; };

function Fields(p: Props & { parsed: Parsed }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => setSel(null), [p.parsed.format]);
  const rows = useMemo(() => {
    const out: { s: SNode; depth: number; key: string }[] = [];
    const find = q.trim().toLowerCase();
    const go = (s: SNode, depth: number): boolean => {
      const key = pathKey(s.path), at = out.length;
      out.push({ s, depth, key });
      let hit = !find || label(s).toLowerCase().includes(find);
      if (find || !closed.has(key)) for (const c of children(s)) hit = go(c, depth + 1) || hit;
      if (!hit) out.length = at;
      return hit;
    };
    go(p.parsed.schema, 0);
    return out;
  }, [p.parsed, closed, q]);
  const picked = rows.find((r) => r.key === sel)?.s;
  const toggle = (k: string) => setClosed((c) => { const n = new Set(c); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const has = (list: Path[] | undefined, k: string) => list?.some((x) => pathKey(x) === k);
  const flip = (name: 'asList' | 'asEntries', s: SNode) => {
    const k = pathKey(s.path), cur = p.options[name] ?? [];
    p.onOptions({ ...p.options, [name]: has(cur, k) ? cur.filter((x) => pathKey(x) !== k) : [...cur, s.path] });
  };
  const key = (e: KeyboardEvent, i: number) => {
    const rowsEl = (e.currentTarget as HTMLElement).parentElement!.children;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); (rowsEl[i + (e.key === 'ArrowDown' ? 1 : -1)] as HTMLElement)?.focus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { if (closed.has(rows[i].key) === (e.key === 'ArrowRight') && children(rows[i].s).length) toggle(rows[i].key); }
    else if (e.key === 'Enter' && e.target === e.currentTarget) p.onAdd(rows[i].s);
  };
  return (
    <>
      <input id="field-search" class="search" type="search" placeholder="Find a field" aria-label="Find a field" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      <div class="tree scroller" role="tree" aria-label="Input fields">
        {rows.slice(0, 1500).map(({ s, depth, key: k }, i) => {
          const kids = children(s).length > 0;
          const v = s.kind === 'value' ? s : s.item?.kind === 'value' ? s.item : null;
          return (
            <div key={k} role="treeitem" tabIndex={0} class={`row field${sel === k ? ' sel' : ''}${p.used.has(k) ? ' used' : ''}`} style={{ '--d': depth }} data-field={k}
              aria-expanded={kids ? !closed.has(k) : undefined} onKeyDown={(e) => key(e, i)} onClick={() => setSel(k)} onDblClick={() => p.onAdd(s)}
              onPointerDown={(e) => p.startDrag(e, { kind: 'field', id: k, label: label(s) })}>
              <span class="grip"><Icon n="grip" /></span>
              {kids ? <button class="caret" tabIndex={-1} aria-label={closed.has(k) ? 'Expand' : 'Collapse'} onClick={(e) => { e.stopPropagation(); toggle(k); }}><Icon n={closed.has(k) ? 'right' : 'down'} /></button> : <span class="caret" />}
              <span class="kind" title={s.kind}><Icon n={s.kind} /></span>
              <span class="name">{label(s)}</span>
              <span class="hint">{v ? v.samples.length ? toText(v.samples[0]).slice(0, 80) : 'empty' : s.kind === 'list' ? 'list' : ''}</span>
              <button class="act" tabIndex={-1} title="Add to the output" aria-label={`Add ${label(s)} to the output`} onClick={(e) => { e.stopPropagation(); p.onAdd(s); }}><Icon n="plus" /></button>
            </div>
          );
        })}
        {rows.length > 1500 && <p class="empty">Showing the first 1,500 fields. Search to find others.</p>}
        {!rows.length && <p class="empty">No field matches “{q}”.</p>}
      </div>
      {picked && (
        <div class="about">
          <strong>{pathLabel(picked.path)}</strong>
          <span class="dim">{picked.kind === 'value' ? picked.types.join(' or ') : picked.kind}{picked.count < picked.outOf ? `, present in ${picked.count} of ${picked.outOf}` : ''}</span>
          {picked.kind === 'value' && picked.samples.length > 0 && <span class="dim">e.g. {picked.samples.map((x) => toText(x).slice(0, 40)).join(', ')}</span>}
          {picked.kind === 'object' && picked.path.length > 0 && picked.path.at(-1) !== 0 && <button class="btn small" title='For data such as {"id1": {…}, "id2": {…}}' onClick={() => flip('asEntries', picked)}>The names inside are data: make it a list</button>}
          {has(p.options.asEntries, pathKey(picked.path)) && <button class="btn small" onClick={() => flip('asEntries', picked)}>Turn back into an object</button>}
          {p.format === 'xml' && picked.path.length > 0 && picked.path.at(-1) !== 0 && !String(picked.path.at(-1)).startsWith('@') && (picked.kind !== 'list' || has(p.options.asList, pathKey(picked.path))) && <label class="check"><input id="opt-aslist" type="checkbox" checked={!!has(p.options.asList, pathKey(picked.path))} onChange={() => flip('asList', picked)} />Always a list</label>}
        </div>
      )}
    </>
  );
}
