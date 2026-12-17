# Library

On-demand video series on learn.wearebcc.org (BCC only, never on learn.wearebgc.org). Learners browse by category, then platform, and watch each series in order. Videos are YouTube embeds (youtube-nocookie.com), not re-hosted. YouTube is a placeholder: each video row has a `provider` (`youtube`, `file` or `mux`) and a `source`, so BCC-made videos can replace the YouTube ones with a data update only (see "Swap a video"). Watching needs a free account; browsing does not. Tables: `library_series`, `library_videos`, `library_progress` (migration `20261216000000_library.sql`).

## Launch switch

The Library is hidden until launch. Non-admins get a 404 on every `/library` route and see no Library tab. To launch, set one environment variable in Vercel (project `learning-portal`, Production) and redeploy:

```
LIBRARY_LAUNCHED=true
```

To hide it again, delete the variable (or set it to anything else) and redeploy. Admins (`admin`, `super_admin`, master and listed admin emails) always see it.

## How a video row works

| Column | Meaning |
|---|---|
| `provider` | `youtube` (now), `file` (self-hosted mp4 or webm), or `mux` |
| `source` | YouTube video id, or an https file URL, or a Mux playback id |
| `slug` | Stable page address `/library/<series>/<slug>`. Never changes on a swap |
| `channel_name` | Optional outside creator credit. `null` for BCC-made videos, then no credit line shows |
| `thumbnail_url` | Optional poster. YouTube and Mux have their own; a `file` video needs one to show a poster |

Learner progress is keyed by the video row's `id`, so as long as you update the row (never delete and re-insert it), progress and "continue where you left off" survive. Self-hosted files must be served from an allowed media host (Supabase storage or Vercel Blob, see `media-src` in `next.config.ts`); another host needs a one-line CSP edit.

## Add a video to a series

A plain insert, no code change and no redeploy. `position` is the order within the series; this puts the video last. For YouTube, get the title and channel from `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<ID>&format=json`. Use the YouTube id as the slug.

```sql
insert into library_videos (series_id, provider, source, slug, title, channel_name, description, resources, position)
select s.id,
       'youtube',
       'YOUTUBE_ID',
       'YOUTUBE_ID',   -- slug: lowercase letters, digits, hyphens or underscores
       'Video title',
       'Channel name',
       null, -- optional text shown under the video
       '[]'::jsonb, -- optional links, e.g. '[{"label":"Slides","url":"https://example.com/slides"}]'
       coalesce((select max(position) from library_videos where series_id = s.id), 0) + 1
from library_series s
where s.slug = 'ai-engineering-claude'
on conflict (series_id, slug) do nothing;
```

A BCC-made video is the same insert with `provider` `'file'` (source = file URL) or `'mux'` (source = playback id), `channel_name` `null`, and a readable slug such as `welcome-to-claude`.

## Swap a video (YouTube to a BCC-made video)

An update of the same row, no code change and no learner progress lost. The page address stays the same.

```sql
update library_videos
set provider = 'file',                                   -- or 'mux'
    source = 'https://<blob-host>/library/welcome.mp4',  -- or the Mux playback id
    channel_name = null,                                 -- BCC-made: no outside credit
    thumbnail_url = 'https://<blob-host>/library/welcome.jpg', -- file videos only, optional
    title = 'Welcome to Claude'                          -- optional, if the BCC cut is titled differently
where series_id = (select id from library_series where slug = 'ai-engineering-claude')
  and slug = 'ntDIxaeo3Wg';
```

To swap a whole series, run the update once per video. Check the result with `select slug, provider, source, channel_name from library_videos where series_id = (select id from library_series where slug = 'ai-engineering-claude') order by position;`.

Series slugs today: `ai-engineering-claude`, `ai-engineering-microsoft`, `ai-engineering-apple`, `ai-engineering-github`, `game-development-roblox`, `entrepreneurship-claude`, `workflow-automation-claude`.

## Add a new series

Insert the series, then its videos with the statement above. A new category appears automatically as soon as a series uses it. Series and categories show in `position` order, so give a new series the next number (`select max(position) + 1 from library_series`).

```sql
insert into library_series (slug, category, platform, title, description, position)
values (
  'game-development-unity',        -- url slug, lowercase with hyphens
  'Game Development',              -- category heading on /library
  'Unity',                         -- platform label on the card
  'Make games with Unity',         -- series title
  'One sentence on what you will learn.',
  (select coalesce(max(position), 0) + 1 from library_series)
);
```

## Edit or remove

```sql
update library_videos set description = 'New text' where slug = 'VIDEO_SLUG' and series_id = (select id from library_series where slug = 'SERIES_SLUG');
delete from library_videos where slug = 'VIDEO_SLUG' and series_id = (select id from library_series where slug = 'SERIES_SLUG');
```

Deleting a video also deletes learners' progress rows for it. To retire a whole series, delete it from `library_series` (its videos and their progress go with it).

## Access rules

Catalog tables are readable by everyone. `library_progress` can be read and written only by the learner who owns the row. Insert and update on the catalog needs the service role (the SQL editor, or the LXP bot).

## Steps (Code Along)

A video can be split into steps. The video page then shows a step panel beside the video (under it on a narrow window): the current step with its instructions and checklist, a "Catch me up" zip, a Next step button that stays locked until every box is ticked, and a chapter list that seeks the player. A video with no steps is unchanged. Tables: `library_steps`, `library_step_progress` (migration `20261217000000_library_steps.sql`). Progress is keyed by step id and the step belongs to the video row, so a YouTube to self-hosted swap keeps every learner's steps.

Hide a series until you launch it (admins still see it, even after `LIBRARY_LAUNCHED=true`):

```sql
update library_series set hidden = true where slug = 'code-along';   -- false to launch
```

Add steps to a video. `checklist` is a JSON array of strings, `start_seconds` is where the step begins, `body` is plain text with `backticks` for inline code:

```sql
insert into library_steps (video_id, position, title, body, start_seconds, checklist, code_url)
select v.id, 1, 'Create the project', 'Open Xcode and make a new `App` project.', 0,
       '["Xcode is open", "Project is named MusicApp"]'::jsonb,
       'https://<project>.supabase.co/storage/v1/object/public/code-along/ep1-step1.zip'
from library_videos v join library_series s on s.id = v.series_id
where s.slug = 'code-along' and v.slug = 'episode-1';
```

Code zips live in the public `code-along` storage bucket (created by the migration; zip files up to 50 MB). Upload from the Supabase dashboard (Storage, code-along) and paste the public URL into `code_url`. Only https URLs are linked. Seeking: YouTube and self-hosted files seek in place; Mux reloads the embed at the start time. The YouTube IFrame API script is allowed in `script-src` for this.
