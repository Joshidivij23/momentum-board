-- Momentum Board: one board row per signed-in user. Run once in the Supabase SQL Editor.
create table public.boards (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  state      jsonb not null check (jsonb_typeof(state) = 'object' and octet_length(state::text) < 5242880), -- 5 MB
  rev        integer not null default 1, -- goes up by one on every save, so a stale save is refused
  updated_at timestamptz not null default now()
);

alter table public.boards enable row level security;

-- Signed-in users only; nothing for visitors who are not signed in.
revoke all on public.boards from anon, authenticated;
grant select, insert, update on public.boards to authenticated;

create policy "Read own board" on public.boards
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Create own board" on public.boards
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Save own board" on public.boards
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
