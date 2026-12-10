"use client";

import { useState, useEffect, useRef } from "react";
import { listSubmissions, getSubmissionDetail, addFeedback } from "./actions";
import type { SubmissionListRow, SubmissionDetail } from "./actions";
import { CaretDown as ChevronDown, ArrowSquareOut as ExternalLink, CircleNotch as Loader2, FileText, PaperPlaneTilt as Send, ChatCentered as MessageSquare, DownloadSimple } from "@phosphor-icons/react";
import { buttonClass, fieldInput } from "@/components/ui";
import { type AdminTrackConfig } from "./admin-shared";

// ─── Student Work Tab ──────────────────────────────────────────────────────

export function StudentWorkTab({
  tracks,
  programSlug,
  viewSwitcher,
}: {
  tracks: AdminTrackConfig[];
  programSlug: string;
  viewSwitcher?: React.ReactNode;
}) {
  // Single-track callers (a course's Submissions view) hide the track filter,
  // so "all" would silently fetch program-wide and show other courses' work
  // under this course. Scope to the only track from the start.
  const [trackFilter, setTrackFilter] = useState<string>(
    tracks.length === 1 ? tracks[0].slug : "all",
  );
  const [weekFilter, setWeekFilter] = useState<number | "all">("all");
  const [submissions, setSubmissions] = useState<SubmissionListRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [details, setDetails] = useState<Record<string, SubmissionDetail | "loading" | "missing">>({});
  // Drops responses from a filter the user has already moved off.
  const requestId = useRef(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState<Record<string, string>>({});
  const [sendingFeedback, setSendingFeedback] = useState<string | null>(null);

  const filterArgs = {
    track: trackFilter !== "all" ? trackFilter : undefined,
    week: weekFilter !== "all" ? weekFilter : undefined,
  };

  useEffect(() => {
    const id = ++requestId.current;
    async function load() {
      setLoading(true);
      try {
        const page = await listSubmissions(programSlug, {
          track: trackFilter !== "all" ? trackFilter : undefined,
          week: weekFilter !== "all" ? weekFilter : undefined,
        });
        if (id !== requestId.current) return;
        setSubmissions(page.rows);
        setTotal(page.total);
      } catch (err) {
        console.error("Failed to load student work:", err);
      }
      if (id === requestId.current) setLoading(false);
    }
    load();
  }, [programSlug, trackFilter, weekFilter]);

  async function handleShowMore() {
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const page = await listSubmissions(programSlug, { ...filterArgs, offset: submissions.length });
      if (id === requestId.current) {
        setSubmissions((prev) => [...prev, ...page.rows]);
        setTotal(page.total);
      }
    } catch (err) {
      console.error("Failed to load more student work:", err);
    }
    setLoadingMore(false);
  }

  async function toggleRow(subId: string) {
    if (expandedId === subId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(subId);
    if (details[subId] && details[subId] !== "missing") return;
    setDetails((prev) => ({ ...prev, [subId]: "loading" }));
    try {
      const d = await getSubmissionDetail(subId);
      setDetails((prev) => ({ ...prev, [subId]: d ?? "missing" }));
    } catch (err) {
      console.error("Failed to load submission:", err);
      setDetails((prev) => ({ ...prev, [subId]: "missing" }));
    }
  }

  async function handleSendFeedback(itemId: string) {
    const text = feedbackText[itemId]?.trim();
    if (!text) return;
    setSendingFeedback(itemId);
    try {
      await addFeedback({
        submissionId: itemId,
        comment: text,
      });
      setFeedbackText((prev) => ({ ...prev, [itemId]: "" }));
      setSubmissions((prev) =>
        prev.map((s) => (s.id === itemId ? { ...s, feedback_count: s.feedback_count + 1 } : s))
      );
    } catch (err) {
      console.error("Failed to send feedback:", err);
    }
    setSendingFeedback(null);
  }

  const maxWeeks = Math.max(...tracks.map((t) => t.totalWeeks), 0);

  // Server-built so it carries the same staff gate and entitlement scope as
  // the list, and exports exactly what the filters show.
  const csvParams = new URLSearchParams({ program: programSlug });
  if (trackFilter !== "all") csvParams.set("track", trackFilter);
  if (weekFilter !== "all") csvParams.set("week", String(weekFilter));
  const csvHref = `/api/admin/submissions/csv?${csvParams}`;

  return (
    <div className="space-y-4">
      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {viewSwitcher}
        {tracks.length > 1 && (
          <div className="relative">
            <select
              value={trackFilter}
              onChange={(e) => setTrackFilter(e.target.value)}
              className="appearance-none border border-rule bg-neutral-50 pl-3 pr-7 py-1.5 text-xs font-medium text-ink focus:border-ink-faint"
            >
              <option value="all">All Tracks</option>
              {tracks.map((t) => (
                <option key={t.slug} value={t.slug}>{t.shortName}</option>
              ))}
            </select>
            <ChevronDown size={12} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint" />
          </div>
        )}

        <div className="relative">
          <select
            value={weekFilter}
            onChange={(e) => setWeekFilter(e.target.value === "all" ? "all" : parseInt(e.target.value))}
            className="appearance-none border border-rule bg-neutral-50 pl-3 pr-7 py-1.5 text-xs font-medium text-ink focus:border-ink-faint"
          >
            <option value="all">All Weeks</option>
            {Array.from({ length: maxWeeks }, (_, i) => (
              <option key={i + 1} value={i + 1}>Week {i + 1}</option>
            ))}
          </select>
          <ChevronDown size={12} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-ink-faint" />
        </div>

        <span className="text-xs text-ink-faint ml-auto">
          {submissions.length < total ? `${submissions.length} of ${total}` : `${total} result${total !== 1 ? "s" : ""}`}
        </span>
        {!loading && submissions.length > 0 && (
          <a href={csvHref} className={buttonClass("secondary", "sm")}>
            <DownloadSimple size={12} aria-hidden />
            Download CSV
          </a>
        )}
      </div>

      {loading && (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={20} className="animate-spin text-ink-faint" />
        </div>
      )}

      {!loading && (
        <div className="space-y-2">
          {submissions.length === 0 && (
            <p className="text-sm text-ink-faint py-8 text-center">No submissions yet</p>
          )}
          {submissions.map((sub) => (
            <div key={sub.id} className="panel overflow-hidden">
              <button
                onClick={() => toggleRow(sub.id)}
                className="flex w-full items-center justify-between px-4 py-3 hover:bg-paper-tint-soft transition-colors"
              >
                <div className="flex items-center gap-3 text-left min-w-0">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink">{sub.student_name}</p>
                    <p className="text-micro text-ink-faint">
                      {(() => { const st = tracks.find((t) => t.slug === sub.track_slug); return `${st?.shortName ?? sub.track_slug} · ${st?.unitLabel || "Week"} ${sub.week_number} · Session ${sub.session_number}`; })()}
                      {sub.submitted_at && ` · ${new Date(sub.submitted_at).toLocaleDateString()}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {sub.feedback_count > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-micro text-green-600 bg-green-50 rounded-full px-1.5 py-0.5">
                      <MessageSquare size={10} /> {sub.feedback_count}
                    </span>
                  )}
                  <ChevronDown size={14} className={`text-ink-faint transition-transform ${expandedId === sub.id ? "rotate-180" : ""}`} />
                </div>
              </button>

              {expandedId === sub.id && (() => {
                const detail = details[sub.id];
                if (!detail || detail === "loading") {
                  return (
                    <div className="flex items-center justify-center border-t border-rule-soft px-4 py-6">
                      <Loader2 size={16} className="animate-spin text-ink-faint" />
                    </div>
                  );
                }
                if (detail === "missing") {
                  return (
                    <p className="border-t border-rule-soft px-4 py-4 text-sm text-ink-faint">
                      Could not load this submission.
                    </p>
                  );
                }
                // Render answers in syllabus order, not jsonb key order
                // (Postgres jsonb doesn't preserve insertion order).
                const responses = detail.prompt_responses ?? {};
                const orderedPrompts =
                  tracks
                    .find((t) => t.slug === sub.track_slug)
                    ?.weeks?.find((w) => w.week === sub.week_number)
                    ?.submissionPrompts ?? [];
                const orderedKeys = orderedPrompts.filter((p) => p in responses);
                const extraKeys = Object.keys(responses).filter(
                  (k) => !orderedKeys.includes(k),
                );
                const promptOrder = [...orderedKeys, ...extraKeys];
                return (
                <div className="border-t border-rule-soft px-4 py-3 space-y-3">
                  {promptOrder.map((prompt) => (
                    <div key={prompt}>
                      <p className="text-micro font-medium text-ink-faint mb-0.5">{prompt}</p>
                      <p className="text-sm text-ink whitespace-pre-wrap">{responses[prompt]}</p>
                    </div>
                  ))}
                  {detail.description && (
                    <div>
                      <p className="text-micro font-medium text-ink-faint uppercase tracking-wide mb-1">Description</p>
                      <p className="text-sm text-ink">{detail.description}</p>
                    </div>
                  )}
                  {detail.links.length > 0 && (
                    <div>
                      <p className="text-micro font-medium text-ink-faint uppercase tracking-wide mb-1">Links</p>
                      <div className="space-y-1">
                        {detail.links.map((link, i) => (
                          <a key={i} href={link.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-ink hover:text-ink">
                            <ExternalLink size={12} className="shrink-0" />
                            {link.label || link.url}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                  {detail.files.length > 0 && (
                    <div>
                      <p className="text-micro font-medium text-ink-faint uppercase tracking-wide mb-1">Files</p>
                      <div className="space-y-1">
                        {detail.files.map((file, i) => (
                          <a key={i} href={file.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm text-ink hover:text-ink">
                            <FileText size={12} className="shrink-0" />
                            {file.part ? `Part ${file.part} · ${file.name}` : file.name}
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                  {/* Feedback input */}
                  <div className="pt-2 border-t border-rule-soft">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={feedbackText[sub.id] ?? ""}
                        onChange={(e) => setFeedbackText((prev) => ({ ...prev, [sub.id]: e.target.value }))}
                        placeholder="Leave feedback..."
                        className={`${fieldInput} flex-1`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && !e.shiftKey) {
                            e.preventDefault();
                            handleSendFeedback(sub.id);
                          }
                        }}
                      />
                      <button
                        onClick={() => handleSendFeedback(sub.id)}
                        disabled={!feedbackText[sub.id]?.trim() || sendingFeedback === sub.id}
                        className="inline-flex items-center gap-1 bg-ink px-3 py-2 text-xs font-medium text-white hover:bg-ink/90 disabled:opacity-50 transition-colors"
                      >
                        {sendingFeedback === sub.id ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                      </button>
                    </div>
                  </div>
                </div>
                );
              })()}
            </div>
          ))}
          {submissions.length < total && (
            <div className="flex justify-center pt-2">
              <button
                onClick={handleShowMore}
                disabled={loadingMore}
                className={buttonClass("secondary", "sm")}
              >
                {loadingMore && <Loader2 size={12} className="animate-spin" aria-hidden />}
                Show more ({total - submissions.length} left)
              </button>
            </div>
          )}
        </div>
      )}

    </div>
  );
}
