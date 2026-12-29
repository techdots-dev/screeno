import { test, expect } from './fixtures';
import ts from 'typescript';
import fs from 'node:fs';

/** A page that does not move gives one frame. If the recorder starts after it, the file was empty. */
test('a still picture is recorded even when its only frame came before the recorder', async ({
  context,
}) => {
  const page = await context.newPage();
  await page.route('https://example.com/lib/*.js', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/lib/', '').replace('.js', '');
    const body = ts
      .transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      })
      .outputText.replace("'./format'", "'./format.js'");
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto('https://example.com/');
  const r = await page.evaluate(async () => {
    const { fitVideoTrack } = (await import(
      '/lib/fit-video.js' as string
    )) as typeof import('../../src/lib/fit-video');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const source = canvas.captureStream(30).getVideoTracks()[0]!;
    const fit = fitVideoTrack(source, { width: 1280, height: 720 });
    canvas.getContext('2d')!.fillRect(0, 0, 640, 360); // drawn once, never again
    await new Promise((done) => setTimeout(done, 1000));
    const recorder = new MediaRecorder(new MediaStream([fit.track]), { mimeType: 'video/webm' });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start(500);
    await new Promise((done) => setTimeout(done, 3000));
    const stopped = new Promise((done) => (recorder.onstop = done));
    recorder.stop();
    await stopped;
    fit.stop();
    return new Blob(chunks).size;
  });
  expect(r).toBeGreaterThan(0);
});

/** On Linux a still tab sometimes gave no picture at all, and the file was empty, sound included. */
test('a source that never gives a picture still gives a file with the sound', async ({
  context,
}) => {
  const page = await context.newPage();
  await page.route('https://example.com/lib/*.js', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/lib/', '').replace('.js', '');
    const body = ts
      .transpileModule(fs.readFileSync(`src/lib/${name}.ts`, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      })
      .outputText.replace("'./format'", "'./format.js'");
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto('https://example.com/');
  await page.mouse.click(5, 5); // the browser keeps sound off until the page is used
  const r = await page.evaluate(async () => {
    const { fitVideoTrack } = (await import(
      '/lib/fit-video.js' as string
    )) as typeof import('../../src/lib/fit-video');
    const source = new MediaStreamTrackGenerator({ kind: 'video' }); // nothing is ever written
    const fit = fitVideoTrack(source, { width: 1280, height: 720 });
    const ctx = new AudioContext();
    await ctx.resume();
    const dest = ctx.createMediaStreamDestination();
    const silence = ctx.createConstantSource(); // as the recorder does
    silence.connect(dest);
    silence.start();
    const audio = dest.stream.getAudioTracks()[0]!;
    const recorder = new MediaRecorder(new MediaStream([fit.track, audio]), {
      mimeType: 'video/webm',
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.start(500);
    await new Promise((done) => setTimeout(done, 3000));
    const stopped = new Promise((done) => (recorder.onstop = done));
    recorder.stop();
    await stopped;
    fit.stop();
    return new Blob(chunks).size;
  });
  expect(r).toBeGreaterThan(0);
});
