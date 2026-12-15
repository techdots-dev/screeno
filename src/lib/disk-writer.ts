import type { WriterIn, WriterOut } from './writer-protocol';

type Waiter = { resolve: (m: WriterOut) => void; reject: (e: Error) => void };

/** Main-thread handle for the OPFS writer worker. Chunks are transferred, never retained. */
export class DiskWriter {
  private worker = new Worker(new URL('../workers/opfs-writer.ts', import.meta.url), {
    type: 'module',
  });
  private waiters = new Map<WriterOut['type'], Waiter>();
  bytes = 0;
  onProgress?: (bytes: number) => void;
  onError?: (message: string) => void;

  constructor() {
    this.worker.onmessage = (e: MessageEvent<WriterOut>) => {
      const m = e.data;
      if (m.type === 'error') {
        this.onError?.(m.message);
        for (const w of this.waiters.values()) w.reject(new Error(m.message));
        this.waiters.clear();
        return;
      }
      this.bytes = m.bytes;
      if (m.type === 'progress') this.onProgress?.(m.bytes);
      this.waiters.get(m.type)?.resolve(m);
      this.waiters.delete(m.type);
    };
  }

  private send(m: WriterIn, transfer: Transferable[] = []) {
    this.worker.postMessage(m, transfer);
  }

  private wait(type: WriterOut['type']): Promise<WriterOut> {
    return new Promise((resolve, reject) => this.waiters.set(type, { resolve, reject }));
  }

  async open(name: string): Promise<void> {
    const p = this.wait('opened');
    this.send({ type: 'open', name });
    await p;
  }

  async write(blob: Blob): Promise<void> {
    const buf = await blob.arrayBuffer();
    this.send({ type: 'chunk', buf }, [buf]);
  }

  /** Appends raw bytes. The buffer is transferred, so do not reuse it. */
  writeBuffer(buf: ArrayBuffer): void {
    this.send({ type: 'chunk', buf }, [buf]);
  }

  async close(): Promise<number> {
    const p = this.wait('closed');
    this.send({ type: 'close' });
    await p;
    this.worker.terminate();
    return this.bytes;
  }
}
