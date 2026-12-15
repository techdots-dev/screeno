import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Check,
  Copy,
  FolderOpen,
  List,
  Pencil,
  Settings,
  Play,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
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
import { TranscriptView } from '@/components/transcript-view';
import { StatusBadge } from '@/components/status-badge';
import { cleanFileName, formatBytes, formatElapsed } from '@/lib/format';
import { previewFile as openPreview } from '@/lib/preview';
import { sendToBackground } from '@/lib/messages';
import { getFileByName } from '@/lib/opfs';
import { needsAttention } from '@/lib/recordings';
import { Input } from '@/components/ui/input';
import { clock, findInTranscript, recordingMatches } from '@/lib/transcripts';
import { copyFilePath } from '@/lib/file-path';
import { useHistory, useRecordings, useTranscripts } from '@/lib/storage';
import { privateFileName, type HistoryEntry, type RecordingMeta } from '@/lib/types';

const date = (t: number) => new Date(t).toLocaleString();
const PAGE_SIZE = 8;

/** Client side paging for the lists. Clamps the page when items are removed. */
function usePaged<T>(items: T[]) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return {
    rows: items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE),
    page: current,
    pages,
    setPage,
  };
}

function Pager({
  page,
  pages,
  setPage,
}: {
  page: number;
  pages: number;
  setPage: (n: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between pt-2">
      <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
        <ChevronLeft />
        Previous
      </Button>
      <span className="text-muted-foreground text-sm" aria-live="polite">
        Page {page + 1} of {pages}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pages - 1}
        onClick={() => setPage(page + 1)}
      >
        Next
        <ChevronRight />
      </Button>
    </nav>
  );
}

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

function DeleteAllButton({
  label,
  title,
  description,
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  onConfirm: () => void;
}) {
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
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{label}</AlertDialogAction>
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

/** The video's name, with a pencil to rename the file in Downloads once it is saved. */
function Title({ meta }: { meta: RecordingMeta }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const canRename = meta.status === 'saved' && meta.downloadId !== undefined;
  const base = meta.name.replace(/\.[^.]+$/, '');
  const begin = () => {
    setText(base);
    setEditing(true);
  };
  const commit = async () => {
    if (busy) return;
    if (!cleanFileName(text, meta.ext)) return void toast.error('Type a name for the video.');
    setBusy(true);
    const res = await sendToBackground('rename-recording', { id: meta.id, name: text });
    setBusy(false);
    if (res.ok) {
      setEditing(false);
      toast.success('Renamed in Downloads');
    } else toast.error(res.error ?? 'Could not rename.');
  };
  if (!editing) {
    return (
      <div className="flex items-center gap-1">
        <h2 className="text-base font-semibold break-all">{meta.name}</h2>
        {canRename && (
          <Button variant="ghost" size="icon" aria-label="Rename video" onClick={begin}>
            <Pencil />
          </Button>
        )}
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        void commit();
      }}
    >
      <input
        autoFocus
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setEditing(false)}
        aria-label="Video name"
        maxLength={120}
        disabled={busy}
        className="bg-background focus-visible:ring-ring h-9 w-64 rounded-md border px-2 text-base font-semibold outline-none focus-visible:ring-2"
      />
      <span className="text-muted-foreground text-sm">.{meta.ext}</span>
      <Button type="submit" variant="ghost" size="icon" aria-label="Save name" disabled={busy}>
        <Check />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Cancel rename"
        disabled={busy}
        onClick={() => setEditing(false)}
      >
        <X />
      </Button>
    </form>
  );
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
          <Title meta={meta} />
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
          variant="outline"
          disabled={meta.status !== 'saved' || meta.downloadId === undefined}
          onClick={() => void copyFilePath(meta.downloadId)}
        >
          <Copy />
          Copy file path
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
      <TranscriptView
        id={meta.id}
        baseName={meta.name.replace(/\.[^.]+$/, '')}
        onSeek={(t) => {
          const v = document.querySelector('video');
          if (!v) return;
          v.currentTime = t;
          void v.play().catch(() => {});
        }}
      />
    </section>
  );
}

function HeldList({ items }: { items: RecordingMeta[] }) {
  const { rows, page, pages, setPage } = usePaged(items);
  if (items.length === 0) return null;
  return (
    <div>
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>Recording</TableHead>
            <TableHead className="w-36">Status</TableHead>
            <TableHead className="w-48 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="whitespace-normal">
                <p className="font-medium break-words">{r.name}</p>
                <p className="text-muted-foreground text-xs">
                  {date(r.createdAt)} - {formatBytes(r.bytes)}
                </p>
              </TableCell>
              <TableCell>
                <StatusBadge status={r.status} />
              </TableCell>
              <TableCell>
                <div className="flex flex-wrap justify-end gap-2">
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
      <Pager page={page} pages={pages} setPage={setPage} />
    </div>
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

async function previewFile(downloadId: number) {
  if (!(await openPreview(downloadId))) toast.error('The file is no longer in Downloads.');
}

/** Opens the transcript of a saved recording in a window, when it has one. */
function TranscriptButton({ entry }: { entry: HistoryEntry }) {
  const [all] = useTranscripts();
  const t = all[entry.id];
  if (!t || t.status === 'none') return null;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Transcript"
          title={
            t.status === 'idle'
              ? 'Write the transcript'
              : t.status === 'done'
                ? 'Transcript'
                : 'Transcript (being written)'
          }
        >
          <FileText />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>{entry.name}</AlertDialogTitle>
          <AlertDialogDescription className="sr-only">
            The words spoken in this recording.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <TranscriptView id={entry.id} baseName={entry.name.replace(/\.[^.]+$/, '')} />
        <AlertDialogFooter>
          <AlertDialogCancel>Close</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function HistoryTable({ items: all }: { items: HistoryEntry[] }) {
  const [query, setQuery] = useState('');
  const [transcripts] = useTranscripts();
  const items = all.filter((h) =>
    recordingMatches(h.name, transcripts[h.id]?.segments ?? [], query),
  );
  const { rows, page, pages, setPage } = usePaged(items);
  const exists = useExists(rows);
  if (all.length === 0) {
    return (
      <p className="text-muted-foreground">
        No recordings yet. Finished recordings go to your Downloads folder.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search names and what was said"
        aria-label="Search recordings"
      />
      {items.length === 0 && <p className="text-muted-foreground">Nothing matches that.</p>}
      <Table className="table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead>Recording</TableHead>
            <TableHead className="w-36">File</TableHead>
            <TableHead className="w-52 text-right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((h) => {
            const there = exists[h.downloadId] ?? true;
            return (
              <TableRow key={h.id}>
                <TableCell className="whitespace-normal">
                  <p className="font-medium break-words">{h.name}</p>
                  <p className="text-muted-foreground text-xs">
                    {date(h.createdAt)} - {formatElapsed(h.durationMs)} - {formatBytes(h.bytes)}
                  </p>
                  {query.trim() !== '' &&
                    (() => {
                      const hit = findInTranscript(transcripts[h.id]?.segments ?? [], query);
                      return hit ? (
                        <p className="text-muted-foreground mt-1 text-xs">
                          <span className="tabular-nums">{clock(hit.start)}</span> {hit.text.trim()}
                        </p>
                      ) : null;
                    })()}
                </TableCell>
                <TableCell>
                  <Badge variant={there ? 'secondary' : 'outline'}>
                    {there ? 'In Downloads' : 'Moved or deleted'}
                  </Badge>
                </TableCell>
                <TableCell>
                  <div className="flex justify-end gap-1">
                    <TranscriptButton entry={h} />
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Preview"
                      title="Preview video"
                      disabled={!there}
                      onClick={() => previewFile(h.downloadId)}
                    >
                      <Play />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Show in folder"
                      title="Show in folder"
                      disabled={!there}
                      onClick={() => sendToBackground('show-in-folder', { id: h.id })}
                    >
                      <FolderOpen />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Copy file path"
                      title="Copy file path"
                      disabled={!there}
                      onClick={() => void copyFilePath(h.downloadId)}
                    >
                      <Copy />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Remove from list"
                      title="Remove from list. The file stays in Downloads."
                      onClick={() =>
                        sendToBackground('remove-history', { id: h.id, deleteFile: false })
                      }
                    >
                      <X />
                    </Button>
                    {there && (
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label="Delete file"
                            title="Delete file from Downloads"
                          >
                            <Trash2 />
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
      <Pager page={page} pages={pages} setPage={setPage} />
    </div>
  );
}

export function App() {
  const id = new URLSearchParams(location.search).get('id');
  const [recordings, ready] = useRecordings();
  const [history] = useHistory();
  const meta = id ? recordings.find((r) => r.id === id) : undefined;
  const [deleted, setDeleted] = useState(false);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 px-6 pt-6 pb-16">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">{id ? 'Recording' : 'Recordings'}</h1>
        {id && (
          <div className="flex gap-2">
            <Button variant="outline" asChild>
              <a href={chrome.runtime.getURL('recording.html')}>
                <List />
                All recordings
              </a>
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                void chrome.windows.create({
                  url: chrome.runtime.getURL('panel.html?view=settings'),
                  type: 'popup',
                  width: 340,
                  height: 680,
                  focused: true,
                })
              }
            >
              <Settings />
              Settings
            </Button>
          </div>
        )}
      </div>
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
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">Needs attention</h2>
                <DeleteAllButton
                  label="Delete all"
                  title="Delete all kept recordings?"
                  description="The copies kept by Screeno are removed. Files already saved to Downloads are not touched."
                  onConfirm={() => sendToBackground('delete-all-held', {})}
                />
              </div>
              <HeldList items={recordings.filter(needsAttention)} />
            </section>
          )}
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Recorded with Screeno</h2>
              {history.length > 0 && (
                <DeleteAllButton
                  label="Delete all files"
                  title={`Delete ${history.length} ${history.length === 1 ? 'file' : 'files'} from Downloads?`}
                  description="Every recording in this list is deleted from your Downloads folder and removed from the list. This cannot be undone."
                  onConfirm={() => sendToBackground('delete-all-files', {})}
                />
              )}
            </div>
            <HistoryTable items={history} />
          </section>
        </>
      )}
    </main>
  );
}
