import { Button } from '@/components/ui/button';

/** First-run guide: the few things outside Screeno that decide whether the first recording works. */
export function Welcome({ onDone }: { onDone: () => void }) {
  const open = (url: string) => void chrome.tabs.create({ url });
  return (
    <div className="bg-muted/40 flex flex-col gap-3 p-4">
      <h2 className="text-base font-semibold">Before you record</h2>
      <ol className="flex flex-col gap-3 text-sm">
        <li>
          <strong className="font-medium">Pin Screeno.</strong> Click the puzzle-piece icon next to
          the address bar, then the pin beside Screeno, so its button stays visible.
        </li>
        <li>
          <strong className="font-medium">Save without a window.</strong> Turn off “Ask where to
          save each file before downloading”, so videos land in Downloads by themselves.
          <div className="mt-1.5">
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => open('chrome://settings/downloads')}
            >
              Open download settings
            </Button>
          </div>
        </li>
        <li>
          <strong className="font-medium">On a Mac, for Screen mode.</strong> System Settings,
          Privacy and Security, Screen Recording: switch your browser on, then quit and reopen it.
          Tab and Camera modes do not need this.
        </li>
        <li>
          <strong className="font-medium">If the browser warns about developer mode</strong> when it
          starts, press Cancel. Screeno stays on.
        </li>
        <li>
          <strong className="font-medium">Shortcuts.</strong> Alt+Shift+R starts or stops.
          Alt+Shift+P pauses or resumes.
        </li>
      </ol>
      <Button className="h-11 w-full rounded-full" onClick={onDone}>
        Got it
      </Button>
    </div>
  );
}
