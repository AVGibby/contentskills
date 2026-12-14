-- Track who approved a project ('user', 'agent', or 'system') and keep an append-only audit log
-- of automatic system approvals with timestamp, revision, approver, brand slug, and check results.
alter table public.projects
  add column if not exists approved_by text;

create table if not exists public.approval_log (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  project_id uuid not null references public.projects(id) on delete cascade,
  brand_slug text,
  revision integer not null,
  approver text not null,
  checks jsonb not null default '{}'::jsonb,
  approved_at timestamptz not null default now()
);

alter table public.approval_log enable row level security;

create index if not exists approval_log_project_idx on public.approval_log (project_id, approved_at desc);
