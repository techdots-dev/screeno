import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Camera,
  CameraOff,
  GripVertical,
  ChevronDown,
  FolderOpen,
  Info,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Settings,
  Square,
  TriangleAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { LiveRegion } from '@/components/live-region';
import { isCapturableUrl } from '@/lib/capturable';
import { QUALITIES, gbPerHour, formatBytes, formatElapsed, type Quality } from '@/lib/format';
import { sendToBackground, type StartResult } from '@/lib/messages';
import { needsAttention } from '@/lib/recordings';
import { previewFile } from '@/lib/preview';
import { useHistory, useRecordings, useSession, useSetting } from '@/lib/storage';
import type { Mode } from '@/lib/types';

const NONE = 'none';
const ALLOW = '__allow__';

function useActiveTab() {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }).then(([t]) => setTab(t ?? null));
  }, []);
  return tab;
}

function useDevices(kind: 'audioinput' | 'videoinput') {
  const [devices, setDevices] = useState<{ id: string; label: string }[]>([]);
  const [labelled, setLabelled] = useState(false);
  const refresh = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    const inputs = all.filter((d) => d.kind === kind && d.deviceId !== 'default');
    setLabelled(inputs.some((d) => d.label !== ''));
    const list = inputs.map((d) => ({ id: d.deviceId, label: d.label })).filter((d) => d.label);
    setDevices(list);
    return list;
  }, [kind]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { devices, labelled, refresh };
}

/**
 * A miniature of the video frame with the camera circle in it. Drag the circle (or use the arrow
 * keys) to choose where it sits in the recording, before or during recording. The position is
 * stored and the recorder follows it live. It is not an in-page bubble, so it is never captured
 * twice and it works when you share another window or the whole screen.
 */
function BubblePlacer({ deviceId, live = true }: { deviceId: string; live?: boolean }) {
  const [pos, setPos] = useSetting('bubblePos');
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const D = 280 / 1920; // circle diameter as a share of the frame width

  useEffect(() => {
    // While recording, the recorder already holds the camera. A second stream would add load.
    if (!live) return;
    let stream: MediaStream | null = null;
    let gone = false;
    navigator.mediaDevices
      .getUserMedia({ video: { deviceId: { exact: deviceId }, width: 320 } })
      .then((s) => {
        if (gone) s.getTracks().forEach((t) => t.stop());
        else {
          stream = s;
          if (video.current) video.current.srcObject = s;
        }
      })
      .catch(() => undefined);
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [deviceId, live]);

  const put = (x: number, y: number) => {
    const half = D / 2;
    void setPos({
      x: Math.min(1 - half, Math.max(half, x)),
      y: Math.min(1 - half * (16 / 9), Math.max(half * (16 / 9), y)),
    });
  };
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    const move = (m: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (r) put((m.clientX - r.left) / r.width, (m.clientY - r.top) / r.height);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = 0.03;
    const d = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[e.key];
    if (!d) return;
    e.preventDefault();
    put(pos.x + d[0]!, pos.y + d[1]!);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div
        ref={box}
        className="bg-muted relative aspect-video w-full overflow-hidden rounded-xl border"
      >
        <button
          type="button"
          aria-label="Camera circle position. Drag, or use the arrow keys."
          title="Drag to place the camera circle"
          onPointerDown={onPointerDown}
          onKeyDown={onKeyDown}
          style={{
            left: `${pos.x * 100}%`,
            top: `${pos.y * 100}%`,
            width: `${D * 100}%`,
            aspectRatio: '1',
          }}
          className="focus-visible:ring-ring absolute -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none overflow-hidden rounded-full border-2 border-white bg-neutral-400 shadow-md outline-none focus-visible:ring-[3px] active:cursor-grabbing"
        >
          <video
            ref={video}
            autoPlay
            muted
            playsInline
            aria-hidden
            className="pointer-events-none size-full object-cover"
          />
        </button>
      </div>
      <p className="text-muted-foreground text-center text-xs">
        Drag the circle to place it in the video
      </p>
    </div>
  );
}

/** Grip that moves the in-page panel. The page moves the frame; we only report pointer deltas. */
function DragHandle() {
  if (!EMBEDDED) return null;
  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    let lx = e.screenX;
    let ly = e.screenY;
    const move = (m: PointerEvent) => {
      parent.postMessage({ screeno: 'move', dx: m.screenX - lx, dy: m.screenY - ly }, '*');
      lx = m.screenX;
      ly = m.screenY;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      parent.postMessage({ screeno: 'moved' }, '*');
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <button
      type="button"
      aria-label="Drag to move"
      title="Drag to move"
      onPointerDown={onPointerDown}
      className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 flex size-8 cursor-grab touch-none items-center justify-center rounded-full outline-none focus-visible:ring-[3px] active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </button>
  );
}

/** True when shown inside the page by the toolbar button, false in the fallback popup. */
const EMBEDDED = window.parent !== window;

function closePanel() {
  if (EMBEDDED) parent.postMessage({ screeno: 'close' }, '*');
  else window.close();
}

function CloseButton() {
  if (!EMBEDDED) return null;
  return (
    <Button variant="ghost" size="icon" aria-label="Close" onClick={closePanel}>
      <X />
    </Button>
  );
}

/** "Your videos" tab: the latest saved recordings, with Preview and Show in folder. */
function VideosView({ onOpenAll }: { onOpenAll: () => void }) {
  const [history] = useHistory();
  const [recordings] = useRecordings();
  const held = recordings.filter(needsAttention);
  const latest = history;
  return (
    <>
      <div className="bg-muted/40 flex flex-col gap-2 p-4">
        {held.length > 0 && (
          <Alert className="rounded-2xl">
            <Info />
            <AlertTitle>Needs attention</AlertTitle>
            <AlertDescription>
              <p>
                {held.length === 1 ? 'A recording is' : `${held.length} recordings are`} kept here.{' '}
                <button type="button" className="underline underline-offset-2" onClick={onOpenAll}>
                  Open recording page
                </button>
              </p>
            </AlertDescription>
          </Alert>
        )}
        {latest.length === 0 ? (
          <p className="text-muted-foreground py-6 text-center text-sm">
            No recordings yet. Finished recordings go to your Downloads folder.
          </p>
        ) : (
          <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {latest.map((h) => (
              <li
                key={h.id}
                className="bg-card flex items-center gap-2 rounded-2xl border py-2 pr-1 pl-3 shadow-sm"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium" title={h.name}>
                    {new Date(h.createdAt).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </p>
                  <p className="text-muted-foreground truncate text-xs">
                    {formatElapsed(h.durationMs)} - {formatBytes(h.bytes)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  aria-label={`Preview ${h.name}`}
                  title="Preview video"
                  onClick={async () => {
                    if (!(await previewFile(h.downloadId)))
                      toast.error('The file is no longer in Downloads.');
                  }}
                >
                  <Play />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="rounded-full"
                  aria-label={`Show ${h.name} in folder`}
                  title="Show in folder"
                  onClick={() => sendToBackground('show-in-folder', { id: h.id })}
                >
                  <FolderOpen />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="p-4 pt-3">
        <Button variant="outline" className="h-12 w-full rounded-full" onClick={onOpenAll}>
          {history.length > 0 ? `Manage all ${history.length} recordings` : 'Open recordings page'}
        </Button>
      </div>
    </>
  );
}

export function App() {
  const [mode, setMode] = useSetting('mode');
  const [micId, setMicId] = useSetting('micDeviceId');
  const [session] = useSession();
  const [recordings] = useRecordings();
  const tab = useActiveTab();
  const { devices: mics, labelled, refresh } = useDevices('audioinput');
  const { devices: cams, labelled: camLabelled, refresh: refreshCams } = useDevices('videoinput');
  const [camId, setCamId] = useSetting('cameraDeviceId');
  const [quality, setQuality] = useSetting('quality');
  const [camError, setCamError] = useState<string | null>(null);
  // The permissions window selects a microphone once allowed. Reload the labelled list then.
  useEffect(() => {
    void refresh();
  }, [micId, refresh]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<StartResult | null>(null);
  const [announce, setAnnounce] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [view, setView] = useState<'record' | 'videos' | 'settings'>('record');

  // Announce only start, pause, resume and stop.
  const status = session?.status;
  useEffect(() => {
    if (status === 'recording') setAnnounce('Recording');
    else if (status === 'paused') setAnnounce('Paused');
    else if (status === 'stopping') setAnnounce('Stopped. Saving to Downloads');
  }, [status]);

  const held = recordings.filter(needsAttention);
  const capturable = isCapturableUrl(tab?.url);
  const cannotCapture = mode === 'tab' && tab !== null && !capturable;
  const micIsKnown = micId === '' || mics.some((m) => m.id === micId);
  const camIsKnown = camId === '' || cams.some((c) => c.id === camId);
  const camOn = camIsKnown && camId !== '';

  /**
   * In the page panel the prompt appears on the page and this panel stays open. Only the
   * fallback toolbar popup (browser pages) cannot show it, because it closes as the prompt
   * opens, so there a small window asks instead.
   */
  async function allowMicrophone() {
    setMicError(null);
    if (!EMBEDDED) {
      void chrome.windows.create({
        url: chrome.runtime.getURL('permissions.html'),
        type: 'popup',
        width: 440,
        height: 360,
        focused: true,
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      const list = await refresh();
      if (list[0]) await setMicId(list[0].id);
    } catch (e) {
      const err = e as DOMException;
      setMicError(
        err.name === 'NotFoundError'
          ? 'No microphone was found.'
          : /dismiss/i.test(err.message)
            ? 'The prompt was closed. Choose Allow microphone access again, then press Allow.'
            : 'The browser blocked the microphone. Allow it in the address bar or in Site settings, then try again.',
      );
    }
  }

  async function allowCamera() {
    setCamError(null);
    if (!EMBEDDED) {
      void chrome.windows.create({
        url: chrome.runtime.getURL('permissions.html?kind=camera'),
        type: 'popup',
        width: 440,
        height: 360,
        focused: true,
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      stream.getTracks().forEach((t) => t.stop());
      const list = await refreshCams();
      if (list[0]) await setCamId(list[0].id);
    } catch (e) {
      const err = e as DOMException;
      setCamError(
        err.name === 'NotFoundError'
          ? 'No camera was found.'
          : 'The browser blocked the camera. Allow it in the address bar or in Site settings, then try again.',
      );
    }
  }

  // Tell the page how tall the panel is so the frame fits its content.
  useEffect(() => {
    if (!EMBEDDED) return;
    const post = () =>
      parent.postMessage({ screeno: 'resize', h: document.documentElement.scrollHeight }, '*');
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    post();
    return () => ro.disconnect();
  }, []);

  async function start() {
    setBusy(true);
    setFailure(null);
    try {
      const res = await sendToBackground('start', {
        mode,
        micDeviceId: micIsKnown ? micId : '',
        cameraDeviceId: camOn ? camId : '',
        tabId: tab?.id,
      });
      if (!res.ok && !res.cancelled) setFailure(res);
      if (res.ok) closePanel();
    } catch {
      toast.error('Could not reach the extension. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const act = (type: 'stop' | 'pause' | 'resume') => () =>
    sendToBackground(type, {}).catch(() => toast.error('Could not reach the extension.'));

  const openRecordingPage = () =>
    chrome.tabs.create({ url: chrome.runtime.getURL('recording.html') });

  const heldAlert = held.length > 0 && (
    <Alert>
      <Info />
      <AlertTitle>Needs attention</AlertTitle>
      <AlertDescription>
        <p>
          {held.length === 1 ? 'A recording is' : `${held.length} recordings are`} kept here.{' '}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={openRecordingPage}
          >
            Open recording page
          </button>
        </p>
      </AlertDescription>
    </Alert>
  );

  if (session && session.status !== 'starting') {
    const paused = session.status === 'paused';
    return (
      <main className="bg-background flex w-full max-w-[300px] flex-col gap-3 p-4">
        <LiveRegion message={announce} />
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <DragHandle />
            <h1 className="text-sm font-semibold">Screeno</h1>
          </div>
          <CloseButton />
        </header>
        {/* Pill toolbar: stop, timer, pause. */}
        <div className="bg-card flex items-center gap-3 rounded-full border p-2 pr-4 shadow-sm">
          <Button
            variant="destructive"
            size="icon"
            className="size-10 rounded-full"
            aria-label="Stop recording"
            onClick={act('stop')}
          >
            <Square className="fill-current" />
          </Button>
          <span className="text-lg font-semibold tabular-nums">
            {formatElapsed(session.elapsedMs)}
          </span>
          <Badge variant={paused ? 'secondary' : 'destructive'} className="ml-auto gap-1.5">
            {!paused && (
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-current motion-safe:animate-pulse"
              />
            )}
            {paused ? 'Paused' : 'Recording'}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            className="rounded-full"
            aria-label={paused ? 'Resume' : 'Pause'}
            onClick={act(paused ? 'resume' : 'pause')}
          >
            {paused ? <Play /> : <Pause />}
          </Button>
        </div>
        {session.warning === 'low-disk' && (
          <Alert variant="destructive" className="rounded-2xl">
            <TriangleAlert />
            <AlertTitle>Low disk space</AlertTitle>
            <AlertDescription className="text-destructive">
              Less than 2 GB is free. Recording stops at 500 MB.
            </AlertDescription>
          </Alert>
        )}
        {session.micError && (
          <Alert className="rounded-2xl">
            <MicOff />
            <AlertTitle>Microphone not recorded</AlertTitle>
            <AlertDescription>
              <p>
                {session.micError === 'blocked'
                  ? 'The recorder is not allowed to use the microphone yet.'
                  : 'The microphone could not be opened.'}
              </p>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  chrome.windows.create({
                    url: chrome.runtime.getURL('permissions.html'),
                    type: 'popup',
                    width: 440,
                    height: 360,
                    focused: true,
                  })
                }
              >
                Allow microphone
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {session.cameraOn && !session.camError && session.mode !== 'camera' && camId && (
          <BubblePlacer deviceId={camId} live={false} />
        )}
        {session.camError && (
          <Alert className="rounded-2xl">
            <CameraOff />
            <AlertTitle>Camera not recorded</AlertTitle>
            <AlertDescription>
              <p>The camera could not be opened. Recording continues without it.</p>
              <Button size="sm" variant="outline" onClick={() => void allowCamera()}>
                Allow camera
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {session.noSystemAudio && (
          <Alert className="rounded-2xl">
            <Info />
            <AlertTitle>No system audio</AlertTitle>
            <AlertDescription>
              The browser did not offer system audio. Only the microphone is recorded.
            </AlertDescription>
          </Alert>
        )}
      </main>
    );
  }

  const starting = busy || session?.status === 'starting';
  const micOn = micIsKnown && micId !== '';
  const TABS: { value: Mode; label: string; icon: typeof Monitor }[] = [
    { value: 'screen', label: 'Screen', icon: Monitor },
    { value: 'tab', label: 'Tab', icon: AppWindow },
    { value: 'camera', label: 'Camera', icon: Camera },
  ];
  return (
    <main className="bg-background flex w-full max-w-[300px] flex-col">
      <LiveRegion message={announce} />

      {/* Top: Record / Your videos pill switch */}
      <header className="flex items-center gap-1 px-2 pt-3 pb-3">
        <DragHandle />
        <div className="bg-muted mx-auto flex rounded-full p-1" role="tablist" aria-label="Screeno">
          {(
            [
              ['record', 'Record'],
              ['videos', 'Your videos'],
              ['settings', 'Settings'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={view === value}
              aria-label={label}
              title={label}
              onClick={() => setView(value)}
              className={`focus-visible:ring-ring/50 flex items-center justify-center rounded-full py-1.5 text-sm whitespace-nowrap font-medium outline-none focus-visible:ring-[3px] ${'px-2.5'} ${
                view === value
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-foreground/70 hover:text-foreground'
              }`}
            >
              {value === 'settings' ? <Settings className="size-4" /> : label}
            </button>
          ))}
        </div>
        <CloseButton />
      </header>

      {view === 'settings' ? (
        <div className="bg-muted/40 flex flex-col gap-3 p-4 pb-5">
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <Label htmlFor="quality" className="text-sm font-medium">
              Video quality
            </Label>
            <Select value={quality} onValueChange={(v) => void setQuality(v as Quality)}>
              <SelectTrigger id="quality" aria-label="Video quality" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(QUALITIES) as Quality[]).map((q) => (
                  <SelectItem key={q} value={q}>
                    {QUALITIES[q].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              About {gbPerHour(quality)} GB per hour at 30 fps. Higher quality makes bigger files
              and needs more CPU. Sources smaller than the chosen size are not sharpened.
            </p>
          </div>
        </div>
      ) : view === 'videos' ? (
        <VideosView onOpenAll={openRecordingPage} />
      ) : (
        <>
          {/* Mode tabs: icon over label, underline on the active one */}
          <div role="tablist" aria-label="Record" className="grid grid-cols-3 border-b">
            {TABS.map(({ value, label, icon: Icon }) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setMode(value)}
                  className={`focus-visible:ring-ring/50 -mb-px flex flex-col items-center gap-1 border-b-2 py-3 text-sm font-medium outline-none focus-visible:ring-[3px] ${
                    active
                      ? 'border-foreground text-foreground'
                      : 'text-muted-foreground hover:text-foreground border-transparent'
                  }`}
                >
                  <Icon className="size-5" />
                  {label}
                </button>
              );
            })}
          </div>

          <div className="bg-muted/40 flex flex-col gap-3 p-4">
            <p
              className="text-muted-foreground truncate text-center text-xs"
              title={mode === 'tab' ? tab?.title : undefined}
            >
              {mode === 'tab'
                ? `Recording this tab: ${tab?.title || 'current page'}`
                : mode === 'camera'
                  ? 'Records only your camera and microphone'
                  : 'You choose a screen or window when you start'}
            </p>

            {/* Microphone row */}
            <div className="bg-card flex items-center gap-2 rounded-2xl border px-3 shadow-sm">
              {micOn ? (
                <Mic aria-hidden className="size-4 shrink-0 text-emerald-600" />
              ) : (
                <MicOff aria-hidden className="text-muted-foreground size-4 shrink-0" />
              )}
              <Label htmlFor="mic" className="sr-only">
                Microphone
              </Label>
              <Select
                value={micOn ? micId : NONE}
                onValueChange={(v) => {
                  if (v === ALLOW) void allowMicrophone();
                  else setMicId(v === NONE ? '' : v);
                }}
              >
                <SelectTrigger
                  id="mic"
                  aria-label="Microphone"
                  className="h-11 w-full min-w-0 border-0 bg-transparent px-0 shadow-none hover:bg-transparent focus-visible:ring-0 dark:bg-transparent dark:hover:bg-transparent [&>svg]:hidden"
                >
                  <SelectValue />
                  <ChevronDown aria-hidden className="text-muted-foreground ml-auto size-4" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No microphone</SelectItem>
                  {mics.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.label}
                    </SelectItem>
                  ))}
                  {!labelled && <SelectItem value={ALLOW}>Allow microphone access</SelectItem>}
                </SelectContent>
              </Select>
            </div>

            {micError && (
              <Alert variant="destructive" className="rounded-2xl">
                <TriangleAlert />
                <AlertTitle>Microphone not allowed</AlertTitle>
                <AlertDescription className="text-destructive">
                  <p>{micError}</p>
                </AlertDescription>
              </Alert>
            )}

            {/* Camera row: in Screen and Tab it becomes a round bubble in the recording */}
            <div className="bg-card flex items-center gap-2 rounded-2xl border px-3 shadow-sm">
              {camOn ? (
                <Camera aria-hidden className="size-4 shrink-0 text-emerald-600" />
              ) : (
                <CameraOff aria-hidden className="text-muted-foreground size-4 shrink-0" />
              )}
              <Label htmlFor="cam" className="sr-only">
                Camera
              </Label>
              <Select
                value={camOn ? camId : NONE}
                onValueChange={(v) => {
                  if (v === ALLOW) void allowCamera();
                  else setCamId(v === NONE ? '' : v);
                }}
              >
                <SelectTrigger
                  id="cam"
                  aria-label="Camera"
                  className="h-11 w-full min-w-0 border-0 bg-transparent px-0 shadow-none hover:bg-transparent focus-visible:ring-0 dark:bg-transparent dark:hover:bg-transparent [&>svg]:hidden"
                >
                  <SelectValue />
                  <ChevronDown aria-hidden className="text-muted-foreground ml-auto size-4" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>No camera</SelectItem>
                  {cams.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.label}
                    </SelectItem>
                  ))}
                  {!camLabelled && <SelectItem value={ALLOW}>Allow camera access</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            {camOn && mode !== 'camera' && <BubblePlacer deviceId={camId} />}
            {mode === 'camera' && !camOn && (
              <p className="text-muted-foreground text-center text-xs">
                Choose a camera to record in Camera mode.
              </p>
            )}

            {camError && (
              <Alert variant="destructive" className="rounded-2xl">
                <TriangleAlert />
                <AlertTitle>Camera not allowed</AlertTitle>
                <AlertDescription className="text-destructive">
                  <p>{camError}</p>
                </AlertDescription>
              </Alert>
            )}

            {cannotCapture && (
              <Alert className="rounded-2xl">
                <TriangleAlert />
                <AlertTitle>This page cannot be captured</AlertTitle>
                <AlertDescription>
                  <p>Browser pages and web stores block tab capture. Record the screen instead.</p>
                  <Button size="sm" variant="outline" onClick={() => setMode('screen')}>
                    Switch to Screen
                  </Button>
                </AlertDescription>
              </Alert>
            )}

            {failure && (
              <Alert variant="destructive" className="rounded-2xl">
                <TriangleAlert />
                <AlertTitle>Recording did not start</AlertTitle>
                <AlertDescription className="text-destructive">
                  <p>{failure.error}</p>
                </AlertDescription>
              </Alert>
            )}

            {heldAlert}

            <p className="text-muted-foreground text-center text-xs">
              {QUALITIES[quality].label} - about {gbPerHour(quality)} GB per hour
            </p>
          </div>

          {/* Footer: start pill */}
          <div className="p-4 pt-0">
            <div className="bg-muted/40 -mx-4 h-0 border-t" aria-hidden />
            <Button
              className="mt-4 h-11 w-full justify-center rounded-full text-base"
              disabled={starting || cannotCapture}
              onClick={start}
            >
              {starting && mode === 'screen' ? 'Choose a screen' : 'Start recording'}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
