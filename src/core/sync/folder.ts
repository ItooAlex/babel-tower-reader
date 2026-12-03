export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
}

export async function writeFileBridge(path: string, data: string | ArrayBuffer): Promise<boolean> {
  if (!window.babel?.writeFileTo) return false;
  return window.babel.writeFileTo(path, data);
}

export async function readFileBridge(path: string): Promise<ArrayBuffer | null> {
  if (!window.babel?.readFileFrom) return null;
  return window.babel.readFileFrom(path);
}

export async function listDirBridge(path: string): Promise<DirEntry[]> {
  if (!window.babel?.listDir) return [];
  return window.babel.listDir(path);
}
