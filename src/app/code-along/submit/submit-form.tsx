"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  EMPTY_INPUT, EPISODES, MAX_IMAGES, fileError, normalizedType, validateSubmission,
  type FieldErrors, type SubmissionInput,
} from "@/lib/code-along/validate";
import { prepareUploadsAction, submitAppAction } from "./actions";
import { Showcase } from "./showcase";
import { TurnstileWidget } from "./turnstile-widget";

const BUCKET = "code-along-submissions";
// Signed in, the app header already links Home, so the trail starts at Code Along Beyond.
const trail = (signedIn: boolean) => (
  <nav aria-label="Breadcrumb" className="ca-trail">
    {!signedIn && <><a href="https://www.wearebcc.org/en">Home</a> / </>}<a href="https://www.wearebcc.org/en/code-along">Code Along Beyond</a> / <span aria-current="page">Share your app</span>
  </nav>
);

type Fields = Omit<SubmissionInput, "recordingFile" | "screenshots">;
const FIELD_ORDER: (keyof FieldErrors)[] = ["name", "email", "guardianEmail", "appName", "how", "githubUrl", "recording", "screenshots", "screenshotNote", "playlistAbout", "episode", "addedText", "zip", "guardianPermission"];
const ID: Record<keyof FieldErrors, string> = {
  name: "name", email: "email", guardianEmail: "gem", appName: "app", how: "how", githubUrl: "gh", recording: "rec-link",
  screenshots: "shots", screenshotNote: "note", playlistAbout: "theme", episode: "ep", addedText: "add", zip: "zip", guardianPermission: "perm",
};

export function SubmitForm({ turnstileSiteKey, signedIn = false }: { turnstileSiteKey: string; signedIn?: boolean }) {
  const [f, setF] = useState<Fields>(() => { const { recordingFile: _r, screenshots: _s, ...rest } = EMPTY_INPUT; void _r; void _s; return rest; });
  const [recording, setRecording] = useState<File | null>(null);
  const [shots, setShots] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState(false);
  const [over, setOver] = useState(false);
  const [token, setToken] = useState("");
  const [hp, setHp] = useState("");
  const onToken = useCallback((t: string) => setToken(t), []);
  const tried = useRef(false);

  useEffect(() => {
    const urls = shots.map((s) => URL.createObjectURL(s));
    setPreviews(urls);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [shots]);

  const set = <K extends keyof Fields>(k: K, v: Fields[K]) => setF((p) => ({ ...p, [k]: v }));
  const build = (): SubmissionInput => ({
    ...f,
    recordingFile: recording ? { name: recording.name, type: normalizedType(recording), size: recording.size } : null,
    screenshots: shots.map((s) => ({ name: s.name, type: normalizedType(s), size: s.size })),
  });
  // After the first attempt, errors follow the form as it changes.
  useEffect(() => {
    if (tried.current) setErrors(validateSubmission(build()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f, recording, shots]);

  function addShots(list: FileList | File[]) {
    const next = [...shots, ...Array.from(list)].slice(0, MAX_IMAGES);
    setShots(next);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    tried.current = true;
    setFormError("");
    const input = build();
    const errs = validateSubmission(input);
    setErrors(errs);
    const first = FIELD_ORDER.find((k) => errs[k]);
    if (first) { document.getElementById(ID[first])?.focus(); return; }

    try {
      let recordingPath: string | null = null;
      const screenshotPaths: string[] = [];
      const wantRec = f.wantRecording && recording;
      const wantShots = f.wantShots ? shots : [];
      if (wantRec || wantShots.length) {
        setBusy("Uploading your files…");
        const prep = await prepareUploadsAction({
          recordingFile: wantRec ? input.recordingFile : null,
          screenshots: wantShots.length ? input.screenshots : [],
        });
        if (!prep.ok) { setFormError(prep.error); setBusy(""); return; }
        const storage = createClient().storage.from(BUCKET);
        if (wantRec && prep.recording) {
          const r = await storage.uploadToSignedUrl(prep.recording.path, prep.recording.token, recording, { contentType: normalizedType(recording) });
          if (r.error) throw new Error("upload");
          recordingPath = prep.recording.path;
        }
        for (let n = 0; n < wantShots.length; n++) {
          const s = prep.screenshots[n];
          const r = await storage.uploadToSignedUrl(s.path, s.token, wantShots[n], { contentType: normalizedType(wantShots[n]) });
          if (r.error) throw new Error("upload");
          screenshotPaths.push(s.path);
        }
      }
      setBusy("Sending…");
      const res = await submitAppAction({ ...input, recordingPath, screenshotPaths, website: hp, turnstileToken: token });
      if (!res.ok) {
        if (res.errors) setErrors(res.errors);
        setFormError(res.error);
        setBusy("");
        return;
      }
      setDone(true);
      setBusy("");
      window.scrollTo(0, 0);
    } catch {
      setFormError("Something went wrong sending your files. Check your connection and try again.");
      setBusy("");
    }
  }

  if (done) {
    return (
      <section className="ca-hero" style={{ minHeight: 520 }} aria-live="polite">
        <div className="ca-wrap">
          {trail(signedIn)}
          <div className="ca-hgrid">
            <div>
              <p className="ca-eyebrow">Received</p>
              <h1 className="ca-display" data-testid="ca-done">Thanks. <span className="ca-mark">App received.</span></h1>
              <p className="ca-lede">Someone on the BCC team will take a look. If we’d like to feature it, we’ll check with you first, and with your parent or guardian if you’re under 18.</p>
              <div className="ca-actions">
                <Link className="ca-btn" href="/library/code-along-music">Back to the episodes →</Link>
                <button type="button" className="ca-btn sec" onClick={() => window.location.reload()}>Send another</button>
              </div>
            </div>
            <figure className="ca-photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/code-along/ca-hero-still.jpg" alt="Code Along hosts waving" />
              <figcaption>See you in the next episode</figcaption>
            </figure>
          </div>
        </div>
      </section>
    );
  }

  const err = (k: keyof FieldErrors) => (errors[k] ? <p className="ca-msg" id={`e-${ID[k]}`} role="alert">{errors[k]}</p> : null);
  const inv = (k: keyof FieldErrors) => ({ "aria-invalid": errors[k] ? true : undefined, "aria-describedby": errors[k] ? `e-${ID[k]}` : undefined });

  return (
    <>
      <section className="ca-hero">
        <div className="ca-wrap">
          {trail(signedIn)}
          <div className="ca-hgrid">
            <div>
              <p className="ca-eyebrow">Show us what you built</p>
              <h1 className="ca-display">Built your playlist app? <span className="ca-mark">Show us.</span></h1>
              <p className="ca-lede">You followed the episodes and made a music app of your own. Send it in and the BCC team will review it. Share your code, a screen recording, or screenshots, whichever is easiest.</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="ca-logo" src="/code-along/ca-logo-music.png" alt="Code Along Beyond: Music" />
            </div>
            <figure className="ca-photo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/code-along/ca-hero-still.jpg" alt="Code Along hosts Daniel Ray and Destiney Williams waving at the camera" />
              <figcaption>Your hosts, Daniel and Destiney</figcaption>
            </figure>
          </div>
        </div>
      </section>

      <section className="ca-sky">
        <div className="ca-wrap ca-grid">
          <div className="ca-sticky" style={{ position: "sticky", top: 24 }}>
            <h2 className="ca-display">What to send</h2>
            <ul className="ca-takes">
              <li><span className="ca-mono">01</span><div><b>Your app’s name.</b> Whatever you called it.</div></li>
              <li><span className="ca-mono">02</span><div><b>Show it running. Pick at least one:</b> a link to your code on GitHub, a screen recording (30 to 60 seconds), or 1 to 3 screenshots with a short note.</div></li>
              <li><span className="ca-mono">03</span><div><b>What your playlist is about.</b> A theme and a few of the songs on it.</div></li>
              <li><span className="ca-mono">04</span><div><b>Which episode you got to.</b> Finished or not, we want to see it.</div></li>
              <li><span className="ca-mono">05</span><div><b>One thing you added (optional).</b> Something that wasn’t in the episodes, big or small.</div></li>
              <li><span className="ca-mono">06</span><div><b>Who reviews it.</b> The BCC team reads every submission. Nothing goes public without your OK.</div></li>
            </ul>
          </div>

          <form className="ca-card" onSubmit={onSubmit} noValidate aria-label="Share your app">
            <p className="ca-badge">Your submission</p>
            <div className="ca-row">
              <div>
                <label className="ca-mono ca-lab" htmlFor="name">Your name</label>
                <input className="ca-in" id="name" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} {...inv("name")} />
                {err("name")}
              </div>
              <div>
                <label className="ca-mono ca-lab" htmlFor="email">Email</label>
                <input className="ca-in" id="email" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} {...inv("email")} />
                {err("email")}
              </div>
            </div>
            <label className="ca-check"><input type="checkbox" id="u18" checked={f.under18} onChange={(e) => set("under18", e.target.checked)} /><span>I’m under 18</span></label>
            {f.under18 && (
              <div className="ca-guard">
                <label className="ca-mono ca-lab" htmlFor="gem">Parent or guardian email</label>
                <input className="ca-in" id="gem" type="email" value={f.guardianEmail} onChange={(e) => set("guardianEmail", e.target.value)} {...inv("guardianEmail")} />
                <p className="ca-hint">We use this to check with them before anything is featured. Nothing goes public without a parent or guardian’s OK.</p>
                {err("guardianEmail")}
              </div>
            )}
            <label className="ca-mono ca-lab" htmlFor="app">App name</label>
            <input className="ca-in" id="app" value={f.appName} onChange={(e) => set("appName", e.target.value)} {...inv("appName")} />
            {err("appName")}

            <fieldset className="ca-opts" id="how" tabIndex={-1}>
              <legend className="ca-mono ca-lab">How do you want to show it? <span className="ca-opt">Pick at least one</span></legend>
              {err("how")}

              <div className={`ca-optc${f.wantGithub ? " on" : ""}`}>
                <label className="ca-check"><input type="checkbox" checked={f.wantGithub} onChange={(e) => set("wantGithub", e.target.checked)} /><span><b>Link to my code</b><br /><small>A GitHub repo with your Xcode project.</small></span></label>
                {f.wantGithub && (
                  <div className="ca-sub">
                    <label className="ca-mono ca-lab" htmlFor="gh" style={{ marginTop: 8 }}>GitHub link</label>
                    <input className="ca-in" id="gh" type="url" placeholder="https://github.com/you/your-app" value={f.githubUrl} onChange={(e) => set("githubUrl", e.target.value)} {...inv("githubUrl")} />
                    {err("githubUrl")}
                  </div>
                )}
              </div>

              <div className={`ca-optc${f.wantRecording ? " on" : ""}`}>
                <label className="ca-check"><input type="checkbox" checked={f.wantRecording} onChange={(e) => set("wantRecording", e.target.checked)} /><span><b>A screen recording</b><br /><small>30 to 60 seconds, from your phone or the Xcode simulator.</small></span></label>
                {f.wantRecording && (
                  <div className="ca-sub">
                    <div className="ca-drop" style={{ marginTop: 8 }}>
                      <div className="top">
                        <div><b style={{ fontWeight: 500 }}>Upload a file</b><div className="ca-hint" style={{ marginTop: 0 }}>mp4 or mov, up to 100 MB.</div></div>
                        <label className="ca-btn sec" style={{ margin: 0 }} htmlFor="rec-file">Choose file</label>
                        <input id="rec-file" type="file" accept="video/mp4,video/quicktime,.mp4,.mov" style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
                          onChange={(e) => { const file = e.target.files?.[0] ?? null; setRecording(file && !fileError("recording", { name: file.name, type: normalizedType(file), size: file.size }) ? file : null); if (file) { const m = fileError("recording", { name: file.name, type: normalizedType(file), size: file.size }); setErrors((p) => ({ ...p, recording: m ?? undefined })); } e.target.value = ""; }} />
                      </div>
                      {recording && (
                        <div className="ca-file"><span>{recording.name} ({(recording.size / 1024 / 1024).toFixed(1)} MB)</span>
                          <button type="button" className="ca-btn sec" style={{ minHeight: 36, padding: "2px 12px" }} onClick={() => setRecording(null)} aria-label={`Remove ${recording.name}`}>Remove</button></div>
                      )}
                    </div>
                    <p className="ca-or">Or paste a link</p>
                    <label className="ca-mono ca-lab" htmlFor="rec-link" style={{ marginTop: 4 }}>Recording link</label>
                    <input className="ca-in" id="rec-link" type="url" placeholder="YouTube unlisted, Google Drive, Loom" value={f.recordingUrl} onChange={(e) => set("recordingUrl", e.target.value)} {...inv("recording")} />
                    {err("recording")}
                  </div>
                )}
              </div>

              <div className={`ca-optc${f.wantShots ? " on" : ""}`}>
                <label className="ca-check"><input type="checkbox" checked={f.wantShots} onChange={(e) => set("wantShots", e.target.checked)} /><span><b>Screenshots and a short note</b><br /><small>1 to 3 images, plus a sentence or two on what we’re looking at.</small></span></label>
                {f.wantShots && (
                  <div className="ca-sub">
                    <div id="shots" tabIndex={-1} className={`ca-drop${over ? " over" : ""}`}
                      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
                      onDrop={(e) => { e.preventDefault(); setOver(false); addShots(e.dataTransfer.files); }}>
                      <div className="top">
                        <div><b style={{ fontWeight: 500 }}>Drag images here</b><div className="ca-hint" style={{ marginTop: 0 }}>Up to {MAX_IMAGES} images: png, jpg, webp or heic, 10 MB each.</div></div>
                        <label className="ca-btn sec" style={{ margin: 0 }} htmlFor="shot-file">Choose files</label>
                        <input id="shot-file" type="file" multiple accept="image/png,image/jpeg,image/webp,image/heic,image/heif,.heic" style={{ position: "absolute", opacity: 0, width: 1, height: 1 }}
                          onChange={(e) => { if (e.target.files) addShots(e.target.files); e.target.value = ""; }} />
                      </div>
                      {shots.length > 0 && (
                        <div className="ca-files">
                          {shots.map((s, n) => (
                            <div className="ca-thumb" key={`${s.name}-${n}`}>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={previews[n]} alt="" />
                              <small>{s.name}</small>
                              <button type="button" className="x" aria-label={`Remove ${s.name}`} onClick={() => setShots(shots.filter((_, i) => i !== n))}>×</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    {err("screenshots")}
                    <label className="ca-mono ca-lab" htmlFor="note">Short note <span className="ca-opt">Optional</span></label>
                    <textarea className="ca-in" id="note" style={{ minHeight: 72 }} value={f.screenshotNote} onChange={(e) => set("screenshotNote", e.target.value)} {...inv("screenshotNote")} />
                    {err("screenshotNote")}
                  </div>
                )}
              </div>
            </fieldset>

            <label className="ca-mono ca-lab" htmlFor="theme">What’s your playlist about?</label>
            <textarea className="ca-in" id="theme" value={f.playlistAbout} onChange={(e) => set("playlistAbout", e.target.value)} {...inv("playlistAbout")} />
            {err("playlistAbout")}
            <label className="ca-mono ca-lab" htmlFor="ep">Episode you got to</label>
            <select className="ca-in" id="ep" value={f.episode} onChange={(e) => set("episode", e.target.value)} {...inv("episode")}>
              <option value="">Choose one</option>
              {EPISODES.map((x) => <option key={x}>{x}</option>)}
            </select>
            {err("episode")}
            <label className="ca-mono ca-lab" htmlFor="add">What did you add that wasn’t in the episodes? <span className="ca-opt">(optional)</span></label>
            <textarea className="ca-in" id="add" placeholder="A shuffle button, a different layout, a feature from Apple Intelligence…" value={f.addedText} onChange={(e) => set("addedText", e.target.value)} {...inv("addedText")} />
            {err("addedText")}
            <label className="ca-mono ca-lab" htmlFor="zip">Zip code</label>
            <input className="ca-in" id="zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} placeholder="30303" value={f.zip} onChange={(e) => set("zip", e.target.value)} {...inv("zip")} />
            <p className="ca-hint">A US 5-digit zip code. It helps us see where our learners are.</p>
            {err("zip")}
            {/* Wording is a placeholder, pending legal review. */}
            <label className="ca-check"><input type="checkbox" id="perm" checked={f.guardianPermission} onChange={(e) => set("guardianPermission", e.target.checked)} {...inv("guardianPermission")} /><span>I have permission from my parent or guardian to submit this information. <span className="ca-opt">Required</span></span></label>
            {err("guardianPermission")}
            <label className="ca-check"><input type="checkbox" id="consent" checked={f.consent} onChange={(e) => set("consent", e.target.checked)} /><span>BCC can feature my app on its channels, with my first name and app name. I know BCC reviews it first and nothing goes public without my OK. <span className="ca-opt">Optional</span></span></label>

            <div className="ca-hp" aria-hidden="true"><label>Website<input tabIndex={-1} autoComplete="off" name="website" value={hp} onChange={(e) => setHp(e.target.value)} /></label></div>
            <TurnstileWidget siteKey={turnstileSiteKey} onToken={onToken} />

            {formError && <p className="ca-msg" role="alert" data-testid="ca-form-error">{formError}</p>}
            <button className="ca-btn" type="submit" disabled={!!busy} style={{ width: "100%", marginTop: 24 }}>{busy || "Submit my app →"}</button>
            <p className="ca-mono" style={{ marginTop: 12 }}>BCC staff review submissions. We only use your email to reply.</p>
          </form>
        </div>
      </section>

      <Showcase />

      <section className="ca-night"><div className="ca-wrap"><p>Not finished? <span className="ca-mark">Send what you have.</span> A half-built app still counts.</p></div></section>
    </>
  );
}
