/** Helpers for the extension's private file system (OPFS). Works in pages and the service worker. */
const DIR = 'recordings';

export async function recordingsDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(DIR, { create: true });
}

export const partName = (id: string, ext: string) => `${id}.${ext}`;

export async function getRecordingFile(id: string, ext: string): Promise<File | null> {
  try {
    const dir = await recordingsDir();
    return await (await dir.getFileHandle(partName(id, ext))).getFile();
  } catch {
    return null;
  }
}

export async function deleteRecordingFile(id: string, ext: string): Promise<void> {
  try {
    const dir = await recordingsDir();
    await dir.removeEntry(partName(id, ext));
  } catch {
    /* already gone */
  }
}

/** Free space as the browser reports it. With unlimitedStorage, quota is usage plus free disk. */
export async function freeSpaceBytes(): Promise<number> {
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  return Math.max(0, quota - usage);
}
