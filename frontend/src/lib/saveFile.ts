interface SaveFilePickerOptions {
  suggestedName?: string;
  types?: Array<{
    description?: string;
    accept: Record<string, string[]>;
  }>;
}

interface WritableStreamLike {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
}

interface FileHandleLike {
  createWritable: () => Promise<WritableStreamLike>;
}

type WindowWithSavePicker = Window & {
  showSaveFilePicker?: (opts?: SaveFilePickerOptions) => Promise<FileHandleLike>;
};

/**
 * Opens a native OS "Save As" dialog (lets the user pick the exact folder & filename)
 * on browsers supporting the File System Access API (Chrome / Edge).
 * Falls back cleanly to a standard browser download on Firefox / Safari.
 */
export async function saveBlobWithPicker(
  blob: Blob,
  suggestedName: string,
  mimeType: string,
  extension: string,
  description: string,
): Promise<{ saved: boolean; method: 'picker' | 'download' | 'cancelled' }> {
  const win = window as WindowWithSavePicker;
  if (typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description,
            accept: { [mimeType]: [extension] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { saved: true, method: 'picker' };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return { saved: false, method: 'cancelled' };
      }
      // Fall through to standard download if picker fails unexpectedly
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(url);
  return { saved: true, method: 'download' };
}
