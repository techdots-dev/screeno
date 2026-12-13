import { beforeEach, describe, expect, it } from 'vitest';
import {
  addRecording,
  needsAttention,
  removeRecording,
  updateRecording,
  listRecordings,
} from '@/lib/recordings';
import type { RecordingMeta } from '@/lib/types';

const store: Record<string, unknown> = {};
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      get: async (key: string) => ({ [key]: structuredClone(store[key]) }),
      set: async (o: Record<string, unknown>) => Object.assign(store, structuredClone(o)),
    },
  },
};

const meta = (id: string, status: RecordingMeta['status'] = 'recording'): RecordingMeta => ({
  id,
  name: `${id}.mp4`,
  ext: 'mp4',
  mode: 'tab',
  createdAt: 1,
  durationMs: 0,
  bytes: 0,
  status,
});

describe('recordings index', () => {
  beforeEach(() => {
    for (const k of Object.keys(store)) delete store[k];
  });

  it('adds, updates and removes entries', async () => {
    await addRecording(meta('a'));
    await updateRecording('a', { status: 'saving', downloadId: 7 });
    expect((await listRecordings())[0]).toMatchObject({ status: 'saving', downloadId: 7 });
    await removeRecording('a');
    expect(await listRecordings()).toEqual([]);
  });

  it('explicit undefined clears a stale error', async () => {
    await addRecording({ ...meta('a'), error: 'boom' });
    await updateRecording('a', { error: undefined });
    expect((await listRecordings())[0]).not.toHaveProperty('error');
  });

  it('serialises concurrent writes without losing any', async () => {
    await Promise.all(['a', 'b', 'c', 'd'].map((id) => addRecording(meta(id))));
    expect((await listRecordings()).map((r) => r.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('flags only held recordings as needing attention', () => {
    expect(needsAttention(meta('a', 'interrupted'))).toBe(true);
    expect(needsAttention(meta('a', 'failed'))).toBe(true);
    expect(needsAttention(meta('a', 'no-space'))).toBe(true);
    expect(needsAttention(meta('a', 'saving'))).toBe(false);
    expect(needsAttention(meta('a', 'saved'))).toBe(false);
  });
});
