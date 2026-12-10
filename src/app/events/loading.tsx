// Skeleton while the directory query runs. Same grid as the real page so nothing jumps.
export default function EventsLoading() {
  return (
    <div className="min-h-screen bg-white" aria-busy="true" aria-label="Loading events">
      <div className="h-56 bg-[var(--events-hero,var(--paper-tint))] sm:h-64" />
      <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <li key={i} className="animate-pulse overflow-hidden rounded-2xl bg-paper-tint/60">
              <div className="aspect-[16/9] bg-paper-tint" />
              <div className="space-y-3 p-5">
                <div className="h-5 w-3/4 rounded bg-paper-tint" />
                <div className="h-4 w-1/2 rounded bg-paper-tint" />
                <div className="h-6 w-2/3 rounded-full bg-paper-tint" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
