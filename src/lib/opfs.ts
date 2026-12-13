/** Helpers for the extension's private file system (OPFS). Works in pages and the service worker. */
export async function recordingsDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('recordings', { create: true });
}

export async function getFileByName(name: string): Promise<File | null> {
  try {
    return await (await (await recordingsDir()).getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

export async function deleteFileByName(name: string): Promise<void> {
  try {
    await (await recordingsDir()).removeEntry(name);
  } catch {
    /* already gone */
  }
}

export async function listFileNames(): Promise<string[]> {
  const names: string[] = [];
  const dir = (await recordingsDir()) as FileSystemDirectoryHandle & {
    keys(): AsyncIterable<string>;
  };
  for await (const name of dir.keys()) names.push(name);
  return names;
}

/** Free space as the browser reports it. With unlimitedStorage, quota is usage plus free disk. */
export async function freeSpaceBytes(): Promise<number> {
  const { quota = 0, usage = 0 } = await navigator.storage.estimate();
  return Math.max(0, quota - usage);
}
