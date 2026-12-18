// Validation for the Code Along app submission form. Pure, no I/O: the browser runs it for
// instant feedback and the server runs the same function again before it stores anything.

export const EPISODES = ["Episode 1", "Episode 2", "Episode 3", "Episode 4"] as const;

export const MAX_RECORDING_BYTES = 100 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_IMAGES = 3;

export type FileMeta = { name: string; type: string; size: number };

export type SubmissionInput = {
  name: string;
  email: string;
  under18: boolean;
  guardianEmail: string;
  appName: string;
  wantGithub: boolean;
  githubUrl: string;
  wantRecording: boolean;
  recordingUrl: string;
  recordingFile: FileMeta | null;
  wantShots: boolean;
  screenshots: FileMeta[];
  screenshotNote: string;
  playlistAbout: string;
  episode: string;
  addedText: string;
  zip: string;
  /** Required: parent or guardian permission (wording pending legal review). Separate from the optional `consent` to be featured. */
  guardianPermission: boolean;
  consent: boolean;
};

export type FieldErrors = Partial<Record<
  "name" | "email" | "guardianEmail" | "appName" | "how" | "githubUrl" | "recording" | "screenshots" | "screenshotNote" | "playlistAbout" | "episode" | "addedText" | "zip" | "guardianPermission",
  string
>>;

export const EMPTY_INPUT: SubmissionInput = {
  name: "", email: "", under18: false, guardianEmail: "", appName: "",
  wantGithub: false, githubUrl: "", wantRecording: false, recordingUrl: "", recordingFile: null,
  wantShots: false, screenshots: [], screenshotNote: "",
  playlistAbout: "", episode: "", addedText: "", zip: "", guardianPermission: false, consent: false,
};

const VIDEO_TYPES: Record<string, string> = { "video/mp4": "mp4", "video/quicktime": "mov" };
const IMAGE_TYPES: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/heic": "heic", "image/heif": "heic",
};

/** Extension to store a file under, or null when its type is not allowed. */
export function videoExt(type: string): string | null { return VIDEO_TYPES[type.toLowerCase()] ?? null; }
export function imageExt(type: string): string | null { return IMAGE_TYPES[type.toLowerCase()] ?? null; }

/**
 * Browsers often leave File.type empty for .mov and .heic. Fill it from the extension so the
 * form and the server agree on one type.
 */
export function normalizedType(f: { name: string; type: string }): string {
  if (f.type) return f.type.toLowerCase();
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  return ({ mp4: "video/mp4", mov: "video/quicktime", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic", heif: "image/heif" } as Record<string, string>)[ext] ?? "";
}

/** US 5-digit zip code. */
export function isZip(v: string): boolean {
  return /^\d{5}$/.test(v.trim());
}

export function isEmail(v: string): boolean {
  const s = v.trim();
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
}

/** A https link to a github.com repo or profile page: github.com/<owner>/<repo>... */
export function isGithubUrl(v: string): boolean {
  try {
    const u = new URL(v.trim());
    if (u.protocol !== "https:") return false;
    if (u.hostname !== "github.com" && u.hostname !== "www.github.com") return false;
    return /^\/[A-Za-z0-9-_.]+\/[A-Za-z0-9-_.]+/.test(u.pathname);
  } catch {
    return false;
  }
}

/** Any https link (YouTube unlisted, Google Drive, Loom and so on). */
export function isHttpsUrl(v: string): boolean {
  try {
    const u = new URL(v.trim());
    return u.protocol === "https:" && u.hostname.includes(".") && v.trim().length <= 500;
  } catch {
    return false;
  }
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

export function fileError(kind: "recording" | "image", f: FileMeta): string | null {
  const type = normalizedType(f);
  if (kind === "recording") {
    if (!videoExt(type)) return `${f.name} is not an mp4 or mov file.`;
    if (f.size > MAX_RECORDING_BYTES) return `${f.name} is over ${mb(MAX_RECORDING_BYTES)}. Share a link instead.`;
  } else {
    if (!imageExt(type)) return `${f.name} is not a png, jpg, webp or heic image.`;
    if (f.size > MAX_IMAGE_BYTES) return `${f.name} is over ${mb(MAX_IMAGE_BYTES)}.`;
  }
  if (f.size <= 0) return `${f.name} is empty.`;
  return null;
}

const MAX = { name: 120, appName: 120, text: 2000, note: 1000 };

export function validateSubmission(i: SubmissionInput): FieldErrors {
  const e: FieldErrors = {};
  if (!i.name.trim()) e.name = "Add your name.";
  else if (i.name.trim().length > MAX.name) e.name = "That name is too long.";
  if (!isEmail(i.email)) e.email = "That email is missing an @ or a domain. Check it and try again.";
  if (i.under18 && !isEmail(i.guardianEmail)) e.guardianEmail = "Add a parent or guardian email so they can say yes.";
  if (!i.appName.trim()) e.appName = "Give your app a name.";
  else if (i.appName.trim().length > MAX.appName) e.appName = "That name is too long.";

  if (!i.wantGithub && !i.wantRecording && !i.wantShots) e.how = "Pick at least one way to show your app.";
  if (i.wantGithub && !isGithubUrl(i.githubUrl)) e.githubUrl = "Paste a link that starts with https://github.com/ and includes the repo name.";
  if (i.wantRecording) {
    const link = i.recordingUrl.trim();
    if (!i.recordingFile && !link) e.recording = "Upload a recording or paste a link to one.";
    else if (link && !isHttpsUrl(link)) e.recording = "That link needs to start with https://.";
    else if (i.recordingFile) e.recording = fileError("recording", i.recordingFile) ?? undefined;
    if (!e.recording) delete e.recording;
  }
  if (i.wantShots) {
    if (i.screenshots.length < 1) e.screenshots = "Add at least one screenshot.";
    else if (i.screenshots.length > MAX_IMAGES) e.screenshots = `Up to ${MAX_IMAGES} screenshots.`;
    else e.screenshots = i.screenshots.map((f) => fileError("image", f)).find(Boolean) ?? undefined;
    if (!e.screenshots) delete e.screenshots;
    if (i.screenshotNote.trim().length > MAX.note) e.screenshotNote = "Keep the note under 1,000 characters.";
  }
  if (!i.playlistAbout.trim()) e.playlistAbout = "Tell us what your playlist is about.";
  else if (i.playlistAbout.trim().length > MAX.text) e.playlistAbout = "That is a bit long. Trim it down.";
  if (!(EPISODES as readonly string[]).includes(i.episode)) e.episode = "Pick the episode you got to.";
  // "What did you add" is optional: empty is fine, only an over-long answer is rejected.
  if (i.addedText.trim().length > MAX.text) e.addedText = "That is a bit long. Trim it down.";
  if (!isZip(i.zip)) e.zip = "Enter a 5-digit US zip code.";
  if (i.guardianPermission !== true) e.guardianPermission = "Tick this box to continue.";
  return e;
}
