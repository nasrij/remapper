import { _electron, chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => execFileSync('import', ['-window', 'root', `${process.env.OUT}/${n}.png`]);
const until = async (what, fn, seconds = 40) => { let last = ''; for (let i = 0; i < seconds * 2; i++) { try { const v = await fn(); if (v) return v; } catch (e) { last = e.message; } await sleep(500); } throw new Error(`Waited too long for: ${what}. ${last}`); };
const { WORK, VSCODE } = process.env;
const args = ['--no-sandbox', '--disable-gpu', '--user-data-dir', `${WORK}/user`, '--extensions-dir', `${WORK}/ext`, '--skip-welcome', '--skip-release-notes', '--disable-workspace-trust', '/tmp/demo-code'];
let p;
if (VSCODE.startsWith('1.85')) {
  // Its browser is too old to connect to from outside, so the tool starts it.
  p = await (await _electron.launch({ executablePath: `${WORK}/app/code`, args })).firstWindow();
} else {
  spawn(`${WORK}/app/code`, ['--remote-debugging-port=9333', ...args], { stdio: 'ignore', detached: true }).unref();
  const b = await until('VS Code', () => chromium.connectOverCDP('http://127.0.0.1:9333'), 60);
  p = await until('its window', () => b.contexts()[0].pages().find((p) => p.url().includes('workbench')));
}
await p.waitForSelector('.monaco-workbench'); await sleep(5000);
execFileSync('xdotool', ['search', '--onlyvisible', '--class', 'code', 'windowsize', '%@', '1440', '912', 'windowmove', '%@', '0', '0']); await sleep(1500);

const pick = async (keys, text) => { await p.keyboard.press(keys); await p.waitForSelector('.quick-input-widget input'); await sleep(400); await p.keyboard.type(text, { delay: 25 }); await sleep(1500); await p.keyboard.press('Enter'); await sleep(1500); };
const open = (file) => pick('Control+p', file);
/** The screen of the extension: a frame in a frame. */
const app = () => until('the Remapper screen', async () => { for (const f of p.frames()) if (await f.locator('.app').count().catch(() => 0)) return f; });
const remap = async (file) => { await open(file); await pick('F1', 'Remapper: Open in Remapper'); await sleep(1500); return app(); };
let f;
const field = (n) => f.locator('.field', { has: f.locator(`.name:text-is("${n}")`) }).first();
const node = (n) => f.locator('.node', { has: f.locator(`.name:text-is("${n}")`) }).first();
const button = (n) => f.getByRole('button', { name: n, exact: true });
const drag = async (from, to, picture) => {
  const a = await from.boundingBox(), z = await to.boundingBox();
  await p.mouse.move(a.x + 60, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(z.x + 130, z.y + z.height / 2, { steps: 12 });
  await sleep(200); if (picture) shot(picture); await p.mouse.up(); await sleep(250);
};
const result = async () => { await sleep(250); return JSON.parse(await f.locator('#result').innerText()); };
const ok = (t) => console.log('ok  ', t);

try {
  f = await remap('addresses.json');
  await drag(field('name'), f.locator('.dropzone'));
  await button('Object').click(); await f.locator('#p-name').fill('address'); await f.locator('.inspector .icon').first().click();
  for (const n of ['street', 'houseNumber', 'zip']) await drag(field(n), node('address'));
  await p.keyboard.press('Control+b'); await sleep(800); // more room for the picture
  await drag(field('city'), node('address'), '1-drag-fields');
  assert.deepEqual((await result())[0], { name: 'Anna de Vries', address: { street: 'Damrak', houseNumber: 12, zip: '1012 LG', city: 'Amsterdam' } });
  ok('real drags');

  await button('Copy').click(); await sleep(500);
  assert.match(execFileSync('xclip', ['-selection', 'clipboard', '-o'], { encoding: 'utf8' }), /"address": \{/); ok('copy');

  await button('Replace original').click(); await sleep(1500); await p.keyboard.press('Control+s'); await sleep(1500);
  assert.deepEqual(JSON.parse(readFileSync('/tmp/demo-code/addresses.json', 'utf8'))[3].address, { street: 'Rokin', houseNumber: 3, zip: '1012 KT', city: 'Amsterdam' }); ok('replace original');
  await pick('F1', 'View: Close All Editors'); await sleep(1000);

  f = await remap('people.csv'); await button('Use all fields').click(); await sleep(500);
  await node('Output').click(); await f.locator('#p-group').selectOption({ label: 'city' }); await f.locator('#out-format').selectOption('yaml'); await sleep(7500);
  await f.locator('#p-limit').scrollIntoViewIfNeeded(); await p.mouse.move(700, 5); await sleep(300); shot('2-group');
  assert.match(await f.locator('#result').innerText(), /^- city: Amsterdam\n  items:/); ok('grouped CSV to YAML');

  await button('Open in new tab').click(); await sleep(2000); shot('new-tab');
  assert.ok(await p.locator('.tab', { hasText: 'Untitled' }).count()); ok('open in new tab');
  await pick('F1', 'View: Revert and Close Editor');

  f = await remap('shop.yml');
  execFileSync('sh', ['-c', "printf '<a><b>1</b><b>2</b></a>' | xclip -selection clipboard > /dev/null 2>&1"]);
  await button('Paste').click(); await sleep(1500); shot('paste');
  assert.match(await f.locator('.input .bar').innerText(), /XML[\s\S]*clipboard/); assert.equal(await button('Replace original').count(), 0); ok('paste button');
  console.log('done'); process.exit(0);
} catch (e) { shot('failed'); console.log('Error:', e.message); process.exit(1); }
