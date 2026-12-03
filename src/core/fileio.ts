import { platform } from '@/core/util';

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export interface SaveOptions {
  filename: string;
  mime?: string;
  filters?: { name: string; extensions: string[] }[];
}

/** 跨平台保存文件：桌面走原生对话框，安卓写入文档目录并弹出分享，网页走下载 */
export async function saveBlob(blob: Blob, opts: SaveOptions): Promise<string | null> {
  if (window.babel?.saveFile) {
    const buffer = await blob.arrayBuffer();
    return window.babel.saveFile({ defaultName: opts.filename, filters: opts.filters, data: buffer });
  }

  if (platform.isAndroid) {
    try {
      const { Filesystem, Directory } = await import('@capacitor/filesystem');
      const base64 = await blobToBase64(blob);
      // 写应用缓存目录（无需存储权限），再交给系统分享面板「保存到文件」
      const res = await Filesystem.writeFile({
        path: opts.filename,
        data: base64,
        directory: Directory.Cache,
        recursive: true,
      });
      try {
        const { Share } = await import('@capacitor/share');
        await Share.share({ title: opts.filename, url: res.uri });
      } catch {
        /* 分享失败不影响文件已保存 */
      }
      return res.uri;
    } catch (e) {
      downloadBlob(blob, opts.filename);
      throw e;
    }
  }

  downloadBlob(blob, opts.filename);
  return opts.filename;
}

export async function saveText(text: string, opts: SaveOptions): Promise<string | null> {
  if (window.babel?.saveFile) {
    return window.babel.saveFile({ defaultName: opts.filename, filters: opts.filters, data: text, encoding: 'utf8' });
  }
  return saveBlob(new Blob([text], { type: opts.mime ?? 'text/plain;charset=utf-8' }), opts);
}

export async function pickFolder(): Promise<string | null> {
  if (window.babel?.pickFolder) return window.babel.pickFolder();
  return null;
}
