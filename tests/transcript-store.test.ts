import { beforeEach, describe, expect, it } from 'vitest';
import {
  getTranscript,
  removeTranscript,
  setTranscript,
  updateWhileWorking,
} from '@/lib/transcripts';

const store: Record<string, unknown> = {};
(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: {
    local: {
      get: async (key: string) => ({ [key]: structuredClone(store[key]) }),
      set: async (o: Record<string, unknown>) => Object.assign(store, structuredClone(o)),
    },
  },
};

const seg = (text: string) => [{ start: 0, end: 1, text }];

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe('updateWhileWorking', () => {
  it('records progress while the transcript is being written', async () => {
    await setTranscript('a', { status: 'working' });
    await updateWhileWorking('a', { progress: 0.5, segments: seg('hi') });
    expect(await getTranscript('a')).toMatchObject({ status: 'working', progress: 0.5 });
  });

  it('ignores a late progress message once the transcript is done', async () => {
    await setTranscript('a', { status: 'done', progress: 1, segments: seg('final') });
    await updateWhileWorking('a', { progress: 0.6, segments: seg('stale') });
    expect(await getTranscript('a')).toMatchObject({ status: 'done', progress: 1 });
    expect((await getTranscript('a'))!.segments[0]!.text).toBe('final');
  });

  it('does not bring back a transcript that was deleted', async () => {
    await setTranscript('a', { status: 'working' });
    await removeTranscript('a');
    await updateWhileWorking('a', { progress: 0.3, segments: seg('stale') });
    expect(await getTranscript('a')).toBeUndefined();
  });

  it('does not move a failed or waiting transcript back to working', async () => {
    await setTranscript('a', { status: 'failed' });
    await setTranscript('b', { status: 'waiting' });
    await updateWhileWorking('a', { progress: 0.9 });
    await updateWhileWorking('b', { progress: 0.9 });
    expect((await getTranscript('a'))!.status).toBe('failed');
    expect((await getTranscript('b'))!.status).toBe('waiting');
  });
});
