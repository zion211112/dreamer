-- Runs once, when the database volume is first initialised.
--
-- GoTrue assumes two things exist before it starts: the `auth` schema it
-- migrates into, and a `postgres` role its grant statements name. Supabase's
-- own images provide both; plain PostgreSQL does not. Without this file a
-- fresh volume boots GoTrue straight into a fatal migration error.
--
-- Development only. The password is the same one docker-compose.supabase.yml
-- already publishes for this local database; production credentials live
-- outside version control.

create schema if not exists auth;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'postgres') then
    create role postgres login superuser password 'local-only-change-me';
  end if;
end
$$;

-- GoTrue issues unqualified table names (`identities`, `users`, `sessions`) and
-- relies on the connection's search path to land in `auth`. Without this it
-- asks for public.identities, which does not exist, and every sign-up returns
-- a 500 with "relation identities does not exist".
-- Order matters. `public` first so Drizzle's unqualified CREATE TABLE lands in
-- public; `auth` second so GoTrue's unqualified reads of `identities`,
-- `users` and `sessions` fall through to the schema it owns. Reversed, every
-- domain table is silently created inside auth and the migration then fails on
-- a missing public.user.
alter role apt_labs set search_path = public, auth;
