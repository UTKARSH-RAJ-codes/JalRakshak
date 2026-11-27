-- Add responder triage priority to SOS incidents.
-- Safe to run more than once.
alter table public.sos_incidents
  add column if not exists priority text not null default 'medium',
  add column if not exists priority_source text not null default 'suggested';

alter table public.sos_incidents
  drop constraint if exists sos_incidents_priority_check;

alter table public.sos_incidents
  add constraint sos_incidents_priority_check
  check (priority in ('critical', 'high', 'medium', 'low'));

alter table public.sos_incidents
  drop constraint if exists sos_incidents_priority_source_check;

alter table public.sos_incidents
  add constraint sos_incidents_priority_source_check
  check (priority_source in ('suggested', 'responder'));

create index if not exists idx_sos_priority_created
  on public.sos_incidents(priority, created_at desc);

notify pgrst, 'reload schema';
