import { sql } from 'drizzle-orm';
import {
  boolean,
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  activeOrganizationId: text('active_organization_id'),
}, (table) => [index('session_user_id_idx').on(table.userId)]);

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text('scope'),
  password: text('password'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('account_user_id_idx').on(table.userId)]);

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('verification_identifier_idx').on(table.identifier)]);

export const aptPersons = pgTable('apt_persons', {
  id: text('id').primaryKey(),
  authUserId: text('auth_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  displayName: text('display_name').notNull(),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex('apt_person_auth_user_id_uq').on(table.authUserId)]);

export const organizations = pgTable('organizations', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  standing: text('standing').notNull().default('provisional'),
  createdByPersonId: text('created_by_person_id').notNull().references(() => aptPersons.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const organizationMemberships = pgTable('organization_memberships', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => aptPersons.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  grantedByPersonId: text('granted_by_person_id').references(() => aptPersons.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [
  unique('organization_membership_id_org_uq').on(table.id, table.organizationId),
  uniqueIndex('organization_membership_active_person_org_uq')
    .on(table.organizationId, table.personId)
    .where(sql`${table.revokedAt} is null`),
  index('organization_memberships_person_idx').on(table.personId),
]);

export const invitations = pgTable('invitations', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdByPersonId: text('created_by_person_id').notNull().references(() => aptPersons.id, { onDelete: 'restrict' }),
  createdAt: createdAt(),
}, (table) => [index('invitations_org_email_idx').on(table.organizationId, table.email)]);

export const actorMemberships = pgTable('actor_memberships', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  membershipId: text('membership_id').notNull(),
  actorId: text('actor_id').notNull(),
  createdAt: createdAt(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [
  foreignKey({
    name: 'actor_memberships_membership_org_fk',
    columns: [table.membershipId, table.organizationId],
    foreignColumns: [organizationMemberships.id, organizationMemberships.organizationId],
  }).onDelete('cascade'),
  uniqueIndex('actor_memberships_active_membership_uq').on(table.membershipId).where(sql`${table.revokedAt} is null`),
  uniqueIndex('actor_memberships_active_actor_org_uq').on(table.actorId, table.organizationId).where(sql`${table.revokedAt} is null`),
  index('actor_memberships_org_idx').on(table.organizationId),
]);

export const workspaceSchema = {
  user,
  session,
  account,
  verification,
  aptPersons,
  organizations,
  organizationMemberships,
  invitations,
  actorMemberships,
};
