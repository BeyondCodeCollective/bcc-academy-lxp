# Library

On-demand video series on learn.wearebcc.org (BCC only, never on learn.wearebgc.org). Learners browse by category, then platform, and watch each series in order. Videos are YouTube embeds (youtube-nocookie.com), not re-hosted. Watching needs a free account; browsing does not. Tables: `library_series`, `library_videos`, `library_progress` (migration `20261216000000_library.sql`).

## Launch switch

The Library is hidden until launch. Non-admins get a 404 on every `/library` route and see no Library tab. To launch, set one environment variable in Vercel (project `learning-portal`, Production) and redeploy:

```
LIBRARY_LAUNCHED=true
```

To hide it again, delete the variable (or set it to anything else) and redeploy. Admins (`admin`, `super_admin`, master and listed admin emails) always see it.

## Add a video to a series

A plain insert, no code change and no redeploy. `position` is the order within the series; this puts the video last. Get the title and channel from `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=<ID>&format=json`.

```sql
insert into library_videos (series_id, youtube_id, title, channel_name, description, resources, position)
select s.id,
       'YOUTUBE_ID',
       'Video title',
       'Channel name',
       null, -- optional text shown under the video
       '[]'::jsonb, -- optional links, e.g. '[{"label":"Slides","url":"https://example.com/slides"}]'
       coalesce((select max(position) from library_videos where series_id = s.id), 0) + 1
from library_series s
where s.slug = 'ai-engineering-claude'
on conflict (series_id, youtube_id) do nothing;
```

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
update library_videos set description = 'New text' where youtube_id = 'YOUTUBE_ID';
delete from library_videos where youtube_id = 'YOUTUBE_ID' and series_id = (select id from library_series where slug = 'SERIES_SLUG');
```

Deleting a video also deletes learners' progress rows for it. To retire a whole series, delete it from `library_series` (its videos and their progress go with it).

## Access rules

Catalog tables are readable by everyone. `library_progress` can be read and written only by the learner who owns the row. Insert and update on the catalog needs the service role (the SQL editor, or the LXP bot).
