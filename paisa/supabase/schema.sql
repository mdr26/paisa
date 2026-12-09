-- Paisa — run this once in Supabase → SQL Editor.
-- Before running, replace BOTH placeholders:
--   YOUR_EMAIL@example.com  → the email you will sign in with
--   CHANGE-ME-LONG-RANDOM   → a long random secret (also goes into the iPhone Shortcut)

-- 1. Inbox: the iPhone Shortcut drops raw bank SMS here.
create table if not exists public.sms_inbox (
  id          bigint generated always as identity primary key,
  body        text not null,
  secret      text not null,
  received_at timestamptz not null default now()
);
alter table public.sms_inbox enable row level security;

-- The Shortcut (anon key) can ONLY add rows, and only with the right secret.
create policy "shortcut adds sms" on public.sms_inbox
  for insert to anon with check (secret = 'CHANGE-ME-LONG-RANDOM');

-- Only you, signed in, can read and clear the inbox.
create policy "owner reads sms" on public.sms_inbox
  for select to authenticated using (auth.jwt() ->> 'email' = 'YOUR_EMAIL@example.com');
create policy "owner clears sms" on public.sms_inbox
  for delete to authenticated using (auth.jwt() ->> 'email' = 'YOUR_EMAIL@example.com');

-- 2. Your whole Paisa state as one backed-up document.
create table if not exists public.paisa_state (
  id         int primary key default 1,
  data       jsonb not null,
  updated_at bigint not null
);
alter table public.paisa_state enable row level security;
create policy "owner owns state" on public.paisa_state
  for all to authenticated
  using (auth.jwt() ->> 'email' = 'YOUR_EMAIL@example.com')
  with check (auth.jwt() ->> 'email' = 'YOUR_EMAIL@example.com');
