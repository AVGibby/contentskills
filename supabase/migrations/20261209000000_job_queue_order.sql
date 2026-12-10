-- Allow users and agents to inspect and reorder queued render jobs.
alter table public.jobs
  add column queue_order serial not null;

create index jobs_queue_order on public.jobs (status, queue_order, created_at);
