import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import * as E from '../../engine/src/index.ts';
import type { Format, InputOptions, Mapping, OutNode, OutputOptions, Parsed, SNode } from '../../engine/src/index.ts';
import { toTable } from '../../engine/src/write.ts';
import { useDrag, type Drag, type Zone } from './drag.ts';
import { Icon } from './icons.tsx';
import { InputPanel } from './Input.tsx';
import { OutputPanel } from './Output.tsx';
import { PreviewPanel } from './Preview.tsx';
import { SAMPLES, type Sample } from './samples.ts';
import { fromBase64, type Host } from './host.ts';

const EXT: Record<Format, string> = { json: 'json', xml: 'xml', yaml: 'yaml', csv: 'csv', xlsx: 'xlsx' };

/** Undo history. Quick edits to the same setting count as one step. */
function useHistory(first: OutNode | null) {
  const [h, setH] = useState<{ past: (OutNode | null)[]; now: OutNode | null; next: (OutNode | null)[]; tag?: string }>({ past: [], now: first, next: [] });
  const set = useCallback((now: OutNode | null, tag?: string) => setH((x) => (now === x.now ? x : { past: tag && tag === x.tag ? x.past : [...x.past.slice(-99), x.now], now, next: [], tag })), []);
  const undo = useCallback(() => setH((x) => (x.past.length ? { past: x.past.slice(0, -1), now: x.past.at(-1)!, next: [x.now, ...x.next] } : x)), []);
  const redo = useCallback(() => setH((x) => (x.next.length ? { past: [...x.past, x.now], now: x.next[0], next: x.next.slice(1) } : x)), []);
  return { root: h.now, set, undo, redo, canUndo: h.past.length > 0, canRedo: h.next.length > 0 };
}

export function App({ host }: { host: Host }) {
  const start = useMemo(() => {
    const saved = host.recall();
    if (saved) try { return { mapping: E.readMapping(saved) }; } catch { /* unreadable: start fresh */ }
    return {};
  }, []) as { mapping?: Mapping };
  const sample = host.kind === 'web' && !start.mapping?.root ? SAMPLES[0] : null;

  const [text, setText] = useState(sample?.text ?? '');
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [forced, setForced] = useState<Format | null>(null);
  const [inOpts, setInOpts] = useState<InputOptions>(start.mapping?.input.options ?? {});
  const [tab, setTab] = useState<'text' | 'fields'>('fields');
  const [isSample, setIsSample] = useState(!!sample);
  const h = useHistory(useMemo(() => start.mapping?.root ?? (sample ? sample.build(E.readData(sample.text, sample.format).schema) : null), []));
  const [out, setOut] = useState<Format>(start.mapping?.output.format ?? 'json');
  const [outOpts, setOutOpts] = useState<OutputOptions>(start.mapping?.output.options ?? {});
  const [sel, setSel] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; undo?: boolean } | null>(null);
  const [canReplace, setCanReplace] = useState(false);
  const { root } = h;

  // ---- reading the input
  const listKey = JSON.stringify(E.listPaths(root));
  const withLists = (f: Format, o: InputOptions, key = listKey): InputOptions => (f === 'xml' ? { ...o, asList: [...(o.asList ?? []), ...JSON.parse(key)] } : o);
  const [read, setRead] = useState<{ parsed: Parsed | null; error: string | null; format: Format | null }>({ parsed: null, error: null, format: null });
  const lastGood = useRef<Parsed | null>(null);
  useEffect(() => {
    const go = () => {
      if (!text.trim() && !bytes) { lastGood.current = null; setRead({ parsed: null, error: null, format: null }); return; }
      let format: Format | null = null;
      try {
        format = bytes ? 'xlsx' : forced ?? (file ? E.formatFromName(file) : undefined) ?? E.detectFormat(text);
        const parsed = E.readData(bytes ?? text, format, withLists(format, inOpts));
        lastGood.current = parsed;
        setRead({ parsed, error: null, format });
      } catch (e) {
        // While someone is typing, keep the last data that worked.
        setRead({ parsed: lastGood.current, error: (e as Error).message, format });
      }
    };
    if (text.length < 20000) { go(); return; }
    const t = setTimeout(go, 150);
    return () => clearTimeout(t);
  }, [text, bytes, forced, inOpts, file, read.format === 'xml' ? listKey : '']);
  const { parsed } = read;

  /** New data: keep the mapping when its fields still exist. */
  const load = useCallback((d: { text?: string; bytes?: Uint8Array; file?: string | null }) => {
    let schema: SNode | null = null;
    const nextOpts: InputOptions = { ...inOpts, asList: undefined, asEntries: undefined };
    const fits = (s: SNode) => { const used = root ? [...E.usedPaths(root, s)] : []; const hit = used.filter((p) => E.schemaAt(s, JSON.parse(p))).length; return !root || (s.kind === 'list' && !s.item?.count) ? true : used.length ? hit * 2 >= used.length : false; };
    let opts = nextOpts, keep = false;
    lastGood.current = null;
    try {
      const f = d.bytes ? 'xlsx' : (d.file && E.formatFromName(d.file)) || E.detectFormat(d.text!);
      schema = E.readData(d.bytes ?? d.text!, f, isSample ? inOpts : withLists(f, inOpts)).schema;
      const formulasOnly = !!root && !E.usedPaths(root, schema).size;
      keep = fits(schema) || (formulasOnly && !E.evaluate(root, null, schema).issues.some((i) => /no field/.test(i.message)));
      if (keep && !isSample) opts = inOpts;
      else schema = E.readData(d.bytes ?? d.text!, f, nextOpts).schema;
    } catch { /* the message is shown by the reader */ }
    // Other data than the editor sent: its text must not be replaced with this result.
    setCanReplace(false);
    setInOpts(opts); setForced(null); setText(d.text ?? ''); setBytes(d.bytes ?? null); setFile(d.file ?? null); setSel(null);
    setTab(schema ? 'fields' : 'text');
    if (schema && root && (isSample || !keep)) {
      h.set(null);
      if (!isSample) setNote({ text: 'The old structure did not fit this data, so it was cleared.', undo: true });
    }
    setIsSample(false);
  }, [root, inOpts, isSample]);

  const openFile = async (f: File) => {
    if (f.size > 60e6) { setNote({ text: 'This file is larger than 60 MB. Try a smaller part of it.' }); return; }
    const b = new Uint8Array(await f.arrayBuffer());
    if (b[0] === 0x50 && b[1] === 0x4b) { load({ bytes: b, file: f.name }); return; }
    const t = new TextDecoder(b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : 'utf-8').decode(b);
    if (/"(remapper|dataMapper)"/.test(t) && openMapping(t, true)) return;
    load({ text: t, file: f.name });
  };
  function openMapping(t: string, quiet = false): boolean {
    try {
      const m = E.readMapping(t);
      h.set(m.root); setInOpts(m.input.options); setOut(m.output.format); setOutOpts(m.output.options); setSel(null);
      if (isSample) { setText(''); setBytes(null); setFile(null); setTab('text'); setIsSample(false); }
      setNote({ text: 'Mapping opened. Paste or open data to use it on.' });
      return true;
    } catch (e) { if (!quiet) setNote({ text: (e as Error).message }); return false; }
  }

  // ---- result
  const result = useMemo(() => {
    if (!root || !parsed) return { text: '', table: null, value: undefined, issues: [], error: null };
    try {
      const { value, issues } = E.evaluate(root, parsed.data, parsed.schema);
      if (out === 'xlsx') { const list = E.isObj(value) && Object.values(value).length && Object.values(value).every(Array.isArray) ? Object.values(value)[0] : value; return { text: '', table: toTable(list, outOpts.nestedLists), value, issues, error: null }; }
      return { text: E.writeText(value, out, outOpts), table: null, value, issues, error: null };
    } catch (e) { return { text: '', table: null, value: undefined, issues: [], error: (e as Error).message }; }
  }, [root, parsed, out, outOpts]);
  const used = useMemo(() => (parsed ? E.usedPaths(root, parsed.schema) : new Set<string>()), [root, parsed]);

  const mapping = (): Mapping => ({ remapper: 1, input: { format: read.format ?? start.mapping?.input.format ?? 'json', options: inOpts }, output: { format: out, options: outOpts }, root });
  useEffect(() => { if (!isSample) { const t = setTimeout(() => host.remember(E.writeMapping(mapping())), 300); return () => clearTimeout(t); } }, [root, inOpts, out, outOpts, isSample]);

  // ---- building
  const update = (r: OutNode | null, tag?: string) => { h.set(r, tag); setIsSample(false); };
  const keepAttr = out === 'xml';
  const addField = (s: SNode, target?: string, index = 1e9) => {
    if (!root) { const n = E.firstDrop(s, keepAttr); update(n); return; }
    let f = E.find(root, target ?? sel ?? root.id) ?? E.find(root, root.id)!;
    if (!target && f.node.kind === 'value' && f.parent) { index = f.index + 1; f = E.find(root, f.parent.id)!; }
    if (f.node.kind === 'value') return;
    // An empty object at the top becomes a list of records when needed.
    if (f.node === root && root.kind === 'object' && !root.children.length) { update(E.firstDrop(s, keepAttr)); return; }
    const n = E.fromField(s, E.innerLoops(f), keepAttr);
    update(E.insert(root, f.node.id, index, n));
    if (!target) return;
    setSel(null);
  };
  const accepts = (d: Drag, target: string): Zone[] => {
    if (!parsed) return [];
    if (target === 'end' || !root) return ['inside'];
    const t = E.find(root, target);
    if (!t) return [];
    if (d.kind === 'node') { const n = E.find(root, d.id); if (!n || E.contains(n.node, target)) return []; }
    const around: Zone[] = t.parent ? ['before', 'after'] : [];
    if (t.node.kind !== 'value') return ['inside', ...around];
    const dragged = d.kind === 'field' ? E.schemaAt(parsed.schema, JSON.parse(d.id))?.kind : E.find(root, d.id)?.node.kind;
    return dragged === 'value' ? ['inside', ...around] : around;
  };
  const dnd = useDrag(accepts, (d, o) => {
    if (!parsed) return;
    const s = d.kind === 'field' ? E.schemaAt(parsed.schema, JSON.parse(d.id)) : undefined;
    if (!root) { if (s) addField(s); return; }
    const t = E.find(root, o.target === 'end' ? root.id : o.target)!;
    if (o.zone === 'inside' && t.node.kind === 'value') {
      if (s) update(E.joinWith(root, t.node.id, E.make({ kind: 'value', source: s.path }), parsed.schema));
      else { const n = E.find(root, d.id)!.node; update(E.remove(E.joinWith(root, t.node.id, n, parsed.schema), d.id)); }
      setSel(t.node.id);
      return;
    }
    const [into, index] = o.zone === 'inside' || !t.parent ? [t.node.id, 1e9] : [t.parent.id, t.index + (o.zone === 'after' ? 1 : 0)];
    if (s) addField(s, into, index); else update(E.move(root, d.id, into, index));
  });

  // ---- actions
  const say = (p: Promise<string | void>, done: string) => p.then((m) => { if (m || done) setNote({ text: m || done }); }, (e) => setNote({ text: e.message }));
  const base = (file ?? 'data').replace(/\.[^.]+$/, '');
  const download = () => {
    try { say(host.save(`${base}-mapped.${EXT[out]}`, out === 'xlsx' ? E.writeExcel(result.value, outOpts) : result.text), ''); } catch (e) { setNote({ text: (e as Error).message }); }
  };
  const saveMapping = () => say(host.save(`${base}.remap.json`, E.writeMapping(mapping())), '');
  /** From the Paste button. Text that is not data never replaces what is already open. */
  const pasteText = (t: string) => {
    if (!t.trim()) { setNote({ text: 'There is no text on the clipboard. Copy your data first.' }); return; }
    try { E.detectFormat(t); } catch { if (text.trim() || bytes) { setNote({ text: 'The clipboard does not contain JSON, XML, YAML or CSV, so your data was kept.' }); return; } }
    load({ text: t, file: 'clipboard' });
  };
  const paste = () => host.paste().then((t) => { if (typeof t === 'string') pasteText(t); }, () => {
    // Some browsers and viewers only allow the person's own paste.
    setTab('text');
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#in-text')?.select());
    setNote({ text: 'Your browser did not allow this button. Press Ctrl+V (Cmd+V on a Mac), or hold the text field and choose Paste.' });
  });
  const openSample = (s: Sample) => {
    setCanReplace(false);
    lastGood.current = null;
    setInOpts({}); setForced(null); setText(s.text); setBytes(null); setFile(null); setSel(null); setTab('fields'); setOut(s.out); setOutOpts({});
    h.set(s.build(E.readData(s.text, s.format).schema)); setIsSample(true);
  };

  const live = useRef({ load, pasteText, openFile, openMapping, h, canSave: false });
  live.current = { load, pasteText, openFile, openMapping, h, canSave: !!root };
  useEffect(() => {
    host.onMessage((m) => {
      const l = live.current;
      if (m.type === 'load') { l.load(m.base64 ? { bytes: fromBase64(m.base64), file: m.name } : { text: m.text ?? '', file: m.name }); setCanReplace(!!m.canReplace); }
      else if (m.type === 'mapping') l.openMapping(m.text);
      else if (m.type === 'clipboard') l.pasteText(m.text);
      else if (m.type === 'notice') setNote({ text: m.text });
      else if (m.type === 'theme') { for (const [k, v] of Object.entries(m.vars)) document.documentElement.style.setProperty(k, v); document.documentElement.dataset.theme = m.dark ? 'dark' : 'light'; }
    });
    const field = (t: EventTarget | null) => (t as Element)?.closest?.('input:not([type=checkbox]):not([type=file]),textarea,select');
    const paste = (e: ClipboardEvent) => { const t = e.clipboardData?.getData('text'); if (!field(e.target) && t?.trim()) { e.preventDefault(); live.current.load({ text: t }); } };
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || field(e.target)?.id === 'in-text') return;
      const k = e.key.toLowerCase();
      if (k === 'z' || k === 'y') { e.preventDefault(); k === 'y' || e.shiftKey ? live.current.h.redo() : live.current.h.undo(); }
    };
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); document.body.classList.add('filedrop'); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) document.body.classList.remove('filedrop'); };
    const drop = (e: DragEvent) => { document.body.classList.remove('filedrop'); const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); live.current.openFile(f); } };
    window.addEventListener('paste', paste); window.addEventListener('keydown', key);
    window.addEventListener('dragover', over); window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
  }, []);
  useEffect(() => { if (note) { const t = setTimeout(() => setNote(null), 7000); return () => clearTimeout(t); } }, [note]);

  return (
    <div class="app">
      <header class="head">
        <h1>Remapper</h1>
        <span class="version">{__VERSION__}</span>
        <button class="btn sq" aria-label="Undo" title="Undo" disabled={!h.canUndo} onClick={h.undo}><Icon n="undo" /></button>
        <button class="btn sq" aria-label="Redo" title="Redo" disabled={!h.canRedo} onClick={h.redo}><Icon n="redo" /></button>
        <span class="grow" />
        <select id="sample" aria-label="Load an example" value="" onChange={(e) => { const s = SAMPLES[Number(e.currentTarget.value)]; e.currentTarget.value = ''; if (s) openSample(s); }}><option value="">Examples</option>{SAMPLES.map((s, i) => <option value={i}>{s.name}</option>)}</select>
        <label class="btn file">Open mapping<input id="open-mapping" type="file" accept=".json" onChange={async (e) => { const el = e.currentTarget, f = el.files?.[0]; if (f) openMapping(await f.text()); el.value = ''; }} /></label>
        <button class="btn" disabled={!root} onClick={saveMapping}>Save mapping</button>
      </header>
      <main>
        <InputPanel text={text} file={file} format={read.format} forced={forced} parsed={parsed} error={read.error} options={inOpts} used={used} tab={tab} setTab={setTab}
          onText={(t, pasted) => { if (pasted) load({ text: t }); else { setText(t); setBytes(null); setFile(null); setTab('text'); setIsSample(false); } }} onFile={openFile} onPaste={paste} onFormat={setForced} onOptions={setInOpts} onAdd={addField} startDrag={dnd.start} />
        <OutputPanel root={root} parsed={parsed} sel={sel} select={setSel} issues={result.issues} outXml={keepAttr} update={update} useAll={() => { update(E.firstDrop(parsed!.schema, keepAttr)); setSel(null); }} drag={dnd.drag} over={dnd.over} startDrag={dnd.start} />
        <PreviewPanel text={result.text} table={result.table} hasOutput={result.value !== undefined} error={result.error} format={out} options={outOpts} issues={result.issues} busy={false} setFormat={setOut} setOptions={setOutOpts}
          copy={() => say(host.copy(result.text), 'Copied')} download={download} select={setSel} host={host} canReplace={canReplace} />
      </main>
      <div ref={dnd.ghost} class="ghost" hidden={!dnd.drag}>{dnd.drag?.label}{dnd.over?.zone === 'inside' && dnd.over.target !== 'end' && E.find(root, dnd.over.target)?.node.kind === 'value' ? ` + ${E.find(root, dnd.over.target)!.node.key || 'value'}` : ''}</div>
      {note && <div class="note" role="status">{note.text}{note.undo && <button onClick={() => { h.undo(); setNote(null); }}>Undo</button>}</div>}
    </div>
  );
}
