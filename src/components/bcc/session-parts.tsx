import Link from "next/link";
import { initials } from "@/lib/bcc-session";

// Pieces of the BCC session page. Flat cards, 1px ink borders, square corners, no shadows.
// Only rendered on BCC hosts; BGC pages never import this file's output.

export type StripItem = { label: string; href: string; done: boolean; current: boolean };

/** S1..Sn, small and light: the current one carries a short underline, done ones read darker than the rest.
 *  On desktop it rides the breadcrumb row at the right; on phones it sits under the crumbs. */
export function SessionStrip({ items, label, ariaLabel }: { items: StripItem[]; label: string; ariaLabel: string }) {
  return (
    <nav
      aria-label={ariaLabel}
      data-bcc-strip
      className="mt-3 flex flex-wrap items-center gap-1 lg:absolute lg:right-[clamp(20px,4vw,48px)] lg:top-[-42px] lg:mt-0"
    >
      <span className="font-mono mr-1.5 text-[0.6875rem] text-[var(--bcc-gray-600)]">{label}</span>
      {items.map((s) => (
        <Link
          key={s.href}
          href={s.href}
          scroll={false}
          aria-current={s.current ? "step" : undefined}
          className={`font-mono grid h-7 min-w-7 place-items-center border px-1 text-[0.6875rem] no-underline hover:border-black hover:text-black ${
            s.current
              ? "border-transparent font-medium text-black underline decoration-[var(--bcc-cobalt)] decoration-2 underline-offset-[5px]"
              : s.done
                ? "border-black/30 text-black"
                : "border-black/30 text-[var(--bcc-gray-600)]"
          }`}
        >
          {s.label}
        </Link>
      ))}
    </nav>
  );
}

/** Topics once, as a quiet line in body type. */
export function TopicLine({ topics }: { topics: string[] }) {
  if (!topics.length) return null;
  return (
    <p data-bcc-topics className="mt-3 max-w-[68ch] text-[0.9375rem] leading-snug text-[var(--bcc-gray-700)]">
      <span className="font-medium text-black">Covers:</span> {topics.join(", ")}
    </p>
  );
}

export function Takeaways({ items }: { items: string[] }) {
  if (!items.length) return null;
  return (
    <section data-bcc-takeaways aria-label="Key takeaways" className="mt-8">
      <h2 className="font-display mb-4 text-3xl sm:text-4xl">Key takeaways</h2>
      <ol className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2">
        {items.map((t, i) => (
          <li key={i} className="flex min-h-0 flex-col justify-between gap-3 border border-black bg-white p-5 sm:min-h-[150px]">
            <b className="font-display text-[3.5rem] leading-[0.85] text-[var(--bcc-cobalt)]">{String(i + 1).padStart(2, "0")}</b>
            <p className="m-0 text-[1.0625rem] leading-snug">{t}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** Date, status and instructor in one ruled row under the video; the CTA sits at the end. */
export function SessionDetailsRow({
  dateText,
  badge,
  instructor,
  meta,
  action,
}: {
  dateText: string | null;
  badge: { text: string; tone: "done" | "live" | "quiet" } | null;
  instructor: string | null;
  meta: string | null;
  action: React.ReactNode;
}) {
  return (
    <div
      data-bcc-session-row
      className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-y border-black py-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="font-mono text-[0.8125rem] uppercase tracking-wide text-[var(--bcc-gray-700)]">
          {dateText ?? "Self-paced"}
        </span>
        {badge && (
          <span
            className={`font-mono border border-black px-2 py-0.5 text-[0.8125rem] uppercase tracking-wide ${
              badge.tone === "live" ? "bg-black text-[var(--bcc-lemon)]" : badge.tone === "done" ? "bg-[var(--bcc-lemon)]" : "bg-white"
            }`}
          >
            {badge.text}
          </span>
        )}
        {meta && <span className="font-mono text-[0.8125rem] uppercase tracking-wide">{meta}</span>}
      </div>
      {instructor && (
        <div className="flex items-center gap-3">
          <span aria-hidden className="font-mono grid h-10 w-10 shrink-0 place-items-center border border-black bg-[var(--bcc-cream-warm)] text-sm">
            {initials(instructor)}
          </span>
          <div className="leading-tight">
            <div className="font-medium">{instructor}</div>
            <div className="font-mono text-[0.75rem] uppercase tracking-wide text-[var(--bcc-gray-700)]">Instructor</div>
          </div>
        </div>
      )}
      {action && <div className="w-full sm:ml-auto sm:w-auto">{action}</div>}
    </div>
  );
}

/** The session description at a reading measure; the full text stays behind "More". */
export function SessionDescription({ lead, moreHtml }: { lead: string; moreHtml: string | null }) {
  if (!lead) return null;
  return (
    <div data-bcc-session-description className="mt-5 flex max-w-[70ch] flex-col gap-1.5">
      <p className="text-base leading-relaxed text-[var(--bcc-gray-700)]">{lead}</p>
      {moreHtml && (
        <details className="group">
          <summary className="font-mono inline-flex min-h-[32px] cursor-pointer list-none items-center text-[0.8125rem] underline underline-offset-4 hover:text-[var(--bcc-cobalt)] [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">More</span>
            <span className="hidden group-open:inline">Less</span>
          </summary>
          <div
            className="prose mt-2 max-w-none text-base leading-relaxed text-ink prose-a:text-[var(--bcc-cobalt)]"
            dangerouslySetInnerHTML={{ __html: moreHtml }}
          />
        </details>
      )}
    </div>
  );
}
