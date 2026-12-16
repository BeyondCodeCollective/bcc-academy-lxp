"use client";

import { useState } from "react";
import { setWatched } from "@/lib/library/actions";

// Mark / unmark a video as watched. The label flips once the save has finished, instead of waiting
// for the server re-render: that payload can lose a race with the router's own link prefetches
// (seen in CI under load) and leave the old label on screen after the save succeeded.
export function WatchedToggle({ videoId, watched: serverWatched }: { videoId: string; watched: boolean }) {
  const [watched, setLocal] = useState(serverWatched);
  const [seen, setSeen] = useState(serverWatched);
  if (serverWatched !== seen) {
    // A fresh value from the server wins over the local guess.
    setSeen(serverWatched);
    setLocal(serverWatched);
  }
  return (
    <form action={async (fd) => { await setWatched(fd); setLocal(!watched); }}>
      <input type="hidden" name="videoId" value={videoId} />
      <input type="hidden" name="watched" value={String(!watched)} />
      <button
        type="submit"
        aria-pressed={watched}
        className={`inline-flex min-h-11 items-center px-5 font-mono text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)] ${watched ? "border border-ink text-ink hover:bg-[var(--paper-tint)]" : "bg-ink text-white hover:bg-[var(--primary)]"}`}
      >
        {watched ? "Watched. Undo" : "Mark as watched"}
      </button>
    </form>
  );
}
