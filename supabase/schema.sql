-- Range Day: shared online results.
-- Run this once in Supabase: open your project > SQL Editor > New query > paste > Run.

-- 1. One row per finished session, from every player.
create table if not exists public.sessions (
  id           uuid primary key,                       -- made by the browser, so a retried upload is never counted twice
  created_at   timestamptz not null default now(),
  player_id    text not null check (char_length(player_id) between 8 and 64),  -- random id per browser
  username     text not null check (char_length(btrim(username)) between 1 and 16),
  mode         text not null check (mode in ('takeout','agility','endless')),
  diff         text not null check (diff in ('easy','normal','hard')),
  forfeit      boolean not null default false,
  hits         int  not null check (hits between 0 and 2000),
  misses       int  not null check (misses between 0 and 5000),
  escaped      int  not null default 0 check (escaped between 0 and 5000),
  accuracy     real not null check (accuracy between 0 and 1),
  prec         real not null check (prec between 0 and 1),
  time_ms      int  not null check (time_ms between 0 and 7200000),
  avg_ms       int  not null check (avg_ms >= 0),
  reaction_ms  int  not null check (reaction_ms >= 0),
  fastest_ms   int  not null check (fastest_ms >= 0),
  score        int  not null check (score between 0 and 2000000),
  bullseyes    int  not null check (bullseyes between 0 and 2000),
  best_streak  int  not null check (best_streak between 0 and 2000),
  -- basic sanity checks against made-up results
  constraint plausible_speed  check (hits = 0 or time_ms >= hits * 80),     -- nobody averages under 0.08 s a target
  constraint plausible_bulls  check (bullseyes <= hits and best_streak <= hits)
);

create index if not exists sessions_board_idx on public.sessions (mode, diff, forfeit);
create index if not exists sessions_recent_idx on public.sessions (created_at desc);

-- 2. Security: anyone may READ and ADD results; nobody (through the public key) may change or delete them.
alter table public.sessions enable row level security;

drop policy if exists "Anyone can read results" on public.sessions;
create policy "Anyone can read results" on public.sessions
  for select to anon, authenticated using (true);

drop policy if exists "Anyone can add a result" on public.sessions;
create policy "Anyone can add a result" on public.sessions
  for insert to anon, authenticated with check (created_at > now() - interval '5 minutes');

grant select, insert on public.sessions to anon, authenticated;

-- 3. A per-player summary for the "Top shooters" table.
create or replace view public.players with (security_invoker = on) as
select
  player_id,
  (array_agg(username order by created_at desc))[1] as username,
  count(*)                          as sessions,
  sum(hits)                         as hits,
  sum(hits + misses)                as shots,
  sum(bullseyes)                    as bullseyes,
  round(avg(prec) filter (where hits > 0)::numeric, 4) as prec,
  max(created_at)                   as last_played
from public.sessions
group by player_id;

grant select on public.players to anon, authenticated;
