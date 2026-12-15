/// <reference lib="webworker" />
import { env, pipeline } from '@huggingface/transformers';
import { OVERLAP_SECONDS, PCM_RATE, SILENCE_RMS, WINDOW_SECONDS } from '@/lib/transcribe-protocol';
import type { TranscribeIn, TranscribeOut } from '@/lib/transcribe-protocol';
import { cleanSegments, estimateSecondsLeft } from '@/lib/transcripts';
import type { Segment } from '@/lib/types';

// Speech-to-text runs entirely in this worker, on this computer. The model is downloaded once
// (about 140 MB) and then kept in the browser's cache. The engine's own files ship with the extension.
const MODEL = 'onnx-community/whisper-base';
// Full-precision encoder, compressed decoder: measurably more accurate than compressing both (the
// compressed encoder loses words on quiet or echoey audio) and about half the size of full
// precision. Runs as WebAssembly, so it behaves the same on Mac, Windows and Linux, with no GPU.
const DTYPE = { encoder_model: 'fp32', decoder_model_merged: 'q8' };

env.allowLocalModels = false;
env.useBrowserCache = true;
// Extension pages may not load code from blob: addresses, so the engine loads its own files directly.
env.useWasmCache = false;
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = {
    mjs: `${self.location.origin}/ort/ort-wasm-simd-threaded.asyncify.mjs`,
    wasm: `${self.location.origin}/ort/ort-wasm-simd-threaded.asyncify.wasm`,
  };
}

const post = (m: TranscribeOut) => self.postMessage(m);

type Recognizer = (
  audio: Float32Array,
  opts: Record<string, unknown>,
) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;

let loading: Promise<Recognizer> | null = null;
let loadingKey = '';
function recognizer(model = MODEL, dtype: TranscribeIn['dtype'] = DTYPE): Promise<Recognizer> {
  const key = JSON.stringify([model, dtype]);
  if (key !== loadingKey) loading = null;
  loadingKey = key;
  loading ??= (
    pipeline('automatic-speech-recognition', model, {
      dtype,
      device: 'wasm',
    } as never) as unknown as Promise<Recognizer>
  ).catch((e) => {
    loading = null; // try again next time, for example after a network error
    throw e;
  });
  return loading;
}

/** "en" becomes { language: "english" }. Unknown or "auto" leaves it to the model. */
function languageOption(code?: string): { language?: string } {
  if (!code || code === 'auto') return {};
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code);
    return name && name !== code ? { language: name.toLowerCase() } : {};
  } catch {
    return {};
  }
}

function rms(a: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] ?? 0) * (a[i] ?? 0);
  return Math.sqrt(sum / Math.max(1, a.length));
}

async function readPcm(name: string): Promise<File> {
  const root = await navigator.storage.getDirectory();
  const dir = await root.getDirectoryHandle('recordings');
  return (await dir.getFileHandle(name)).getFile();
}

async function run(
  fileName: string,
  modelName?: string,
  dtype?: TranscribeIn['dtype'],
  extra?: Record<string, unknown>,
  language?: string,
) {
  const file = await readPcm(fileName);
  const totalSamples = Math.floor(file.size / 2);
  const windowSamples = WINDOW_SECONDS * PCM_RATE;
  const OVERLAP_SAMPLES = OVERLAP_SECONDS * PCM_RATE;
  const windows = Math.ceil(totalSamples / windowSamples);
  const segments: Segment[] = [];
  let model: Recognizer | null = null;
  // Time spent on pieces that were really transcribed (not the model download, not silence), and
  // how much audio they held. The pace of those pieces predicts the rest.
  let workedMs = 0;
  let workedSeconds = 0;

  for (let w = 0; w < windows; w++) {
    const from = w * windowSamples;
    const to = Math.min(totalSamples, from + windowSamples);
    // Each piece also hears a few seconds of its neighbours, so a sentence at the join is whole in
    // one of them. A line belongs to the piece it starts in.
    const readFrom = w === 0 ? from : from - OVERLAP_SAMPLES;
    const readTo = w === windows - 1 ? to : Math.min(totalSamples, to + OVERLAP_SAMPLES);
    const ints = new Int16Array(await file.slice(readFrom * 2, readTo * 2).arrayBuffer());
    const audio = new Float32Array(ints.length);
    for (let i = 0; i < ints.length; i++) audio[i] = (ints[i] ?? 0) / 0x8000;

    // Silence, or less than a second of audio, is skipped. The model invents words for it.
    if (audio.length >= PCM_RATE && rms(audio) >= SILENCE_RMS) {
      model ??= await recognizer(modelName, dtype);
      const began = performance.now();
      const offset = readFrom / PCM_RATE;
      const opts = {
        return_timestamps: true,
        chunk_length_s: 30,
        stride_length_s: 5,
        task: 'transcribe',
        ...extra,
      };
      let out;
      try {
        out = await model(audio, { ...opts, ...languageOption(language) });
      } catch (err) {
        // A language the model does not know: let it detect the language instead.
        if (!/language/i.test(String(err)) || !language || language === 'auto') throw err;
        language = 'auto';
        out = await model(audio, opts);
      }
      workedMs += performance.now() - began;
      workedSeconds += (to - from) / PCM_RATE;
      for (const c of out.chunks ?? []) {
        const [s, e] = c.timestamp;
        const start = offset + s;
        const last = w === windows - 1;
        if (start < from / PCM_RATE || (!last && start >= to / PCM_RATE)) continue;
        segments.push({ start, end: offset + (e ?? s + 2), text: c.text });
      }
    }
    post({
      type: 'progress',
      progress: (w + 1) / windows,
      segments: cleanSegments(segments),
      etaSeconds: estimateSecondsLeft(
        workedMs / 1000,
        workedSeconds,
        (totalSamples - to) / PCM_RATE,
      ),
    });
  }
  post({ type: 'done', segments: cleanSegments(segments) });
}

self.onmessage = (e: MessageEvent<TranscribeIn>) => {
  if (e.data.type !== 'run') return;
  run(e.data.fileName, e.data.model, e.data.dtype, e.data.options, e.data.language).catch((err) =>
    post({
      type: 'error',
      message: err instanceof Error ? `${err.name}: ${err.message}` : String(err),
    }),
  );
};
