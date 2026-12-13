/// <reference lib="webworker" />
import type { WriterIn, WriterOut } from '@/lib/writer-protocol';

// Dedicated worker: appends chunks to a file in the private file system with a sync access handle.
let handle: FileSystemSyncAccessHandle | null = null;
let offset = 0;
let lastFlush = 0;
const FLUSH_EVERY_MS = 3000;

const post = (m: WriterOut) => self.postMessage(m);

// Messages are processed in order; a promise chain keeps async open() ahead of the first chunk.
let queue: Promise<void> = Promise.resolve();

self.onmessage = (e: MessageEvent<WriterIn>) => {
  const msg = e.data;
  queue = queue
    .then(() => handle_(msg))
    .catch((err) => post({ type: 'error', message: String(err) }));
};

async function handle_(msg: WriterIn) {
  if (msg.type === 'open') {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings', { create: true });
    const file = await dir.getFileHandle(msg.name, { create: true });
    handle = await file.createSyncAccessHandle();
    offset = handle.getSize();
    lastFlush = Date.now();
    post({ type: 'opened', bytes: offset });
  } else if (msg.type === 'chunk') {
    if (!handle) throw new Error('writer not open');
    const written = handle.write(new Uint8Array(msg.buf), { at: offset });
    offset += written;
    if (Date.now() - lastFlush >= FLUSH_EVERY_MS) {
      handle.flush();
      lastFlush = Date.now();
    }
    post({ type: 'progress', bytes: offset });
  } else if (msg.type === 'close') {
    if (handle) {
      handle.flush();
      handle.close();
      handle = null;
    }
    post({ type: 'closed', bytes: offset });
  }
}
