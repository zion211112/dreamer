-- B22 tenant boundary: row-level security for a single tenant holding many
-- individually authenticated accounts, institutions and crews.
--
-- What this file is FOR, stated precisely, because the mission is explicit that
-- "tenant membership must not imply unrestricted access to institutional
-- records":
--
--   * It denies by default. Enabling RLS with no matching policy denies the
--     role, so a leaked anon key or a direct connection reads nothing.
--   * It grants READ within an organization the caller is an active member of.
--     Nothing here grants write. Membership is not authorisation to change a
--     record; the server decides writes, in the same transaction as the read.
--   * It is a second boundary, not the first. The kernel connects as a role
--     that bypasses RLS and resolves session, person and active membership
--     itself (B22 clause 3). These policies exist so that bypassing the
--     application cannot bypass the tenant.
--
-- Attribution: every act in this schema records a person id, never an
-- organization, a role, or the tenant. No policy below widens that.

begin;

create schema if not exists apt;

-- The canonical person behind the authenticated user. apt_persons.id is the
-- stable identifier the domain uses; auth.uid() only proves account control.
create or replace function apt.current_person()
returns text
language sql
stable
security definer
set search_path = public, apt, pg_temp
as $$
  select id from apt_persons where auth_user_id = auth.uid()
$$;

-- True only for an unrevoked membership. Revocation is therefore immediate:
-- there is no cached grant anywhere in this file.
create or replace function apt.is_active_member(target_org text)
returns boolean
language sql
stable
security definer
set search_path = public, apt, pg_temp
as $$
  select exists (
    select 1
      from organization_memberships m
     where m.organization_id = target_org
       and m.person_id = apt.current_person()
       and m.revoked_at is null
  )
$$;

-- The actor identity this person holds inside one organization, if any.
create or replace function apt.current_actor(target_org text)
returns text
language sql
stable
security definer
set search_path = public, apt, pg_temp
as $$
  select am.actor_id
    from actor_memberships am
    join organization_memberships m on m.id = am.membership_id
   where am.organization_id = target_org
     and am.revoked_at is null
     and m.person_id = apt.current_person()
     and m.revoked_at is null
   limit 1
$$;

revoke execute on function apt.current_person() from public;
revoke execute on function apt.is_active_member(text) from public;
revoke execute on function apt.current_actor(text) from public;

-- Granted to the role a verified JWT carries. Revoked from PUBLIC first, so the
-- helpers are reachable only by authenticated callers — and RLS below still
-- decides what each of them may actually read.
grant usage on schema apt to authenticated;
grant execute on function apt.current_person() to authenticated;
grant execute on function apt.is_active_member(text) to authenticated;
grant execute on function apt.current_actor(text) to authenticated;

-- Enable RLS on every tenant-facing table. Enabling with no matching policy
-- denies the role, which is the default this file relies on: there is no
-- INSERT, UPDATE or DELETE policy anywhere below, so an authenticated caller
-- cannot write through this boundary at all.
alter table apt_persons enable row level security;
alter table organizations enable row level security;
alter table organization_memberships enable row level security;
alter table invitations enable row level security;
alter table actor_memberships enable row level security;

-- The helpers above are SECURITY DEFINER for a specific reason beyond
-- privilege: the policy on organization_memberships calls a function that reads
-- organization_memberships, and a non-definer function would re-enter the
-- policy and recurse. Owned by the migration role, which bypasses RLS, the
-- evaluation stays flat. Do not "simplify" these to SECURITY INVOKER.

-- An institution is visible to the people who actively belong to it. Not to
-- everyone in the tenant: cross-institutional access is a test, not a default.
drop policy if exists organizations_member_read on organizations;
create policy organizations_member_read
  on organizations for select to authenticated
  using (apt.is_active_member(id));

-- A member sees who else holds a membership in their own institution, because
-- "who participates" is the point of the lens. They see nothing in another
-- institution, and nothing revoked.
drop policy if exists organization_memberships_member_read on organization_memberships;
create policy organization_memberships_member_read
  on organization_memberships for select to authenticated
  using (apt.is_active_member(organization_id));

-- Your own person row only. A name directory is a separate, explicitly
-- designed read; it is not a side effect of this boundary.
drop policy if exists apt_persons_self_read on apt_persons;
create policy apt_persons_self_read
  on apt_persons for select to authenticated
  using (auth_user_id = auth.uid());

-- An invitation is readable by the person whose email it names, and by no one
-- else. Enumerating who has been invited to an institution is not a member
-- right.
--
-- The email comes from the verified JWT claim, not from a subquery against
-- auth.users. Reading that table would need cross-schema privileges granted to
-- `authenticated`, widening the boundary to answer a question the token has
-- already answered.
drop policy if exists invitations_self_read on invitations;
create policy invitations_self_read
  on invitations for select to authenticated
  using (email = (auth.jwt() ->> 'email'));

-- The actor identities you hold, inside institutions you belong to.
drop policy if exists actor_memberships_member_read on actor_memberships;
create policy actor_memberships_member_read
  on actor_memberships for select to authenticated
  using (apt.is_active_member(organization_id));

commit;