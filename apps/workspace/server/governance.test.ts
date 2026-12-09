import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import {
  computeQuorum,
  createMeeting,
  getMeeting,
  initGovernanceSchema,
  listAttendance,
  listResolutions,
  markMeetingHeld,
  recordAttendance,
  recordResolution,
  type RecordResolutionInput,
} from './governance.js';
import {
  enqueueMessage,
  getOutboxMessage,
  hasConsent,
  initChannelSchema,
  linkChannel,
  markFailed,
  markSent,
  recordConsent,
  withdrawConsent,
} from './channels.js';

/**
 * Pure unit contract for governance and channels, against an in-memory SQLite
 * store. What is under test is the refusal behaviour, not the storage: each
 * case asks whether the record can be made to say something that did not
 * happen.
 */

let seq = 0;

/**
 * A store with the real table shapes for the identity, kernel and governance
 * rows these modules reference, plus whatever the module under test creates.
 * The identity tables are the ones initAuthSchema and initSchema build; a few
 * kernel tables are reduced to the columns these commands read.
 */
async function freshStore(): Promise<{ db: KernelStore; raw: Database.Database }> {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = createSqliteStore(raw);
  await db.exec(`
    CREATE TABLE pilot_organisations (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      created_by_person_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE pilot_persons (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT,
      kernel_actor_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      is_operator INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );
    CREATE TABLE undertakings (id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE);
  `);
  // The module schemas, run exactly as the composition root will run them.
  await initGovernanceSchema(db);
  await initChannelSchema(db);
  return { db, raw };
}

async function addPerson(db: KernelStore, name = 'Member'): Promise<string> {
  seq += 1;
  const id = `PER-${seq}`;
  const now = new Date().toISOString();
  await db.run(
    'INSERT INTO pilot_persons (id, email, display_name, created_at, updated_at) VALUES ($1, $2, $3, $4, $5)',
    [id, `member${seq}@example.test`, name, now, now],
  );
  return id;
}

async function addOrganisation(db: KernelStore, founderId: string): Promise<string> {
  seq += 1;
  const id = `ORG-${seq}`;
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO pilot_organisations (id, name, kind, created_by_person_id, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)`,
    [id, 'Kimunye Youth Group', 'group', founderId, now, now],
  );
  return id;
}

const RESOLUTION: Omit<RecordResolutionInput, 'meetingId' | 'decidedByPersonId'> = {
  title: 'Hire the hall for the agri-show',
  proposal: 'The group hires the hall for two days in March.',
  discussion: 'Cost per head disputed; the treasurer will produce a budget.',
  decision: 'carried',
  votesFor: 12,
  votesAgainst: 3,
  votesAbstain: 1,
};

describe('governance: resolutions', () => {
  it('refuses a resolution when quorum is not met', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const member = await addPerson(db, 'Member');
    const org = await addOrganisation(db, chair);
    const meeting = await createMeeting(db, {
      organisationId: org,
      title: 'March general meeting',
      scheduledAt: '2026-03-01T09:00:00.000Z',
      location: 'Hall',
      quorumRequired: 3,
      recordedByPersonId: chair,
    });
    await markMeetingHeld(db, meeting.id);
    await recordAttendance(db, { meetingId: meeting.id, personId: member, state: 'present' });

    await expect(
      computeQuorum(db, meeting.id),
    ).resolves.toEqual({ met: false, present: 1, required: 3 });
    await expect(
      recordResolution(db, { ...RESOLUTION, meetingId: meeting.id, decidedByPersonId: chair }),
    ).rejects.toMatchObject({ code: 'QUORUM_NOT_MET', statusCode: 409 });
    await expect(listResolutions(db, meeting.id)).resolves.toEqual([]);
  });

  it('counts an apology toward quorum and records the resolution once met', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const a = await addPerson(db);
    const b = await addPerson(db);
    const c = await addPerson(db);
    const org = await addOrganisation(db, chair);
    const meeting = await createMeeting(db, {
      organisationId: org,
      title: 'Budget meeting',
      scheduledAt: '2026-03-02T09:00:00.000Z',
      location: 'Hall',
      quorumRequired: 3,
      recordedByPersonId: chair,
    });
    await markMeetingHeld(db, meeting.id);
    await recordAttendance(db, { meetingId: meeting.id, personId: chair, state: 'present' });
    await recordAttendance(db, { meetingId: meeting.id, personId: a, state: 'present' });
    await recordAttendance(db, { meetingId: meeting.id, personId: b, state: 'apology' });
    await recordAttendance(db, { meetingId: meeting.id, personId: c, state: 'absent' });
    // Two present plus one apology reaches three; the recorded absence does not.
    await expect(computeQuorum(db, meeting.id)).resolves.toEqual({ met: true, present: 3, required: 3 });

    // Re-recording a person corrects their row: withdrawn presence takes the
    // meeting back below quorum, so a stale count can never carry a decision.
    await recordAttendance(db, { meetingId: meeting.id, personId: b, state: 'absent' });
    await expect(computeQuorum(db, meeting.id)).resolves.toEqual({ met: false, present: 2, required: 3 });
    await expect(
      recordResolution(db, { ...RESOLUTION, meetingId: meeting.id, decidedByPersonId: chair }),
    ).rejects.toMatchObject({ code: 'QUORUM_NOT_MET' });
    await recordAttendance(db, { meetingId: meeting.id, personId: b, state: 'apology' });

    const resolution = await recordResolution(db, {
      ...RESOLUTION,
      meetingId: meeting.id,
      decidedByPersonId: chair,
    });
    // Attendance was recorded once per person: five people, four rows — no
    // duplication from the corrections above.
    expect(await computeQuorum(db, meeting.id)).toEqual({ met: true, present: 3, required: 3 });
    await expect(listAttendance(db, meeting.id)).resolves.toHaveLength(4);
    expect(resolution.quorumMet).toBe(true);
    expect(resolution.organisationId).toBe(org);
    expect(resolution.decision).toBe('carried');
    expect(await listResolutions(db, meeting.id)).toHaveLength(1);
  });

  it('refuses a resolution for a meeting that is not held', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const org = await addOrganisation(db, chair);
    const meeting = await createMeeting(db, {
      organisationId: org,
      title: 'Not yet convened',
      scheduledAt: '2026-03-03T09:00:00.000Z',
      location: 'Hall',
      quorumRequired: 1,
      recordedByPersonId: chair,
    });
    // Quorum alone is not enough: a scheduled meeting has not decided anything.
    await recordAttendance(db, { meetingId: meeting.id, personId: chair, state: 'present' });
    await expect(
      recordResolution(db, { ...RESOLUTION, meetingId: meeting.id, decidedByPersonId: chair }),
    ).rejects.toMatchObject({ code: 'MEETING_NOT_HELD', statusCode: 409 });
    await expect(listResolutions(db, meeting.id)).resolves.toEqual([]);

    await markMeetingHeld(db, meeting.id);
    await expect(getMeeting(db, meeting.id)).resolves.toMatchObject({ status: 'held' });
    await expect(
      recordResolution(db, { ...RESOLUTION, meetingId: meeting.id, decidedByPersonId: chair }),
    ).resolves.toMatchObject({ meetingId: meeting.id, quorumMet: true });
  });

  it('refuses a tally that contradicts the decision', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const org = await addOrganisation(db, chair);
    const meeting = await createMeeting(db, {
      organisationId: org,
      title: 'Tally',
      scheduledAt: '2026-03-04T09:00:00.000Z',
      location: 'Hall',
      quorumRequired: 1,
      recordedByPersonId: chair,
      status: 'held',
    });
    await recordAttendance(db, { meetingId: meeting.id, personId: chair, state: 'present' });
    await expect(
      recordResolution(db, {
        ...RESOLUTION,
        votesFor: 2,
        votesAgainst: 5,
        meetingId: meeting.id,
        decidedByPersonId: chair,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', statusCode: 400 });
  });
});

describe('channels: consent gates the outbox', () => {
  it('refuses to enqueue without consent, succeeds after it, and fails after withdrawal', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const member = await addPerson(db, 'Member');
    const org = await addOrganisation(db, chair);
    const message = {
      organisationId: org,
      personId: member,
      channel: 'whatsapp' as const,
      purpose: 'meeting_notice' as const,
      body: 'The meeting is on Saturday at 10 in the hall.',
    };

    await expect(hasConsent(db, member, 'whatsapp', 'meeting_notice')).resolves.toBe(false);
    await expect(enqueueMessage(db, message)).rejects.toMatchObject({
      code: 'CONSENT_REQUIRED',
      statusCode: 409,
    });

    // Consent for a different purpose is not consent for this one.
    await recordConsent(db, {
      personId: member,
      channel: 'whatsapp',
      purpose: 'task_reminder',
      evidenceText: 'Member replied YES to the task reminder notice on 2026-02-01.',
    });
    await expect(enqueueMessage(db, message)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });

    await recordConsent(db, {
      personId: member,
      channel: 'whatsapp',
      purpose: 'meeting_notice',
      evidenceText: 'Member replied YES to the meeting notice opt-in on 2026-02-01.',
    });
    const queued = await enqueueMessage(db, message);
    expect(queued.status).toBe('queued');
    expect(queued.sentAt).toBeNull();

    const sent = await markSent(db, queued.id);
    expect(sent).toMatchObject({ status: 'sent' });
    expect(sent?.sentAt).toBeTruthy();

    await withdrawConsent(db, member, 'whatsapp', 'meeting_notice', '2026-02-15T00:00:00.000Z');
    await expect(hasConsent(db, member, 'whatsapp', 'meeting_notice')).resolves.toBe(false);
    await expect(enqueueMessage(db, message)).rejects.toMatchObject({ code: 'CONSENT_REQUIRED' });

    // The withdrawal closes the row; it does not erase the register.
    const history = await db.all<{ withdrawn_at: string | null }>(
      'SELECT withdrawn_at FROM channel_consent WHERE person_id = $1 AND purpose = $2',
      [member, 'meeting_notice'],
    );
    expect(history).toHaveLength(1);
    expect(history[0].withdrawn_at).toBe('2026-02-15T00:00:00.000Z');
  });

  it('records a failed send without losing the row', async () => {
    const { db } = await freshStore();
    const chair = await addPerson(db, 'Chairperson');
    const member = await addPerson(db, 'Member');
    const org = await addOrganisation(db, chair);
    await recordConsent(db, {
      personId: member,
      channel: 'sms',
      purpose: 'report',
      evidenceText: 'Member replied START by SMS on 2026-02-02.',
    });
    const queued = await enqueueMessage(db, {
      organisationId: org,
      personId: member,
      channel: 'sms',
      purpose: 'report',
      body: 'February report is ready.',
    });
    await expect(markFailed(db, queued.id)).resolves.toMatchObject({ status: 'failed', sentAt: null });
    // A failed row is not a queued row: a later run does not resend it blindly.
    await markSent(db, queued.id);
    await expect(getOutboxMessage(db, queued.id)).resolves.toMatchObject({ status: 'failed' });
  });
});

describe('channels: linking', () => {
  it('cannot be linked to a person id that does not exist', async () => {
    const { db } = await freshStore();
    const before = await db.one<{ c: number }>('SELECT COUNT(*) AS c FROM pilot_persons');
    await expect(
      linkChannel(db, {
        personId: 'PER-NOBODY',
        channel: 'whatsapp',
        verifiedIdentifier: '+254700000001',
      }),
    ).rejects.toMatchObject({ code: 'PERSON_NOT_FOUND', statusCode: 404 });
    // An unverified number never becomes an identity: no person is created.
    const after = await db.one<{ c: number }>('SELECT COUNT(*) AS c FROM pilot_persons');
    expect(after?.c).toBe(before?.c);
    await expect(db.all('SELECT * FROM channel_identity')).resolves.toEqual([]);
  });

  it('attaches to an existing person and refuses one number for two people', async () => {
    const { db } = await freshStore();
    const first = await addPerson(db, 'First');
    const second = await addPerson(db, 'Second');
    const linked = await linkChannel(db, {
      personId: first,
      channel: 'whatsapp',
      verifiedIdentifier: '+254 700 000 002',
    });
    expect(linked).toMatchObject({ personId: first, verifiedIdentifier: '+254700000002' });
    await expect(
      linkChannel(db, { personId: second, channel: 'whatsapp', verifiedIdentifier: '+254700000002' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      linkChannel(db, { personId: first, channel: 'whatsapp', verifiedIdentifier: '254700000003' }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });
});
