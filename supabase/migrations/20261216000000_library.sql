-- Library: on-demand video series on learn.wearebcc.org (#1643). Additive only: three new
-- tables, their policies and the first seven series. Nothing existing is touched.
-- The catalog (series, videos) is readable by everyone; progress is readable and writable
-- only by its owner. Adding a video later is a plain insert, see docs/library.md.
-- Re-running is safe: every create is guarded and every seed row is on conflict do nothing.

create table if not exists library_series (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  category text not null,
  platform text not null,
  title text not null,
  description text,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists library_videos (
  id uuid primary key default gen_random_uuid(),
  series_id uuid not null references library_series(id) on delete cascade,
  -- How the video is played. 'youtube' now (source = the video id); later 'file' (source = an
  -- https URL to an mp4 or webm) or 'mux' (source = the Mux playback id). Swapping a video is an
  -- update of provider and source on the same row, so learner progress (keyed by id) is kept.
  provider text not null default 'youtube' check (provider in ('youtube', 'file', 'mux')),
  source text not null,
  -- Stable page address, /library/<series>/<slug>. Unchanged by a swap.
  slug text not null,
  title text not null,
  -- Optional outside creator credit. Null for BCC-made videos: no credit line is shown.
  channel_name text,
  thumbnail_url text,
  description text,
  resources jsonb not null default '[]'::jsonb,
  position int not null default 0,
  created_at timestamptz not null default now(),
  unique (series_id, slug)
);
create index if not exists library_videos_series_idx on library_videos (series_id, position);

create table if not exists library_progress (
  student_id uuid not null references auth.users(id) on delete cascade,
  video_id uuid not null references library_videos(id) on delete cascade,
  watched boolean not null default false,
  last_opened_at timestamptz not null default now(),
  primary key (student_id, video_id)
);

alter table library_series enable row level security;
alter table library_videos enable row level security;
alter table library_progress enable row level security;

drop policy if exists "library_series readable by all" on library_series;
create policy "library_series readable by all" on library_series for select using (true);
drop policy if exists "library_videos readable by all" on library_videos;
create policy "library_videos readable by all" on library_videos for select using (true);

drop policy if exists "library_progress owner select" on library_progress;
create policy "library_progress owner select" on library_progress for select using ((select auth.uid()) = student_id);
drop policy if exists "library_progress owner insert" on library_progress;
create policy "library_progress owner insert" on library_progress for insert with check ((select auth.uid()) = student_id);
drop policy if exists "library_progress owner update" on library_progress;
create policy "library_progress owner update" on library_progress for update using ((select auth.uid()) = student_id) with check ((select auth.uid()) = student_id);
drop policy if exists "library_progress owner delete" on library_progress;
create policy "library_progress owner delete" on library_progress for delete using ((select auth.uid()) = student_id);

-- Seed: titles and channels are the creators' own, from YouTube oEmbed.

insert into library_series (slug, category, platform, title, description, position) values ($q$ai-engineering-claude$q$, $q$AI Engineering$q$, $q$Claude$q$, $q$Getting started with Claude$q$, $q$Learn to work with Claude, from your first prompt to building real things with it.$q$, 1) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$9oJySubZRSA$q$, $q$The Ultimate Beginner’s Guide to Claude AI$q$, $q$Metics Media$q$, 1),
  ($q$ntDIxaeo3Wg$q$, $q$Claude Code - Full Tutorial for Beginners$q$, $q$Tech With Tim$q$, 2),
  ($q$C2GpeepcmYs$q$, $q$Claude Code Crash Course For Developers$q$, $q$Traversy Media$q$, 3),
  ($q$gh2_PhgZGsM$q$, $q$Claude Code for Beginners Tutorial [Full Course]$q$, $q$freeCodeCamp.org$q$, 4),
  ($q$gHB4JFG9i3k$q$, $q$Claude Code: Build Your First AI Agent$q$, $q$Teacher's Tech$q$, 5),
  ($q$u2QqWkMv3Lg$q$, $q$Claude Code Full Course 2026 | How Senior Engineers Actually Build with AI$q$, $q$JavaScript Mastery$q$, 6),
  ($q$3TwbE7gv6qo$q$, $q$Learn 99% Of Claude Code in One Video$q$, $q$Tech With Tim$q$, 7)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$ai-engineering-claude$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$ai-engineering-microsoft$q$, $q$AI Engineering$q$, $q$Microsoft$q$, $q$Building with Microsoft AI$q$, $q$Build AI agents with Microsoft 365 Copilot, Copilot Studio and Microsoft Foundry, in the order to learn them.$q$, 2) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$dX9MJM5EokE$q$, $q$How to Use Microsoft Copilot Studio (Step-by-Step Tutorial)$q$, $q$Kevin Stratvert$q$, 1),
  ($q$Iz3ul6hSeTs$q$, $q$How to Build an AI Agent with Microsoft 365 Copilot (No Code Step-by-Step Guide)$q$, $q$Teacher's Tech$q$, 2),
  ($q$4yQDmJ1n-dU$q$, $q$Build and Use Agents in Microsoft 365 Copilot: Complete Tutorial (2026)$q$, $q$Lisa Crosbie$q$, 3),
  ($q$OZ_NgoFDiHI$q$, $q$Master Autonomous AI Agents in Microsoft Copilot Studio - Easy to Build & Extremely Powerful$q$, $q$Collaboration Simplified$q$, 4),
  ($q$WKKdBC2zM3k$q$, $q$Using Multi-agent Orchestration in Microsoft Copilot Studio (Parent Child Copilot Agents Tutorial)$q$, $q$Collaboration Simplified$q$, 5),
  ($q$C6rxEGJay70$q$, $q$Microsoft Foundry - AI app & agent factory$q$, $q$Microsoft Mechanics$q$, 6),
  ($q$XHealU2WXho$q$, $q$Microsoft Foundry Full Tutorial: From Basics to Agentic AI (2026)$q$, $q$Powercademy$q$, 7),
  ($q$ZP_U8eKBy2g$q$, $q$Building Ai agents With Microsoft Foundry- Build ,Govern AI Apps And Agents at Scale$q$, $q$Krish Naik$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$ai-engineering-microsoft$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$ai-engineering-apple$q$, $q$AI Engineering$q$, $q$Apple$q$, $q$Building with Apple intelligence$q$, $q$Machine learning and on-device AI on Apple platforms, including the Foundation Models framework.$q$, 3) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$wzQlws_Hxfw$q$, $q$WWDC25: Discover machine learning & AI frameworks on Apple platforms | Apple$q$, $q$Apple Developer$q$, 1),
  ($q$mJMvFyBvZEk$q$, $q$WWDC25: Meet the Foundation Models framework | Apple$q$, $q$Apple Developer$q$, 2),
  ($q$SPYTZMVLRyM$q$, $q$Getting Started with Apple's Foundation Models Framework (On-Device AI Demo!)$q$, $q$Swift and Tips$q$, 3),
  ($q$XuX66Oljro0$q$, $q$WWDC25: Code-along: Bring on-device AI to your app using the Foundation Models framework | Apple$q$, $q$Apple Developer$q$, 4),
  ($q$6Wgg7DIY29E$q$, $q$WWDC25: Deep dive into the Foundation Models framework | Apple$q$, $q$Apple Developer$q$, 5),
  ($q$Xrv8m_EHCbg$q$, $q$WWDC26: What’s new in the Foundation Models framework | Apple$q$, $q$Apple Developer$q$, 6),
  ($q$XJFfCVW1UZ0$q$, $q$WWDC26: Meet Core AI | Apple$q$, $q$Apple Developer$q$, 7),
  ($q$nxW29TKIL0w$q$, $q$WWDC26: Build agentic app experiences with the Foundation Models framework | Apple$q$, $q$Apple Developer$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$ai-engineering-apple$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$ai-engineering-github$q$, $q$AI Engineering$q$, $q$GitHub$q$, $q$Coding with GitHub Copilot$q$, $q$Pair with an AI assistant in your editor and learn what it does well and where to double check it.$q$, 4) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$SJqGYwRq0uc$q$, $q$How to use GitHub Copilot (the complete beginner's guide)$q$, $q$GitHub$q$, 1),
  ($q$jXp5D5ZnxGM$q$, $q$Get to know GitHub Copilot in VS Code and be productive IMMEDIATELY$q$, $q$Visual Studio Code$q$, 2),
  ($q$sYepbevm8TY$q$, $q$Use GitHub Copilot agent mode to create an application from scratch$q$, $q$Visual Studio Code$q$, 3),
  ($q$5NxGqnTazR8$q$, $q$The Ultimate Agent Mode Tutorial in VS Code: Vision, MCP, Custom Agents & More!$q$, $q$Visual Studio Code$q$, 4),
  ($q$ZlrQJQV14xQ$q$, $q$Working with MCP servers in GitHub Copilot Agent mode$q$, $q$Visual Studio Code$q$, 5),
  ($q$1GVBRhDI5No$q$, $q$How the GitHub Copilot coding agent works | GitHub Checkout$q$, $q$GitHub$q$, 6),
  ($q$rheqk-L7Yes$q$, $q$Ultimate GitHub Copilot CLI tutorial for beginners$q$, $q$GitHub$q$, 7),
  ($q$fabAI1OKKww$q$, $q$The complete guide to Agent Skills$q$, $q$Burke Holland$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$ai-engineering-github$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$game-development-roblox$q$, $q$Game Development$q$, $q$Roblox$q$, $q$Make games with Roblox Studio$q$, $q$Build and publish your own Roblox game, one step at a time.$q$, 5) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$p005iduooyw$q$, $q$The ULTIMATE Beginner Guide to Roblox Studio.. (Start BUILDING Now!)$q$, $q$SmartyRBX$q$, 1),
  ($q$9MUgLaF22Yo$q$, $q$Roblox Studio Basics - Roblox Beginners Scripting Tutorial #1 (2025)$q$, $q$BrawlDev$q$, 2),
  ($q$P2ECl-mLmvY$q$, $q$The EASIEST Beginner Guide to Scripting (Roblox)$q$, $q$SmartyRBX$q$, 3),
  ($q$LWL5QUdSQiA$q$, $q$All Of Roblox Lua (Luau) in 21 Minutes$q$, $q$KatanaBladeHD$q$, 4),
  ($q$GE6Z1n57yDU$q$, $q$How to ACTUALLY LEARN to Script in Roblox Studio (5 Steps to learn)$q$, $q$MikoLikesHat$q$, 5),
  ($q$0ENeVVC9QT0$q$, $q$How to Build Roblox Games With AI in 2026$q$, $q$SmartyRBX$q$, 6),
  ($q$ujCTnQSR_KY$q$, $q$How To Connect Claude Code To Roblox Studio (Updated)$q$, $q$TwinPlayz$q$, 7),
  ($q$OfObWnrucRY$q$, $q$Building a Viral Roblox Game with AI [FULL PROCESS]$q$, $q$tef$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$game-development-roblox$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$entrepreneurship-claude$q$, $q$Entrepreneurship$q$, $q$Claude$q$, $q$Start a business with Claude$q$, $q$Use Claude as a thinking partner while you plan and start something of your own.$q$, 6) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$ZzDRSxx3zgY$q$, $q$I Started Again From Scratch Only Following Claude’s Advice$q$, $q$Mark Tilbury$q$, 1),
  ($q$CAQ2pfhoPcs$q$, $q$How I Turned Claude Into My Personal Assistant (Beginner Guide)$q$, $q$Albert Olgaard$q$, 2),
  ($q$gRcBu8LyfGo$q$, $q$How I'd Start a 1-Person Business With Claude AI in 30 Days$q$, $q$Patrick Dang$q$, 3),
  ($q$JWMizuT_A8E$q$, $q$How to Start a 1-Person AI Business using Claude in 2026 (FREE COURSE)$q$, $q$Ishan Sharma$q$, 4),
  ($q$zzo33HUOfxI$q$, $q$Anthropic Just Dropped Claude for Small Businesses (31 Skills)$q$, $q$Brock Mesarich | AI for Non Techies$q$, 5),
  ($q$QDsenEcAJIk$q$, $q$Anthropic’s CEO: How to Build a 1 Person Business with Claude$q$, $q$Nate Herk | AI Automation$q$, 6),
  ($q$mKyaNr3jK-E$q$, $q$Start a 1-Person Business with Claude (4 HOUR COURSE 2026)$q$, $q$Albert Olgaard$q$, 7)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$entrepreneurship-claude$q$
on conflict (series_id, slug) do nothing;

insert into library_series (slug, category, platform, title, description, position) values ($q$workflow-automation-claude$q$, $q$Workflow Automation$q$, $q$Claude$q$, $q$Automate your work with Claude$q$, $q$Hand the repetitive parts of your week to Claude and get that time back.$q$, 7) on conflict (slug) do nothing;
insert into library_videos (series_id, provider, source, slug, title, channel_name, position)
select s.id, 'youtube', v.youtube_id, v.youtube_id, v.title, v.channel_name, v.position from library_series s join (values
  ($q$z9rdrNrkvDY$q$, $q$Learn 80% of Claude in Under 20 Minutes$q$, $q$Jeff Su$q$, 1),
  ($q$YYr7hw5EAtk$q$, $q$How to Use Claude Cowork (Step-by-Step Tutorial)$q$, $q$Kevin Stratvert$q$, 2),
  ($q$tf_KmDNZXzI$q$, $q$Claude Cowork - Full Course for Beginners$q$, $q$Tech With Tim$q$, 3),
  ($q$Lxznc91wlTk$q$, $q$Claude MCP Tutorial: Give Claude Superpowers in 30 Seconds$q$, $q$Teacher's Tech$q$, 4),
  ($q$NwC_6kPH3nk$q$, $q$Zapier MCP Tutorial for Beginners: Complete Setup Guide$q$, $q$Be Productive$q$, 5),
  ($q$tDGiWn0flK8$q$, $q$From Zero to Your First Agentic AI Workflow in 26 Minutes (Claude Code)$q$, $q$Nate Herk | AI Automation$q$, 6),
  ($q$B6k_vAjndMo$q$, $q$Claude Code is Better at n8n than I am (Beginner's Guide)$q$, $q$Nate Herk | AI Automation$q$, 7),
  ($q$CC-BicbKeMU$q$, $q$FULL 3 HOUR COURSE: Automate Your Business With Claude AI (2026)$q$, $q$KJ Rainey$q$, 8)
) as v(youtube_id, title, channel_name, position) on s.slug = $q$workflow-automation-claude$q$
on conflict (series_id, slug) do nothing;
