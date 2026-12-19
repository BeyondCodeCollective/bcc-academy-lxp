-- Library catalog update. Additive only: new rows, plus one reparent. No table or column is
-- created, changed or dropped, and no progress row is touched or deleted.
-- 1. Roblox: the old eight videos move (same rows, same ids) into a new hidden series, so any
--    learner progress on them stays valid and is just no longer listed. The official Roblox
--    Creators videos are inserted into the public Roblox series.
-- 2. New series: ServiceNow, Security+, Network+, Tech+.
-- Left out on purpose: Sr6K05mDjh4 (ServiceNow AI Agent Studio overview), whose owner turned
-- embedding off, so it cannot play in the Library.
-- Re-running is safe: guarded inserts, and the reparent only matches rows still in the old series.

insert into library_series (slug, category, platform, title, description, position, hidden)
select $q$game-development-roblox-archive$q$, category, platform, title, description, 99, true
from library_series where slug = $q$game-development-roblox$q$
on conflict (slug) do nothing;

update library_videos set series_id = (select id from library_series where slug = $q$game-development-roblox-archive$q$)
where series_id = (select id from library_series where slug = $q$game-development-roblox$q$)
  and source in ($q$p005iduooyw$q$, $q$9MUgLaF22Yo$q$, $q$P2ECl-mLmvY$q$, $q$LWL5QUdSQiA$q$, $q$GE6Z1n57yDU$q$, $q$0ENeVVC9QT0$q$, $q$ujCTnQSR_KY$q$, $q$OfObWnrucRY$q$)
  and exists (select 1 from library_series where slug = $q$game-development-roblox-archive$q$);

insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$vIiVbFiDbBE$q$, $q$How to get started creating on Roblox$q$, $q$Roblox Creators$q$, 1),
  ($q$lAKBYXLkNGU$q$, $q$Enyu opens Studio for the first time (feat. Enyu)$q$, $q$Roblox Creators$q$, 2),
  ($q$_RxK6l2y7Ac$q$, $q$What are experiences?$q$, $q$Roblox Creators$q$, 3),
  ($q$FzmFAm00A8g$q$, $q$What are objects?$q$, $q$Roblox Creators$q$, 4),
  ($q$Mdgk49Evink$q$, $q$How to get your code to run on Roblox$q$, $q$Roblox Creators$q$, 5),
  ($q$T--CNfkfBBQ$q$, $q$How to graybox on Roblox$q$, $q$Roblox Creators$q$, 6),
  ($q$XgkmKxyRuWE$q$, $q$How to customize lighting and edit terrain on Roblox$q$, $q$Roblox Creators$q$, 7),
  ($q$XsY8xhluuZM$q$, $q$How to make a game using AI on Roblox$q$, $q$Roblox Creators$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$game-development-roblox$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$workflow-automation-servicenow$q$, $q$Workflow Automation$q$, $q$ServiceNow$q$, $q$Automate workflows with ServiceNow$q$, $q$Build flows and subflows in Workflow Studio, then meet Now Assist and AI agents.$q$, 8) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$WOYHVo5MmPI$q$, $q$Overview of flows in Workflow Studio$q$, $q$ServiceNow Documentation$q$, 1),
  ($q$VnVpqtw-GqI$q$, $q$Getting started with flows in Workflow Studio$q$, $q$ServiceNow Documentation$q$, 2),
  ($q$T3DD2JB3a-A$q$, $q$Use Triggers in Workflow Studio$q$, $q$ServiceNow Documentation$q$, 3),
  ($q$J5q96JjOzWU$q$, $q$Source-to-pay | Create a subflow in Workflow Studio$q$, $q$ServiceNow Documentation$q$, 4),
  ($q$JKhMV-uA8Kw$q$, $q$Now Assist overview$q$, $q$ServiceNow Documentation$q$, 5),
  ($q$URJbG8HF5D0$q$, $q$Now Assist AI agents$q$, $q$ServiceNow Documentation$q$, 6),
  ($q$jAugdVP2tPk$q$, $q$Build anywhere with the ServiceNow SDK and Claude Code Intro$q$, $q$ServiceNow Documentation$q$, 7)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$workflow-automation-servicenow$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$cybersecurity-security-plus$q$, $q$Cybersecurity$q$, $q$CompTIA$q$, $q$Security+ SY0-701 study course$q$, $q$Professor Messer walks through the Security+ exam topics, from security controls to policies.$q$, 9) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$STM3EUvL7wg$q$, $q$Security Controls - CompTIA Security+ SY0-701 - 1.1$q$, $q$Professor Messer$q$, 1),
  ($q$YtT8q2mUM9c$q$, $q$Physical Security - CompTIA SY0-701 Security+ - 1.2$q$, $q$Professor Messer$q$, 2),
  ($q$zC_Pndpg8-c$q$, $q$Zero Trust - CompTIA Security+ SY0-701 - 1.2$q$, $q$Professor Messer$q$, 3),
  ($q$xHAMEF7-inQ$q$, $q$Public Key Infrastructure - CompTIA Security+ Sy0-701 - 1.4$q$, $q$Professor Messer$q$, 4),
  ($q$6xUH0t6ugIM$q$, $q$Threat Actors - CompTIA Security+ SY0-701 - 2.1$q$, $q$Professor Messer$q$, 5),
  ($q$-eZs8wjjGGE$q$, $q$An Overview of Malware - CompTIA Security+ SY0-701 - 2.4$q$, $q$Professor Messer$q$, 6),
  ($q$ZoOyyqhptik$q$, $q$Identity and Access Management - CompTIA Security+ SY0-701 - 4.6$q$, $q$Professor Messer$q$, 7),
  ($q$5kY9kvzeWjA$q$, $q$Security Policies - CompTIA Security+ SY0-701 - 5.1$q$, $q$Professor Messer$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$cybersecurity-security-plus$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$cybersecurity-network-plus$q$, $q$Cybersecurity$q$, $q$CompTIA$q$, $q$Network+ N10-009 study course$q$, $q$Professor Messer covers how networks work, from the OSI model to cabling, addressing and DNS.$q$, 10) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$AYgXr1dynKU$q$, $q$Understanding the OSI Model - CompTIA Network+ N10-009 - 1.1$q$, $q$Professor Messer$q$, 1),
  ($q$iqjj4ZSPV08$q$, $q$Networking Devices - CompTIA Network+ N10-009 - 1.2$q$, $q$Professor Messer$q$, 2),
  ($q$wI2x6eGF1Yg$q$, $q$Cloud Models - CompTIA Network+ N10-009 - 1.3$q$, $q$Professor Messer$q$, 3),
  ($q$9Vx-awO6qfc$q$, $q$Network Communication - CompTIA Network+ N10-009 - 1.4$q$, $q$Professor Messer$q$, 4),
  ($q$zoefzxHIfPc$q$, $q$Copper Cabling - CompTIA Network+ N10-009 - 1.5$q$, $q$Professor Messer$q$, 5),
  ($q$3ARTjvpZCoQ$q$, $q$Network Topologies - CompTIA Network+ N10-009 - 1.6$q$, $q$Professor Messer$q$, 6),
  ($q$JNNcyZ_VE2A$q$, $q$IPv4 Addressing - CompTIA Network+ N10-009 - 1.7$q$, $q$Professor Messer$q$, 7),
  ($q$S4s3vgm4h84$q$, $q$An Overview of DNS - CompTIA Network+ N10-009 - 3.4$q$, $q$Professor Messer$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$cybersecurity-network-plus$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$cybersecurity-tech-plus$q$, $q$Cybersecurity$q$, $q$CompTIA$q$, $q$Tech+ FC0-U71 full course$q$, $q$One full-length course covering the IT fundamentals behind the Tech+ exam.$q$, 11) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$uk7uhpyNmhE$q$, $q$CompTIA Tech+ FC0-U71 - Full Course$q$, $q$Technical Institute of America$q$, 1)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$cybersecurity-tech-plus$q$
on conflict (series_id, slug) do nothing;

