"use client";

import { useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import {
  listLibraryPhotosAction,
  type LibraryPickerPhoto,
} from "@/app/dashboard/admin/landing/actions";

// One photo picker for every editor that chooses an image: the landing page
// builder (hero, logo, partners, instructor) and the course editor (cover).
// A form calls the hook once and places `button(key)` next to its image field
// and `panel(key, onPick)` below it, so one form can host several pickers
// while only one is open at a time.

const inputClass =
  "w-full rounded-lg border border-rule bg-white px-3 py-2 text-sm text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]";

function Panel({ onPick }: { onPick: (url: string) => void }) {
  const [photos, setPhotos] = useState<LibraryPickerPhoto[]>([]);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Drops answers that arrive after a newer search started.
  const latest = useRef(0);

  async function load(nextPage: number, q: string) {
    const id = ++latest.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listLibraryPhotosAction(nextPage, q);
      if (id !== latest.current) return;
      setPhotos((prev) => (nextPage === 1 ? res.photos : [...prev, ...res.photos]));
      setPage(res.page);
      setPages(res.pages);
      setTotal(res.total);
    } catch {
      if (id === latest.current) setError("Could not load the library. Please try again.");
    } finally {
      if (id === latest.current) setLoading(false);
    }
  }

  // First page on open, then a debounced restart on each search edit.
  useEffect(() => {
    const t = setTimeout(() => void load(1, query), query ? 300 : 0);
    return () => clearTimeout(t);
  }, [query]);

  return (
    <div className="mt-3 space-y-3 rounded-lg border border-ink/10 p-3">
      <input
        type="search"
        aria-label="Search the library"
        placeholder="Search by description or tag"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        className={inputClass}
      />
      {error ? (
        <p className="text-xs text-red-600">{error}</p>
      ) : photos.length === 0 ? (
        <p className="text-xs text-ink-soft">
          {loading ? "Loading photos…" : "No photos match that search."}
        </p>
      ) : (
        <>
          <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 lg:grid-cols-4">
            {photos.map((ph) => (
              <button
                key={ph.id}
                type="button"
                title={ph.description ?? undefined}
                aria-label={ph.description ?? "Library photo"}
                onClick={() => onPick(ph.url)}
                className="overflow-hidden rounded-md border border-ink/10 bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--primary)]"
              >
                {/* Plain img of a small rendition: see libraryThumbUrl. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={ph.thumbUrl}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="aspect-[4/3] w-full object-cover"
                />
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs text-ink-soft">
            <span>
              {photos.length} of {total}
            </span>
            {page < pages && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void load(page + 1, query)}
                className={buttonClass("secondary", "sm")}
              >
                {loading ? "Loading…" : "Show more"}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function useLibraryPicker() {
  const [openKey, setOpenKey] = useState<string | null>(null);

  function button(key: string) {
    return (
      <button
        type="button"
        aria-expanded={openKey === key}
        className={`${buttonClass("secondary", "sm")} shrink-0`}
        onClick={() => setOpenKey(openKey === key ? null : key)}
      >
        Choose from library
      </button>
    );
  }

  function panel(key: string, onPick: (url: string) => void) {
    if (openKey !== key) return null;
    return (
      <Panel
        onPick={(url) => {
          onPick(url);
          setOpenKey(null);
        }}
      />
    );
  }

  return { button, panel };
}
