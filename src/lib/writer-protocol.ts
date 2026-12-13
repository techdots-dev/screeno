export type WriterIn =
  { type: 'open'; name: string } | { type: 'chunk'; buf: ArrayBuffer } | { type: 'close' };

export type WriterOut =
  | { type: 'opened'; bytes: number }
  | { type: 'progress'; bytes: number }
  | { type: 'closed'; bytes: number }
  | { type: 'error'; message: string };
