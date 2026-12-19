"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { publicActionLimit } from "@/lib/rate-limit-action";
import { verifyTurnstileToken } from "@/lib/auth/turnstile";
import { sendCodeAlongEmail, sendCodeAlongStaffNotification } from "@/lib/email";
import { firstNameOf } from "@/lib/code-along/notify";
import { getSessionContext } from "@/lib/auth/session";
import { brandForHeaders } from "@/lib/programs/brand";
import {
  imageExt, normalizedType, validateSubmission, videoExt,
  type FieldErrors, type FileMeta, type SubmissionInput,
} from "@/lib/code-along/validate";

// Public, signed-out endpoints. Nothing from the browser is trusted: the same validation the form
// runs is run again here, file paths are minted here, and BGC hosts are refused. A "use server"
// file may export only async functions, so constants stay private.

const BUCKET = "code-along-submissions";
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const RECORDING_PATH = new RegExp(`^(${UUID})/recording\\.(mp4|mov)$`);
const SHOT_PATH = new RegExp(`^(${UUID})/shot-[1-3]\\.(png|jpg|webp|heic)$`);

type Signed = { path: string; token: string };
export type PrepareResult =
  | { ok: true; uploadId: string; recording: Signed | null; screenshots: Signed[] }
  | { ok: false; error: string; errors?: FieldErrors };
export type SubmitResult = { ok: true } | { ok: false; error: string; errors?: FieldErrors };

async function notBgc(): Promise<boolean> {
  return brandForHeaders(await headers()) !== "bgc";
}

/** Step one for files: validate their metadata, then hand back signed upload tokens for private paths. */
export async function prepareUploadsAction(input: { recordingFile: FileMeta | null; screenshots: FileMeta[] }): Promise<PrepareResult> {
  if (!(await notBgc())) return { ok: false, error: "Not found." };
  const limited = await publicActionLimit({ scope: "code-along-prepare", max: 10, windowMs: 10 * 60_000 });
  if (limited) return { ok: false, error: limited };
  const shots = Array.isArray(input.screenshots) ? input.screenshots : [];
  if (shots.length > 3) return { ok: false, error: "Up to 3 screenshots." };
  if (!input.recordingFile && shots.length === 0) return { ok: false, error: "Nothing to upload." };

  const uploadId = crypto.randomUUID();
  const paths: { key: "recording" | number; path: string }[] = [];
  if (input.recordingFile) {
    const ext = videoExt(normalizedType(input.recordingFile));
    const probe = validateSubmission({ ...blank(), wantRecording: true, recordingFile: input.recordingFile });
    if (!ext || probe.recording) return { ok: false, error: probe.recording ?? "That recording cannot be uploaded." };
    paths.push({ key: "recording", path: `${uploadId}/recording.${ext}` });
  }
  for (let n = 0; n < shots.length; n++) {
    const ext = imageExt(normalizedType(shots[n]));
    const probe = validateSubmission({ ...blank(), wantShots: true, screenshots: [shots[n]] });
    if (!ext || probe.screenshots) return { ok: false, error: probe.screenshots ?? "That image cannot be uploaded." };
    paths.push({ key: n, path: `${uploadId}/shot-${n + 1}.${ext}` });
  }

  const svc = createServiceClient();
  const signed: Record<string, Signed> = {};
  for (const p of paths) {
    const { data, error } = await svc.storage.from(BUCKET).createSignedUploadUrl(p.path);
    if (error || !data) return { ok: false, error: "We could not start the upload. Try again in a moment." };
    signed[String(p.key)] = { path: p.path, token: data.token };
  }
  return { ok: true, uploadId, recording: signed.recording ?? null, screenshots: shots.map((_, n) => signed[String(n)]) };
}

function blank(): SubmissionInput {
  return {
    name: "", email: "", under18: false, guardianEmail: "", appName: "",
    wantGithub: false, githubUrl: "", wantRecording: false, recordingUrl: "", recordingFile: null,
    wantShots: false, screenshots: [], screenshotNote: "", playlistAbout: "", episode: "", addedText: "", zip: "", guardianPermission: false, consent: false,
  };
}

export type SubmitPayload = SubmissionInput & {
  /** Paths from prepareUploadsAction, for the files that finished uploading. */
  recordingPath: string | null;
  screenshotPaths: string[];
  /** Honeypot: real people never fill it. */
  website: string;
  turnstileToken: string;
};

export async function submitAppAction(p: SubmitPayload): Promise<SubmitResult> {
  if (!(await notBgc())) return { ok: false, error: "Not found." };
  // A bot that fills the hidden field gets a normal-looking success and nothing is stored.
  if (typeof p.website === "string" && p.website.trim() !== "") return { ok: true };
  const limited = await publicActionLimit({ scope: "code-along-submit", max: 5, windowMs: 60 * 60_000 });
  if (limited) return { ok: false, error: limited };
  if (!(await verifyTurnstileToken(p.turnstileToken || undefined))) {
    return { ok: false, error: "We could not confirm you are a person. Reload the page and try again." };
  }

  const errors = validateSubmission(p);
  if (Object.keys(errors).length > 0) return { ok: false, error: "Check the highlighted fields.", errors };

  const recordingPath = p.wantRecording ? p.recordingPath : null;
  const shotPaths = p.wantShots ? (Array.isArray(p.screenshotPaths) ? p.screenshotPaths : []) : [];
  if (p.wantRecording && p.recordingFile && !recordingPath) return { ok: false, error: "The recording did not finish uploading. Try again." };
  if (p.wantShots && shotPaths.length !== p.screenshots.length) return { ok: false, error: "A screenshot did not finish uploading. Try again." };
  const ids = new Set<string>();
  if (recordingPath) {
    const m = RECORDING_PATH.exec(recordingPath);
    if (!m) return { ok: false, error: "That upload is not valid. Try again." };
    ids.add(m[1]);
  }
  for (const s of shotPaths) {
    const m = SHOT_PATH.exec(s);
    if (!m) return { ok: false, error: "That upload is not valid. Try again." };
    ids.add(m[1]);
  }
  if (ids.size > 1) return { ok: false, error: "That upload is not valid. Try again." };

  const svc = createServiceClient();
  if (ids.size === 1) {
    const [id] = [...ids];
    const { data: listed } = await svc.storage.from(BUCKET).list(id);
    const have = new Set((listed ?? []).map((o) => `${id}/${o.name}`));
    if (![recordingPath, ...shotPaths].filter(Boolean).every((x) => have.has(x as string))) {
      return { ok: false, error: "A file did not finish uploading. Try again." };
    }
  }

  const { data: saved, error } = await svc.from("code_along_submissions").insert({
    brand: "bcc",
    name: p.name.trim(),
    email: p.email.trim().toLowerCase(),
    under_18: p.under18,
    guardian_email: p.under18 ? p.guardianEmail.trim().toLowerCase() : null,
    app_name: p.appName.trim(),
    github_url: p.wantGithub ? p.githubUrl.trim() : null,
    recording_url: p.wantRecording && p.recordingUrl.trim() ? p.recordingUrl.trim() : null,
    recording_path: recordingPath,
    screenshot_paths: shotPaths,
    screenshot_note: p.wantShots && p.screenshotNote.trim() ? p.screenshotNote.trim() : null,
    playlist_about: p.playlistAbout.trim(),
    episode: p.episode,
    added_text: p.addedText.trim(),
    consent_feature: p.consent === true,
    zip_code: p.zip.trim(),
    guardian_permission_at: new Date().toISOString(),
  }).select("id").single();
  if (error) {
    console.error("[code-along] insert failed", error.message);
    return { ok: false, error: "We could not save your submission. Try again in a moment." };
  }
  // Emails go out after the response so a slow or failing send never holds up or undoes the submission.
  // Remember the account when they were signed in. Best effort and separate from the insert, so a
  // failure here (or the column not existing yet) never loses the submission.
  const userId = (await getSessionContext())?.userId ?? null;
  const info = { firstName: firstNameOf(p.name), appName: p.appName.trim() };
  after(async () => {
    if (userId) {
      const { error: linkError } = await svc.from("code_along_submissions").update({ student_id: userId }).eq("id", saved.id);
      if (linkError) console.warn("[code-along] could not link submission to account:", linkError.message);
    }
    await Promise.all([
      sendCodeAlongEmail(p.email.trim().toLowerCase(), "received", info),
      p.under18 ? sendCodeAlongEmail(p.guardianEmail.trim().toLowerCase(), "received-guardian", info) : null,
      sendCodeAlongStaffNotification({ id: saved.id, name: p.name.trim(), appName: info.appName, episode: p.episode, under18: p.under18 }),
    ]);
  });
  return { ok: true };
}
