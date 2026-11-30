import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import { account, actorMemberships, aptPersons, organizationMemberships, organizations, session, user, verification } from './schema.js';

describe('PostgreSQL identity schema contract', () => {
  it('exports Better Auth tables with adapter-compatible names', () => {
    expect([user, session, account, verification].map((table) => getTableConfig(table).name)).toEqual([
      'user',
      'session',
      'account',
      'verification',
    ]);
  });

  it('models canonical person mapping and organization membership indexes', () => {
    const person = getTableConfig(aptPersons);
    const membership = getTableConfig(organizationMemberships);
    const actorMembership = getTableConfig(actorMemberships);
    expect(person.columns.map((column) => column.name)).toContain('auth_user_id');
    expect(person.indexes.some((index) => index.config.unique && index.config.name === 'apt_person_auth_user_id_uq')).toBe(true);
    expect(membership.indexes.map((index) => index.config.name)).toContain('organization_membership_active_person_org_uq');
    expect(membership.uniqueConstraints.map((constraint) => constraint.name)).toContain('organization_membership_id_org_uq');
    expect(actorMembership.foreignKeys).toHaveLength(1);
    expect(actorMembership.foreignKeys[0]?.reference().columns).toHaveLength(2);
    expect(getTableConfig(organizations).columns.map((column) => column.name)).toContain('created_by_person_id');
  });
});
