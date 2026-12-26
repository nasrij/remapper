import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const x = (...a) => execFileSync('xdotool', a.map(String), { encoding: 'utf8' }).trim();
const shot = (n) => execFileSync('import', ['-window', 'root', `${process.env.OUT}/${n}.png`]);
const until = async (what, fn, seconds = 60) => {
  for (let i = 0; i < seconds * 2; i++) { try { const v = await fn(); if (v) return v; } catch { /* not yet */ } await sleep(500); }
  shot('timeout'); throw new Error(`Waited too long for: ${what}`);
};
const type = (t) => x('type', '--delay', 40, t);
const key = (...k) => x('key', '--delay', 60, ...k);

// ---- the screen inside IntelliJ, only used to find where things are and to read the result
let ws, seq = 0; const waiting = new Map();
const connect = async () => {
  const pages = await (await fetch('http://127.0.0.1:9222/json')).json();
  for (const p of pages.filter((p) => p.type === 'page')) {
    const s = new WebSocket(p.webSocketDebuggerUrl);
    await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; });
    s.onmessage = (e) => { const m = JSON.parse(e.data); waiting.get(m.id)?.(m); waiting.delete(m.id); };
    ws = s;
    if (await page(() => !!document.querySelector('.app'))) return true;
  }
  return false;
};
async function page(fn, ...args) {
  const id = ++seq;
  const m = await new Promise((r) => { waiting.set(id, r); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true } })); });
  if (m.result?.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description ?? 'page error');
  return m.result?.result?.value;
}
let off = { x: 0, y: 0 };
/** Works out where the page is on the screen from a real mouse move. */
async function calibrate() {
  await page(() => { window.__m = null; window.addEventListener('mousemove', (e) => { window.__m = [e.clientX, e.clientY]; }); });
  off = await until('mouse input to reach the page', async () => {
    x('mousemove', 800, 420); await sleep(150); x('mousemove', 806, 426); await sleep(250);
    const m = await page(() => window.__m); return m && { x: 806 - m[0], y: 426 - m[1] };
  }, 20);
  console.log('page starts at', off, 'size', await page(() => [innerWidth, innerHeight]));
}
const box = (sel, text) => until(`${sel} ${text ?? ''}`, () => page((sel, text) => {
  const e = [...document.querySelectorAll(sel)].find((e) => text === null || (e.querySelector('.name') ?? e).textContent.trim() === text);
  if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height };
}, sel, text ?? null), 10);
const go = (b, fx = 0.5, fy = 0.5, dx = 0) => x('mousemove', Math.round(off.x + b.x + b.w * fx + dx), Math.round(off.y + b.y + b.h * fy));
const click = async (sel, text) => { go(await box(sel, text)); await sleep(80); x('click', 1); await sleep(250); };
const drag = async (from, to, fy = 0.5, middle) => {
  const a = await box(...from), z = await box(...to);
  go(a, 0, 0.5, 60); x('mousedown', 1); await sleep(80);
  const n = 12; for (let i = 1; i <= n; i++) { x('mousemove', Math.round(off.x + a.x + 60 + (z.x + 130 - a.x - 60) * i / n), Math.round(off.y + a.y + a.h / 2 + (z.y + z.h * fy - a.y - a.h / 2) * i / n)); await sleep(25); }
  await sleep(200); if (middle) shot(middle); x('mouseup', 1); await sleep(300);
};
const result = async () => { await sleep(200); return JSON.parse(await page(() => document.querySelector('#result').innerText)); };
const field = (n) => ['.field', n], node = (n) => ['.node', n];
const open = async (file) => { key('ctrl+shift+n'); await sleep(1200); type(file); await sleep(1800); key('Return'); await sleep(2500); };
const action = async (name) => { key('ctrl+shift+a'); await sleep(1200); type(name); await sleep(2200); };

// ---- start
await until('IntelliJ to open the project', () => x('search', '--onlyvisible', '--name', 'demo-shop'), 420);
await sleep(25000); shot('00-started');
key('Escape'); await sleep(500);
await open('addresses.json'); shot('01-file');
key('shift+F10'); await sleep(1500); shot('02-context-menu'); key('Escape'); await sleep(500);
await action('Open in Remapper'); shot('03-find-action'); key('Return'); await sleep(4000); shot('04-opened');
await until('the Remapper screen', connect, 30);
await calibrate();

// ---- build the address example with real drags
await drag(field('name'), ['.dropzone']); 
assert.deepEqual((await result())[1], { name: 'Ben Smit' });
await click('.output .bar button', 'Object'); key('ctrl+a'); // the new object is selected; rename it
await click('#p-name'); key('ctrl+a'); type('address'); await sleep(300); await click('.inspector .icon');
for (const f of ['street', 'houseNumber', 'zip']) await drag(field(f), node('address'));
await drag(field('city'), node('address'), 0.5, '05-dragging');
assert.deepEqual((await result())[0], { name: 'Anna de Vries', address: { street: 'Damrak', houseNumber: 12, zip: '1012 LG', city: 'Amsterdam' } });
shot('06-nested'); console.log('ok   real drags inside IntelliJ');
await click('.node', 'Output'); await sleep(300); shot('07-settings');
console.log('done');
process.exit(0);
