-- Support multiple Brand Studios per user (e.g., GoldFoilApe, CryptoGibby, and future brands).
-- Existing single-brand files stay under brand_slug = 'default' so no existing storage keys break.
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.users (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,40}$'),
  display_name text not null,
  handle text not null default '',
  description text not null default '',
  accent text not null default '#F29356',
  brand_brief text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);
create index brands_owner on public.brands (owner_id, created_at);
create trigger brands_set_updated_at before update on public.brands for each row execute function public.set_updated_at();

alter table public.brands enable row level security;

alter table public.brand_files
  add column brand_slug text not null default 'default' check (brand_slug ~ '^[a-z0-9][a-z0-9-]{0,40}$');

alter table public.brand_files drop constraint if exists brand_files_owner_id_path_key;
alter table public.brand_files add constraint brand_files_owner_brand_path_key unique (owner_id, brand_slug, path);

drop index if exists public.brand_files_owner;
create index brand_files_owner on public.brand_files (owner_id, brand_slug, path);
