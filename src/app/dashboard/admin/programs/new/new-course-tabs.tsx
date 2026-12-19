"use client";

import { useState } from "react";
import { CreateCourseForm } from "./create-course-form";
import { ImportCourseForm } from "./import-course-form";

type Mode = "generate" | "import" | "manual";

const OPTIONS: Record<Mode, { title: string; blurb: string }> = {
  generate: { title: "Describe it", blurb: "Tell us the idea in plain words and we draft it for you." },
  import: { title: "Use a link", blurb: "Paste a page or document that already describes it." },
  manual: { title: "Fill it in", blurb: "Type each field yourself, start to finish." },
};

/** All three modes are open to any admin: createCourseAction binds the
 *  course to a program the actor may act in, and the manual form scopes its
 *  picker to the program they're standing in. */
export function NewCourseTabs({
  canCreateManually,
  extraProgram,
  currentProgram,
}: {
  canCreateManually: boolean;
  /** Admin-created organization to file the course under, from ?program=. */
  extraProgram?: { slug: string; name: string };
  /** The program context the admin is standing in (domain/switcher cookie). */
  currentProgram?: { slug: string; name: string };
}) {
  // Landing here from an organization means the course belongs to that org, so
  // open on manual entry — the importer has no program picker.
  const [mode, setMode] = useState<Mode>(extraProgram ? "manual" : "generate");
  const modes: Mode[] = canCreateManually
    ? ["generate", "import", "manual"]
    : ["generate", "import"];

  return (
    <div className="space-y-5">
      <div role="radiogroup" aria-label="How do you want to start?" className="grid gap-2 sm:grid-cols-3">
        {modes.map((m) => {
          const on = mode === m;
          return (
            <label
              key={m}
              className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3.5 transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--primary)] ${
                on
                  ? "border-[var(--primary)] bg-white shadow-sm ring-1 ring-[var(--primary)]"
                  : "border-ink/15 bg-white hover:border-ink/40"
              }`}
            >
              <input
                type="radio"
                name="new-course-mode"
                value={m}
                checked={on}
                onChange={() => setMode(m)}
                className="sr-only"
              />
              <span className="text-sm font-semibold text-ink">{OPTIONS[m].title}</span>
              <span className="text-sm leading-snug text-ink-soft">{OPTIONS[m].blurb}</span>
            </label>
          );
        })}
      </div>

      {mode === "manual" ? (
        <CreateCourseForm extraProgram={extraProgram} currentProgram={currentProgram} />
      ) : (
        <ImportCourseForm
          key={mode}
          variant={mode}
          currentProgram={currentProgram}
        />
      )}
    </div>
  );
}
