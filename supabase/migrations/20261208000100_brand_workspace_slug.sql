-- Decouple a brand's file storage folder (workspace_slug) from whether it is currently the primary brand (is_default),
-- so any brand can be promoted to primary without moving or colliding with existing brand_files rows.
alter table public.brands
  add column workspace_slug text check (workspace_slug ~ '^[a-z0-9][a-z0-9-]{0,40}$');

update public.brands
set workspace_slug = case when is_default then 'default' else slug end
where workspace_slug is null;

alter table public.brands alter column workspace_slug set not null;
