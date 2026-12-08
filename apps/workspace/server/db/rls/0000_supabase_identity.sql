-- Supabase identity layer (B22). Applied after the Drizzle migrations, because
-- it depends on `auth.users`, which GoTrue creates when it first boots.
--
-- This file is what turns a plain PostgreSQL into something the tenant boundary
-- can stand on: the platform roles the policies name, the helpers that resolve
-- the caller from a verified JWT, and the removal of the Better Auth tables
-- B22 supersedes.

begin;

-- Platform roles. Supabase provides these; plain PostgreSQL does not. Deny by
-- default depends on `authenticated` existing, because a policy written `to
-- authenticated` only constrains that role.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  -- The kernel's own role. bypassrls is deliberate and narrow: B22 clause 3
  -- puts session and membership resolution in the server, inside the same
  -- transaction as the protected access. RLS is the second boundary, so the
  -- first must not be locked out of its own checks.
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end
$$;

create schema if not exists auth;

-- Supabase's own definitions, reproduced. They read the claims of a JWT the
-- application has already verified; they do not verify anything themselves.
create or replace function auth.jwt()
returns jsonb
language sql
stable
as $$
  select coalesce(current_setting('request.jwt.claims', true)::jsonb, '{}'::jsonb)
$$;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(
    coalesce(current_setting('request.jwt.claim.sub', true), auth.jwt() ->> 'sub'),
    ''
  )::uuid
$$;

-- B22 clause 6: Better Auth is dropped. No populated identity data exists, so
-- these four tables are empty and nothing is lost. CASCADE also removes the
-- foreign key from apt_persons, which the next section re-points.
drop table if exists verification cascade;
drop table if exists account cascade;
drop table if exists session cascade;
drop table if exists "user" cascade;

-- The canonical person maps to the auth user as a uuid, not text: auth.users.id
-- is a uuid, and a text column would give up the foreign key that makes the
-- mapping enforceable rather than conventional.
-- Guarded, so this file can be re-applied. PostgreSQL refuses to alter the
-- type of a column a policy already references, even when the type is already
-- what we want, so ask first rather than re-declaring it.
do $$
begin
  if exists (
    select 1
      from information_schema.columns
     where table_schema = 'public'
       and table_name = 'apt_persons'
       and column_name = 'auth_user_id'
       and data_type <> 'uuid'
  ) then
    alter table apt_persons
      alter column auth_user_id type uuid using auth_user_id::uuid;
  end if;
end
$$;

alter table apt_persons
  drop constraint if exists apt_persons_auth_user_id_fkey;

alter table apt_persons
  add constraint apt_persons_auth_user_id_fkey
  foreign key (auth_user_id) references auth.users (id) on delete restrict;

-- Grants, then RLS narrows them. Table privilege and row policy are separate
-- locks: without the grant an authenticated caller sees nothing even where a
-- policy would allow it; with the grant and no policy, RLS denies by default.
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to authenticated;

-- A policy below calls auth.uid() directly, so the calling role must be able
-- to reach the function. Schema usage is not table access: auth.users stays
-- closed to `authenticated`, and only the two claim readers are exposed.
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
grant execute on function auth.jwt() to authenticated;

-- The `apt` schema and its helper functions are created by the next file in the
-- sequence, 0001_tenant_boundary.sql, which grants execute on them once they
-- exist. Granting here would fail on a function that is not there yet.

commit;