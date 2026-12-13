/** Announces only discrete events (start, pause, stop, save), never the ticking timer. */
export function LiveRegion({ message }: { message: string }) {
  return (
    <div aria-live="polite" role="status" className="sr-only">
      {message}
    </div>
  );
}
