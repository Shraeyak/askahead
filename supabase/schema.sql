-- AskAhead: run this once in Supabase → SQL Editor → New query → Run.
-- One row per user holding her app state (tests, ticks, questions, history).
-- Row-level security: a signed-in user can only ever read or write her own row.
-- We never store her email or her buddy's number here.

create table if not exists public.app_state (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  state      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_state enable row level security;

drop policy if exists "read own state"   on public.app_state;
drop policy if exists "insert own state" on public.app_state;
drop policy if exists "update own state" on public.app_state;
drop policy if exists "delete own state" on public.app_state;

create policy "read own state"   on public.app_state for select to authenticated using (user_id = auth.uid());
create policy "insert own state" on public.app_state for insert to authenticated with check (user_id = auth.uid());
create policy "update own state" on public.app_state for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own state" on public.app_state for delete to authenticated using (user_id = auth.uid());

-- The anonymous (signed-out) role gets nothing.
revoke all on public.app_state from anon;

-- Added 18 Dec: keep each saved state small (stops anyone filling the database).
alter table public.app_state drop constraint if exists app_state_size;
alter table public.app_state add constraint app_state_size check (pg_column_size(state) < 200000);
