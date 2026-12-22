"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Sparkle, X } from "@phosphor-icons/react";

// Ask LXP: the admin assistant. A labeled button in the header opens a docked
// panel. The server decides what can be asked. A change shows up as a confirm
// card and only runs when the person presses Confirm; Undo sits on the result.

type Table = { title: string; columns: string[]; rows: (string | number)[][]; notes?: string[]; csvFile?: string; csvPlain?: boolean };
type Card = {
  id: string;
  title: string;
  rows: { label: string; current: string; next: string }[];
  note?: string;
  people?: string[];
  rowCount: number;
  needsSecondConfirm: boolean;
  irreversible: boolean;
};
type CardState =
  | { phase: "ask" }
  | { phase: "second" }
  | { phase: "working" }
  | { phase: "done"; message: string; canUndo: boolean }
  | { phase: "closed"; message: string };
type Turn = {
  question: string;
  reply?: string;
  table?: Table | null;
  cards?: Card[];
  link?: { href: string; label: string } | null;
  error?: boolean;
};

const STARTERS = [
  "What are the survey results for my courses?",
  "Where are learners located, by course and state?",
  "How many people signed up for each course?",
  "Why can't a learner log in? I'll give you their email.",
];

// Show a screenful in the panel; the CSV always carries every row.
const PREVIEW_ROWS = 50;

// A column is numeric when every cell is a number or looks like one (12, 40%, 3.5).
function numericColumns(t: Table): boolean[] {
  return t.columns.map((_, ci) => t.rows.length > 0 && t.rows.every((r) => typeof r[ci] === "number" || /^-?[\d,.]+%?$/.test(String(r[ci] ?? "").trim())));
}

function csvFor(t: Table): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Notes ride along so a saved export still says what it counted and which filters applied.
  const notes = t.notes?.length && !t.csvPlain ? [[], ...t.notes.map((n) => [n])] : [];
  return [t.columns, ...t.rows, ...notes].map((r) => r.map(esc).join(",")).join("\n");
}

function downloadCsv(t: Table) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csvFor(t)], { type: "text/csv" }));
  a.download = t.csvFile ?? `${t.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function AnswerTable({ table }: { table: Table }) {
  const numeric = numericColumns(table);
  const shown = table.rows.slice(0, PREVIEW_ROWS);
  return (
    <div className="mb-2">
      <div className="overflow-auto rounded-[10px] border border-rule">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              {table.columns.map((c, ci) => (
                <th key={ci} className={`whitespace-nowrap border-b border-rule px-3 py-1.5 text-xs font-medium text-ink-faint ${numeric[ci] ? "text-right" : "text-left"}`}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, ri) => (
              <tr key={ri} className="[&:last-child>td]:border-b-0">
                {r.map((c, ci) => (
                  <td key={ci} className={`border-b border-rule px-3 py-1.5 ${numeric[ci] ? "text-right tabular-nums" : ""}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.rows.length > shown.length && (
        <p className="mt-1 text-xs text-ink-faint">
          Showing {shown.length} of {table.rows.length}. The CSV has all of them.
        </p>
      )}
      {!!table.notes?.length && (
        <div className="mt-1.5 rounded-lg bg-paper px-2.5 py-1.5 text-xs text-ink-soft">
          <p className="font-medium text-ink">What I counted</p>
          <ul className="mt-0.5 space-y-0.5">
            {table.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ActionCardView({ card }: { card: Card }) {
  const [state, setState] = useState<CardState>({ phase: "ask" });
  const [error, setError] = useState("");

  async function send(op: "confirm" | "cancel" | "undo") {
    setError("");
    const before = state;
    setState({ phase: "working" });
    try {
      const res = await fetch("/api/admin/ask/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: card.id, op }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; status?: string; message?: string; canUndo?: boolean };
      const message = json.message ?? "Something went wrong. Check the admin before trying again.";
      if (json.status === "needs_second_confirm") return setState({ phase: "second" });
      if (json.ok && json.status === "executed") return setState({ phase: "done", message, canUndo: json.canUndo === true });
      if (json.ok) return setState({ phase: "closed", message });
      // Refused or failed: the card cannot run again, so say why and stop.
      // A failed undo can be retried: some people may have been put back already.
      if (op === "undo" && (json.status === "failed" || json.status === "refused")) return setState({ phase: "done", message, canUndo: json.status === "failed" });
      if (json.status === "refused" || json.status === "failed") return setState({ phase: "closed", message });
      setError(message);
      setState(before);
    } catch {
      setError("I could not reach the server. Nothing was confirmed. Try again.");
      setState(before);
    }
  }

  const busy = state.phase === "working";
  const people = card.people ?? [];
  const finished = state.phase === "done" || state.phase === "closed";
  return (
    <div className="mb-2 rounded-lg border border-rule bg-paper">
      <div className="border-b border-rule px-3 py-2">
        <p className="font-semibold">{card.title}</p>
        <p className="text-xs text-ink-faint">{card.rowCount === 1 ? "1 row changes" : `${card.rowCount} rows change`}</p>
      </div>
      <div className="space-y-1 px-3 py-2">
        {card.rows.map((r, i) => (
          <p key={i}>
            <span className="text-ink-soft">{r.label}: </span>
            {r.current ? <span className="text-ink-faint">{r.current} to </span> : null}
            <span className="font-medium">{r.next}</span>
          </p>
        ))}
        {people.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-ink-soft">
              {people.length < card.rowCount ? `Show who (${people.length} of ${card.rowCount})` : `Show who (${people.length})`}
            </summary>
            <ul className="mt-1 max-h-60 space-y-0.5 overflow-y-auto">
              {people.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </details>
        )}
        {card.note && <p className="text-xs text-ink-faint">{card.note}</p>}
        {card.irreversible && state.phase !== "done" && state.phase !== "closed" && <p className="text-xs font-medium text-ink-soft">This cannot be undone.</p>}
      </div>
      <div className="border-t border-rule px-3 py-2">
        {finished && (
          <div role="status" aria-live="polite">
            <p className={state.phase === "closed" ? "text-ink-soft" : ""}>{state.message}</p>
            {state.phase === "done" && state.canUndo && (
              <button type="button" onClick={() => send("undo")} className="mt-2 h-8 rounded-lg border border-rule px-3 font-semibold hover:bg-surface-soft">
                Undo
              </button>
            )}
          </div>
        )}
        {state.phase === "second" && (
          <p className="mb-2 font-medium" role="alert">
            This changes {card.rowCount} rows. Confirm once more to run it.
          </p>
        )}
        {!finished && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => send("confirm")}
              className="h-8 rounded-lg bg-primary px-3 font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
            >
              {busy ? "Working..." : state.phase === "second" ? `Confirm all ${card.rowCount}` : "Confirm"}
            </button>
            <button type="button" disabled={busy} onClick={() => send("cancel")} className="h-8 rounded-lg border border-rule px-3 font-semibold hover:bg-surface-soft disabled:opacity-50">
              Cancel
            </button>
          </div>
        )}
        {error && <p className="mt-2 text-red-700" role="alert">{error}</p>}
      </div>
    </div>
  );
}

export function AskLxp() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [top, setTop] = useState(0);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Cmd/Ctrl+K opens the panel. Several AskLxp instances can be mounted (phone
  // and desktop bars); only the one whose button is visible responds.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && trigger.current?.offsetParent) {
        e.preventDefault();
        openPanel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  }, [turns]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setText("");
    setBusy(true);
    const idx = turns.length;
    setTurns((t) => [...t, { question: q }]);
    let next: Partial<Turn>;
    try {
      const res = await fetch("/api/admin/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const json = (await res.json().catch(() => ({}))) as { reply?: string; error?: string; table?: Table | null; link?: Turn["link"]; cards?: Card[] };
      next = res.ok
        ? { reply: json.reply, table: json.table, link: json.link, cards: json.cards }
        : { reply: json.reply ?? json.error ?? "Something went wrong. Try again.", error: true };
    } catch {
      next = { reply: "I could not reach the server. Try again.", error: true };
    }
    setTurns((t) => t.map((x, i) => (i === idx ? { ...x, ...next } : x)));
    setBusy(false);
  }

  function openPanel() {
    // The panel starts under the header, wherever that header sits.
    const hdr = trigger.current?.closest("header");
    setTop(hdr ? Math.max(0, Math.round(hdr.getBoundingClientRect().bottom)) : 0);
    setOpen(true);
  }

  return (
    <>
      <button
        type="button"
        ref={trigger}
        onClick={openPanel}
        aria-label="Ask LXP"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-white transition-colors hover:bg-primary-hover focus-visible:outline-offset-2"
      >
        <Sparkle size={16} weight="fill" aria-hidden />
        Ask LXP
      </button>
      {open && createPortal(
        // Portaled to body: the header is sticky and clips fixed children to its own box.
        <section
          role="dialog"
          aria-label="Ask LXP"
          style={{ top }}
          className="fixed bottom-0 right-0 z-50 flex w-full min-h-0 flex-col border-l border-rule bg-white text-ink shadow-xl sm:w-[400px]"
        >
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-rule px-3 font-bold">
            <Sparkle size={16} weight="fill" className="text-primary" aria-hidden />
            Your LXP assistant
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="ml-auto rounded-md p-1.5 text-ink-soft hover:bg-surface-soft">
              <X size={16} weight="bold" aria-hidden />
            </button>
          </div>
          <div ref={scroller} className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-2.5 text-sm">
            {turns.length === 0 && (
              <div>
                <p className="mb-1 text-xs text-ink-faint">Try asking</p>
                <div className="flex flex-col gap-0.5">
                  {STARTERS.map((s) => (
                    <button key={s} type="button" onClick={() => ask(s)} className="rounded-md px-2 py-1.5 text-left hover:bg-surface-soft">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {turns.map((t, i) => (
              <div key={i}>
                <p className="mb-2 inline-block max-w-full rounded-[10px_10px_2px_10px] bg-surface-soft px-2.5 py-1.5">{t.question}</p>
                {t.reply === undefined ? (
                  <p className="text-ink-faint">Looking...</p>
                ) : (
                  <div className={t.error ? "text-red-700" : ""}>
                    <p className="mb-2">{t.reply}</p>
                    {t.table && <AnswerTable table={t.table} />}
                    {t.cards?.map((c) => <ActionCardView key={c.id} card={c} />)}
                    <div className="flex flex-wrap items-center gap-2">
                      {t.table && (
                        <button type="button" onClick={() => downloadCsv(t.table!)} className="h-8 rounded-lg bg-primary px-3 font-semibold text-white hover:bg-primary-hover">
                          Download CSV
                        </button>
                      )}
                      {t.link && (
                        <Link href={t.link.href} onClick={() => setOpen(false)} className="inline-flex h-8 items-center rounded-lg bg-primary px-3 font-semibold text-white hover:bg-primary-hover">
                          {t.link.label}
                        </Link>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask(text);
            }}
            className="mx-3 mb-2 mt-1 flex h-11 shrink-0 items-center gap-2 rounded-[10px] border border-rule pl-3 pr-1.5 focus-within:border-primary"
          >
            <input
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={400}
              placeholder="Ask a question"
              className="min-w-0 flex-1 bg-transparent outline-none"
            />
            <button type="submit" disabled={busy || !text.trim()} className="rounded-md bg-primary px-2.5 py-1.5 font-semibold text-white disabled:opacity-50">
              Ask
            </button>
          </form>
          <div className="shrink-0 border-t border-rule bg-paper px-3 py-1.5 text-xs text-ink-faint">
            <p>Nothing changes until you press Confirm, and most changes have Undo. Questions and changes are logged.</p>
          </div>
        </section>,
        document.body,
      )}
    </>
  );
}
