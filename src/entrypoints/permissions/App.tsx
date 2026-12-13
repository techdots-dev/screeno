import { useEffect, useState } from 'react';
import { Camera, Mic, TriangleAlert } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { LiveRegion } from '@/components/live-region';
import { setLocal } from '@/lib/storage';

const CAMERA = new URLSearchParams(location.search).get('kind') === 'camera';
const NOUN = CAMERA ? 'Camera' : 'Microphone';

type State = 'idle' | 'granted' | 'blocked';

/** A visible page, because an offscreen document cannot show a permission prompt. */
export function App() {
  const [state, setState] = useState<State>('idle');

  async function allow() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        CAMERA ? { video: true } : { audio: true },
      );
      stream.getTracks().forEach((t) => t.stop());
      // Labels appear once allowed. Pick the first microphone so the popup is ready to record.
      const first = (await navigator.mediaDevices.enumerateDevices()).find(
        (d) =>
          d.kind === (CAMERA ? 'videoinput' : 'audioinput') && d.deviceId !== 'default' && d.label,
      );
      if (first) await setLocal(CAMERA ? 'cameraDeviceId' : 'micDeviceId', first.deviceId);
      setState('granted');
      setTimeout(() => window.close(), 1500);
    } catch {
      setState('blocked');
    }
  }

  // Ask straight away: the visible page is what lets the browser show its prompt.
  useEffect(() => {
    void allow();
  }, []);

  return (
    <main className="mx-auto flex max-w-md flex-col gap-4 p-6">
      <LiveRegion message={state === 'granted' ? `${NOUN} allowed` : ''} />
      <Card>
        <CardHeader>
          <CardTitle>{NOUN}</CardTitle>
          <CardDescription>
            {CAMERA
              ? 'The camera is optional. Allow it to show yourself in recordings. Nothing leaves your computer.'
              : 'The microphone is optional. Allow it to mix your voice into recordings. Nothing leaves your computer.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {state === 'granted' && (
            <p className="text-sm">{NOUN} allowed. This window will close.</p>
          )}
          {state === 'blocked' && (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>{NOUN} is blocked</AlertTitle>
              <AlertDescription className="text-destructive">
                <p>
                  Open your browser settings, go to Privacy and security, Site settings, {NOUN}, and
                  remove Screeno from the blocked list. Then try again.
                </p>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
        <CardFooter>
          <Button onClick={allow} disabled={state === 'granted'}>
            {CAMERA ? <Camera /> : <Mic />}
            Allow {NOUN.toLowerCase()}
          </Button>
        </CardFooter>
      </Card>
    </main>
  );
}
