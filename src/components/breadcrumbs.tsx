"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { CaretRight } from "@phosphor-icons/react";

type Crumb = { label: string; href?: string };

// Top-level learner sections → display label.
const SECTION_LABELS: Record<string, string> = {
  courses: "Courses",
  workshops: "Workshops",
  "lunch-learn": "Lunch & Learns",
  tutor: "AI Tutor",
  resources: "Resources",
  help: "Help",
  guide: "Guide",
  start: "Get started",
  assessment: "Pathway",
  insights: "Overview",
};

const ADMIN_SECTION_LABELS: Record<string, string> = {
  programs: "Programs",
  landing: "Landing pages",
  invites: "Invites",
  allowlist: "Allowlist",
  features: "Settings",
  instructor: "AI tutor handoffs",
  assessments: "Assessments",
  surveys: "Surveys",
  insights: "Survey Insights",
};

function humanize(seg: string): string {
  return seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Build the breadcrumb trail from the current path. `labels` resolves dynamic
 * segments (course/week/workshop/recording/survey/landing/program) to real
 * names; anything missing falls back to a humanized slug. The last crumb is the
 * current page (rendered without a link).
 */
export function buildTrail(
  pathname: string,
  labels: Record<string, string>,
  isAdmin = false,
  returnTo: string | null = null,
): Crumb[] {
  const path = pathname.replace(/\/+$/, "");
  if (!path.startsWith("/dashboard") || path === "/dashboard") return [];

  // For admins, Home IS the admin hub; students/previewing land on /dashboard.
  const home: Crumb = { label: "Home", href: isAdmin ? "/dashboard/admin" : "/dashboard" };
  const seg = path.split("/").filter(Boolean); // ["dashboard", ...]
  const rest = seg.slice(1);
  const nameFor = (href: string) => labels[href];

  // ── Admin ──────────────────────────────────────────────────────────────
  // For admins, /dashboard/admin IS home (/dashboard redirects back here), so
  // there's no "Home" crumb — Admin is the root. On the admin home itself this
  // leaves a single item, which the bar hides.
  if (rest[0] === "admin") {
    const out: Crumb[] = [{ label: "Admin", href: "/dashboard/admin" }];
    if (rest.length === 1) return out;
    const section = rest[1];
    // A survey dashboard renders its own BackLink, and it points somewhere this
    // generic trail can't: the course you came from ("← CompTIA Security+"),
    // not "Surveys". Two trails stacked over one title is one too many, and the
    // less useful one is this. Exam scores likewise carries its own "← Surveys"
    // BackLink to its owning course.
    if (section === "surveys" && rest.length > 2) return [];
    if (section === "exams") return [];
    // The MVP dashboard carries the admin top tabs, which already lead back to
    // the admin home. A lone "Admin" crumb above them, aligned to a narrower
    // column than this wide page, read as a stray label.
    if (section === "mvp") return [];
    const sectionHref = `/dashboard/admin/${section}`;
    const sectionLabel = ADMIN_SECTION_LABELS[section] ?? humanize(section);
    if (rest.length === 2) return [...out, { label: sectionLabel }];
    out.push({ label: sectionLabel, href: sectionHref });
    // The event QR poster is opened from check-in and is the way back there,
    // so check-in is its parent here rather than an in-page back link.
    if (section === "events" && rest[3] === "qr") {
      out.push({ label: "Check-in", href: `/dashboard/admin/events/${rest[2]}/check-in` });
    }
    const leaf = rest[rest.length - 1];
    if (leaf === "new") out.push({ label: "New" });
    else if (leaf === "edit") out.push({ label: nameFor(path) ?? "Edit" });
    else if (leaf === "all") out.push({ label: "All" });
    else out.push({ label: nameFor(path) ?? humanize(leaf) });
    return out;
  }

  const top = rest[0];

  // Survey opened from an onboarding checklist (carries ?return): the ONLY way
  // out is back to that checklist — no Home/Section links, so a learner mid-
  // checklist can't wander into pages they shouldn't reach yet.
  if (top === "survey" && returnTo) {
    return [{ label: "Back to checklist", href: returnTo }, { label: nameFor(path) ?? "Survey" }];
  }

  // ── Course (track + legacy mass/techplus week routes) ────────────────────
  // No "Courses" crumb — the catalog page was removed. For learners the course
  // IS their home (a single-course student's /dashboard redirects to it), so
  // showing both "Home" and the course is redundant — start the trail at the
  // course. Admins keep Home (the admin hub is a genuinely different place).
  if (top === "track" || top === "mass" || top === "techplus") {
    const out: Crumb[] = isAdmin ? [home] : [];
    const slug = top === "track" ? rest[1] : top;
    const courseHref = `/dashboard/track/${slug}`;
    const courseLabel = nameFor(courseHref) ?? humanize(slug);
    const weekSeg = top === "track" ? rest[2] : rest[1];
    if (!weekSeg) return [...out, { label: courseLabel }];
    const weekHref = top === "track" ? path : `/dashboard/${top}/${weekSeg}`;
    const weekLabel = nameFor(weekHref) ?? `Week ${weekSeg}`;
    // A /dashboard/track/{slug} overview always exists, so always link the
    // course crumb — it's the learner's way back to the course (their home).
    // Legacy mass/techplus only have an overview when we have a resolved name.
    out.push({
      label: courseLabel,
      href: top === "track" || nameFor(courseHref) ? courseHref : undefined,
    });
    return [...out, { label: weekLabel }];
  }

  // ── Generic learner sections ─────────────────────────────────────────────
  // Overview is a top-level sidebar destination for admins — the sidebar
  // already marks it active, so a "Home > Overview" trail is noise. Drill-in
  // surfaces use the in-page BackLink instead; trails are for nested routes.
  if (top === "insights" && isAdmin) return [];
  // Exam pages: learners arrive from the Resources card, so the way back is
  // Resources, not Home. Standard top-left trail treatment. (/dashboard/exam
  // has no index route, so there's no "Exam" ancestor to link.)
  if (top === "exam") return [{ label: "Resources", href: "/dashboard/resources" }, { label: "Exam" }];
  const sectionLabel = SECTION_LABELS[top] ?? humanize(top);
  if (rest.length === 1) return [home, { label: sectionLabel }];
  const sectionHref = `/dashboard/${top}`;
  const leaf = rest[rest.length - 1];
  const leafLabel =
    nameFor(path) ??
    (leaf === "results" ? "Results" : leaf === "admin" ? "Manage" : humanize(leaf));
  return [home, { label: sectionLabel, href: sectionHref }, { label: leafLabel }];
}

export function Breadcrumbs({
  labels = {},
  isAdmin = false,
}: {
  labels?: Record<string, string>;
  isAdmin?: boolean;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const fullTrail = buildTrail(pathname, labels, isAdmin, searchParams.get("return"));
  if (fullTrail.length < 2) return null; // nothing meaningful to show (e.g. Home)

  // Ancestors only — the current page is NOT repeated here.
  //
  // Every page that has a breadcrumb also states its own name in an <h1>
  // directly beneath it, so including the current page printed the same words
  // twice, stacked: "Comptia Security › Malware & Attacks" above a big
  // "Malware & Attacks". The breadcrumb's job is the path back; the heading
  // says where you are.
  const trail = fullTrail.slice(0, -1);

  // A lone "Home" crumb repeats the sidebar's own Home item — same word, same
  // destination, a couple of inches apart. Below md the sidebar is a drawer,
  // so there it is the only way back and earns its place.
  const homeOnly = trail.length === 1 && trail[0].label === "Home";

  return (
    <nav
      aria-label="Breadcrumb"
      data-crumbs=""
      {...(trail.length === 1 && trail[0].label === "Admin" ? { "data-lone-admin": "" } : {})}
      className={`print:hidden mx-auto w-full max-w-2xl md:max-w-5xl px-4 pt-5 sm:px-5${homeOnly ? " md:hidden" : ""}`}
    >
      <ol className="flex flex-wrap items-center gap-1 text-xs text-ink-faint">
        {trail.map((c, i) => (
          // Every crumb is an ancestor now, so every crumb with an href is a
          // link — there's no "current page" entry to render as dead text.
          <li key={`${c.label}-${i}`} className="flex items-center gap-1">
            {i > 0 && <CaretRight size={11} weight="bold" className="text-ink-faint/60" aria-hidden />}
            {c.href ? (
              <Link href={c.href} className="transition-colors hover:text-ink">
                {c.label}
              </Link>
            ) : (
              <span>{c.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
