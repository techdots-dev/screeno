import { test, expect } from './fixtures';
import ts from 'typescript';
import fs from 'node:fs';

/** The voice must survive a microphone that goes away and an audio engine that is suspended. */
test('the voice comes back after the microphone or the audio engine stops', async ({ context }) => {
  const page = await context.newPage();
  // The recorder runs as it is. Only the disk and the error log are replaced.
  const stubs: Record<string, string> = {
    'disk-writer': `export class DiskWriter {
      bytes = 0; async open() {} async write(b) { this.bytes += b.size; }
      writeBuffer() {} async close() { return this.bytes; } }`,
    diagnostics: 'export const logError = async () => {};',
  };
  await page.route('https://example.com/lib/*.js', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/lib/', '').replace('.js', '');
    const body =
      stubs[name] ??
      ts
        .transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), {
          compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        })
        .outputText.replace(/from '(\.\/[\w-]+)'/g, "from '$1.js'");
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto('https://example.com/');
  await page.mouse.click(5, 5); // audio may only start after a click on a normal page

  const r = await page.evaluate(async () => {
    const { RecorderCore } = (await import(
      '/lib/recorder-core.js' as string
    )) as typeof import('../../src/lib/recorder-core');
    const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const tones = new AudioContext();
    await tones.resume();
    const makeMic = () => {
      const osc = tones.createOscillator();
      const out = tones.createMediaStreamDestination();
      osc.connect(out);
      osc.start();
      return out.stream;
    };
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const g = canvas.getContext('2d')!;
    const paint = setInterval(() => g.fillRect(Math.random() * 600, 0, 8, 8), 30);

    const first = makeMic();
    let current = first;
    let attempts = 0;
    const changes: boolean[] = [];
    const core = new RecorderCore({
      fileName: 'x.webm',
      mimeType: 'video/webm',
      monitorAudio: false,
      micStream: first,
      reopenMic: async () => {
        // The device is not ready at the first try, as with a headset that is reconnecting.
        if (++attempts === 1) throw new DOMException('busy', 'NotReadableError');
        return (current = makeMic());
      },
      onMicChange: (ok) => changes.push(ok),
    });
    await core.start(canvas.captureStream(30));

    // Listens to the exact track that is being recorded.
    const inner = core as unknown as { dest: MediaStreamAudioDestinationNode; ctx: AudioContext };
    const analyser = tones.createAnalyser();
    tones.createMediaStreamSource(inner.dest.stream).connect(analyser);
    const loud = () => {
      const d = new Float32Array(analyser.fftSize);
      analyser.getFloatTimeDomainData(d);
      return Math.max(...d.map(Math.abs)) > 0.1;
    };
    await wait(500);
    const before = loud();
    first.getTracks().forEach((t) => t.stop());
    await wait(300);
    const lost = loud();
    await wait(3000);
    const reconnected = loud();
    await inner.ctx.suspend();
    await wait(2000);
    const resumed = loud();
    const result = await core.stop();
    clearInterval(paint);
    const released = current.getTracks().every((t) => t.readyState === 'ended');
    return { before, lost, reconnected, resumed, changes, attempts, released, bytes: result.bytes };
  });

  expect(r).toMatchObject({
    before: true,
    lost: false,
    reconnected: true,
    resumed: true,
    changes: [false, true],
    attempts: 2,
    released: true,
  });
  expect(r.bytes).toBeGreaterThan(0);
});
