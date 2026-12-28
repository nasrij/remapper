import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import type { FromHost, ToHost } from '../../../packages/ui/src/host.ts';

/** Where the data came from, so the result can be put back. */
interface Origin { uri: vscode.Uri; range?: vscode.Range; version: number }

let panel: vscode.WebviewPanel | undefined;
let ready = false;
let waiting: FromHost | undefined;
let origin: Origin | undefined;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('remapper.open', () => show(context)),
    vscode.commands.registerCommand('remapper.openWith', async (uri?: vscode.Uri) => {
      try { show(context, await readSource(uri)); } catch (e) { vscode.window.showErrorMessage(`Remapper: ${(e as Error).message}`); }
    }),
  );
}
export function deactivate() {}

async function readSource(uri?: vscode.Uri): Promise<FromHost | undefined> {
  const editor = vscode.window.activeTextEditor;
  const fromEditor = editor && (!uri || editor.document.uri.toString() === uri.toString());
  if (fromEditor) {
    const doc = editor.document;
    const range = editor.selection.isEmpty ? undefined : new vscode.Range(editor.selection.start, editor.selection.end);
    return textMessage(doc, range);
  }
  uri ??= (vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined)?.uri;
  if (!uri) return undefined;
  const name = uri.path.split('/').pop() ?? 'data';
  if (/\.xls[xm]$/i.test(name)) {
    origin = undefined;
    return { type: 'load', name, base64: Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('base64') };
  }
  return textMessage(await vscode.workspace.openTextDocument(uri));
}

function textMessage(doc: vscode.TextDocument, range?: vscode.Range): FromHost {
  const text = doc.getText(range);
  const name = doc.uri.path.split('/').pop() ?? 'data';
  if (!range && /\.(remap|datamap)\.json$/.test(name)) return { type: 'mapping', text };
  origin = { uri: doc.uri, range, version: doc.version };
  // A selection may be in another format than its file, so its name is left out of the detection.
  return { type: 'load', name: range ? `${name.replace(/\.[^.]+$/, '')} selection` : name, text, canReplace: true };
}

function show(context: vscode.ExtensionContext, message?: FromHost) {
  if (panel) {
    panel.reveal();
    if (message) ready ? panel.webview.postMessage(message) : (waiting = message);
    return;
  }
  waiting = message;
  ready = false;
  const dist = vscode.Uri.joinPath(context.extensionUri, 'dist');
  panel = vscode.window.createWebviewPanel('remapper', 'Remapper', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [dist] });
  const web = panel.webview;
  web.onDidReceiveMessage((m: ToHost) => handle(m).catch((e) => vscode.window.showErrorMessage(`Remapper: ${e.message}`)), undefined, context.subscriptions);
  panel.onDidDispose(() => { panel = undefined; ready = false; });
  const nonce = randomBytes(16).toString('hex');
  const file = (n: string) => web.asWebviewUri(vscode.Uri.joinPath(dist, n));
  web.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${web.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}'">
<link rel="stylesheet" href="${file('ui.css')}"><title>Remapper</title></head><body><div id="app"></div><script nonce="${nonce}" src="${file('ui.js')}"></script></body></html>`;
}

async function handle(m: ToHost) {
  switch (m.type) {
    case 'ready':
      ready = true;
      if (waiting) panel?.webview.postMessage(waiting);
      waiting = undefined;
      return;
    case 'copy':
      return vscode.env.clipboard.writeText(m.text);
    case 'paste':
      panel?.webview.postMessage({ type: 'clipboard', text: await vscode.env.clipboard.readText() } satisfies FromHost);
      return;
    case 'open': {
      const doc = await vscode.workspace.openTextDocument({ content: m.text, language: m.format === 'csv' ? 'plaintext' : m.format });
      await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
      return;
    }
    case 'save': {
      const folder = origin && origin.uri.scheme === 'file' ? vscode.Uri.joinPath(origin.uri, '..') : vscode.workspace.workspaceFolders?.[0]?.uri;
      const uri = await vscode.window.showSaveDialog({ defaultUri: folder && vscode.Uri.joinPath(folder, m.name) });
      if (uri) await vscode.workspace.fs.writeFile(uri, m.base64 !== undefined ? Buffer.from(m.base64, 'base64') : Buffer.from(m.text ?? '', 'utf8'));
      return;
    }
    case 'replace': {
      if (!origin) throw new Error('there is no original text to replace');
      const doc = await vscode.workspace.openTextDocument(origin.uri);
      if (doc.version !== origin.version) throw new Error('the original changed after you opened it here. Open it in Remapper again first.');
      const range = origin.range ?? new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length));
      const text = origin.range ? m.text.trimEnd() : m.text;
      const edit = new vscode.WorkspaceEdit();
      edit.replace(origin.uri, range, text);
      if (!(await vscode.workspace.applyEdit(edit))) throw new Error('the original could not be changed');
      const start = doc.offsetAt(range.start);
      const end = doc.positionAt(start + (doc.eol === vscode.EndOfLine.CRLF ? text.replace(/\r?\n/g, '\r\n') : text.replace(/\r\n/g, '\n')).length);
      origin = { uri: origin.uri, range: origin.range && new vscode.Range(range.start, end), version: doc.version };
      await vscode.window.showTextDocument(doc, { preserveFocus: false, viewColumn: vscode.ViewColumn.Beside });
      return;
    }
  }
}
