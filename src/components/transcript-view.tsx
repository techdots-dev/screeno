import { useEffect, useState } from 'react';
import { Copy, Download, FileText, RotateCw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Progress } from '@/components/ui/progress';
import { sendToBackground } from '@/lib/messages';
import { useSetting, useTranscripts } from '@/lib/storage';
import { LANGUAGES } from '@/lib/transcribe-protocol';
import { clock, etaLabel, toPlain, toSrt, toText, toVtt } from '@/lib/transcripts';
import type { Segment } from '@/lib/types';

function saveAs(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function copyTranscript(segments: Segment[]) {
  try {
    await navigator.clipboard.writeText(toPlain(segments));
    toast.success('Transcript copied');
  } catch {
    toast.error('Could not copy. Select the text and copy it.');
  }
}

/** Counts down to the estimated finish time, once a second. */
function useSecondsLeft(etaAt?: number): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (etaAt === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [etaAt]);
  return etaAt === undefined ? undefined : Math.max(0, (etaAt - now) / 1000);
}

/** The transcript of one recording: progress while it is written, then the text with times. */
export function TranscriptView({
  id,
  baseName,
  onSeek,
}: {
  id: string;
  /** File name without extension, used for downloads. */
  baseName: string;
  onSeek?: (seconds: number) => void;
}) {
  const [all, ready] = useTranscripts();
  const [language, setLanguage] = useSetting('transcriptLanguage');
  const t = all[id];
  const left = useSecondsLeft(t?.etaAt);
  if (!ready || !t) return null;

  return (
    <section aria-label="Transcript" className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">Transcript</h2>

      {t.status === 'idle' && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-muted-foreground text-sm">
            Turn what was said into text. It is written on your computer, and nothing is uploaded.
            The first time, Screeno downloads a speech model (about 140 MB) once.
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`lang-${id}`} className="text-sm font-medium">
              Language spoken
            </Label>
            <Select
              value={language === '' ? 'browser' : language}
              onValueChange={(v) => void setLanguage(v === 'browser' ? '' : v)}
            >
              <SelectTrigger id={`lang-${id}`} aria-label="Language spoken" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="browser">Same as my browser</SelectItem>
                <SelectItem value="auto">Detect automatically</SelectItem>
                {LANGUAGES.map(([code, label]) => (
                  <SelectItem key={code} value={code}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-muted-foreground text-xs">
              Choosing the language gives better words than letting Screeno guess, especially with
              an accent.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void sendToBackground('transcribe-request', { id, language: language })}
          >
            <FileText />
            Write the transcript
          </Button>
        </div>
      )}

      {(t.status === 'waiting' || t.status === 'working') && (
        <div className="flex flex-col gap-1" role="status">
          <Progress
            value={t.status === 'working' ? Math.round(t.progress * 100) : 0}
            aria-label="Writing the transcript"
          />
          <p className="text-muted-foreground text-sm">
            Writing the transcript
            {t.status === 'working' && t.progress > 0 ? `, ${Math.round(t.progress * 100)}%` : ''}
            {t.status === 'working' && left !== undefined ? `, ${etaLabel(left)}` : ''}. You can
            close this page. It keeps going.
          </p>
        </div>
      )}

      {t.status === 'none' && (
        <p className="text-muted-foreground text-sm">No speech was found in this recording.</p>
      )}

      {t.status === 'failed' && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-muted-foreground text-sm">
            The transcript could not be made yet. Screeno tries again on its own.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void sendToBackground('transcribe-request', { id })}
          >
            <RotateCw />
            Try now
          </Button>
        </div>
      )}

      {t.segments.length > 0 && (
        <>
          {t.status === 'done' && (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => void copyTranscript(t.segments)}>
                <Copy />
                Copy text
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => saveAs(`${baseName}.txt`, toText(t.segments), 'text/plain')}
              >
                <Download />
                .txt
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => saveAs(`${baseName}.srt`, toSrt(t.segments), 'application/x-subrip')}
              >
                <Download />
                .srt
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => saveAs(`${baseName}.vtt`, toVtt(t.segments), 'text/vtt')}
              >
                <Download />
                .vtt
              </Button>
            </div>
          )}
          <ol className="flex max-h-96 flex-col gap-1 overflow-y-auto rounded-lg border p-2 text-sm">
            {t.segments.map((s, i) => (
              <li key={`${i}-${s.start}`} className="flex gap-3">
                {onSeek ? (
                  <button
                    type="button"
                    onClick={() => onSeek(s.start)}
                    className="text-muted-foreground hover:text-foreground w-14 shrink-0 text-left tabular-nums underline-offset-2 hover:underline"
                    aria-label={`Jump to ${clock(s.start)}`}
                  >
                    {clock(s.start)}
                  </button>
                ) : (
                  <span className="text-muted-foreground w-14 shrink-0 tabular-nums">
                    {clock(s.start)}
                  </span>
                )}
                <span className="select-text">{s.text}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
