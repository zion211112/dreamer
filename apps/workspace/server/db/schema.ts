import { sql } from 'drizzle-orm';
import {
  foreignKey,
  index,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

// One schema, one identity provider (B22). Supabase's `auth.users` is created
// and migrated by GoTrue, so it is deliberately NOT modelled here: a Drizzle
// table for it would make migration tooling try to own a schema it does not.
// The foreign key from apt_persons to auth.users is added by the identity SQL
// layer after GoTrue has created that table.

export const aptPersons = pgTable('apt_persons', {
  id: text('id').primaryKey(),
  authUserId: uuid('auth_user_id').notNull(),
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


// A mandate is the authority a person exercises on behalf of an organisation,
// and it is deliberately separate from membership (B23 §4.3). Membership says
// who belongs; a mandate says what they may decide, until when, and on whose
// grant. Succession never deletes: revoking sets `revoked_at` and the granter,
// so leadership change stays legible in the record.
export const mandates = pgTable('mandates', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  personId: text('person_id').notNull().references(() => aptPersons.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  authorityScopeJson: text('authority_scope_json').notNull(),
  grantedByMandateId: text('granted_by_mandate_id'),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revokedByMandateId: text('revoked_by_mandate_id'),
}, (table) => [
  // One active office per person per organisation: a second chairperson must
  // arrive by succession, not by overlap.
  uniqueIndex('mandate_active_person_org_uq')
    .on(table.organizationId, table.personId)
    .where(sql`${table.revokedAt} is null`),
  index('mandates_org_idx').on(table.organizationId),
  index('mandates_person_idx').on(table.personId),
]);

// Channels carry the consent ledger that the WhatsApp integration depends on
// (B23 §4.7). A verified phone number or display name attaches to an existing
// person; it never creates one, and an outbound message has no path to the
// queue without an active consent row for its purpose.
export const channelIdentities = pgTable('channel_identities', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => aptPersons.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  verifiedIdentifier: text('verified_identifier').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  status: text('status').notNull().default('pending'),
  createdAt: createdAt(),
}, (table) => [
  // One live identity per transport per person; re-linking replaces rather
  // than accumulates, so the queue can never split a person in two.
  uniqueIndex('channel_identity_person_channel_uq').on(table.personId, table.channel),
]);

export const channelConsent = pgTable('channel_consent', {
  id: text('id').primaryKey(),
  personId: text('person_id').notNull().references(() => aptPersons.id, { onDelete: 'cascade' }),
  channel: text('channel').notNull(),
  purpose: text('purpose').notNull(),
  grantedAt: timestamp('granted_at', { withTimezone: true }).notNull().defaultNow(),
  withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
  evidenceText: text('evidence_text'),
}, (table) => [
  uniqueIndex('channel_consent_active_uq')
    .on(table.personId, table.channel, table.purpose)
    .where(sql`${table.withdrawnAt} is null`),
]);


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
// Resolutions are the only object that carries a group decision (B23 §4.6).
// A chat message is not a resolution, and there is no command that writes one
// from a message — that distinction is the whole point of the table.
export const meetings = pgTable('meetings', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  location: text('location'),
  status: text('status').notNull().default('scheduled'),
  quorumRequired: text('quorum_required').notNull().default('majority'),
  recordedByPersonId: text('recorded_by_person_id').references(() => aptPersons.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (table) => [index('meetings_org_idx').on(table.organizationId)]);

export const resolutions = pgTable('resolutions', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  meetingId: text('meeting_id').notNull().references(() => meetings.id, { onDelete: 'restrict' }),
  title: text('title').notNull(),
  proposal: text('proposal').notNull(),
  decision: text('decision').notNull(),
  votesFor: text('votes_for').notNull().default('0'),
  votesAgainst: text('votes_against').notNull().default('0'),
  votesAbstain: text('votes_abstain').notNull().default('0'),
  quorumMet: text('quorum_met').notNull(),
  producedUndertakingId: text('produced_undertaking_id'),
  decidedByPersonId: text('decided_by_person_id').references(() => aptPersons.id, { onDelete: 'set null' }),
  decidedAt: timestamp('decided_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('resolutions_meeting_idx').on(table.meetingId)]);

export const workspaceSchema = {
  aptPersons,
  organizations,
  organizationMemberships,
  invitations,
  actorMemberships,
  mandates,
  meetings,
  resolutions,
  channelIdentities,
  channelConsent,
};
