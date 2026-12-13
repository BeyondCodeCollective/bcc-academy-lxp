# GFX1000 program headers into the LXP (#1439)

GFX1000 makes header art. This is the hand-off contract and the importer that lands it on the right course or landing page without an admin uploading it by hand. GFX1000 never writes to the LXP; it produces a package folder, and an LXP operator runs the importer on it.

## Where headers live today

| Slot | Column | Shown on |
|---|---|---|
| `cover` | `track_overrides.cover_image_url`, keyed `(program_id, track_slug)` | learner pre-start course page, catalog cards |
| `landing_hero` | `landing_pages.hero_image_url`, keyed `slug` | `/bcc/<slug>`, also the share image when the page has no OG image |

Program branding (`programs.accent`, `programs.logo_url`) is a color and a logo, not a header, so it is out of scope. Images are stored in the public `landing` Supabase bucket and served as that public URL. The only Vercel Blob token belongs to a private store, so headers do not go to Blob. Admin uploads convert to WebP and cap the long edge at 2400px; imported files follow the same limits.

## The package

GFX1000's `pipeline/atrium_publish.py package` already writes this. The importer reads it as is.

```
<package-dir>/
  manifest.json
  <manifest.file.name>      the art, JPEG or WebP
```

`manifest.json` fields the importer requires:

```json
{
  "version": 1,
  "target": { "org": "bcc", "program_slug": "ai-basics", "slot": "cover" },
  "file": { "name": "bcc-ai-basics-cover.webp", "sha256": "<64 hex>" },
  "approval": { "status": "approved", "by": "Fonz" },
  "checks": { "valid": true }
}
```

- `target.program_slug` is the key of the row: the course `track_slug` for `cover`, the landing page `slug` for `landing_hero`. Lowercase letters, digits, hyphens.
- `target.lxp_program` is optional: a `programs.slug`. Needed only when the same course slug exists in more than one program (the importer stops and says so). The `--program` flag does the same.
- `approval.status` must be `approved` with a named person. Unapproved packages are rejected.

## Image rules (rejected if broken)

- JPEG or WebP, read from the file header, not the extension. WebP preferred (smaller; JPEG passes with a warning).
- 3:2, width at least 1600px, long edge at most 2400px. 2400x1600 is the target.
- 8MB or less.
- `file.sha256` matches the file, so an edited file after export is caught.
- Text-free art, subject inside the center 800x880 box, not pre-darkened. These are GFX1000 export rules (see its `INTEGRATION.md`); the importer cannot see them, so approval is the check.

## Running it

```sh
node scripts/import-gfx-headers.mjs <package-dir> --check      # manifest and image only, no database
node --env-file=.env.local scripts/import-gfx-headers.mjs <package-dir>            # dry run: resolves the row, prints the plan
node --env-file=.env.local scripts/import-gfx-headers.mjs <package-dir> --apply    # uploads and sets one column on one row
```

- The dry run is the default and prints current value, new value and action.
- The file is stored at `landing/gfx/<slot>/<slug>-<sha12>.<ext>`. The name comes from the content, so running it twice is a no-op.
- A hand-set image (anything not under `landing/gfx/`) is kept unless `--replace` is passed. A previous GFX import is always replaceable.
- The log prints the previous value, so the change can be reversed by hand.
- `--apply` against the production project is refused. A production change goes through the admin upload (Manage Courses, Edit, Cover image, Upload, or Landing, Hero image), or a reviewed run that lifts the guard in a follow-up.
- The importer does not create the course or landing page. If the row is missing it stops and says so.

## What GFX1000 would need to change

Nothing breaks today; its manifest already matches. Suggested, as notes for that repo:

1. Say in `manifest.json` which program the course lives in (`target.lxp_program`) when it is known, so the importer never has to ask.
2. Export WebP as the default (the `package` command writes `.jpg` today).
3. Reconcile the two specs: the `lxp-header-design` skill describes a 1600x1067 composed poster with text; the LXP slots want 2400x1600 text-free art. Both are 3:2, so 1600x1067 posters pass the size check, but a baked-in headline is cropped and shown twice. Keep the poster for social and email and send the text-free export here.
4. Replace the manual hand-off note (`handoff.mode: manual`) with a pointer to this doc once an operator runs the importer.

## Not built, and why

A master-only admin or Slack action would need server upload code and a review of who may trigger it. The script covers the need with a dry run and an operator, and the same checks (`scripts/lib/gfx-headers.mjs`) can back an admin action later.

## Verified

Unit tests in `src/lib/gfx-headers.test.ts`. The dry run against staging (`bdmrhbbtvzkipqmvkyxe`) reached the target lookup and stopped: staging has no `track_overrides` or `landing_pages` table and no `landing` bucket, so a full plan there needs those migrations applied first.
