import { useCallback, useRef } from 'react';
import { useApp } from '@/core/store';
import { importFile, SUPPORTED_EXT } from '@/core/import';

export function useImport() {
  const toast = useApp((s) => s.toast);
  const refreshLibrary = useApp((s) => s.refreshLibrary);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      let lastId: string | null = null;
      for (const file of files) {
        try {
          toast(`正在导入《${file.name}》…`);
          const res = await importFile(file);
          if (res.existed) {
            toast(`《${res.book.title}》已在书架中`, 'info');
            lastId = res.book.id;
            continue;
          }
          toast(`已导入《${res.book.title}》`, 'success');
          lastId = res.book.id;
        } catch (e) {
          toast(e instanceof Error ? e.message : `导入失败：${file.name}`, 'error');
        }
      }
      await refreshLibrary();
      return lastId;
    },
    [refreshLibrary, toast],
  );

  const pickAndImport = useCallback(async () => {
    if (window.babel?.openFiles) {
      const picked = await window.babel.openFiles();
      const files = picked.map((p) => new File([p.data], p.name));
      const id = await handleFiles(files);
      return id ?? null;
    }
    return new Promise<string | null>((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = true;
      input.accept = SUPPORTED_EXT.map((e) => `.${e}`).join(',');
      input.onchange = async () => {
        const files = Array.from(input.files ?? []);
        const id = await handleFiles(files);
        resolve(id ?? null);
      };
      input.click();
    });
  }, [handleFiles]);

  return { pickAndImport, handleFiles, inputRef };
}
