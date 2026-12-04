-- 019_funnels_schema_align.sql
-- The production database already had a minimal public.funnels table (id,
-- organization_id, name, status, created_at) when 018_broadcasts_funnels.sql
-- ran, so its `create table if not exists` was skipped and every other column
-- of the funnel model never appeared. The web app selects slug, updated_at,
-- description, ai_prompt, voice_enabled and created_by, so the funnels panel
-- failed with a 500. This migration brings an existing table up to the full
-- 018 shape without touching a database that is already correct.

alter table public.funnels add column if not exists slug text;
alter table public.funnels add column if not exists description text not null default '';
alter table public.funnels add column if not exists capture_form jsonb not null default '{}'::jsonb;
alter table public.funnels add column if not exists landing_html text not null default '';
alter table public.funnels add column if not exists ai_prompt text not null default '';
alter table public.funnels add column if not exists voice_enabled boolean not null default false;
alter table public.funnels add column if not exists created_by uuid references public.users(id);
alter table public.funnels add column if not exists updated_at timestamptz not null default now();

-- Backfill slugs for any pre-existing rows, then enforce the same contract 018
-- declares for a fresh install.
update public.funnels
   set slug = left(
                coalesce(
                  nullif(btrim(regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'), '-'), ''),
                  'funnel'
                ),
                40
              ) || '-' || substr(replace(id::text, '-', ''), 1, 6)
 where slug is null;

update public.funnels set updated_at = created_at where updated_at is null;
update public.funnels set description = '' where description is null;
update public.funnels set capture_form = '{}'::jsonb where capture_form is null;
update public.funnels set landing_html = '' where landing_html is null;
update public.funnels set ai_prompt = '' where ai_prompt is null;
update public.funnels set voice_enabled = false where voice_enabled is null;

alter table public.funnels alter column slug set not null;
alter table public.funnels alter column updated_at set not null;

do $funnels$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'funnels_slug_format' and conrelid = 'public.funnels'::regclass
  ) then
    alter table public.funnels
      add constraint funnels_slug_format check (char_length(slug) between 1 and 64);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'funnels_status_valid' and conrelid = 'public.funnels'::regclass
  ) then
    alter table public.funnels
      add constraint funnels_status_valid check (status in ('draft','active','paused','archived'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'funnels_org_slug_key' and conrelid = 'public.funnels'::regclass
  ) then
    alter table public.funnels
      add constraint funnels_org_slug_key unique (organization_id, slug);
  end if;
end
$funnels$;

create index if not exists funnels_org_created_idx on public.funnels (organization_id, created_at desc);

alter table public.funnels enable row level security;
alter table public.funnels force row level security;

do $$
begin
  execute 'drop policy if exists funnels_tenant_isolation on public.funnels';
  execute 'create policy funnels_tenant_isolation on public.funnels for all to authenticated using (organization_id in (select m.organization_id from public.memberships m where m.user_id = auth.uid())) with check (organization_id in (select m.organization_id from public.memberships m where m.user_id = auth.uid()))';
end $$;

grant select, insert, update, delete on public.funnels to authenticated;
grant select, insert, update, delete, references, trigger, truncate on public.funnels to service_role;
