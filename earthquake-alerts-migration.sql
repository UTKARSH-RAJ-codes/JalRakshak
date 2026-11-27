-- JalRakshak earthquake alert upgrade
-- Run this once in Supabase Dashboard -> SQL Editor -> New query.
-- Existing contacts and incident records are preserved.

alter table public.emergency_contacts
  add column if not exists email text,
  add column if not exists email_alerts_enabled boolean not null default false;

create table if not exists public.earthquake_alerts (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  event_id text not null,
  magnitude double precision,
  distance_km double precision,
  event_place text,
  event_time timestamptz,
  email_status text not null default 'not_attempted',
  email_result jsonb,
  created_at timestamptz not null default now(),
  unique (session_id, event_id)
);

create index if not exists idx_earthquake_alerts_session_time
  on public.earthquake_alerts(session_id, created_at desc);

alter table public.earthquake_alerts enable row level security;

notify pgrst, 'reload schema';
