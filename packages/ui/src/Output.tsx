import { useMemo, useState } from 'preact/hooks';
import * as E from '../../engine/src/index.ts';
import type { Issue, OutNode, Parsed } from '../../engine/src/index.ts';
import type { Drag, Over } from './drag.ts';
import { Icon } from './icons.tsx';
import { Inspector } from './Inspector.tsx';

interface Props {
  root: OutNode | null; parsed: Parsed | null; sel: string | null; select(id: string | null): void; issues: Issue[]; outXml: boolean;
  update(r: OutNode | null, merge?: string): void; useAll(): void; drag: Drag | null; over: Over | null; startDrag(e: PointerEvent, d: Drag): void;
}
interface Row { n: OutNode; depth: number; label: string | null }

function describe(n: OutNode): { text: string; tag?: string } {
  if (n.kind === 'value') return n.expr !== undefined ? { text: `= ${n.expr || '…'}` } : n.source ? { text: `from ${E.pathLabel(n.source)}` } : { text: `“${n.fixed ?? ''}”` };
  if (n.kind === 'object') return { text: n.children.length ? '' : 'empty, drop fields here' };
  if (!n.each) return { text: 'fixed list' };
  const bits = [n.filter && 'filtered', n.sort?.length && 'sorted', n.groupBy && `grouped by ${n.groupBy}`, n.limit && `first ${n.limit}`].filter(Boolean).join(', ');
  return { text: `for each ${n.each.some((x) => x !== 0) ? E.pathLabel(n.each) : 'item'}${bits ? `, ${bits}` : ''}`, tag: n.shape === 'keyed' ? 'keyed object' : n.shape === 'single' ? 'one item' : 'list' };
}

export function OutputPanel(p: Props) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const { root } = p;
  const rows = useMemo(() => {
    const out: Row[] = [];
    const go = (n: OutNode, depth: number, label: string | null) => {
      out.push({ n, depth, label });
      if (closed.has(n.id)) return;
      const c = E.container(n);
      if (c !== n) c.children.forEach((x) => go(x, depth + 1, null));
      else n.children.forEach((x) => go(x, depth + 1, n.kind === 'list' ? 'each item' : null));
    };
    if (root) go(root, 0, 'Output');
    return out;
  }, [root, closed]);
  const issues = new Map(p.issues.map((i) => [i.nodeId, i]));

  const addPart = (n: OutNode) => {
    if (!root) { p.update(n.kind === 'value' ? E.make({ kind: 'object', children: [{ ...n, key: 'value' }] }) : { ...n, key: '' }); return; }
    const f = (p.sel && E.find(root, p.sel)) || E.find(root, root.id)!;
    if (f.node.kind === 'value' && f.parent) p.update(E.insert(root, f.parent.id, f.index + 1, n));
    else p.update(E.insert(root, f.node.id, 1e9, n));
    p.select(n.id);
  };
  const remove = (id: string) => { p.update(E.remove(root!, id)); p.select(null); };
  const key = (e: KeyboardEvent, r: Row, i: number) => {
    if (e.target !== e.currentTarget) return;
    const el = (d: number) => ((e.currentTarget as HTMLElement).parentElement!.children[i + d] as HTMLElement)?.focus();
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const f = E.find(root, r.n.id)!;
      if (f.parent) p.update(E.move(root!, r.n.id, f.parent.id, Math.max(0, f.index + (e.key === 'ArrowUp' ? -1 : 2))));
    } else if (e.key === 'ArrowDown') el(1);
    else if (e.key === 'ArrowUp') el(-1);
    else if (e.key === 'Enter') p.select(r.n.id);
    else if (e.key === 'F2') { p.select(r.n.id); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('#p-name')?.select()); }
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(r.n.id);
    else return;
    e.preventDefault();
  };
  const toggle = (id: string) => setClosed((c) => { const x = new Set(c); x.has(id) ? x.delete(id) : x.add(id); return x; });
  const target = (id: string) => (p.over?.target === id ? ` drop-${p.over.zone}` : '');

  return (
    <section class="panel output" aria-label="Output structure">
      <header>
        <h2>Output structure</h2>
        <button class="btn" disabled={!p.parsed} onClick={p.useAll}>Use all fields</button>
        <button class="btn" disabled={!root} onClick={() => { p.update(null); p.select(null); }}>Clear</button>
      </header>
      <div class="bar">
        <span class="dim">Add</span>
        <button class="btn small" onClick={() => addPart(E.make({ kind: 'object', key: 'group' }))}>Object</button>
        <button class="btn small" onClick={() => addPart(E.make({ kind: 'list', key: 'list' }))}>List</button>
        <button class="btn small" onClick={() => addPart(E.make({ kind: 'value', key: 'text', fixed: '' }))}>Fixed text</button>
        <button class="btn small" onClick={() => addPart(E.make({ kind: 'value', key: 'formula', expr: '' }))}>Formula</button>
      </div>
      <div class={`tree scroller${target('end')}`} role="tree" aria-label="Output structure" data-drop="end" onClick={(e) => e.target === e.currentTarget && p.select(null)}>
        {rows.slice(0, 1500).map((r, i) => {
          const { n } = r, d = describe(n), kids = E.container(n).children.length > 0, bad = issues.get(n.id);
          return (
            <div key={n.id} role="treeitem" tabIndex={0} aria-selected={p.sel === n.id} aria-expanded={kids ? !closed.has(n.id) : undefined}
              class={`row node${p.sel === n.id ? ' sel' : ''}${p.drag?.id === n.id ? ' moving' : ''}${target(n.id)}`} style={{ '--d': r.depth }} data-drop={n.id}
              onClick={() => p.select(n.id)} onKeyDown={(e) => key(e, r, i)}
              onPointerDown={(e) => n !== root && r.label !== 'each item' && p.startDrag(e, { kind: 'node', id: n.id, label: n.key || r.label || '' })}>
              <span class="grip">{n !== root && r.label !== 'each item' && <Icon n="grip" />}</span>
              {kids ? <button class="caret" tabIndex={-1} aria-label={closed.has(n.id) ? 'Expand' : 'Collapse'} onClick={(e) => { e.stopPropagation(); toggle(n.id); }}><Icon n={closed.has(n.id) ? 'right' : 'down'} /></button> : <span class="caret" />}
              <span class="kind"><Icon n={n.kind !== 'value' ? n.kind : n.expr !== undefined ? 'formula' : n.source ? 'value' : 'fixed'} /></span>
              <span class="name">{r.label ?? (n.key || '(no name)')}</span>
              {d.tag && <span class="tag">{d.tag}</span>}
              <span class="hint" title={d.text}>{d.text}</span>
              {bad && <span class="warn" title={bad.message} aria-label={`Problem: ${bad.message}`}>!</span>}
              <button class="act" tabIndex={-1} title="Remove" aria-label={`Remove ${n.key || 'this part'}`} onClick={(e) => { e.stopPropagation(); remove(n.id); }}><Icon n="x" /></button>
            </div>
          );
        })}
        {!root && <div class="dropzone">{p.parsed
          ? <><strong>Drag fields here to build your output</strong><span>Drop a field on an object or list to put it inside. Drop it on another field to join the two.</span></>
          : <><strong>Start with your data</strong><span>Paste it on the left and its fields appear here to drag.</span></>}</div>}
      </div>
      {root && p.sel && p.parsed && <Inspector key={p.sel} root={root} id={p.sel} parsed={p.parsed} outXml={p.outXml} issue={issues.get(p.sel)?.message} update={p.update} close={() => p.select(null)} />}
    </section>
  );
}
