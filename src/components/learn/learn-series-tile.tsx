import Link from "next/link";
import { thumbUrl, type LibrarySeries } from "@/lib/library/data";

// One video series on the public Learn page: the plain tile from the old wearebcc.org Learn page.
// 16:9 thumbnail, mono topic line, display title, blurb. The whole tile is the link.
export function LearnSeriesTile({ s, href }: { s: LibrarySeries; href: string }) {
  const total = s.videos.length;
  const thumb = s.videos[0] ? thumbUrl(s.videos[0]) : null;
  return (
    <li>
      <Link href={href} data-learn-tile>
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img data-learn-thumb src={thumb} alt="" loading="lazy" />
        ) : (
          <span data-learn-thumb className="font-mono">[ {s.platform} ]</span>
        )}
        <span className="font-mono" data-learn-topic>{s.platform} · {total} {total === 1 ? "video" : "videos"}</span>
        <span className="font-display" data-learn-tile-title>{s.title}</span>
        {s.description && <span data-learn-tile-blurb>{s.description}</span>}
      </Link>
    </li>
  );
}
