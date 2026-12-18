-- AskAhead product metrics. Run once in Supabase → SQL Editor → New query → Run.
-- Event taxonomy (Users, Events, Properties):
--   user  = anon_id (random id per device) + user_id when signed in
--   event = name (app_open, test_picked, ready_reached, test_done ...)
--   props = small jsonb (test, step, source, feel ...). Never names, emails or phone numbers.
-- The app can only INSERT. Nobody can read raw rows through the API.
-- The dashboard (/metrics.html) only sees totals through metrics_summary().

create table if not exists public.events (
  id         bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id    uuid default auth.uid() references auth.users(id) on delete cascade,
  anon_id    text not null check (length(anon_id) between 4 and 40),
  session_id text not null check (length(session_id) between 4 and 40),
  name       text not null check (name ~ '^[a-z0-9_]{2,40}$'),
  props      jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and pg_column_size(props) < 1500)
);
create index if not exists events_name_time on public.events (name, created_at);
create index if not exists events_anon_time on public.events (anon_id, created_at);

alter table public.events enable row level security;
drop policy if exists "app can add events" on public.events;
create policy "app can add events" on public.events for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
revoke all on public.events from anon, authenticated;
grant insert (anon_id, session_id, name, props) on public.events to anon, authenticated;

-- Totals for the dashboard. Demo-mode and prototype events are left out unless include_demo is true.
create or replace function public.metrics_summary(days int default 30, include_demo boolean default false)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
with e as (
  select * from public.events
  where created_at > now() - make_interval(days => least(greatest(coalesce(days, 30), 1), 365))
    and (include_demo or (coalesce(props->>'demo', 'false') <> 'true' and coalesce(props->>'proto', 'false') <> 'true'))
),
u as (select count(distinct anon_id) n from e where name = 'app_open'),
step as (
  select s.ord, s.label, s.ev, (select count(distinct anon_id) from e where e.name = s.ev or (s.ev = 'started' and e.name = 'signed_in')) n
  from (values (1, 'Opened the app', 'app_open'), (2, 'Started (guest or Google)', 'started'), (3, 'Picked a test', 'test_picked'),
               (4, 'Read every step', 'what_completed'), (5, 'Reached the ready screen', 'ready_reached'), (6, 'Marked test done', 'test_done')) s(ord, label, ev)
),
first_pick as (select anon_id, min(created_at) t from e where name = 'test_picked' group by anon_id),
first_ready as (select anon_id, min(created_at) t from e where name = 'ready_reached' group by anon_id),
act as (
  select count(*) picked,
         count(*) filter (where r.t is not null and r.t - p.t <= interval '24 hours') activated,
         percentile_cont(0.5) within group (order by extract(epoch from r.t - p.t) / 60) filter (where r.t is not null) med_min
  from first_pick p left join first_ready r using (anon_id)
),
days_seen as (select anon_id, count(distinct (created_at at time zone 'Asia/Kolkata')::date) d from e group by anon_id),
open_users as (select distinct anon_id from e where name = 'app_open'),
done as (select * from e where name = 'test_done')
select jsonb_build_object(
  'days', least(greatest(coalesce(days, 30), 1), 365),
  'include_demo', include_demo,
  'users', (select n from u),
  'events', (select count(*) from e),
  'north_star', (select count(*) from done where props->>'prepared' = 'true'),
  'tests_done', (select count(*) from done),
  'funnel', (select jsonb_agg(jsonb_build_object('step', label, 'event', ev, 'users', n) order by ord) from step),
  'activation', (select jsonb_build_object('picked', picked, 'activated', activated, 'median_minutes_to_ready', round(med_min::numeric, 1)) from act),
  'returning_users', (select count(*) from days_seen d join open_users o using (anon_id) where d.d >= 2),
  'by_test', (select coalesce(jsonb_object_agg(t, n), '{}') from (select props->>'test' t, count(distinct anon_id) n from e where name = 'test_picked' and props ? 'test' group by 1) x),
  'by_source', (select coalesce(jsonb_object_agg(src, n), '{}') from (select coalesce(props->>'first_src', 'direct') src, count(distinct anon_id) n from e where name = 'app_open' group by 1) x),
  'feel', (select coalesce(jsonb_object_agg(f, n), '{}') from (select coalesce(props->>'feel', 'none') f, count(*) n from done group by 1) x),
  'calm', (select coalesce(jsonb_object_agg(t, n), '{}') from (select props->>'tool' t, count(*) n from e where name = 'calm_open' group by 1) x),
  'breathe_done', (select count(*) from e where name = 'breathe_done'),
  'listen', (select count(distinct anon_id) from e where name = 'listen'),
  'buddy', (select jsonb_build_object(
      'ask', (select count(distinct anon_id) from e where name = 'buddy_choice' and props->>'choice' = 'ask'),
      'alone', (select count(distinct anon_id) from e where name = 'buddy_choice' and props->>'choice' = 'alone'),
      'sent', (select count(distinct anon_id) from e where name = 'buddy_sent'))),
  'questions', (select count(*) from e where name = 'question_added'),
  'accounts', (select jsonb_build_object(
      'guests', (select count(distinct anon_id) from e where name = 'started' and props->>'method' = 'guest'),
      'saved_from_guest', (select count(distinct anon_id) from e where name = 'signed_in' and props->>'from_guest' = 'true'),
      'google_first', (select count(distinct anon_id) from e where name = 'started' and props->>'method' = 'google'))),
  'installed_pwa', (select count(distinct anon_id) from e where name = 'app_open' and props->>'standalone' = 'true'),
  'mobile_share', (select round(100.0 * count(distinct anon_id) filter (where props->>'mobile' = 'true') / nullif(count(distinct anon_id), 0)) from e where name = 'app_open'),
  'js_errors', (select count(*) from e where name = 'js_error'),
  'daily', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'users', n) order by d), '[]') from (
      select (created_at at time zone 'Asia/Kolkata')::date d, count(distinct anon_id) n from e where name = 'app_open' group by 1) x),
  'updated', now()
);
$$;

revoke all on function public.metrics_summary(int, boolean) from public;
grant execute on function public.metrics_summary(int, boolean) to anon, authenticated;
