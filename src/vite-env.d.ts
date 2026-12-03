/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface BabelBridge {
  isElectron: boolean;
  platform: string;
  version: string;
  aiRequest(req: {
    provider: string;
    baseUrl: string;
    model: string;
    body: string;
    timeoutMs?: number;
  }): Promise<{ status: number; text: string }>;
  aiStreamStart(req: {
    id: string;
    provider: string;
    baseUrl: string;
    model: string;
    body: string;
    timeoutMs?: number;
  }): Promise<void>;
  aiAbort(id: string): void;
  syncConfigure(cfg: { baseUrl: string; username: string; remoteDir: string }): Promise<boolean>;
  syncRequest(req: {
    path: string;
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    bodyBase64?: string;
    responseType?: 'text' | 'base64';
    timeoutMs?: number;
  }): Promise<{ status: number; text: string; headers?: Record<string, string>; error?: string }>;
  onAiEvent(cb: (e: { id: string; type: 'chunk' | 'done' | 'error'; text?: string; status?: number; message?: string }) => void): () => void;
  openFiles(): Promise<{ name: string; data: ArrayBuffer }[]>;
  saveFile(opts: { defaultName: string; filters?: { name: string; extensions: string[] }[]; data: ArrayBuffer | string; encoding?: 'utf8' | 'base64' }): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  writeFileTo(path: string, data: ArrayBuffer | string, encoding?: 'utf8' | 'base64'): Promise<boolean>;
  readFileFrom(path: string): Promise<ArrayBuffer | null>;
  listDir(path: string): Promise<{ name: string; path: string; isDir: boolean; size: number }[]>;
  secretSet(key: string, value: string): Promise<boolean>;
  secretHas(key: string): Promise<boolean>;
  openExternal(url: string): Promise<void>;
  setTheme(dark: boolean): Promise<void>;
  toggleFullscreen(): Promise<void>;
}

interface Window {
  babel?: BabelBridge;
}
