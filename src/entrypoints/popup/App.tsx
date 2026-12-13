import { useCallback, useEffect, useState } from 'react';
import {
  AppWindow,
  Circle,
  Info,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Square,
  TriangleAlert,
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
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { LiveRegion } from '@/components/live-region';
import { isCapturableUrl } from '@/lib/capturable';
import { GB_PER_HOUR_ESTIMATE, formatBytes, formatElapsed } from '@/lib/format';
import { sendToBackground, type StartResult } from '@/lib/messages';
import { needsAttention } from '@/lib/recordings';
import { useRecordings, useSession, useSetting } from '@/lib/storage';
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

function useMicrophones() {
  const [mics, setMics] = useState<{ id: string; label: string }[]>([]);
  const [labelled, setLabelled] = useState(false);
  const refresh = useCallback(async () => {
    const all = await navigator.mediaDevices.enumerateDevices();
    const inputs = all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default');
    setLabelled(inputs.some((d) => d.label !== ''));
    const list = inputs.map((d) => ({ id: d.deviceId, label: d.label })).filter((d) => d.label);
    setMics(list);
    return list;
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return { mics, labelled, refresh };
}

function useShortcut() {
  const [key, setKey] = useState('Alt+Shift+R');
  useEffect(() => {
    chrome.commands.getAll().then((cmds) => {
      const s = cmds.find((c) => c.name === 'toggle-recording')?.shortcut;
      if (s) setKey(s);
    });
  }, []);
  return key;
}

export function App() {
  const [mode, setMode] = useSetting('mode');
  const [micId, setMicId] = useSetting('micDeviceId');
  const [session] = useSession();
  const [recordings] = useRecordings();
  const tab = useActiveTab();
  const { mics, labelled, refresh } = useMicrophones();
  const shortcut = useShortcut();
  // The permissions window selects a microphone once allowed. Reload the labelled list then.
  useEffect(() => {
    void refresh();
  }, [micId, refresh]);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<StartResult | null>(null);
  const [announce, setAnnounce] = useState('');
  const [micError, setMicError] = useState<string | null>(null);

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

  /**
   * Shows the browser's microphone prompt on the page you are on, through a tiny frame injected
   * with activeTab (the same idea as Screenity). The popup itself cannot show the prompt.
   * Browser pages cannot be injected into, so those fall back to a small window.
   */
  async function allowMicrophone() {
    setMicError(null);
    try {
      if (!tab?.id || !isCapturableUrl(tab.url)) throw new Error('no page');
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [chrome.runtime.getURL('mic-permission.html')],
        func: (src: string) => {
          document.getElementById('screeno-mic-frame')?.remove();
          const f = document.createElement('iframe');
          f.id = 'screeno-mic-frame';
          f.src = src;
          f.allow = 'microphone';
          f.style.cssText =
            'position:fixed;top:0;left:0;width:1px;height:1px;border:0;opacity:0.01;pointer-events:none;z-index:2147483647';
          const done = (e: MessageEvent) => {
            if (e.source !== f.contentWindow) return;
            window.removeEventListener('message', done);
            f.remove();
          };
          window.addEventListener('message', done);
          setTimeout(() => f.remove(), 120_000);
          document.documentElement.appendChild(f);
        },
      });
    } catch {
      // A browser page, or injection was refused: use a small window instead.
      void chrome.windows.create({
        url: chrome.runtime.getURL('permissions.html'),
        type: 'popup',
        width: 440,
        height: 360,
        focused: true,
      });
    }
  }

  // The injected frame reports back through session storage. Show a refusal here if still open.
  useEffect(() => {
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      const r = changes.micPermission?.newValue as { ok: boolean; error: string } | undefined;
      if (area !== 'session' || !r) return;
      if (r.ok) setMicError(null);
      else
        setMicError(
          r.error === 'NotFoundError'
            ? 'No microphone was found.'
            : 'The browser blocked the microphone. Allow it in the address bar or in Site settings, then try again.',
        );
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => chrome.storage.onChanged.removeListener(onChanged);
  }, []);

  async function start() {
    setBusy(true);
    setFailure(null);
    try {
      const res = await sendToBackground('start', {
        mode,
        micDeviceId: micIsKnown ? micId : '',
        tabId: tab?.id,
      });
      if (!res.ok && !res.cancelled) setFailure(res);
      if (res.ok) window.close();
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
      <main className="flex w-80 flex-col gap-4 p-4">
        <LiveRegion message={announce} />
        <header className="flex items-center justify-between">
          <h1 className="text-sm font-semibold">Screeno</h1>
          <Badge variant={paused ? 'secondary' : 'destructive'}>
            {paused ? 'Paused' : 'Recording'}
          </Badge>
        </header>
        <div className="flex items-center gap-3">
          <Circle
            aria-hidden
            className={`size-4 fill-destructive text-destructive ${paused ? 'opacity-40' : 'motion-safe:animate-pulse'}`}
          />
          <span className="text-2xl font-semibold tabular-nums">
            {formatElapsed(session.elapsedMs)}
          </span>
        </div>
        <dl className="text-muted-foreground grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt>Size on disk</dt>
          <dd className="text-foreground">{formatBytes(session.bytes)}</dd>
          <dt>Source</dt>
          <dd className="text-foreground">{session.mode === 'tab' ? 'Tab' : 'Screen'}</dd>
          <dt>Microphone</dt>
          <dd className="text-foreground">{session.micOn ? 'On' : 'Off'}</dd>
        </dl>
        {session.warning === 'low-disk' && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>Low disk space</AlertTitle>
            <AlertDescription className="text-destructive">
              Less than 2 GB is free. Recording stops at 500 MB.
            </AlertDescription>
          </Alert>
        )}
        {session.noSystemAudio && (
          <Alert>
            <Info />
            <AlertTitle>No system audio</AlertTitle>
            <AlertDescription>
              The browser did not offer system audio. Only the microphone is recorded.
            </AlertDescription>
          </Alert>
        )}
        <div className="flex gap-2">
          <Button variant="ghost" className="flex-1" onClick={act(paused ? 'resume' : 'pause')}>
            {paused ? <Play /> : <Pause />}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button variant="destructive" className="flex-1" onClick={act('stop')}>
            <Square />
            Stop
          </Button>
        </div>
      </main>
    );
  }

  const starting = busy || session?.status === 'starting';
  return (
    <main className="flex w-80 flex-col gap-4 p-4">
      <LiveRegion message={announce} />
      <header className="flex items-center justify-between">
        <h1 className="text-sm font-semibold">Screeno</h1>
        <Button variant="ghost" size="sm" onClick={openRecordingPage}>
          Recordings
        </Button>
      </header>

      <div className="flex flex-col gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={2}
          className="grid w-full grid-cols-2"
          value={mode}
          onValueChange={(v) => v && setMode(v as Mode)}
          aria-label="Record"
        >
          <ToggleGroupItem value="tab" className="h-auto w-full flex-col gap-1 py-3">
            <AppWindow className="size-5" />
            Tab
          </ToggleGroupItem>
          <ToggleGroupItem value="screen" className="h-auto w-full flex-col gap-1 py-3">
            <Monitor className="size-5" />
            Screen
          </ToggleGroupItem>
        </ToggleGroup>
        <p className="text-muted-foreground truncate text-center text-xs">
          {mode === 'tab' ? tab?.title || 'This tab' : 'Choose screen'}
        </p>
      </div>

      <div className="flex items-center gap-3 rounded-lg border p-3">
        {micIsKnown && micId ? (
          <Mic aria-hidden className="text-muted-foreground size-4 shrink-0" />
        ) : (
          <MicOff aria-hidden className="text-muted-foreground size-4 shrink-0" />
        )}
        <Label htmlFor="mic" className="sr-only">
          Microphone
        </Label>
        <Select
          value={micIsKnown && micId ? micId : NONE}
          onValueChange={(v) => {
            if (v === ALLOW) void allowMicrophone();
            else setMicId(v === NONE ? '' : v);
          }}
        >
          <SelectTrigger id="mic" className="w-full min-w-0" aria-label="Microphone">
            <SelectValue />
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
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Microphone not allowed</AlertTitle>
          <AlertDescription className="text-destructive">
            <p>{micError}</p>
          </AlertDescription>
        </Alert>
      )}

      {cannotCapture && (
        <Alert>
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
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Recording did not start</AlertTitle>
          <AlertDescription className="text-destructive">
            <p>{failure.error}</p>
          </AlertDescription>
        </Alert>
      )}

      {heldAlert}

      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs">
          1080p - about {GB_PER_HOUR_ESTIMATE} GB per hour
        </p>
        <div className="flex items-center gap-3">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                size="lg"
                className="flex-1"
                disabled={starting || cannotCapture}
                onClick={start}
              >
                {starting && mode === 'screen' ? 'Choose a screen' : 'Start recording'}
              </Button>
            </TooltipTrigger>
            <TooltipContent>Hotkey {shortcut} starts and stops a tab recording</TooltipContent>
          </Tooltip>
          <span className="text-muted-foreground text-xs">{shortcut}</span>
        </div>
      </div>
    </main>
  );
}
