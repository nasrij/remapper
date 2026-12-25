// The version in the root package.json is the only one to change. This copies it to the VS Code extension.
// The IntelliJ build and the screen read it themselves. With --check it only compares.
import { readFileSync, writeFileSync } from 'node:fs';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const file = 'apps/vscode/package.json';
const text = readFileSync(file, 'utf8');
const next = text.replace(/("version": ")[^"]+/, `$1${version}`);
if (process.argv.includes('--check')) {
  if (next !== text) { console.error(`${file} does not have version ${version}. Run: node scripts/version.mjs`); process.exit(1); }
} else writeFileSync(file, next);
console.log(`Version ${version}`);
