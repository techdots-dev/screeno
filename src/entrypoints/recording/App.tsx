import { useEffect, useRef, useState } from 'react';
import { Download, FolderOpen, Trash2, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { LiveRegion } from '@/components/live-region';
import { StatusBadge } from '@/components/status-badge';
import { formatBytes, formatElapsed } from '@/lib/format';
import { sendToBackground } from '@/lib/messages';
import { getFileByName } from '@/lib/opfs';
import { needsAttention } from '@/lib/recordings';
import { useHistory, useRecordings } from '@/lib/storage';
import { privateFileName, type HistoryEntry, type RecordingMeta } from '@/lib/types';

const date = (t: number) => new Date(t).toLocaleString();

function DeleteButton({ onConfirm, label = 'Delete' }: { onConfirm: () => void; label?: string }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Trash2 />
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this recording?</AlertDialogTitle>
          <AlertDialogDescription>
            The copy kept by Screeno is removed. A file already saved to Downloads is not touched.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Plays the file straight from the private file system, so it works while the save runs. */
function Player({ meta }: { meta: RecordingMeta }) {
  const [src, setSrc] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const ready = meta.status !== 'recording';
  useEffect(() => {
    if (!ready) return;
    let url: string | null = null;
    let alive = true;
    getFileByName(privateFileName(meta)).then((f) => {
      if (!alive) return;
      if (!f) return setMissing(true);
      url = URL.createObjectURL(f);
      setSrc(url);
    });
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
    // Reload only when the file identity changes, not on every status change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.id, ready]);
  if (missing) {
    return (
      <p className="text-muted-foreground text-sm">
        The kept copy is gone. Use the file in Downloads.
      </p>
    );
  }
  return (
    <video
      controls
      src={src ?? undefined}
      aria-label="Recording player"
      className="bg-muted aspect-video w-full rounded-lg border"
    />
  );
}

function useDownloadProgress(meta: RecordingMeta | undefined) {
  const [pct, setPct] = useState(0);
  const downloadId = meta?.downloadId;
  const saving = meta?.status === 'saving';
  const total = useRef(meta?.bytes ?? 0);
  total.current = meta?.bytes ?? 0;
  useEffect(() => {
    if (!saving || downloadId === undefined) return;
    const t = setInterval(async () => {
      const [item] = await chrome.downloads.search({ id: downloadId });
      if (!item) return;
      const size = item.totalBytes > 0 ? item.totalBytes : total.current;
      if (size > 0) setPct(Math.min(100, Math.round((item.bytesReceived / size) * 100)));
    }, 500);
    return () => clearInterval(t);
  }, [saving, downloadId]);
  return saving ? pct : 0;
}

function RecordingView({ meta, onDeleted }: { meta: RecordingMeta; onDeleted: () => void }) {
  const pct = useDownloadProgress(meta);
  const [announce, setAnnounce] = useState('');
  useEffect(() => {
    if (meta.status === 'saved') setAnnounce('Saved to Downloads');
    else if (meta.status === 'failed') setAnnounce('Save failed');
    else if (meta.status === 'saving') setAnnounce('Saving to Downloads');
  }, [meta.status]);

  const save = async () => {
    const res = await sendToBackground('save-recording', { id: meta.id });
    if (!res.ok) toast.error(res.error ?? 'Could not save.');
  };
  return (
    <section className="flex flex-col gap-4">
      <LiveRegion message={announce} />
      <Player meta={meta} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{meta.name}</h2>
          <p className="text-muted-foreground text-sm">
            {date(meta.createdAt)} - {formatElapsed(meta.durationMs)} - {formatBytes(meta.bytes)}
          </p>
        </div>
        <StatusBadge status={meta.status} />
      </div>
      {meta.status === 'saving' && (
        <div className="flex flex-col gap-1">
          <Progress value={pct} aria-label="Saving to Downloads" />
          <p className="text-muted-foreground text-sm">Saving to Downloads</p>
        </div>
      )}
      {meta.status === 'saved' && <p className="text-sm">Saved to Downloads.</p>}
      {meta.status === 'failed' && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Save failed</AlertTitle>
          <AlertDescription className="text-destructive">
            {meta.error ?? 'The download did not finish.'} Try again.
          </AlertDescription>
        </Alert>
      )}
      {meta.status === 'no-space' && (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>Not enough free space</AlertTitle>
          <AlertDescription className="text-destructive">
            Saving needs {formatBytes(meta.neededBytes ?? meta.bytes)} free. Free up space, then
            save.
          </AlertDescription>
        </Alert>
      )}
      {meta.status === 'interrupted' && (
        <Alert>
          <TriangleAlert />
          <AlertTitle>This recording was interrupted</AlertTitle>
          <AlertDescription>
            The browser quit while recording. At most the last few seconds are missing.
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={meta.status !== 'saved' || meta.downloadId === undefined}
          onClick={() => sendToBackground('show-in-folder', { id: meta.id })}
        >
          <FolderOpen />
          Show in folder
        </Button>
        <Button
          variant={meta.status === 'saved' ? 'outline' : 'default'}
          disabled={meta.status === 'saving' || meta.status === 'recording'}
          onClick={save}
        >
          <Download />
          {meta.status === 'interrupted'
            ? 'Recover and save'
            : meta.status === 'failed'
              ? 'Retry'
              : 'Save again'}
        </Button>
        <DeleteButton
          onConfirm={async () => {
            await sendToBackground('delete-recording', { id: meta.id });
            onDeleted();
          }}
        />
      </div>
    </section>
  );
}

function HeldList({ items }: { items: RecordingMeta[] }) {
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground">
        No recordings kept. Finished recordings go to your Downloads folder.
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Size</TableHead>
          <TableHead>Status</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="font-medium">{r.name}</TableCell>
            <TableCell>{date(r.createdAt)}</TableCell>
            <TableCell>{formatBytes(r.bytes)}</TableCell>
            <TableCell>
              <StatusBadge status={r.status} />
            </TableCell>
            <TableCell>
              <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" asChild>
                  <a href={`?id=${r.id}`}>Play</a>
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    sendToBackground('save-recording', { id: r.id }).then(
                      (res) => !res.ok && toast.error(res.error ?? 'Could not save.'),
                    )
                  }
                >
                  {r.status === 'interrupted' ? 'Recover and save' : 'Save'}
                </Button>
                <DeleteButton
                  onConfirm={() => sendToBackground('delete-recording', { id: r.id })}
                />
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** Whether the file still exists in Downloads. The user may have moved or deleted it. */
function useExists(entries: HistoryEntry[]) {
  const [exists, setExists] = useState<Record<number, boolean>>({});
  const key = entries.map((e) => e.downloadId).join(',');
  useEffect(() => {
    let alive = true;
    Promise.all(
      entries.map(async (e) => {
        const [item] = await chrome.downloads.search({ id: e.downloadId });
        return [e.downloadId, Boolean(item?.exists)] as const;
      }),
    ).then((pairs) => alive && setExists(Object.fromEntries(pairs)));
    return () => {
      alive = false;
    };
    // `key` stands in for the list identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return exists;
}

function HistoryTable({ items }: { items: HistoryEntry[] }) {
  const exists = useExists(items);
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground">
        No recordings yet. Finished recordings go to your Downloads folder.
      </p>
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Length</TableHead>
          <TableHead>Size</TableHead>
          <TableHead>File</TableHead>
          <TableHead className="text-right">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((h) => {
          const there = exists[h.downloadId] ?? true;
          return (
            <TableRow key={h.id}>
              <TableCell className="font-medium">{h.name}</TableCell>
              <TableCell>{date(h.createdAt)}</TableCell>
              <TableCell>{formatElapsed(h.durationMs)}</TableCell>
              <TableCell>{formatBytes(h.bytes)}</TableCell>
              <TableCell>
                <Badge variant={there ? 'secondary' : 'outline'}>
                  {there ? 'In Downloads' : 'Moved or deleted'}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!there}
                    onClick={() => sendToBackground('show-in-folder', { id: h.id })}
                  >
                    <FolderOpen />
                    Show in folder
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      sendToBackground('remove-history', { id: h.id, deleteFile: false })
                    }
                  >
                    <X />
                    Remove from list
                  </Button>
                  {there && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="outline" size="sm">
                          <Trash2 />
                          Delete file
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete this file from Downloads?</AlertDialogTitle>
                          <AlertDialogDescription>
                            {h.name} is deleted from your Downloads folder. This cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() =>
                              sendToBackground('remove-history', { id: h.id, deleteFile: true })
                            }
                          >
                            Delete file
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function App() {
  const id = new URLSearchParams(location.search).get('id');
  const [recordings, ready] = useRecordings();
  const [history] = useHistory();
  const meta = id ? recordings.find((r) => r.id === id) : undefined;
  const [deleted, setDeleted] = useState(false);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <h1 className="text-lg font-semibold">{id ? 'Recording' : 'Recordings'}</h1>
      {deleted ? (
        <p className="text-muted-foreground">Recording deleted.</p>
      ) : !ready ? null : id ? (
        meta ? (
          <RecordingView meta={meta} onDeleted={() => setDeleted(true)} />
        ) : (
          <p className="text-muted-foreground">
            This recording is no longer kept. If it finished, it is in your Downloads folder.
          </p>
        )
      ) : (
        <>
          {recordings.some(needsAttention) && (
            <section className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">Needs attention</h2>
              <HeldList items={recordings.filter(needsAttention)} />
            </section>
          )}
          <section className="flex flex-col gap-3">
            <h2 className="text-base font-semibold">Recorded with Screeno</h2>
            <HistoryTable items={history} />
          </section>
        </>
      )}
    </main>
  );
}
