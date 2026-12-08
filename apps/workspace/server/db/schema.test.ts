import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { actorMemberships, aptPersons, organizationMemberships, organizations } from './schema.js';

describe('PostgreSQL identity schema contract', () => {
  it('models the canonical person as a uuid mapping to Supabase auth.users', () => {
    const person = getTableConfig(aptPersons);
    const authUserId = person.columns.find((column) => column.name === 'auth_user_id');
    expect(authUserId).toBeDefined();
    // auth.users.id is a uuid; a text column would give up the type the foreign
    // key depends on (B22 clause 6).
    expect(authUserId?.getSQLType()).toBe('uuid');
    expect(person.indexes.some((index) => index.config.unique && index.config.name === 'apt_person_auth_user_id_uq')).toBe(true);
  });

  it('declares no Better Auth tables: B22 drops them', () => {
    const person = getTableConfig(aptPersons);
    // The only foreign keys in the domain schema point at domain tables.
    expect(person.foreignKeys).toHaveLength(0);
  });

  it('models organization membership indexes and the actor tenant constraint', () => {
    const membership = getTableConfig(organizationMemberships);
    const actorMembership = getTableConfig(actorMemberships);
    expect(membership.indexes.map((index) => index.config.name)).toContain('organization_membership_active_person_org_uq');
    expect(membership.uniqueConstraints.map((constraint) => constraint.name)).toContain('organization_membership_id_org_uq');
    expect(actorMembership.foreignKeys).toHaveLength(1);
    expect(actorMembership.foreignKeys[0]?.reference().columns).toHaveLength(2);
    expect(getTableConfig(organizations).columns.map((column) => column.name)).toContain('created_by_person_id');
  });
});
