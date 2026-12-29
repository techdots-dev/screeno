import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppWindow,
  Camera,
  CameraOff,
  Copy,
  GripVertical,
  ChevronDown,
  FolderOpen,
  FileText,
  ArrowRightLeft,
  AudioLines,
  Info,
  Laptop,
  Mic,
  Moon,
  MicOff,
  Monitor,
  Pause,
  LifeBuoy,
  Play,
  Settings,
  Square,
  Sun,
  TriangleAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Welcome } from '@/components/welcome';
import { MEET_SITE } from '@/lib/meet';
import { useMicLevel } from '@/lib/mic-level';
import { recordingMatches } from '@/lib/transcripts';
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
import { useHistory, useRecordings, useSession, useSetting, useTranscripts } from '@/lib/storage';
import { appVersion, buildReport, issueUrl, REPO_URL } from '@/lib/diagnostics';
import { copyTranscript } from '@/components/transcript-view';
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

/** A small extension window that asks for the microphone or camera for Screeno itself. */
function openPermissionWindow(kind: 'microphone' | 'camera') {
  void chrome.windows.create({
    url: chrome.runtime.getURL(
      kind === 'camera' ? 'permissions.html?kind=camera' : 'permissions.html',
    ),
    type: 'popup',
    width: 440,
    height: 360,
    focused: true,
  });
}

/** Takes the panel off the screen without closing it. It must not be in the recording. */
function setPanelHidden(hidden: boolean) {
  if (EMBEDDED) parent.postMessage({ screeno: hidden ? 'hide' : 'show' }, '*');
}

function closePanel() {
  if (EMBEDDED) parent.postMessage({ screeno: 'close' }, '*');
  else window.close();
}

function CloseButton() {
  if (!EMBEDDED) return null;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Close"
      onClick={() => {
        // Closing without recording takes the round camera away too. Starting keeps it.
        void sendToBackground('camera-bubble', { show: false }).catch(() => {});
        closePanel();
      }}
    >
      <X />
    </Button>
  );
}

/** "Your videos" tab: the latest saved recordings, with Preview and Show in folder. */
function VideosView({ onOpenAll }: { onOpenAll: () => void }) {
  const [history] = useHistory();
  const [recordings] = useRecordings();
  const [transcripts] = useTranscripts();
  const held = recordings.filter(needsAttention);
  const [query, setQuery] = useState('');
  const latest = history.filter((h) =>
    recordingMatches(h.name, transcripts[h.id]?.segments ?? [], query),
  );
  return (
    <>
      <div className="bg-muted/40 flex flex-col gap-2 p-4">
        {history.length > 3 && (
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search names and what was said"
            aria-label="Search recordings"
          />
        )}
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
            {history.length > 0
              ? 'Nothing matches that.'
              : 'No recordings yet. Finished recordings go to your Downloads folder.'}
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
                    {(transcripts[h.id]?.status === 'working' ||
                      transcripts[h.id]?.status === 'waiting') &&
                      ' - writing transcript'}
                  </p>
                </div>
                {transcripts[h.id]?.status === 'done' && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="rounded-full"
                    aria-label={`Copy transcript of ${h.name}`}
                    title="Copy transcript"
                    onClick={() => void copyTranscript(transcripts[h.id]?.segments ?? [])}
                  >
                    <FileText />
                  </Button>
                )}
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
  const [theme, setTheme] = useSetting('theme');
  const [autoTranscripts, setAutoTranscripts] = useSetting('autoTranscripts');
  const [tabBanner, setTabBanner] = useSetting('tabBanner');
  const [meetPrompt, setMeetPrompt] = useSetting('meetPrompt');
  const [countdown, setCountdown] = useSetting('countdown');
  const [welcomed, setWelcomed, welcomedReady] = useSetting('welcomed');
  const [counting, setCounting] = useState<number | null>(null);
  const cancelCount = useRef(false);
  const [testMic, setTestMic] = useState(false);
  const micLevel = useMicLevel(micId, testMic);
  const [camError, setCamError] = useState<string | null>(null);
  // The permissions window selects a microphone once allowed. Reload the labelled list then.
  useEffect(() => {
    void refresh();
  }, [micId, refresh]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<StartResult | null>(null);
  const [announce, setAnnounce] = useState('');
  const [micError, setMicError] = useState<string | null>(null);
  const [view, setView] = useState<'record' | 'videos' | 'settings'>(() => {
    const v = new URLSearchParams(location.search).get('view');
    return v === 'settings' || v === 'videos' ? v : 'record';
  });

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
            : 'This page does not let Screeno ask. A small window will ask instead. Press Allow there.',
      );
      // The recorder uses Screeno's own permission, not the page's, so ask for exactly that.
      if (err.name === 'NotAllowedError' && !/dismiss/i.test(err.message))
        openPermissionWindow('microphone');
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
          : 'This page does not let Screeno ask. A small window will ask instead. Press Allow there.',
      );
      if (err.name === 'NotAllowedError' && !/dismiss/i.test(err.message))
        openPermissionWindow('camera');
    }
  }

  // The round camera lives on the page itself. Drag it where you want it.
  const hasSession = session !== null;
  useEffect(() => {
    if (hasSession) return;
    void sendToBackground('camera-bubble', { show: camOn && mode !== 'camera' }).catch(() => {});
  }, [camOn, mode, hasSession]);

  // Tell the page how tall the panel is so the frame fits its content.
  useEffect(() => {
    if (!EMBEDDED) return;
    const post = () =>
      parent.postMessage({ screeno: 'resize', h: document.body.offsetHeight }, '*');
    const ro = new ResizeObserver(post);
    ro.observe(document.body);
    post();
    return () => ro.disconnect();
  }, []);

  async function start() {
    setFailure(null);
    setTestMic(false);
    if (countdown) {
      cancelCount.current = false;
      for (let n = 3; n > 0 && !cancelCount.current; n--) {
        setCounting(n);
        await new Promise((r) => setTimeout(r, 1000));
      }
      setCounting(null);
      if (cancelCount.current) return;
    }
    setBusy(true);
    // Out of the way before anything is captured, and long enough for the page to repaint.
    setPanelHidden(true);
    await new Promise((r) => setTimeout(r, 250));
    try {
      const res = await sendToBackground('start', {
        mode,
        micDeviceId: micIsKnown ? micId : '',
        cameraDeviceId: camOn ? camId : '',
        tabId: tab?.id,
      });
      if (!res.ok && !res.cancelled) setFailure(res);
      if (res.ok) closePanel();
      else setPanelHidden(false);
    } catch {
      setPanelHidden(false);
      toast.error('Could not reach the extension. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleBanner(on: boolean) {
    if (!on) {
      await setTabBanner(false);
      await chrome.permissions.remove({ origins: ['<all_urls>'] }).catch(() => false);
      // Access to all sites covered Google Meet too, so the Meet prompt asks for its own.
      if (meetPrompt) await toggleMeetPrompt(true);
      return;
    }
    const granted = await chrome.permissions
      .request({ origins: ['<all_urls>'] })
      .catch(() => false);
    if (granted) await setTabBanner(true);
    else toast.error('The browser did not give access, so the banner stays off.');
  }

  async function toggleMeetPrompt(on: boolean) {
    // Turning it off gives the access back, once open meetings are cleared (see onMeetSetting).
    const granted = on && (await chrome.permissions.request(MEET_SITE).catch(() => false));
    await setMeetPrompt(granted);
    if (on && !granted)
      toast.error('The browser did not give access, so the Google Meet prompt is off.');
  }

  // A tab recording runs on another tab. This one can take over, in the same video.
  async function moveHere() {
    if (tab?.id === undefined) return;
    setBusy(true);
    // The panel must not be in the picture of the tab that is about to be recorded.
    setPanelHidden(true);
    await new Promise((r) => setTimeout(r, 250));
    try {
      const res = await sendToBackground('switch-tab', { tabId: tab.id });
      if (res.ok) closePanel();
      else {
        setPanelHidden(false);
        toast.error(res.error ?? 'Could not switch the recording.');
      }
    } catch {
      setPanelHidden(false);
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
        {session.mode === 'tab' && tab?.id !== undefined && session.tabId !== tab.id && (
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3">
            <p className="text-sm">
              Recording another tab. It keeps going there until you move it.
            </p>
            <Button onClick={moveHere} disabled={busy}>
              <ArrowRightLeft />
              Record this tab instead
            </Button>
          </div>
        )}
        {session.micError && (
          <Alert className="rounded-2xl">
            <MicOff />
            <AlertTitle>Microphone not recorded</AlertTitle>
            <AlertDescription>
              <p>
                {session.micError === 'blocked'
                  ? 'The recorder is not allowed to use the microphone yet.'
                  : session.micError === 'lost'
                    ? 'The microphone was disconnected. Screeno keeps trying to reconnect it.'
                    : 'The microphone could not be opened.'}
              </p>
              {session.micError !== 'lost' && (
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
              )}
            </AlertDescription>
          </Alert>
        )}
        {session.cameraOn && session.mode !== 'camera' && (
          <p className="text-muted-foreground text-center text-xs">
            Drag the round camera on the page to move it.
          </p>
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

      {view === 'record' && welcomedReady && !welcomed ? (
        <Welcome onDone={() => void setWelcomed(true)} />
      ) : view === 'settings' ? (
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
              About {gbPerHour(quality)} GB per hour. Higher quality means bigger files and more
              CPU.
            </p>
            <p className="text-muted-foreground text-xs">
              <strong className="text-foreground font-medium">Tip:</strong> for the best, smoothest
              results use up to 1080p. 1440p and 4K need a fast computer.
            </p>
          </div>
          <div className="bg-card flex items-center justify-between gap-3 rounded-2xl border p-3 shadow-sm">
            <Label id="theme-label" className="text-sm font-medium">
              Appearance
            </Label>
            <div
              role="radiogroup"
              aria-label="Appearance"
              className="bg-muted flex w-fit rounded-full p-1"
            >
              {(
                [
                  ['system', 'System', Laptop],
                  ['light', 'Light', Sun],
                  ['dark', 'Dark', Moon],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={theme === value}
                  aria-label={label}
                  title={label}
                  onClick={() => void setTheme(value)}
                  className={`focus-visible:ring-ring/50 flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-[3px] ${
                    theme === value
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-foreground/70 hover:text-foreground'
                  }`}
                >
                  <Icon className="size-4" />
                </button>
              ))}
            </div>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <Label id="transcripts-label" className="text-sm font-medium">
                Transcribe automatically
              </Label>
              <button
                type="button"
                role="switch"
                aria-checked={autoTranscripts}
                aria-labelledby="transcripts-label"
                onClick={() => void setAutoTranscripts(!autoTranscripts)}
                className={`focus-visible:ring-ring/50 relative h-6 w-11 shrink-0 rounded-full outline-none transition-colors focus-visible:ring-[3px] ${
                  autoTranscripts ? 'bg-foreground' : 'bg-muted-foreground/40'
                }`}
              >
                <span
                  className={`bg-background absolute top-0.5 left-0.5 size-5 rounded-full shadow transition-transform ${
                    autoTranscripts ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>
            <p className="text-muted-foreground text-xs">
              Off: press Write the transcript on the recording page when you want one. Runs on your
              computer. Nothing is uploaded.
            </p>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <Label id="banner-label" className="text-sm font-medium">
                Show a banner on other tabs
              </Label>
              <button
                type="button"
                role="switch"
                aria-checked={tabBanner}
                aria-labelledby="banner-label"
                onClick={() => void toggleBanner(!tabBanner)}
                className={`focus-visible:ring-ring/50 relative h-6 w-11 shrink-0 rounded-full outline-none transition-colors focus-visible:ring-[3px] ${
                  tabBanner ? 'bg-foreground' : 'bg-muted-foreground/40'
                }`}
              >
                <span
                  className={`bg-background absolute top-0.5 left-0.5 size-5 rounded-full shadow transition-transform ${
                    tabBanner ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>
            <p className="text-muted-foreground text-xs">
              While a tab recording runs, other tabs show a small notice at the bottom. Turning it
              on asks the browser for access to all sites, only to show that notice. Off: the
              Screeno button changes instead.
            </p>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <Label id="meet-label" className="text-sm font-medium">
                Offer to record Google Meet
              </Label>
              <button
                type="button"
                role="switch"
                aria-checked={meetPrompt}
                aria-labelledby="meet-label"
                onClick={() => void toggleMeetPrompt(!meetPrompt)}
                className={`focus-visible:ring-ring/50 relative h-6 w-11 shrink-0 rounded-full outline-none transition-colors focus-visible:ring-[3px] ${
                  meetPrompt ? 'bg-foreground' : 'bg-muted-foreground/40'
                }`}
              >
                <span
                  className={`bg-background absolute top-0.5 left-0.5 size-5 rounded-full shadow transition-transform ${
                    meetPrompt ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>
            <p className="text-muted-foreground text-xs">
              Shows a small prompt when you open a meeting. Turning it on asks the browser for
              access to meet.google.com only. Tell the others before you record them.
            </p>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <div className="flex items-center justify-between gap-3">
              <Label id="countdown-label" className="text-sm font-medium">
                3-second countdown
              </Label>
              <button
                type="button"
                role="switch"
                aria-checked={countdown}
                aria-labelledby="countdown-label"
                onClick={() => void setCountdown(!countdown)}
                className={`focus-visible:ring-ring/50 relative h-6 w-11 shrink-0 rounded-full outline-none transition-colors focus-visible:ring-[3px] ${
                  countdown ? 'bg-foreground' : 'bg-muted-foreground/40'
                }`}
              >
                <span
                  className={`bg-background absolute top-0.5 left-0.5 size-5 rounded-full shadow transition-transform ${
                    countdown ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>
            <p className="text-muted-foreground text-xs">
              Counts 3, 2, 1 after you press Start, so you can get ready. Press the button again to
              cancel.
            </p>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <Label className="text-sm font-medium">Updates and help</Label>
            <p className="text-muted-foreground text-xs">
              Screeno does not update itself. New versions and what changed are on the releases
              page. Unzip over your old folder, then reload Screeno.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => void chrome.tabs.create({ url: `${REPO_URL}/releases/latest` })}
              >
                What's new
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  void setWelcomed(false);
                  setView('record');
                }}
              >
                Setup help
              </Button>
            </div>
          </div>
          <div className="bg-card flex flex-col gap-2 rounded-2xl border p-3 shadow-sm">
            <Label className="text-sm font-medium">Something wrong?</Label>
            <p className="text-muted-foreground text-xs">
              Nothing is sent by itself. You read the report on GitHub before you send it.
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={async () => {
                  await chrome.tabs.create({ url: issueUrl(await buildReport()) });
                }}
              >
                <LifeBuoy />
                Report a problem
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-full"
                aria-label="Copy details"
                title="Copy details"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(await buildReport());
                    toast.success('Details copied');
                  } catch {
                    toast.error('Could not copy.');
                  }
                }}
              >
                <Copy />
              </Button>
            </div>
          </div>
          <p className="text-muted-foreground text-center text-xs">Screeno {appVersion()}</p>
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
              {micOn && labelled && (
                <>
                  {testMic && (
                    <div
                      role="meter"
                      aria-label="Microphone level"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round((micLevel ?? 0) * 100)}
                      className="bg-muted h-2 w-14 shrink-0 overflow-hidden rounded-full"
                    >
                      <div
                        className="h-full rounded-full bg-emerald-600 transition-[width] duration-75"
                        style={{ width: `${Math.round((micLevel ?? 0) * 100)}%` }}
                      />
                    </div>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 rounded-full"
                    aria-label={testMic ? 'Stop microphone test' : 'Test microphone'}
                    aria-pressed={testMic}
                    title={testMic ? 'Stop testing' : 'Test microphone'}
                    onClick={() => setTestMic(!testMic)}
                  >
                    <AudioLines className={testMic ? 'text-emerald-600' : undefined} />
                  </Button>
                </>
              )}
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

            {camOn && mode !== 'camera' && (
              <p className="text-muted-foreground text-center text-xs">
                Your camera shows as a round video on the page. Drag it where you want it.
              </p>
            )}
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
              disabled={(starting && counting === null) || cannotCapture}
              onClick={counting === null ? start : () => (cancelCount.current = true)}
            >
              {counting !== null
                ? `Starting in ${counting}. Press to cancel`
                : starting && mode === 'screen'
                  ? 'Choose a screen'
                  : 'Start recording'}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
