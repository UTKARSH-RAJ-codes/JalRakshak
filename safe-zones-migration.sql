-- Rakshak verified safe-zone directory
-- Run in Supabase SQL Editor. Do not add guessed or unverified destinations.
create table if not exists public.safe_zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default 'designated evacuation centre',
  address text,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  capacity integer check (capacity is null or capacity >= 0),
  status text not null default 'unknown' check (status in ('open','closed','unknown')),
  verified boolean not null default false,
  source_name text,
  source_url text,
  verified_at timestamptz,
  valid_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint safe_zones_verified_requires_evidence check (verified = false or (source_name is not null and length(trim(source_name)) > 0 and source_url is not null and length(trim(source_url)) > 0 and verified_at is not null and valid_until is not null))
);
create index if not exists safe_zones_location_idx on public.safe_zones (latitude, longitude);
create index if not exists safe_zones_status_idx on public.safe_zones (verified, status, valid_until);
alter table public.safe_zones enable row level security;
revoke all on public.safe_zones from anon, authenticated;
grant all on public.safe_zones to service_role;
