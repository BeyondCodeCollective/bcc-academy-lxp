import { describe, expect, it } from "vitest";
import { EMPTY_INPUT, isGithubUrl, isHttpsUrl, validateSubmission, type SubmissionInput } from "./validate";

const ok: SubmissionInput = {
  ...EMPTY_INPUT,
  name: "Jordan Reyes", email: "jordan@example.com", appName: "Late Night Loops",
  wantGithub: true, githubUrl: "https://github.com/jordanr/late-night-loops",
  playlistAbout: "Songs for coding at night.", episode: "Episode 3", addedText: "A sleep timer.",
};
const png = (size = 1000) => ({ name: "a.png", type: "image/png", size });

describe("validateSubmission", () => {
  it("accepts a complete GitHub submission", () => expect(validateSubmission(ok)).toEqual({}));
  it("needs name, email, app name and the three text answers", () => {
    const e = validateSubmission({ ...ok, name: " ", email: "jordan@example", appName: "", playlistAbout: "", addedText: "", episode: "" });
    expect(Object.keys(e).sort()).toEqual(["addedText", "appName", "email", "episode", "name", "playlistAbout"]);
  });
  it("needs at least one way to show the app", () => {
    expect(validateSubmission({ ...ok, wantGithub: false }).how).toBeTruthy();
  });
  it("only accepts github.com links with a repo path", () => {
    expect(isGithubUrl("https://github.com/a/b")).toBe(true);
    expect(isGithubUrl("https://www.github.com/a/b/tree/main")).toBe(true);
    for (const bad of ["http://github.com/a/b", "https://github.com/a", "https://evilgithub.com/a/b", "https://github.com.evil.io/a/b", "javascript:alert(1)", "github.com/a/b"]) {
      expect(isGithubUrl(bad)).toBe(false);
    }
    expect(validateSubmission({ ...ok, githubUrl: "https://gitlab.com/a/b" }).githubUrl).toBeTruthy();
  });
  it("requires the guardian email only when under 18", () => {
    expect(validateSubmission({ ...ok, under18: true }).guardianEmail).toBeTruthy();
    expect(validateSubmission({ ...ok, under18: true, guardianEmail: "mum@example.com" })).toEqual({});
    expect(validateSubmission({ ...ok, under18: false, guardianEmail: "" })).toEqual({});
  });
  describe("recording", () => {
    const base = { ...ok, wantGithub: false, wantRecording: true };
    it("needs a file or a link", () => expect(validateSubmission(base).recording).toBeTruthy());
    it("accepts an https link", () => expect(validateSubmission({ ...base, recordingUrl: "https://youtu.be/abc" })).toEqual({}));
    it("rejects non-https links", () => {
      expect(isHttpsUrl("http://x.com/a")).toBe(false);
      expect(validateSubmission({ ...base, recordingUrl: "javascript:alert(1)" }).recording).toBeTruthy();
    });
    it("accepts mp4 and mov under the cap, with a type guessed from the extension", () => {
      expect(validateSubmission({ ...base, recordingFile: { name: "a.mp4", type: "video/mp4", size: 5e6 } })).toEqual({});
      expect(validateSubmission({ ...base, recordingFile: { name: "a.mov", type: "", size: 5e6 } })).toEqual({});
    });
    it("rejects other types and files over 100 MB", () => {
      expect(validateSubmission({ ...base, recordingFile: { name: "a.avi", type: "video/avi", size: 5e6 } }).recording).toBeTruthy();
      expect(validateSubmission({ ...base, recordingFile: { name: "a.mp4", type: "video/mp4", size: 101 * 1024 * 1024 } }).recording).toMatch(/link/);
    });
  });
  describe("screenshots", () => {
    const base = { ...ok, wantGithub: false, wantShots: true };
    it("needs 1 to 3 images", () => {
      expect(validateSubmission(base).screenshots).toBeTruthy();
      expect(validateSubmission({ ...base, screenshots: [png()] })).toEqual({});
      expect(validateSubmission({ ...base, screenshots: [png(), png(), png()] })).toEqual({});
      expect(validateSubmission({ ...base, screenshots: [png(), png(), png(), png()] }).screenshots).toBeTruthy();
    });
    it("rejects other types and images over 10 MB, accepts heic", () => {
      expect(validateSubmission({ ...base, screenshots: [{ name: "a.gif", type: "image/gif", size: 10 }] }).screenshots).toBeTruthy();
      expect(validateSubmission({ ...base, screenshots: [png(11 * 1024 * 1024)] }).screenshots).toBeTruthy();
      expect(validateSubmission({ ...base, screenshots: [{ name: "a.heic", type: "", size: 10 }] })).toEqual({});
    });
  });
  it("ignores fields of a way that is not picked", () => {
    expect(validateSubmission({ ...ok, wantRecording: false, recordingUrl: "nonsense", wantShots: false, screenshots: [png(1e9)] })).toEqual({});
  });
  it("only accepts the four episodes", () => {
    expect(validateSubmission({ ...ok, episode: "Episode 5" }).episode).toBeTruthy();
  });
});
