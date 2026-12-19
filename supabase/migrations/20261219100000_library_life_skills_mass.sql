-- Life Skills: MASS with Angel Aviles, one video. Additive and re-runnable: on conflict do nothing,
-- so an environment that already has the series (prod, hidden until launch) is left as it is.
insert into library_series (slug, category, platform, title, description, position, hidden)
values ($q$life-skills-mass$q$, $q$Life Skills$q$, $q$MASS$q$, $q$MASS with Angel Aviles$q$, $q$Angel Aviles explains MASS: mindset, agency, story and strategy.$q$, 10, false)
on conflict (slug) do nothing;

insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', $q$IiN_CU_yhC0$q$, $q$IiN_CU_yhC0$q$, $q$MASS with Angel Aviles$q$, null, 1
from library_series s where s.slug = $q$life-skills-mass$q$
on conflict (series_id, slug) do nothing;
