import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const ui = await build({
  define: { __VERSION__: JSON.stringify(version) },
  entryPoints: ['packages/ui/src/main.tsx'], bundle: true, write: false, outdir: 'out', format: 'iife', target: 'es2022',
  jsx: 'automatic', jsxImportSource: 'preact', minify: true, legalComments: 'none', charset: 'ascii',
});
const js = ui.outputFiles.find((f) => f.path.endsWith('.js')).text;
const css = ui.outputFiles.find((f) => f.path.endsWith('.css')).text;
const fill = (t, v) => Object.entries(v).reduce((s, [k, x]) => s.replace(`<!--${k}-->`, () => x), t);
const put = (p, t) => { mkdirSync(p.replace(/\/[^/]+$/, ''), { recursive: true }); writeFileSync(p, t); };

// Web page: one file. Editors: the same file without web fonts, or separate files for VS Code.
const page = readFileSync('apps/web/index.html', 'utf8');
const fonts = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@700&display=swap">';
put('dist/web/index.html', fill(page, { fonts, css: `<style>${css}</style>`, js: `<script>${js}</script>` }));
put('dist/standalone/remapper.html', fill(page, { fonts: '', css: `<style>${css}</style>`, js: `<script>${js}</script>` }));
put('apps/intellij/src/main/resources/web/index.html', fill(page, { fonts: '', css: `<style>${css}</style>`, js: `<!--bridge--><script>${js}</script>` }));
put('apps/vscode/dist/ui.js', js);
put('apps/vscode/dist/ui.css', css);
await build({ entryPoints: ['apps/vscode/src/extension.ts'], bundle: true, outfile: 'apps/vscode/dist/extension.cjs', platform: 'node', target: 'node18', format: 'cjs', external: ['vscode'], minify: true });
put('dist/site/index.html', readFileSync('dist/standalone/remapper.html', 'utf8'));
console.log(`Built ${version}. Screen: ${Math.round(js.length / 1024)} KB`);
