import { ArrowRight, CheckCircle, Circle } from "@phosphor-icons/react/dist/ssr";
import { wrapUpRemaining, type WrapUpItem } from "@/lib/assessment/wrap-up";

/**
 * One card for everything a finished learner has left. Items check off as they
 * are done; with nothing left it is the plain certificate link.
 */
export function WrapUpCard({ items }: { items: WrapUpItem[] }) {
  const left = wrapUpRemaining(items);
  const title =
    left === 0
      ? "You earned your Certificate of Completion"
      : `Wrap up: ${left} ${left === 1 ? "thing" : "things"} left`;

  return (
    <section className="panel p-4 sm:p-5" aria-label="Wrap up">
      <h2 className="text-sm font-bold text-ink">{title}</h2>
      <ul className="mt-1 divide-y divide-rule">
        {items.map((item) => (
          <li key={item.key}>
            <a
              href={item.href}
              {...(item.key === "certificate"
                ? { target: "_blank", rel: "noopener noreferrer" }
                : {})}
              className="group flex items-center gap-3 py-3"
            >
              {item.done ? (
                <CheckCircle size={20} weight="fill" className="shrink-0 text-green-600" aria-hidden />
              ) : (
                <Circle size={20} className="shrink-0 text-ink-faint" aria-hidden />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">
                  {item.label}
                  <span className="sr-only">{item.done ? " (done)" : " (to do)"}</span>
                </span>
                <span className="block text-xs text-ink-soft">{item.hint}</span>
              </span>
              <ArrowRight
                size={16}
                className="shrink-0 text-ink-faint transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
