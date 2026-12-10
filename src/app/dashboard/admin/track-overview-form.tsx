"use client";

import { startTransition, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { saveTrackOverview } from "./actions";
import type { TrackOverviewPatch } from "@/lib/admin-core/track-overview";
import { Field, fieldInput, microLabel, SaveIndicator, type SaveState } from "@/components/ui";
import { RichTextEditor } from "@/components/rich-text-editor";

// `date` (meeting date) and `label` (extra-unit name, e.g. "Kickoff") are not
// editable here, but must round-trip through save or editing a topic would wipe
// the schedule and the unit numbering.
type WeekSummary = { week: number; topic: string; icon: string; date?: string; label?: string };

type Props = {
  track: {
    slug: string;
    name: string;
    description?: string;
    instructor: string;
    weekSummaries: WeekSummary[];
    unitLabel?: string;
    selfPaced?: boolean;
    sequentialGating?: boolean;
    staffCohort?: boolean;
  };
  programSlug: string;
  onLiveChange?: (patch: { name: string; instructor: string }) => void;
  /** Extra rows for the Settings card (the exit-survey toggle saves on its own). */
  settingsExtra?: ReactNode;
};

/**
 * Optimistic save — "✓ Saved" shows instantly on blur/type, DB write happens
 * in the background. Error state surfaces if the write fails.
 * Typing debounces at 150ms. Blur saves immediately + triggers a non-blocking
 * page refresh so the header/title reflects the new value.
 */
export function TrackOverviewForm({ track, programSlug, onLiveChange, settingsExtra }: Props) {
  const router = useRouter();
  const [name, setName] = useState(track.name);
  const [instructor, setInstructor] = useState(track.instructor);
  const [description, setDescription] = useState(track.description ?? "");
  // Week topics — seeded from the merged weekSummaries; numbers stay fixed 1..N.
  const [weekSummaries, setWeekSummaries] = useState<WeekSummary[]>(
    () => track.weekSummaries.map((w) => ({ ...w })),
  );
  const [sequentialGating, setSequentialGating] = useState(!!track.sequentialGating);
  const [staffCohort, setStaffCohort] = useState(!!track.staffCohort);
  // Singular unit label ("Week", "Day", "Session", …). Blank falls back to "Week".
  const [unitLabel, setUnitLabel] = useState(track.unitLabel ?? "Week");
  const [saveState, setSaveState] = useState<SaveState>("idle");

  const isFirstRun = useRef(true);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestValues = useRef({ name, instructor, description, weekSummaries, sequentialGating, staffCohort, unitLabel });

  // Keep ref in sync so the blur handler always sends fresh values.
  latestValues.current = { name, instructor, description, weekSummaries, sequentialGating, staffCohort, unitLabel };

  const doSave = useRef(async (shouldRefresh = false) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState("saved"); // optimistic indicator
    setTimeout(() => setSaveState("idle"), 2000);
    try {
      const { weekSummaries: weeks, sequentialGating: gating, staffCohort: staff, unitLabel: unit, ...rest } = latestValues.current;
      const patch: TrackOverviewPatch = {
        ...rest,
        week_summaries: weeks,
        sequential_gating: gating,
        staff_cohort: staff,
        unit_label: unit,
      };
      await saveTrackOverview(track.slug, patch, programSlug);
      // Refresh AFTER the DB write + cache bust complete, not before.
      if (shouldRefresh) startTransition(() => router.refresh());
    } catch (e) {
      console.error("[TrackOverviewForm] save failed:", e);
      setSaveState("error");
    }
  });

  // Debounced autosave while typing — 150ms, no page refresh.
  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => doSave.current(false), 150);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, instructor, description, weekSummaries, unitLabel]);

  // Immediate save on blur — refreshes page so header/title updates.
  const handleBlur = () => doSave.current(true);

  const updateWeek = (i: number, field: "topic" | "icon", value: string) =>
    setWeekSummaries((prev) =>
      prev.map((w, idx) => (idx === i ? { ...w, [field]: value } : w)),
    );

  // Boolean toggles save immediately (no debounce) and refresh so the
  // student-facing gating reflects the change right away.
  const toggleGating = (next: boolean) => {
    setSequentialGating(next);
    latestValues.current = { ...latestValues.current, sequentialGating: next };
    doSave.current(true);
  };
  const toggleStaffCohort = (next: boolean) => {
    setStaffCohort(next);
    latestValues.current = { ...latestValues.current, staffCohort: next };
    doSave.current(true);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className={microLabel}>
          Track overview
        </p>
        <SaveIndicator state={saveState} />
      </div>

      <div className="panel-form p-4 sm:p-5 space-y-4">
        <Field label="Track name">
          <input
            type="text"
            value={name}
            onChange={(e) => { setName(e.target.value); onLiveChange?.({ name: e.target.value, instructor }); }}
            onBlur={handleBlur}
            className={fieldInput}
          />
        </Field>

        <Field label="Professor">
          <input
            type="text"
            value={instructor}
            onChange={(e) => { setInstructor(e.target.value); onLiveChange?.({ name, instructor: e.target.value }); }}
            onBlur={handleBlur}
            className={fieldInput}
          />
        </Field>

        <Field
          label="Description"
          hint="Shown below the title on the student's track page."
        >
          <RichTextEditor
            content={description}
            onChange={setDescription}
            onBlur={() => handleBlur()}
            placeholder="Describe this track for students…"
            minHeight={120}
          />
        </Field>
      </div>

      <div className="panel-form p-4 sm:p-5">
        <p className={`${microLabel} mb-3`}>Settings</p>
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={sequentialGating}
            onChange={(e) => toggleGating(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>
            <span className="block text-sm font-medium text-ink">
              {track.selfPaced ? "Require weeks in order" : "Open one week at a time"}
            </span>
            <span className="mt-0.5 block text-xs text-ink-faint">
              {track.selfPaced
                ? "Students must finish each week before the next unlocks."
                : "Future weeks stay closed, content and resources included, until the week begins. Earlier weeks stay open."}
            </span>
          </span>
        </label>
        <label className="mt-4 flex cursor-pointer items-start gap-3 border-t border-rule-soft pt-4">
          <input
            type="checkbox"
            checked={staffCohort}
            onChange={(e) => toggleStaffCohort(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0"
          />
          <span>
            <span className="block text-sm font-medium text-ink">Staff cohort</span>
            <span className="mt-0.5 block text-xs text-ink-faint">
              The learners in this course are staff. Staff and admin enrollees count toward attendance, rosters, rates and certificates.
            </span>
          </span>
        </label>
        {settingsExtra}
      </div>

      {weekSummaries.length > 0 && (
        <div className="panel-form p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className={microLabel}>
                {(unitLabel || "Week")}s
              </p>
              <p className="mt-1 text-xs text-ink-faint">
                Topic and icon shown for each {(unitLabel || "Week").toLowerCase()} on the track and {(unitLabel || "Week").toLowerCase()} pages.
              </p>
            </div>
            <div className="w-28 shrink-0">
              <Field label="Unit label">
                <input
                  type="text"
                  value={unitLabel}
                  onChange={(e) => setUnitLabel(e.target.value)}
                  onBlur={handleBlur}
                  placeholder="Week"
                  className={fieldInput}
                />
              </Field>
            </div>
          </div>

          <div className="space-y-3">
            {weekSummaries.map((w, i) => (
              <div key={w.week} className="flex items-end gap-3">
                <span className="mb-2.5 w-14 shrink-0 text-xs font-medium text-ink-faint">
                  {(unitLabel || "Week")} {w.week}
                </span>
                <div className="w-16 shrink-0">
                  <Field label="Icon">
                    <input
                      type="text"
                      value={w.icon}
                      onChange={(e) => updateWeek(i, "icon", e.target.value)}
                      onBlur={handleBlur}
                      className={`${fieldInput} text-center`}
                    />
                  </Field>
                </div>
                <div className="flex-1">
                  <Field label="Topic">
                    <input
                      type="text"
                      value={w.topic}
                      onChange={(e) => updateWeek(i, "topic", e.target.value)}
                      onBlur={handleBlur}
                      className={fieldInput}
                    />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
