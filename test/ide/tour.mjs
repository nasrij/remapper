import { execFileSync, spawn } from 'node:child_process';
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
/** Chooses an option in a drop-down list the way a person does. */
const choose = async (sel, option) => { await click(sel); await sleep(500); type(option); await sleep(300); key('Return'); await sleep(500); };
const away = async () => { x('mousemove', 1000, 4); await sleep(350); };
const remap = async (file) => { await open(file); await action('Open in Remapper'); key('Return'); await sleep(3500); };

await until('IntelliJ to open the project', () => x('search', '--onlyvisible', '--name', 'demo-shop'), 420);
await sleep(75000); shot('a-started');
key('Escape'); await sleep(500);
await open('addresses.json'); await sleep(2000);
await action('Close All Notifications'); shot('e-close-messages'); key('Return'); await sleep(1500); key('Escape'); await sleep(500);
x('mousemove', 760, 330); x('click', 3); await sleep(2000); shot('2-right-click'); key('Escape'); await sleep(500);
await action('Open in Remapper'); shot('b-find-action'); key('Return'); await sleep(4000);
await until('the Remapper screen', connect, 40);
await page(() => { const s = document.createElement('style'); s.textContent = '*{caret-color:transparent!important}'; document.head.append(s); });
key('alt+1'); await sleep(400); key('alt+1'); await sleep(400); key('shift+Escape'); await sleep(1500); shot('c-opened');
await calibrate();

// ---- 1: build the address example with real drags, and film it
const film = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '1', '-framerate', '15', '-video_size', '1440x912', '-i', ':99', '-c:v', 'libx264', '-qp', '0', '-preset', 'ultrafast', `${process.env.OUT}/drag.mkv`], { stdio: ['pipe', 'inherit', 'inherit'] });
await sleep(900);
await drag(field('name'), ['.dropzone']);
assert.deepEqual((await result())[1], { name: 'Ben Smit' });
await click('.output .bar button', 'Object');
await click('#p-name'); key('ctrl+a'); type('address'); await sleep(300); await click('.inspector .icon');
for (const f of ['street', 'houseNumber', 'zip']) await drag(field(f), node('address'));
await drag(field('city'), node('address'), 0.5, '1-drag-fields');
await sleep(1500);
film.stdin.write('q'); await new Promise((r) => film.on('close', r));
assert.deepEqual((await result())[0], { name: 'Anna de Vries', address: { street: 'Damrak', houseNumber: 12, zip: '1012 LG', city: 'Amsterdam' } });
console.log('ok   real drags');

// ---- put the result back
await click('.preview .bar button', 'Open in new tab'); await sleep(2500); shot('d-new-tab'); console.log('ok   new tab opened, see picture d');
x('mousemove', 262, 69); x('click', 1); await sleep(1200); // the Remapper tab
await until('Remapper again', () => page(() => document.visibilityState === 'visible'), 10);
await click('.preview .bar button', 'Replace original'); await sleep(2000); key('ctrl+s'); await sleep(1500); shot('5-replaced');
assert.deepEqual(JSON.parse(readFileSync('/tmp/demo-shop/addresses.json', 'utf8'))[3], { name: 'Dirk Bakker', address: { street: 'Rokin', houseNumber: 3, zip: '1012 KT', city: 'Amsterdam' } });
console.log('ok   original replaced');

// ---- 3: group a CSV by city, as YAML
await remap('people.csv'); await click('.output header button', 'Use all fields'); await sleep(7500);
await click('.node', 'Output'); await choose('#p-group', 'city'); await choose('#out-format', 'YAML');
await box('#p-limit'); await away(); shot('3-group');
assert.match(await page(() => document.querySelector('#result').innerText), /^- city: Amsterdam\n  items:/);
console.log('ok   grouped CSV to YAML');

// ---- 4: a formula on XML order lines
await remap('orders.xml'); await sleep(7500); await choose('#out-format', 'JSON');
await drag(field('customer'), ['.dropzone']); await drag(field('line'), node('Output'));
await click('.node', 'line'); await click('.output .bar button', 'Formula');
await click('#p-name'); key('ctrl+a'); type('total'); await click('#p-expr'); type('ROUND(qty * price, 2)'); await sleep(500);
await away(); shot('4-formula');
assert.equal((await result())[0].line[0].total, 19.9);
console.log('ok   formula on XML');

// ---- YAML with several lists
await remap('shop.yml'); await sleep(7500);
await drag(field('name'), ['.dropzone']); await drag(field('city'), node('Output')); shot('f-yaml');
assert.deepEqual(await result(), [{ name: 'Alice Example', city: 'Berlin' }, { name: 'Karim Example', city: 'Paris' }]);
console.log('ok   YAML');

// ---- the clipboard: copy a CSV in the editor, then paste it over the open YAML with the button and with the keyboard
await open('people.csv'); key('ctrl+a'); key('ctrl+c'); await sleep(500);
const about = () => page(() => document.querySelector('.input .bar').innerText);
for (const how of ['button', 'keyboard']) {
  await remap('shop.yml'); assert.match(await about(), /shop\.yml/);
  assert.equal(await page(() => document.querySelector('.preview').innerText.includes('Replace original') || !document.querySelector('.node')), true);
  if (how === 'button') await click('.input header button', 'Paste'); else { await click('h1'); key('ctrl+v'); }
  await sleep(1500); if (how === 'button') { await away(); shot('g-paste'); }
  assert.match(await about(), /4 rows/);
  assert.equal(await page(() => document.querySelector('.preview').innerText.includes('Replace original')), false);
  console.log(`ok   paste with the ${how}`);
}
console.log('done');
process.exit(0);
