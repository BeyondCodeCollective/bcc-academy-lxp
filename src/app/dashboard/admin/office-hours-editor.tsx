"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash as Trash2 } from "@phosphor-icons/react";
import { saveTrackOverview } from "./actions-tracks";
import type { OfficeHour, ScheduleItemType } from "@/lib/programs/types";
import { fieldInput, buttonClass, microLabel, SaveIndicator } from "@/components/ui";

type Props = {
  trackSlug: string;
  programSlug: string;
  initial: OfficeHour[];
};

const BLANK: OfficeHour = {
  date: "",
  time: "",
  title: "",
  description: "",
  joinUrl: "",
  dialIn: "",
  type: "office-hours",
};

const TYPE_OPTIONS: { value: ScheduleItemType; label: string }[] = [
  { value: "office-hours", label: "Office Hours" },
  { value: "mass", label: "MASS" },
  { value: "speaker", label: "Guest Speaker" },
  { value: "event", label: "Event" },
];

// Editable office hours / live sessions for a course. Saves the whole list as
// the `office_hours` override on track_overrides (empty list = none shown,
// overriding the TS config). Works for office hours OR live class times — the
// shape is the same (a dated session with a title, time, link, and dial-in).
export function OfficeHoursEditor({ trackSlug, programSlug, initial }: Props) {
  const router = useRouter();
  const [rows, setRows] = useState<OfficeHour[]>(() =>
    initial.map((o) => ({ ...BLANK, ...o })),
  );
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  // Unsaved edits. Keeps Save reachable after the last row is removed (an
  // empty list still has to be saved to clear the schedule).
  const [dirty, setDirty] = useState(false);

  const update = (i: number, field: keyof OfficeHour, value: string) => {
    setDirty(true);
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [field]: value } : r)));
  };
  const add = () => {
    setDirty(true);
    setRows((prev) => [...prev, { ...BLANK }]);
  };
  const remove = (i: number) => {
    setDirty(true);
    setRows((prev) => prev.filter((_, idx) => idx !== i));
  };

  async function save() {
    setState("saving");
    // Drop blank rows (need at least a title or date); strip empty optionals.
    const cleaned: OfficeHour[] = rows
      .filter((r) => r.title.trim() || r.date.trim())
      .map((r) => ({
        date: r.date.trim(),
        time: r.time.trim(),
        title: r.title.trim(),
        description: r.description.trim(),
        type: r.type ?? "office-hours",
        ...(r.joinUrl?.trim() ? { joinUrl: r.joinUrl.trim() } : {}),
        ...(r.dialIn?.trim() ? { dialIn: r.dialIn.trim() } : {}),
      }));
    try {
      await saveTrackOverview(trackSlug, { office_hours: cleaned }, programSlug);
      setState("saved");
      setDirty(false);
      router.refresh();
      setTimeout(() => setState("idle"), 2000);
    } catch (e) {
      console.error("[OfficeHoursEditor] save failed:", e);
      setState("error");
    }
  }

  // Nothing scheduled and nothing pending: one quiet line, not a card.
  if (rows.length === 0 && !dirty) {
    return (
      <section className="flex items-center justify-between gap-3 px-1">
        <p className="text-sm text-ink-faint">
          <span className="font-medium text-ink-soft">Schedule</span> · No sessions yet
        </p>
        <button type="button" onClick={add} className={buttonClass("ghost", "sm")}>
          <Plus size={13} aria-hidden /> Add
        </button>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h3 className={microLabel}>
            Schedule
          </h3>
          <p className="mt-1 text-xs text-ink-soft">
            Shown on the course overview. Add office hours, guest speakers, or
            any other one-off session — each with a date, time, join link, and
            dial-in.
          </p>
        </div>
        <button type="button" onClick={add} className={buttonClass("ghost", "sm")}>
          <Plus size={13} aria-hidden /> Add
        </button>
      </div>

      {rows.length > 0 && (
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={i} className="panel-form space-y-3 p-4">
              <div className="flex items-start gap-3">
                <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-4">
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-ink-soft">Type</span>
                    <select
                      value={r.type ?? "office-hours"}
                      onChange={(e) => update(i, "type", e.target.value)}
                      className={fieldInput}
                    >
                      {TYPE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-ink-soft">Date</span>
                    <input type="date" value={r.date} onChange={(e) => update(i, "date", e.target.value)} className={fieldInput} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-ink-soft">Time</span>
                    <input type="text" value={r.time} onChange={(e) => update(i, "time", e.target.value)} placeholder="1pm EST (10am PT)" className={fieldInput} />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-ink-soft">Title</span>
                    <input type="text" value={r.title} onChange={(e) => update(i, "title", e.target.value)} placeholder="AI Office Hours" className={fieldInput} />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => remove(i)}
                  aria-label="Remove session"
                  className="mt-5 shrink-0 rounded-lg p-1.5 text-ink-faint transition-colors hover:bg-paper-tint hover:text-ink"
                >
                  <Trash2 size={15} aria-hidden />
                </button>
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-ink-soft">Description</span>
                <textarea value={r.description} onChange={(e) => update(i, "description", e.target.value)} rows={2} placeholder="What this session is for…" className={fieldInput} />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-ink-soft">Join link (optional)</span>
                  <input type="text" value={r.joinUrl ?? ""} onChange={(e) => update(i, "joinUrl", e.target.value)} placeholder="https://meet.google.com/…" className={fieldInput} />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-ink-soft">Dial-in (optional)</span>
                  <input type="text" value={r.dialIn ?? ""} onChange={(e) => update(i, "dialIn", e.target.value)} placeholder="(US) +1 … · PIN: …" className={fieldInput} />
                </label>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Save actions live bottom-right of the form — the one submit placement. */}
      <div className="flex items-center justify-end gap-3">
        <SaveIndicator state={state} />
        <button
          type="button"
          onClick={save}
          disabled={state === "saving"}
          className={buttonClass("secondary", "sm")}
        >
          {state === "saving" ? "Saving…" : "Save schedule"}
        </button>
      </div>
    </section>
  );
}
