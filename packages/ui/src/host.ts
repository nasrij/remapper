/** Where the screen is running. The three wrappers only differ here. */
export type FromHost =
  | { type: 'load'; name: string; text?: string; base64?: string; canReplace?: boolean }
  | { type: 'mapping'; text: string }
  /** The answer to 'paste'. */
  | { type: 'clipboard'; text: string }
  | { type: 'theme'; vars: Record<string, string>; dark: boolean }
  | { type: 'notice'; text: string };
export type ToHost =
  | { type: 'ready' }
  | { type: 'copy'; text: string }
  | { type: 'paste' }
  | { type: 'save'; name: string; text?: string; base64?: string }
  | { type: 'open'; text: string; format: string }
  | { type: 'replace'; text: string };

export interface Host {
  kind: 'web' | 'editor';
  copy(text: string): Promise<void>;
  /** Reads the clipboard. In an editor this gives nothing, and the text arrives as a 'clipboard' message. */
  paste(): Promise<string | void>;
  /** Resolves to a message for the user, or nothing. */
  save(name: string, data: string | Uint8Array): Promise<string | void>;
  open?(text: string, format: string): void;
  replace?(text: string): void;
  onMessage(fn: (m: FromHost) => void): void;
  remember(text: string): void;
  recall(): string | null;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => { postMessage(m: unknown): void; setState(s: unknown): void; getState(): any };
    remapperPost?: (json: string) => void;
    remapperReceive?: (m: FromHost) => void;
    claude?: any;
  }
}

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const KEY = 'remapper-mapping';
const store = {
  remember(text: string) { try { localStorage.setItem(KEY, text); } catch { /* storage is optional */ } },
  recall() { try { return localStorage.getItem(KEY) ?? localStorage.getItem('data-mapper-mapping'); } catch { return null; } },
};

function editorHost(post: (m: ToHost) => void, listen: (fn: (m: FromHost) => void) => void, memory: Pick<Host, 'remember' | 'recall'>): Host {
  return {
    kind: 'editor',
    copy: async (text) => post({ type: 'copy', text }),
    paste: async () => post({ type: 'paste' }),
    save: async (name, data) => post(typeof data === 'string' ? { type: 'save', name, text: data } : { type: 'save', name, base64: toBase64(data) }),
    open: (text, format) => post({ type: 'open', text, format }),
    replace: (text) => post({ type: 'replace', text }),
    onMessage(fn) { listen(fn); post({ type: 'ready' }); },
    ...memory,
  };
}

function webHost(): Host {
  let downloads: any = null;
  const inClaude = typeof window.claude?.use === 'function';
  if (inClaude) window.claude.use('downloads').then((d: any) => { downloads = d; }, () => {});
  return {
    kind: 'web',
    paste: async () => navigator.clipboard.readText(),
    async copy(text) {
      try { await navigator.clipboard.writeText(text); } catch {
        const t = document.createElement('textarea');
        t.value = text; t.style.position = 'fixed'; t.style.opacity = '0';
        document.body.append(t); t.select();
        const ok = document.execCommand('copy');
        t.remove();
        if (!ok) throw new Error('Copying was blocked. Select the text and copy it yourself.');
      }
    },
    async save(name, data) {
      if (inClaude) {
        if (!downloads) throw new Error('Downloads are not available here. Use Copy instead.');
        // This viewer refuses .xml and .yaml files.
        const renamed = /\.(xml|yaml)$/.test(name);
        try { await downloads.save({ filename: renamed ? `${name}.txt` : name, data }); } catch (e: any) {
          if (e?.code === 'declined') return;
          throw new Error(e?.message || 'The file could not be saved');
        }
        return renamed ? `Saved as ${name}.txt. Remove .txt from the name to use it.` : undefined;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data as BlobPart]));
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    },
    onMessage() {},
    ...store,
  };
}

export function getHost(): Host {
  if (window.acquireVsCodeApi) {
    const api = window.acquireVsCodeApi();
    return editorHost((m) => api.postMessage(m), (fn) => window.addEventListener('message', (e) => fn(e.data)), {
      remember: (mapping) => api.setState({ mapping }), recall: () => api.getState()?.mapping ?? null,
    });
  }
  if (window.remapperPost) {
    const post = window.remapperPost;
    return editorHost((m) => post(JSON.stringify(m)), (fn) => { window.remapperReceive = fn; }, store);
  }
  return webHost();
}
