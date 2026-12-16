import type { LibraryVideo } from "@/lib/library/data";

// Plays one video by provider. Adding a provider is a new case here plus its host in the CSP
// (next.config.ts); a swap between existing providers is only a data update (docs/library.md).
export function VideoPlayer({ video }: { video: LibraryVideo }) {
  const frame = "absolute inset-0 h-full w-full";
  if (video.provider === "file") {
    return (
      <video src={video.source} poster={video.thumbnail_url ?? undefined} controls playsInline preload="metadata" className={`${frame} bg-black`} title={video.title} />
    );
  }
  const src =
    video.provider === "mux"
      ? `https://player.mux.com/${encodeURIComponent(video.source)}`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.source)}?rel=0&modestbranding=1`;
  return (
    <iframe
      src={src}
      title={video.title}
      className={frame}
      allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}
