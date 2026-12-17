"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { LibraryVideo } from "@/lib/library/data";

// Plays one video by provider. Adding a provider is a new case here plus its host in the CSP
// (next.config.ts); a swap between existing providers is only a data update (docs/library.md).
//
// The step panel seeks the player through PlayerSeekProvider: the player registers how to seek
// for its provider, the panel just calls seek(seconds). A player that cannot seek is ignored.

type Seek = (seconds: number) => void;
const SeekContext = createContext<{ seek: Seek; register: (fn: Seek | null) => void }>({ seek: () => {}, register: () => {} });

export function PlayerSeekProvider({ children }: { children: React.ReactNode }) {
  const fn = useRef<Seek | null>(null);
  const seek = useCallback<Seek>((s) => fn.current?.(s), []);
  const register = useCallback((f: Seek | null) => { fn.current = f; }, []);
  const value = useMemo(() => ({ seek, register }), [seek, register]);
  return <SeekContext.Provider value={value}>{children}</SeekContext.Provider>;
}

export const usePlayerSeek = () => useContext(SeekContext).seek;

type YTPlayer = { seekTo(s: number, allowSeekAhead: boolean): void; playVideo(): void };
type YTApi = { Player: new (el: HTMLIFrameElement, opts: { events: { onReady: () => void } }) => YTPlayer };
declare global { interface Window { YT?: YTApi; onYouTubeIframeAPIReady?: () => void } }

let ytApi: Promise<YTApi | null> | null = null;
function loadYouTubeApi(): Promise<YTApi | null> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  ytApi ??= new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); resolve(window.YT ?? null); };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.async = true;
    s.onerror = () => { ytApi = null; resolve(null); };
    document.head.appendChild(s);
  });
  return ytApi;
}

export function VideoPlayer({ video }: { video: LibraryVideo }) {
  const { register } = useContext(SeekContext);
  const frame = "absolute inset-0 h-full w-full";
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const fileRef = useRef<HTMLVideoElement>(null);
  const [muxStart, setMuxStart] = useState(0);

  useEffect(() => {
    if (video.provider === "file") {
      register((s) => { const el = fileRef.current; if (el) { el.currentTime = s; void el.play().catch(() => {}); } });
      return () => register(null);
    }
    if (video.provider === "mux") {
      // Mux's embed has no scripting handle here: reload it at the start time instead.
      register((s) => setMuxStart(Math.max(0, Math.floor(s))));
      return () => register(null);
    }
    let cancelled = false;
    let player: YTPlayer | null = null;
    void loadYouTubeApi().then((yt) => {
      if (cancelled || !yt || !iframeRef.current) return;
      player = new yt.Player(iframeRef.current, { events: { onReady: () => register((s) => { player?.seekTo(s, true); player?.playVideo(); }) } });
    });
    return () => { cancelled = true; register(null); };
  }, [video.provider, video.source, register]);

  if (video.provider === "file") {
    return (
      <video ref={fileRef} src={video.source} poster={video.thumbnail_url ?? undefined} controls playsInline preload="metadata" className={`${frame} bg-black`} title={video.title} />
    );
  }
  const src =
    video.provider === "mux"
      ? `https://player.mux.com/${encodeURIComponent(video.source)}${muxStart ? `?start-time=${muxStart}` : ""}`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.source)}?rel=0&modestbranding=1&enablejsapi=1`;
  return (
    <iframe
      ref={iframeRef}
      key={src}
      src={src}
      title={video.title}
      className={frame}
      allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
