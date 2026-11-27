-- JalRakshak database schema for the Vercel backend.
-- Run this entire file in Supabase Dashboard -> SQL Editor -> New query.
-- RLS is enabled. The Vercel server uses SUPABASE_SERVICE_ROLE_KEY only on the server.
-- Do not put the service-role/secret key in index.html or a public repository.

create extension if not exists pgcrypto;

create table if not exists public.user_locations (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision,
  recorded_at timestamptz not null default now()
);

create table if not exists public.emergency_contacts (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  contact_name text not null,
  phone text not null,
  kind text not null default 'Trusted contact',
  available text not null default '',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.sos_incidents (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision,
  message text not null default 'Emergency assistance requested from citizen app',
  status text not null default 'open' check (status in ('open','acknowledged','responding','resolved','cancelled')),
  priority text not null default 'medium' check (priority in ('critical','high','medium','low')),
  priority_source text not null default 'suggested' check (priority_source in ('suggested','responder')),
  notification_status jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.risk_reports (
  id uuid primary key default gen_random_uuid(),
  session_id text,
  latitude double precision not null,
  longitude double precision not null,
  weather_data jsonb,
  risk_level text,
  risk_details jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.responder_updates (
  id uuid primary key default gen_random_uuid(),
  incident_id uuid not null references public.sos_incidents(id) on delete cascade,
  responder_name text not null default 'Responder',
  update_message text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_locations_session_time on public.user_locations(session_id, recorded_at desc);
create index if not exists idx_emergency_contacts_session on public.emergency_contacts(session_id, is_active);
alter table public.sos_incidents add column if not exists priority text not null default 'medium';
alter table public.sos_incidents add column if not exists priority_source text not null default 'suggested';
create index if not exists idx_sos_priority_created on public.sos_incidents(priority, created_at desc);
create index if not exists idx_sos_created on public.sos_incidents(created_at desc);
create index if not exists idx_sos_session on public.sos_incidents(session_id, created_at desc);
create index if not exists idx_risk_created on public.risk_reports(created_at desc);
create index if not exists idx_responder_updates_incident on public.responder_updates(incident_id, created_at desc);

alter table public.user_locations enable row level security;
alter table public.emergency_contacts enable row level security;
alter table public.sos_incidents enable row level security;
alter table public.risk_reports enable row level security;
alter table public.responder_updates enable row level security;

-- No anon/authenticated policies are created intentionally.
-- The browser calls Vercel endpoints only; Vercel enforces the API rules and uses
-- the server-only Supabase service role key. Add Supabase Auth + per-user RLS
-- policies before exposing direct browser-to-Supabase access in a production app.
