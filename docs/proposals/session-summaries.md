# Proposal: AI session summaries from Zoom recordings

Issue #1504. Research only, nothing built, no recording or transcript was read or sent to a model. Counts below come from read-only queries on 2026-12-05.

## What we have today

The hourly cron (`src/app/api/cron/zoom-recordings/route.ts`) imports one MP4 per run into private Blob and stores `blob:<path>` in `session_content.recording_url`. `listRecordings` in `src/lib/zoom-recordings.ts` filters Zoom's file list to `file_type === "MP4"`, so transcripts, chat and audio files are ignored even when Zoom produces them. Learners see the video in `RecordingCard` on the week page, and nothing else comes with it.

Of 182 session rows, 68 have a recording (60 in Blob, 8 older links). In Zoom's last 30 days there are 7 cloud recordings over 5 minutes (about 49 minutes on average). Each has MP4, M4A and CHAT files. **None has a TRANSCRIPT or CC file**, so the account does not currently generate Zoom's audio transcript. Turning it on is an account setting (Zoom admin, Recording, "Audio transcript"), and it only applies to future sessions. Past recordings would need our own transcription.

## Cheapest path

**Option A, Zoom transcript plus gateway model (recommended).** Enable the setting. Extend the existing cron to also fetch the TRANSCRIPT (VTT) file for the same meeting, a few hundred KB of text. A second step reads the VTT and calls `generateObject` on `google/gemini-2.5-flash` through the AI Gateway, the same pattern as the tutor and course import. A 50 minute class is roughly 9k input tokens and 1.5k output tokens. At current Flash list prices (about $0.30 and $2.50 per million tokens, to be confirmed against the gateway dashboard) that is under one cent per session. Latency is 10 to 30 seconds for the model call, and the transcript is usually ready at Zoom within an hour of the class ending. Zoom's transcript is free on our plan, but its accuracy on accents, names and technical terms is mediocre, which matters for a course that teaches jargon.

**Option B, our own transcription.** The M4A is already in Zoom's file list, so we could send audio to a speech model. Typical hosted rates are about $0.006 per minute, so roughly $0.30 per session, 30 to 100 times Option A, plus a heavier job (a 50 MB download and a long call) that fits the 800 second cron budget only if it is the single task in the run. Better accuracy and it works on the 68 past recordings. It also sends raw learner voices to a second vendor. Not worth it for a first version.

**Where it runs.** A separate cron, `/api/cron/session-summaries`, every hour at :50. Keeping it apart from the import cron means a model failure never blocks video import, and it can process one session per run with the same idempotent pattern (skip rows that already have a summary). The import cron only needs a small change: save the transcript to private Blob as `transcripts/<track>/week-N.vtt` and record the path.

## What the learner sees

A "Session recap" block under the video on the week page: a three to five sentence overview, five to eight key points each linking to a timestamp that seeks the player (`RecordingCard` would need a seek handle), and a short action items list (homework mentioned, deadlines, things to bring next week). Nothing about individual learners. Stored in a new `session_summaries` table keyed on `session_content.id` with `status` (`draft`, `published`), the model name, and the edited text.

**Review: instructor approves.** This follows "human in the lead". The summary lands as a draft in the admin week editor, the instructor or TA edits and publishes, and learners never see a draft. Auto-publish with an edit option is faster but puts unreviewed model text, including mis-heard names or invented action items, in front of learners with the instructor's name on the class. Start with approve, and revisit auto-publish for a program once instructors say they rarely edit.

## Privacy

Transcripts hold learner names, voices turned into text, and sometimes personal stories or contact details. The prompt should ask for no names (use "a learner" or "the group") and the output schema should have no field for people. Before the model call, strip email addresses and phone numbers with a regex pass and drop speaker labels that match enrolled learners, keeping only a host or instructor label. Keep the VTT in private Blob, readable by admins only, and delete it 30 days after the summary is published (the summary is the product, the transcript is not). Never show a transcript to learners in the first version. Opt-in per program through a flag next to `tutorConfig`, off by default. Youth programs (BGC) stay off until BGC's policy owner signs off, and any program with minors or sensitive topics should say so in its enrollment terms before this runs.

## Risks

- Zoom transcript quality is uneven, so summaries can get terms wrong. Mitigated by instructor review.
- Models invent action items. The prompt must say "only things the instructor said", and the review step checks them.
- Timestamps drift if the Zoom file was trimmed. Use the VTT's own times against the imported MP4, and skip links if the durations differ by more than a few seconds.
- A transcript failure should leave the week page exactly as it is today.
- Cost is negligible, but add a per-run cap and a log row so a retry loop cannot spend unnoticed.

## Recommendation

Go with Option A, **effort M** (about one week for the full flow, instructor review included). Do not build transcription ourselves.

**First PR (S):** no learner-facing change. Extend `listRecordings` to return the TRANSCRIPT file URL, have the import cron store the VTT in private Blob, and add the `session_summaries` migration. Before merging, Fonz or Zoom admin turns on the audio transcript setting. After one real class produces a transcript, the second PR adds the summarizer cron, the admin draft editor, and the learner recap block behind a per-program flag. The migration needs a named owner to apply it to prod.
