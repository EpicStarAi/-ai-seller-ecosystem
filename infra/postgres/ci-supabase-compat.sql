-- Minimal Supabase compatibility layer for a plain PostgreSQL database.
--
-- The production schema lives in Supabase, where the auth schema, the
-- auth.uid()/auth.role()/auth.jwt() helpers and the anon/authenticated/
-- service_role roles already exist. `postgres:16` in CI does not have them,
-- so migrations that reference them fail before the schema is created.
--
-- This file is applied before the migrations in CI and in any local database
-- that is not Supabase. It is idempotent and creates nothing that production
-- does not already have.

create extension if not exists pgcrypto;

create schema if not exists auth;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  created_at timestamptz not null default now()
);

-- Mirrors the Supabase helpers closely enough for RLS definitions and grants.
-- They return "no authenticated user" so policies deny by default in tests.
create or replace function auth.uid()
returns uuid
language sql
stable
as $fn$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $fn$;

create or replace function auth.role()
returns text
language sql
stable
as $fn$ select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''), 'service_role'::text) $fn$;

create or replace function auth.jwt()
returns jsonb
language sql
stable
as $fn$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $fn$;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end
$roles$;
