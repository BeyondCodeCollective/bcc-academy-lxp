import "server-only";

import { createServiceClient } from "@/lib/supabase/server";
import { getProgramWithOverrides } from "@/lib/programs/server";
import { numberedUnitCount } from "@/lib/programs/unit-display";
import { COHORT_TIME_ZONE } from "@/lib/utils";
import { BCC_ORG } from "./org";

// Course-Builder tracks (e.g. comptia-security) live only in the DB, so they
// have no static TrackConfig and thus no `certificateName`. Without this the
// certificate would print the raw slug ("comptia-security"). Keyed by slug to
// the official credential name, with correct trademark capitalization.
const DB_TRACK_CREDENTIAL_NAMES: Record<string, string> = {
  "comptia-security": "CompTIA Security+",
  "comptia-network": "CompTIA Network+",
  // MASS cohorts are separate courses with cohort labels for names; the
  // credential is the same program for all of them.
  "mass-secplus": "MASS Wraparound",
  "mass-fall-2026": "MASS Wraparound",
  "mass-sept-2026": "MASS Wraparound",
};

export type CertificateData = {
  id: string;
  studentName: string;
  trackName: string;
  /** "10-week program · Ashley Morgan"; either half drops out when unknown. */
  programLine: string | null;
  programName: string;
  orgName: string;
  primaryColor: string;
  completedDate: string;
  completedYear: string;
};

/** Everything a certificate prints, shared by the public page and the PDF. */
export async function loadCertificate(id: string): Promise<CertificateData | null> {
  const svc = createServiceClient();
  const { data: completion } = await svc
    .from("track_completions")
    .select(
      "*, students(first_name, last_name), programs(slug, name)"
    )
    .eq("certificate_id", id)
    .maybeSingle();

  if (!completion) return null;

  const student = completion.students as {
    first_name: string;
    last_name: string;
  } | null;
  const programRow = completion.programs as {
    slug: string;
    name: string;
  } | null;
  // Overrides included so builder-created courses (their only record is a
  // track_overrides row) print their real name instead of the raw slug.
  const program = programRow
    ? await getProgramWithOverrides(programRow.slug)
    : null;
  const trackConfig = program?.tracks.find(
    (t) => t.slug === completion.track_slug
  );

  // Certificates print the credential name, not the partnership-branded
  // display name: the issuing org is already in the header. The slug map
  // wins over the course name because DB courses always have a name, often
  // a cohort label.
  const trackName =
    trackConfig?.certificateName ??
    DB_TRACK_CREDENTIAL_NAMES[completion.track_slug] ??
    trackConfig?.name ??
    completion.track_slug;
  // A name-less account (bulk invite before name capture) would print a lone
  // space, so fall back to "Student" whenever the trimmed name is empty.
  const studentName =
    `${student?.first_name ?? ""} ${student?.last_name ?? ""}`.trim() || "Student";

  // Pin to the cohort timezone: the server's zone can flip a completion
  // recorded near midnight to the wrong calendar day.
  const completedDate = new Date(
    completion.completed_at
  ).toLocaleDateString("en-US", {
    timeZone: COHORT_TIME_ZONE,
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const completedYear = new Date(completion.completed_at).toLocaleDateString(
    "en-US",
    { timeZone: COHORT_TIME_ZONE, year: "numeric" },
  );

  // Program length in the track's own unit ("3-day program", "9-week program").
  const unitLower = (trackConfig?.unitLabel || "week").toLowerCase();
  // Every certificate names its instructor. The course's instructor field
  // comes first; a placeholder ("TBD") or blank one falls back to the lead
  // instructors assigned to the course.
  const configured = trackConfig?.instructor?.trim() ?? "";
  const instructor = ["", "tbd", "tba"].includes(configured.toLowerCase())
    ? await leadInstructorNames(svc, completion.track_slug, completion.program_id)
    : configured;
  const length = trackConfig
    ? `${numberedUnitCount(trackConfig.weekSummaries, trackConfig.totalWeeks)}-${unitLower} program`
    : null;
  const programLine = [length, instructor].filter(Boolean).join(" · ") || null;

  return {
    id,
    studentName,
    trackName,
    programLine,
    programName: program?.name ?? programRow?.name ?? "BCC Academy",
    orgName: program?.organization ?? BCC_ORG,
    primaryColor: program?.colors.primary ?? "#1a1a1a",
    completedDate,
    completedYear,
  };
}

async function leadInstructorNames(
  svc: ReturnType<typeof createServiceClient>,
  trackSlug: string,
  programId: string | null,
): Promise<string | null> {
  if (!programId) return null;
  const { data } = await svc
    .from("instructor_tracks")
    .select("students(first_name, last_name)")
    .eq("track_slug", trackSlug)
    .eq("program_id", programId)
    .eq("role", "lead");
  const names = (data ?? [])
    .map((r) => {
      const st = r.students as unknown as { first_name: string | null; last_name: string | null } | null;
      return `${st?.first_name ?? ""} ${st?.last_name ?? ""}`.trim();
    })
    .filter(Boolean)
    .sort();
  return names.length ? names.join(", ") : null;
}
