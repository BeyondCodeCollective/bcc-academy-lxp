-- Events that are still run in Hivebrite carry the URL where people register.
-- When set, the LXP shows a link out instead of taking its own registration.
-- Additive and reversible: alter table events drop column source_url, drop column source;
alter table events add column if not exists source_url text;
alter table events add column if not exists source text;
