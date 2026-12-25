import { useMemo, useRef } from 'preact/hooks';
import * as E from '../../engine/src/index.ts';
import type { OutNode, Parsed, Path, SNode } from '../../engine/src/index.ts';

interface Props { root: OutNode; id: string; parsed: Parsed; outXml: boolean; issue?: string; update(r: OutNode | null, merge?: string): void; close(): void }

/** Every plain field in the input, for the pick lists. */
export function valueFields(s: SNode): SNode[] {
  const out: SNode[] = [];
  const go = (n: SNode) => { if (out.length > 800) return; if (n.kind === 'value') out.push(n); else if (n.kind === 'list') { if (n.item) go(n.item); } else n.props.forEach(go); };
  go(s);
  return out;
}

/** Calculates one formula for the first item, to show an example. */
function example(root: OutNode, id: string, expr: string, inside: boolean, p: Parsed): string {
  if (!expr.trim() || expr.includes('$group')) return '';
  const f = E.find(root, id)!;
  const loops = inside ? E.innerLoops(f) : f.loops;
  const v = E.make({ kind: 'value', expr });
  const r = E.evaluate(loops.length ? E.make({ kind: 'list', each: loops.at(-1), shape: 'single', limit: 1, children: [v] }) : v, p.data, p.schema);
  const t = r.issues.length ? '' : typeof r.value === 'string' ? `“${r.value}”` : r.value === null ? 'empty' : E.toText(r.value);
  return t.length > 90 ? t.slice(0, 90) + '…' : t;
}

function Formula(q: { id: string; value: string; scope: E.Scope; fields: SNode[]; sample: string; placeholder: string; onChange(v: string): void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const error = useMemo(() => { if (!q.value.trim()) return ''; try { E.compile(q.value, q.scope); return ''; } catch (e) { return (e as Error).message; } }, [q.value, q.scope]);
  const put = (text: string, caretBack = 0) => {
    const t = ref.current!;
    const a = t.selectionStart ?? t.value.length, b = t.selectionEnd ?? a;
    const next = t.value.slice(0, a) + text + t.value.slice(b);
    q.onChange(next);
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(a + text.length - caretBack, a + text.length - caretBack); });
  };
  const groups = [...new Set(Object.values(E.FUNCTIONS).map((f) => f.group))];
  return (
    <div class="formula">
      <textarea ref={ref} id={q.id} data-formula rows={2} class="code" spellcheck={false} placeholder={q.placeholder} value={q.value} aria-invalid={!!error} onInput={(e) => q.onChange(e.currentTarget.value)} />
      <div class="picks">
        <select id={`${q.id}-field`} aria-label="Insert a field" value="" onChange={(e) => { put(e.currentTarget.value); e.currentTarget.value = ''; }}>
          <option value="">Insert field</option>
          {q.fields.map((f) => <option value={E.refFor(f.path, q.scope)}>{E.pathLabel(f.path)}</option>)}
        </select>
        <select id={`${q.id}-fn`} aria-label="Insert a function" value="" onChange={(e) => { put(`${e.currentTarget.value}()`, 1); e.currentTarget.value = ''; }}>
          <option value="">Insert function</option>
          {groups.map((g) => <optgroup label={g}>{Object.entries(E.FUNCTIONS).filter(([, f]) => f.group === g).map(([n, f]) => <option value={n}>{n}: {f.help}</option>)}</optgroup>)}
        </select>
      </div>
      {error ? <p class="bad">{error}</p> : q.sample ? <p class="dim">First result: {q.sample}</p> : null}
      <Usage text={q.value} />
    </div>
  );
}
function Usage({ text }: { text: string }) {
  const names = [...new Set([...text.toUpperCase().matchAll(/([A-Z]+)\s*\(/g)].map((m) => m[1]))].filter((n) => Object.hasOwn(E.FUNCTIONS, n)).slice(-2);
  return <>{names.map((n) => <p class="dim"><code>{E.FUNCTIONS[n].use}</code> {E.FUNCTIONS[n].help}.</p>)}</>;
}

/** Builds a simple condition without typing a formula. */
function Condition(q: { id: string; fields: SNode[]; scope: E.Scope; value: string; onChange(v: string): void }) {
  const box = useRef<HTMLFormElement>(null);
  const add = (e: Event) => {
    e.preventDefault();
    const [f, op, v] = [...box.current!.querySelectorAll<HTMLSelectElement | HTMLInputElement>('select,input')].map((x) => x.value);
    const ref = E.refFor(JSON.parse(f) as Path, q.scope);
    const val = v.trim() !== '' && String(Number(v)) === v.trim() ? v.trim() : JSON.stringify(v);
    const text = op === 'empty' ? `ISEMPTY(${ref})` : op === 'filled' ? `NOT(ISEMPTY(${ref}))` : op === 'has' ? `CONTAINS(${ref}, ${JSON.stringify(v)})` : `${ref} ${op} ${val}`;
    q.onChange(q.value.trim() ? `${/\bOR\b|\|\|/i.test(q.value) ? `(${q.value})` : q.value} AND ${text}` : text);
    box.current!.reset();
  };
  return (
    <form ref={box} class="cond" onSubmit={add}>
      <select id={`${q.id}-c1`} aria-label="Field">{q.fields.map((f) => <option value={E.pathKey(f.path)}>{E.pathLabel(f.path)}</option>)}</select>
      <select id={`${q.id}-c2`} aria-label="Comparison"><option value="=">is</option><option value="!=">is not</option><option value="has">contains</option><option value=">">more than</option><option value=">=">at least</option><option value="<">less than</option><option value="<=">at most</option><option value="filled">is filled in</option><option value="empty">is empty</option></select>
      <input id={`${q.id}-c3`} aria-label="Value" placeholder="value" />
      <button class="btn small">Add</button>
    </form>
  );
}

export function Inspector({ root, id, parsed, outXml, issue, update, close }: Props) {
  const f = E.find(root, id);
  const fields = useMemo(() => valueFields(parsed.schema), [parsed]);
  const outer = useMemo<E.Scope>(() => ({ schema: parsed.schema, loops: f?.loops ?? [] }), [parsed, root, id]);
  const inner = useMemo<E.Scope>(() => ({ schema: parsed.schema, loops: f ? E.innerLoops(f) : [] }), [parsed, root, id]);
  if (!f) return null;
  const n = f.node;
  const set = (p: Partial<OutNode>, merge?: string) => update(E.patch(root, id, p), merge && id + merge);
  const item = n.children[0];
  // Fields that belong to the repeated item come first.
  const near = n.each ? [...fields].sort((a, b) => Number(E.startsWith(b.path, [...n.each!, 0])) - Number(E.startsWith(a.path, [...n.each!, 0]))) : fields;
  const mode = n.expr !== undefined ? 'formula' : n.source ? 'field' : 'fixed';
  const pick = (v: Path | undefined, on: (p: Path) => void, elId: string, first: string, list = fields) => (
    <select id={elId} value={v ? E.pathKey(v) : ''} onChange={(e) => e.currentTarget.value && on(JSON.parse(e.currentTarget.value))}>
      <option value="">{first}</option>
      {v && !list.some((x) => E.samePath(x.path, v)) && <option value={E.pathKey(v)}>{E.pathLabel(v)}</option>}
      {list.map((x) => <option value={E.pathKey(x.path)}>{E.pathLabel(x.path)}</option>)}
    </select>
  );
  const named = f.parent?.kind === 'object';
  const shapes: [string, () => OutNode][] = [];
  if (n.kind === 'object' && f.parent?.kind === 'object') shapes.push(['Move its fields up', () => E.flatten(root, id, false)], [`Move up as ${n.key}_name`, () => E.flatten(root, id, true)]);
  if (n.kind === 'object' && !f.parent?.each) shapes.push(['List of values', () => E.objectToList(root, id, false)], ['List of key and value', () => E.objectToList(root, id, true)]);
  if (n.kind === 'list' && !n.each) shapes.push(['Object with names', () => E.listToObject(root, id)]);
  if (f.parent) shapes.push(['Put inside an object', () => E.wrapInObject(root, id)], ['Put inside a list', () => E.wrapInList(root, id)]);

  return (
    <div class="inspector scroller" role="region" aria-label="Settings for the selected part">
      <div class="top">
        {named ? <input id="p-name" aria-label="Name" value={n.key} onInput={(e) => set({ key: e.currentTarget.value }, 'key')} /> : <strong>{f.parent ? 'Each item' : 'Whole output'}</strong>}
        <button class="icon" aria-label="Close settings" onClick={close}>×</button>
      </div>
      {issue && <p class="error">{issue}</p>}

      {n.kind === 'value' && <>
        <div class="line"><span>Value</span><div class="seg">
          <button aria-pressed={mode === 'field'} onClick={() => mode !== 'field' && set({ source: fields[0]?.path ?? [], expr: undefined, fixed: undefined })}>Field</button>
          <button aria-pressed={mode === 'formula'} onClick={() => mode !== 'formula' && set({ expr: n.source ? E.refFor(n.source, outer) : n.fixed ? JSON.stringify(n.fixed) : '', source: undefined, fixed: undefined })}>Formula</button>
          <button aria-pressed={mode === 'fixed'} onClick={() => mode !== 'fixed' && set({ fixed: '', source: undefined, expr: undefined })}>Fixed text</button>
        </div></div>
        {mode === 'field' && <label class="line"><span>Field</span>{pick(n.source, (source) => set({ source }), 'p-source', 'Choose a field')}</label>}
        {mode === 'fixed' && <label class="line"><span>Text</span><input id="p-fixed" value={n.fixed ?? ''} onInput={(e) => set({ fixed: e.currentTarget.value }, 'fixed')} /></label>}
        {mode === 'formula' && <Formula id="p-expr" value={n.expr!} scope={outer} fields={fields} sample={example(root, id, n.expr!, false, parsed)} placeholder={'street & " " & houseNumber'} onChange={(expr) => set({ expr }, 'expr')} />}
        <label class="line"><span>Type</span><select id="p-type" value={n.type ?? 'auto'} onChange={(e) => set({ type: e.currentTarget.value as E.ValueType })}>
          <option value="auto">Keep as it is</option><option value="text">Text</option><option value="number">Number</option><option value="boolean">Yes/no</option><option value="date">Date</option></select></label>
        {n.type === 'date' && <div class="line"><span>Date</span><div class="pair">
          <input id="p-datein" aria-label="Written as" placeholder="Now: YYYY-MM-DD" value={n.dateIn ?? ''} onInput={(e) => set({ dateIn: e.currentTarget.value || undefined }, 'di')} />
          <input id="p-dateout" aria-label="Change to" placeholder="New: YYYY-MM-DD" value={n.dateOut ?? ''} onInput={(e) => set({ dateOut: e.currentTarget.value || undefined }, 'do')} /></div></div>}
        <div class="line"><span>If empty</span><div class="pair"><select id="p-missing" aria-label="If empty" value={n.missing ?? 'omit'} onChange={(e) => set({ missing: e.currentTarget.value as E.Missing })}>
          <option value="omit">Leave out if missing</option><option value="null">Keep, without a value</option><option value="default">Use a default</option></select>
          {n.missing === 'default' && <input id="p-fallback" aria-label="Default" placeholder="Default" value={n.fallback ?? ''} onInput={(e) => set({ fallback: e.currentTarget.value }, 'fb')} />}</div></div>
        {outXml && named && <label class="check"><input id="p-attr" type="checkbox" checked={n.key.startsWith('@')} onChange={(e) => set({ key: e.currentTarget.checked ? `@${n.key}` : n.key.replace(/^@/, '') })} />Write as an XML attribute</label>}
      </>}

      {n.kind === 'list' && n.each && <>
        <p class="dim">Repeats for each item in <strong>{E.pathLabel(n.each)}</strong>.</p>
        <div class="line"><span>Result</span><div class="seg">
          {([['list', 'List'], ['keyed', 'Keyed object'], ['single', 'One item']] as const).map(([v, t]) => <button aria-pressed={(n.shape ?? 'list') === v} onClick={() => set({ shape: v })}>{t}</button>)}
        </div></div>
        {n.shape === 'keyed' && <>
          <label class="line"><span>Key</span>{pick(keyPath(n.keyBy, inner), (p) => set({ keyBy: E.refFor(p, inner) }), 'p-key', n.keyBy && !keyPath(n.keyBy, inner) ? n.keyBy : 'Choose the key', near)}</label>
          <label class="line"><span>Same key twice</span><select id="p-dup" value={n.duplicates ?? 'first'} onChange={(e) => set({ duplicates: e.currentTarget.value as OutNode['duplicates'] })}><option value="first">Keep the first</option><option value="last">Keep the last</option><option value="group">Keep all, as a list</option></select></label>
        </>}
        <div class="line"><span>Items are</span><div class="pair">
          <select id="p-items" aria-label="Items are" value={item?.kind === 'object' ? 'object' : 'value'} onChange={(e) => update(e.currentTarget.value === 'value' ? E.itemsToValue(root, id) : E.itemsToObject(root, id))}><option value="object">Objects</option><option value="value">Single values</option></select>
          {item?.kind === 'value' && item.source && pick(item.source, (source) => update(E.patch(root, item.id, { source })), 'p-item', 'Choose a field', near)}</div></div>
        <div class="line top-line"><span>Only when</span><div>
          <Condition id="p-filter" fields={near} scope={inner} value={n.filter ?? ''} onChange={(filter) => set({ filter })} />
          <Formula id="p-filter-text" value={n.filter ?? ''} scope={inner} fields={near} sample="" placeholder='All items. Or type: city = "Amsterdam"' onChange={(v) => set({ filter: v || undefined }, 'filter')} /></div></div>
        <div class="line top-line"><span>Sort by</span><div>
          {(n.sort ?? []).map((s, i) => <div class="pair">
            {pick(keyPath(s.by, inner), (p) => set({ sort: n.sort!.map((x, k) => (k === i ? { ...x, by: E.refFor(p, inner) } : x)) }), `p-sort${i}`, s.by || 'Choose a field', near)}
            <select id={`p-dir${i}`} aria-label="Direction" value={s.desc ? 'd' : 'a'} onChange={(e) => set({ sort: n.sort!.map((x, k) => (k === i ? { ...x, desc: e.currentTarget.value === 'd' } : x)) })}><option value="a">Low to high</option><option value="d">High to low</option></select>
            <button class="icon" aria-label="Remove this sort" onClick={() => set({ sort: n.sort!.filter((_, k) => k !== i) })}>×</button></div>)}
          <button class="btn small" onClick={() => near[0] && set({ sort: [...(n.sort ?? []), { by: E.refFor(near[0].path, inner) }] })}>Add sort</button></div></div>
        <div class="line"><span>Group by</span>{n.groupBy !== undefined
          ? <div class="pair"><code>{n.groupBy}</code><button class="btn small" onClick={() => update(E.ungroup(root, id))}>Remove grouping</button></div>
          : pick(undefined, (p) => update(E.groupList(root, id, p, parsed.schema)), 'p-group', 'Not grouped', near)}</div>
        <label class="line"><span>At most</span><input id="p-limit" type="number" min="1" placeholder="All items" value={n.limit ?? ''} onInput={(e) => set({ limit: Math.max(0, Math.floor(Number(e.currentTarget.value))) || undefined }, 'limit')} /></label>
      </>}

      {shapes.length > 0 && <div class="line top-line"><span>Change to</span><div class="buttons">{shapes.map(([t, fn]) => <button class="btn small" onClick={() => update(fn())}>{t}</button>)}</div></div>}
      {f.parent && <details open={!!n.when}><summary>Only include this in some cases</summary>
        <Formula id="p-when" value={n.when ?? ''} scope={outer} fields={fields} sample={example(root, id, n.when ?? '', false, parsed)} placeholder='country = "NL"' onChange={(v) => set({ when: v || undefined }, 'when')} /></details>}
    </div>
  );
}

function keyPath(expr: string | undefined, scope: E.Scope): Path | undefined {
  if (!expr) return undefined;
  try { const a = E.compile(expr, scope); return a.t === 'field' ? a.path : undefined; } catch { return undefined; }
}
