-- Per-brand autonomous workflow toggle: when enabled by the user in Brand Studio,
-- that brand's agent may approve storyboards and mark videos finished for its own projects.
alter table public.brands
  add column if not exists auto_approve boolean not null default false;
