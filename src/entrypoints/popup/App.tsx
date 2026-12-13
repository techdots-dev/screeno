import { Button } from '@/components/ui/button';

export function App() {
  return (
    <main className="flex w-80 flex-col gap-4 p-4">
      <h1 className="text-sm font-semibold">Screeno</h1>
      <Button>Start recording</Button>
    </main>
  );
}
