"use client";

// "Ask Claude" panel for admin course pages. Master tier only (the layout only
// renders it for them and the API checks again). Keeps nothing in the browser
// except whether the panel is open.

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { ChatCircleDots, X } from "@phosphor-icons/react";

type Row = { label: string; current: string; next: string };
type Card = { title: string; rows: Row[]; note?: string; token: string };
type Reply = { reply?: string; card?: Card; offerBoard?: string; error?: string };
type Msg =
  | { from: "me"; text: string }
  | { from: "ai"; text: string; offerBoard?: string }
  | { from: "ai"; card: Card; state: "open" | "done" | "cancelled" };

const OPEN_KEY = "admin-edit-chat-open";

// Keyed by course so each course starts a fresh conversation.
export function AdminEditChat() {
  const course = useSearchParams().get("tab");
  return <Panel key={course ?? ""} course={course} />;
}

function Panel({ course }: { course: string | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      // Read after mount so server and client markup match.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOpen(sessionStorage.getItem(OPEN_KEY) === "1");
    } catch {}
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(OPEN_KEY, open ? "1" : "0");
    } catch {}
  }, [open]);
  // Block body on purpose: React calls whatever an effect returns as its cleanup on close. A
  // browser extension that wraps scrollIntoView and returns a Promise made that a "not a
  // function" crash into the error page.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs, open]);

  if (!pathname.startsWith("/dashboard/admin")) return null;

  async function call(body: Record<string, unknown>): Promise<Reply> {
    try {
      const res = await fetch("/api/admin/edit-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, courseSlug: course }),
      });
      return (await res.json()) as Reply;
    } catch {
      return { reply: "I couldn't reach the server. Nothing was changed." };
    }
  }

  const push = (m: Msg) => setMsgs((p) => [...p, m]);
  const asMsg = (r: Reply): Msg =>
    r.card ? { from: "ai", card: r.card, state: "open" } : { from: "ai", text: r.reply ?? r.error ?? "Something went wrong.", offerBoard: r.offerBoard };

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const message = text.trim();
    if (!message || busy) return;
    setText("");
    push({ from: "me", text: message });
    setBusy(true);
    push(asMsg(await call({ action: "propose", message })));
    setBusy(false);
  }

  async function confirm(i: number, token: string) {
    setBusy(true);
    const r = await call({ action: "confirm", token });
    setMsgs((p) => p.map((m, j) => (j === i && "card" in m ? { ...m, state: "done" as const } : m)));
    push(asMsg(r));
    setBusy(false);
  }

  async function board(title: string) {
    setBusy(true);
    push(asMsg(await call({ action: "board", title })));
    setBusy(false);
  }

  return (
    <div className="fixed bottom-40 right-4 z-40 sm:bottom-16">
      {open && (
        <section
          aria-label="Ask Claude to edit this course"
          className="panel absolute bottom-full right-0 mb-2 flex max-h-[70vh] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden shadow-xl"
        >
          <header className="flex items-center justify-between border-b border-rule-soft px-3 py-2.5">
            <p className="text-xs font-semibold text-ink">Ask Claude</p>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="text-ink-faint hover:text-ink">
              <X size={16} />
            </button>
          </header>
          <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3 text-sm text-ink" aria-live="polite">
            {!course && <p className="text-ink-soft">Open a course in the admin and I can edit its name, description, professor, session topics and dates, announcements, or hide it.</p>}
            {course && msgs.length === 0 && <p className="text-ink-soft">Tell me what to change on this course. I show you the before and after, and nothing changes until you confirm.</p>}
            {msgs.map((m, i) =>
              m.from === "me" ? (
                <p key={i} className="ml-8 rounded-lg bg-surface-soft px-3 py-2">{m.text}</p>
              ) : "card" in m ? (
                <div key={i} className="rounded-lg border border-rule p-3">
                  <p className="font-semibold">{m.card.title}</p>
                  {m.card.rows.map((r) => (
                    <div key={r.label} className="mt-2 text-xs">
                      <p className="font-medium text-ink-soft">{r.label}</p>
                      <p className="text-ink-faint line-through">{r.current}</p>
                      <p className="text-ink">{r.next}</p>
                    </div>
                  ))}
                  {m.card.note && <p className="mt-2 text-xs text-ink-faint">{m.card.note}</p>}
                  {m.state === "open" ? (
                    <div className="mt-3 flex gap-2">
                      <button type="button" disabled={busy} onClick={() => confirm(i, m.card.token)} className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50">
                        Confirm
                      </button>
                      <button type="button" onClick={() => setMsgs((p) => p.map((x, j) => (j === i && "card" in x ? { ...x, state: "cancelled" as const } : x)))} className="rounded-md border border-rule px-3 py-1.5 text-xs font-semibold text-ink">
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-ink-faint">{m.state === "done" ? "Confirmed" : "Cancelled, nothing changed"}</p>
                  )}
                </div>
              ) : (
                <div key={i}>
                  <p className="whitespace-pre-wrap">{m.text}</p>
                  {m.offerBoard && (
                    <button type="button" disabled={busy} onClick={() => board(m.offerBoard!)} className="mt-2 text-xs font-semibold text-primary hover:underline">
                      Add it to the board Inbox
                    </button>
                  )}
                </div>
              ),
            )}
            <div ref={end} />
          </div>
          <form onSubmit={send} className="flex gap-2 border-t border-rule-soft p-2">
            <label htmlFor="edit-chat-input" className="sr-only">What should change?</label>
            <input
              id="edit-chat-input"
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!course}
              maxLength={1500}
              placeholder="Rename the course to ..."
              className="min-w-0 flex-1 rounded-md border border-rule bg-white px-2.5 py-2 text-sm text-ink"
            />
            <button type="submit" disabled={busy || !course || !text.trim()} className="rounded-md bg-ink px-3 text-xs font-semibold text-white disabled:opacity-50">
              {busy ? "..." : "Send"}
            </button>
          </form>
        </section>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-rule bg-white px-3 py-2 text-xs font-semibold text-ink shadow-sm hover:bg-paper-tint-soft"
      >
        <ChatCircleDots size={16} />
        Ask Claude
      </button>
    </div>
  );
}
