-- =====================================================================
-- Range Day: shared online results  (version 2)
-- Safe to run on a NEW project or on top of version 1: it only adds
-- what is missing and never deletes results.
-- Supabase: SQL Editor > New query > paste all of this > Run.
-- =====================================================================

-- 1. RESULTS: one row per finished session ----------------------------
create table if not exists public.sessions (
  id           uuid primary key,
  created_at   timestamptz not null default now(),
  player_id    text not null check (char_length(player_id) between 8 and 64),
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
  constraint plausible_speed check (hits = 0 or time_ms >= hits * 80),
  constraint plausible_bulls check (bullseyes <= hits and best_streak <= hits)
);
-- v2: which input the session was played with (mouse or touch screen)
alter table public.sessions add column if not exists input text not null default 'mouse';
do $$ begin
  alter table public.sessions add constraint sessions_input_check check (input in ('mouse','touch'));
exception when duplicate_object then null; end $$;

create index if not exists sessions_board_idx  on public.sessions (mode, diff, forfeit);
create index if not exists sessions_recent_idx on public.sessions (created_at desc);
create index if not exists sessions_player_idx on public.sessions (player_id, created_at desc);

alter table public.sessions enable row level security;
drop policy if exists "Anyone can read results" on public.sessions;
create policy "Anyone can read results" on public.sessions for select to anon, authenticated using (true);

-- v2: visitors can no longer insert directly. Results must go through
-- submit_session(), which checks the player's secret first.
drop policy if exists "Anyone can add a result" on public.sessions;
revoke insert, update, delete on public.sessions from anon, authenticated;
grant select on public.sessions to anon, authenticated;

-- 2. USERNAMES: one locked, unique name per player ----------------------
create table if not exists public.usernames (
  player_id    text primary key check (char_length(player_id) between 8 and 64),
  username     text not null check (username ~ '^[A-Za-z]{3,16}$'),
  secret_hash  text not null,           -- SHA-256 of the player's secret; the secret itself is never stored
  created_at   timestamptz not null default now()
);
create unique index if not exists usernames_lower_idx on public.usernames (lower(username));
alter table public.usernames enable row level security;
-- no policies and no grants: nobody can read or write this table directly,
-- only through the functions below.
revoke all on public.usernames from anon, authenticated;

-- claim_username: 'ok' | 'taken' | 'invalid' | 'locked'
create or replace function public.claim_username(p_player_id text, p_username text, p_secret text)
returns text language plpgsql security definer set search_path = public as $$
declare
  h text := encode(sha256(convert_to(coalesce(p_secret,''), 'UTF8')), 'hex');
  r public.usernames%rowtype;
begin
  if p_username is null or p_username !~ '^[A-Za-z]{3,16}$' then return 'invalid'; end if;
  if p_player_id is null or char_length(p_player_id) not between 8 and 64
     or char_length(coalesce(p_secret,'')) < 24 then return 'invalid'; end if;

  select * into r from public.usernames where player_id = p_player_id;
  if found then
    if r.secret_hash = h and lower(r.username) = lower(p_username) then return 'ok'; end if;
    return 'locked';                    -- this player already has a different name
  end if;

  if exists (select 1 from public.usernames where lower(username) = lower(p_username)) then return 'taken'; end if;
  -- names used in version 1 (before claiming existed) stay with whoever used them
  if exists (select 1 from public.sessions where lower(username) = lower(p_username) and player_id <> p_player_id) then
    return 'taken';
  end if;

  insert into public.usernames (player_id, username, secret_hash) values (p_player_id, p_username, h);
  return 'ok';
exception when unique_violation then
  return 'taken';
end $$;

-- restore_player: returns {player_id, username} when name + recovery code match, else null
create or replace function public.restore_player(p_username text, p_secret text)
returns json language plpgsql security definer set search_path = public as $$
declare r public.usernames%rowtype;
begin
  select * into r from public.usernames
   where lower(username) = lower(coalesce(p_username,''))
     and secret_hash = encode(sha256(convert_to(coalesce(p_secret,''), 'UTF8')), 'hex');
  if not found then return null; end if;
  return json_build_object('player_id', r.player_id, 'username', r.username);
end $$;

-- submit_session: 'ok' | 'unauthorised' | 'rate_limited' | 'invalid'
create or replace function public.submit_session(p_secret text, p_row jsonb)
returns text language plpgsql security definer set search_path = public as $$
declare u public.usernames%rowtype;
begin
  select * into u from public.usernames
   where player_id = p_row->>'player_id'
     and secret_hash = encode(sha256(convert_to(coalesce(p_secret,''), 'UTF8')), 'hex');
  if not found then return 'unauthorised'; end if;

  if (select count(*) from public.sessions
       where player_id = u.player_id and created_at > now() - interval '1 minute') >= 12 then
    return 'rate_limited';
  end if;

  insert into public.sessions (id, player_id, username, mode, diff, forfeit, hits, misses, escaped,
     accuracy, prec, time_ms, avg_ms, reaction_ms, fastest_ms, score, bullseyes, best_streak, input)
  values ((p_row->>'id')::uuid, u.player_id, u.username,            -- the name always comes from usernames
     p_row->>'mode', p_row->>'diff', coalesce((p_row->>'forfeit')::boolean, false),
     (p_row->>'hits')::int, (p_row->>'misses')::int, coalesce((p_row->>'escaped')::int, 0),
     (p_row->>'accuracy')::real, (p_row->>'prec')::real, (p_row->>'time_ms')::int, (p_row->>'avg_ms')::int,
     (p_row->>'reaction_ms')::int, (p_row->>'fastest_ms')::int, (p_row->>'score')::int,
     (p_row->>'bullseyes')::int, (p_row->>'best_streak')::int, coalesce(p_row->>'input', 'mouse'))
  on conflict (id) do nothing;
  return 'ok';
exception when check_violation or not_null_violation or invalid_text_representation
               or numeric_value_out_of_range or invalid_parameter_value then
  return 'invalid';
end $$;

revoke all on function public.claim_username(text, text, text) from public;
revoke all on function public.restore_player(text, text)        from public;
revoke all on function public.submit_session(text, jsonb)       from public;
grant execute on function public.claim_username(text, text, text) to anon, authenticated;
grant execute on function public.restore_player(text, text)        to anon, authenticated;
grant execute on function public.submit_session(text, jsonb)       to anon, authenticated;

-- 3. VIEWS used by the game -------------------------------------------
-- each player's single best run per mode and difficulty (no leaderboard flooding)
create or replace view public.best_runs with (security_invoker = on) as
select distinct on (player_id, mode, diff) *
from public.sessions
where not forfeit and hits > 0
order by player_id, mode, diff,
         case when mode = 'takeout' then time_ms else -hits end,
         score desc, created_at;

-- the single champion of each mode and difficulty (9 in total)
create or replace view public.champions with (security_invoker = on) as
select distinct on (mode, diff) *
from public.sessions
where not forfeit and hits > 0
order by mode, diff,
         case when mode = 'takeout' then time_ms else -hits end,
         score desc, created_at;

-- per-player totals for "Top shooters" (xp = total score, used for levels)
drop view if exists public.players;
create view public.players with (security_invoker = on) as
select
  player_id,
  (array_agg(username order by created_at desc))[1] as username,
  count(*)                          as sessions,
  sum(hits)                         as hits,
  sum(hits + misses)                as shots,
  sum(bullseyes)                    as bullseyes,
  round(avg(prec) filter (where hits > 0)::numeric, 4) as prec,
  max(created_at)                   as last_played,
  sum(score)                        as xp
from public.sessions
group by player_id;

grant select on public.best_runs, public.champions, public.players to anon, authenticated;
