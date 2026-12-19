"use client";

import { setPreviewTrackSlug } from "@/app/dashboard/preview-actions";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Copy, Check, Gear } from "@phosphor-icons/react";
import {
  hideCourseAction,
  showCourseAction,
  deleteCourseAction,
} from "./programs/actions";
import { courseJoinUrl, type HiddenCourse } from "@/lib/programs/course-rows";
import { buttonClass } from "@/components/ui";

/** Copy join link and Hide, beside a live course row on the home Courses tab. */
export function CourseRowActions({
  programSlug,
  trackSlug,
}: {
  programSlug: string;
  trackSlug: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function copy() {
    navigator.clipboard.writeText(courseJoinUrl(programSlug, trackSlug));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function hide() {
    setError(null);
    startTransition(async () => {
      const res = await hideCourseAction(programSlug, trackSlug);
      if (res.success) router.refresh();
      else setError(res.error ?? "Something went wrong.");
    });
  }

  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        onClick={copy}
        title="Copy join link"
        className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-ink-faint transition-colors hover:bg-paper-tint hover:text-ink"
      >
        {copied ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        <span className="hidden sm:inline">{copied ? "Copied" : "Join link"}</span>
        <span className="sr-only">Copy join link</span>
      </button>
      <form action={setPreviewTrackSlug.bind(null, trackSlug)}>
        <button
          type="submit"
          title="See this course as a learner sees it"
          className="flex h-8 items-center rounded-lg px-2.5 text-xs text-ink-faint transition-colors hover:bg-paper-tint hover:text-ink"
        >
          Preview
        </button>
      </form>
      <Link
        href={`/dashboard/admin/programs/${trackSlug}/edit`}
        title="Course settings"
        className="flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs text-ink-faint transition-colors hover:bg-paper-tint hover:text-ink"
      >
        <Gear size={14} aria-hidden />
        <span className="hidden sm:inline">Settings</span>
        <span className="sr-only">Course settings</span>
      </Link>
      <button
        type="button"
        disabled={pending}
        onClick={hide}
        title="Hide course (reversible, keeps all data)"
        className="flex h-8 items-center rounded-lg px-2.5 text-xs text-ink-faint transition-colors hover:bg-paper-tint hover:text-ink disabled:opacity-40"
      >
        {pending ? "Hiding…" : "Hide"}
      </button>
      {error && <span className="text-xs text-red-600">{error}</span>}
    </div>
  );
}

function HiddenRow({ programSlug, course }: { programSlug: string; course: HiddenCourse }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [blockedBy, setBlockedBy] = useState<{ label: string; count: number }[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function show() {
    setError(null);
    startTransition(async () => {
      const res = await showCourseAction(programSlug, course.slug);
      if (res.success) router.refresh();
      else setError(res.error ?? "Something went wrong.");
    });
  }

  function remove() {
    setError(null);
    setBlockedBy(null);
    startTransition(async () => {
      const res = await deleteCourseAction(programSlug, course.slug);
      if (res.success) router.refresh();
      else {
        setError(res.error);
        setBlockedBy(res.blockedBy ?? null);
      }
      setConfirmDelete(false);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3.5">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink-soft">{course.name}</p>
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
        {blockedBy && blockedBy.length > 0 && (
          <p className="mt-1 text-xs text-ink-soft">
            {blockedBy.map((b) => `${b.count} ${b.label}`).join(" · ")}
          </p>
        )}
      </div>
      {confirmDelete ? (
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-xs text-ink-soft">Delete for good?</span>
          <button
            type="button"
            disabled={pending}
            onClick={remove}
            className="border border-red-600 bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            {pending ? "Deleting…" : "Delete"}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirmDelete(false)}
            className="text-xs font-medium text-ink-soft hover:text-ink"
          >
            Cancel
          </button>
        </div>
      ) : (
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={show}
            className={buttonClass("secondary", "sm")}
          >
            {pending ? "Showing…" : "Show"}
          </button>
          {/* Delete only exists on a hidden course: retire it first, so a
              stray click on a live course can't destroy anything. */}
          <button
            type="button"
            disabled={pending}
            onClick={() => setConfirmDelete(true)}
            className="text-xs font-medium text-ink-faint underline-offset-2 hover:text-red-600 hover:underline"
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

/** Collapsed list of this program's hidden courses, with Show and Delete. */
export function HiddenCourses({
  programSlug,
  courses,
}: {
  programSlug: string;
  courses: HiddenCourse[];
}) {
  if (courses.length === 0) return null;
  return (
    <details className="group space-y-3">
      <summary className="flex cursor-pointer list-none items-baseline justify-between border-b border-rule pb-2.5 [&::-webkit-details-marker]:hidden">
        <h2 className="text-micro font-semibold uppercase tracking-[0.16em] text-ink-faint">
          Hidden
        </h2>
        <span className="text-xs tabular-nums text-ink-faint">
          {courses.length}
          <span className="ml-2 group-open:hidden">Show</span>
          <span className="ml-2 hidden group-open:inline">Hide</span>
        </span>
      </summary>
      <div className="divide-y divide-rule overflow-hidden panel">
        {courses.map((c) => (
          <HiddenRow key={c.slug} programSlug={programSlug} course={c} />
        ))}
      </div>
    </details>
  );
}
