/**
 * Governance records: the convene and decide stages (B23 prerequisite 6).
 *
 * The kernel's journey began at "initiate": an undertaking needs a need, a
 * need needs an intention. A group's real journey begins two steps earlier —
 * people meet, and the meeting decides what to initiate. Neither step had a
 * table, so the group's authority lived in paper minutes while the kernel held
 * only executives' prose.
 *
 * The rule this module exists to enforce: a chat message or a poll is NOT a
 * resolution. Only `recordResolution` writes one, and it writes it only for a
 * meeting that was actually held with quorum. Nothing else in the tree opens a
 * path to the resolution table on behalf of a conversation.
 *
 * One store, two dialects. The rows are PostgreSQL types that SQLite does not
 * have (no BOOLEAN keyword, no informative foreign-key errors through the
 * port), so this module keeps its own INTEGER 0/1 booleans and writes no
 * foreign keys. The referents are enforced in the command, where the error can
 * say what is wrong instead of surfacing a driver-level constraint failure:
 *
 *   meeting.organisation_id                        pilot_organisations
 *   attendance.person_id                           pilot_persons
 *   meeting.recorded_by / resolution.decided_by    pilot_persons
 *   resolution.produced_undertaking_id             undertakings (via linkResolutionToUndertaking)
 */
import crypto from 'node:crypto';
import type { KernelStore } from './db/kernel/store.js';

export type GovernanceErrorCode =
  | 'INVALID_INPUT'
  | 'ORGANISATION_NOT_FOUND'
  | 'PERSON_NOT_FOUND'
  | 'MEETING_NOT_FOUND'
  | 'MEETING_NOT_HELD'
  | 'MEETING_NOT_SCHEDULED'
  | 'QUORUM_NOT_MET'
  | 'RESOLUTION_NOT_FOUND'
  | 'RESOLUTION_NOT_CARRIED'
  | 'RESOLUTION_ALREADY_LINKED'
  | 'UNDERTAKING_NOT_FOUND';

export class GovernanceError extends Error {
  constructor(
    readonly code: GovernanceErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'GovernanceError';
  }
}

export type MeetingStatus = 'scheduled' | 'held' | 'cancelled';
export type AttendanceState = 'present' | 'absent' | 'apology';
export type ResolutionDecision = 'carried' | 'rejected' | 'deferred';

export interface Meeting {
  id: string;
  organisationId: string;
  title: string;
  scheduledAt: string;
  location: string;
  status: MeetingStatus;
  quorumRequired: number;
  recordedByPersonId: string;
}

export interface AttendanceRecord {
  meetingId: string;
  personId: string;
  state: AttendanceState;
  recordedAt: string;
}

export interface Resolution {
  id: string;
  organisationId: string;
  meetingId: string;
  title: string;
  proposal: string;
  discussion: string;
  decision: ResolutionDecision;
  votesFor: number;
  votesAgainst: number;
  votesAbstain: number;
  quorumMet: boolean;
  producedUndertakingId: string | null;
  decidedByPersonId: string;
  decidedAt: string;
}

/**
 * Quorum as the group's constitution states it. An apology is counted with
 * presence: a member who sent word of absence still took part in convening.
 * Whether that is the group's rule is carried by the meeting's own
 * `quorumRequired`, not asserted here, and a person marked absent is never
 * counted on the hopeful assumption that they turned up.
 */
export interface QuorumResult {
  met: boolean;
  present: number;
  required: number;
}

interface MeetingRow {
  id: string;
  organisation_id: string;
  title: string;
  scheduled_at: string;
  location: string;
  status: MeetingStatus;
  quorum_required: number;
  recorded_by_person_id: string;
}

interface AttendanceRow {
  meeting_id: string;
  person_id: string;
  state: AttendanceState;
  recorded_at: string;
}

interface ResolutionRow {
  id: string;
  organisation_id: string;
  meeting_id: string;
  title: string;
  proposal: string;
  discussion: string;
  decision: ResolutionDecision;
  votes_for: number;
  votes_against: number;
  votes_abstain: number;
  quorum_met: number;
  produced_undertaking_id: string | null;
  decided_by_person_id: string;
  decided_at: string;
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID().replace(/-/g, '').slice(0, 20).toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function mapMeeting(row: MeetingRow): Meeting {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    title: row.title,
    scheduledAt: row.scheduled_at,
    location: row.location,
    status: row.status,
    quorumRequired: Number(row.quorum_required),
    recordedByPersonId: row.recorded_by_person_id,
  };
}

function mapAttendance(row: AttendanceRow): AttendanceRecord {
  return {
    meetingId: row.meeting_id,
    personId: row.person_id,
    state: row.state,
    recordedAt: row.recorded_at,
  };
}

function mapResolution(row: ResolutionRow): Resolution {
  return {
    id: row.id,
    organisationId: row.organisation_id,
    meetingId: row.meeting_id,
    title: row.title,
    proposal: row.proposal,
    discussion: row.discussion,
    decision: row.decision,
    votesFor: Number(row.votes_for),
    votesAgainst: Number(row.votes_against),
    votesAbstain: Number(row.votes_abstain),
    quorumMet: Number(row.quorum_met) === 1,
    producedUndertakingId: row.produced_undertaking_id,
    decidedByPersonId: row.decided_by_person_id,
    decidedAt: row.decided_at,
  };
}

function requireText(value: unknown, field: string, max = 4000): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    throw new GovernanceError('INVALID_INPUT', 400, `${field} is required.`);
  }
  if (text.length > max) {
    throw new GovernanceError('INVALID_INPUT', 400, `${field} is longer than ${max} characters.`);
  }
  return text;
}

function requireCount(value: unknown, field: string): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isInteger(n) || n < 0) {
    throw new GovernanceError('INVALID_INPUT', 400, `${field} must be a whole number, 0 or more.`);
  }
  return n;
}

async function requirePerson(db: KernelStore, personId: string, field: string): Promise<void> {
  const row = await db.one('SELECT id FROM pilot_persons WHERE id = $1', [personId]);
  if (!row) {
    throw new GovernanceError('PERSON_NOT_FOUND', 404, `${field} does not name an existing person.`);
  }
}

async function getMeetingRow(db: KernelStore, meetingId: string): Promise<MeetingRow> {
  const row = await db.one<MeetingRow>('SELECT * FROM meetings WHERE id = $1', [meetingId]);
  if (!row) {
    throw new GovernanceError('MEETING_NOT_FOUND', 404, 'That meeting does not exist.');
  }
  return row;
}

/**
 * The governance schema. Idempotent and additive: the composition root calls
 * it next to initSchema, so an existing database file gains these tables on the
 * next boot and keeps every row it had. `meeting` and `resolution` do not
 * collide with a kernel table today, but the plural names are used so this
 * module never depends on that staying true.
 *
 * There is deliberately no UPDATE or DELETE path for a resolution row anywhere
 * in this module: the table holds what was decided, not what is convenient now.
 */
export async function initGovernanceSchema(db: KernelStore): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      title TEXT NOT NULL,
      scheduled_at TEXT NOT NULL,
      location TEXT NOT NULL,
      status TEXT NOT NULL,
      quorum_required INTEGER NOT NULL,
      recorded_by_person_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS meetings_organisation_idx ON meetings(organisation_id, scheduled_at);

    -- One row per person per meeting: recording attendance again for the same
    -- person corrects that row instead of inflating the head count.
    CREATE TABLE IF NOT EXISTS attendance (
      meeting_id TEXT NOT NULL,
      person_id TEXT NOT NULL,
      state TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      PRIMARY KEY (meeting_id, person_id)
    );

    CREATE TABLE IF NOT EXISTS resolutions (
      id TEXT PRIMARY KEY,
      organisation_id TEXT NOT NULL,
      meeting_id TEXT NOT NULL,
      title TEXT NOT NULL,
      proposal TEXT NOT NULL,
      discussion TEXT NOT NULL,
      decision TEXT NOT NULL,
      votes_for INTEGER NOT NULL,
      votes_against INTEGER NOT NULL,
      votes_abstain INTEGER NOT NULL,
      quorum_met INTEGER NOT NULL,
      produced_undertaking_id TEXT,
      decided_by_person_id TEXT NOT NULL,
      decided_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS resolutions_meeting_idx ON resolutions(meeting_id);
    CREATE INDEX IF NOT EXISTS resolutions_organisation_idx ON resolutions(organisation_id, decided_at);
  `);
}

export interface CreateMeetingInput {
  organisationId: string;
  title: string;
  scheduledAt: string;
  location: string;
  quorumRequired: number;
  /** The person recording the meeting — a mandate holder, never a role name. */
  recordedByPersonId: string;
  status?: MeetingStatus;
}

/**
 * Schedule a meeting. It starts 'scheduled'; only a held meeting can decide.
 * The organisation and the recording person are checked here so a typo fails
 * when the meeting is created rather than at the first resolution.
 */
export async function createMeeting(db: KernelStore, input: CreateMeetingInput): Promise<Meeting> {
  const organisationId = requireText(input.organisationId, 'organisationId', 200);
  const title = requireText(input.title, 'title', 200);
  const scheduledAt = requireText(input.scheduledAt, 'scheduledAt', 64);
  if (Number.isNaN(new Date(scheduledAt).getTime())) {
    throw new GovernanceError('INVALID_INPUT', 400, 'scheduledAt must be an ISO-8601 date and time.');
  }
  const location = requireText(input.location, 'location', 200);
  const recordedByPersonId = requireText(input.recordedByPersonId, 'recordedByPersonId', 200);
  const quorumRequired = requireCount(input.quorumRequired, 'quorumRequired');
  if (quorumRequired < 1) {
    throw new GovernanceError('INVALID_INPUT', 400, 'A meeting needs a quorum of at least one person.');
  }
  const status: MeetingStatus = input.status ?? 'scheduled';
  if (status !== 'scheduled' && status !== 'held' && status !== 'cancelled') {
    throw new GovernanceError('INVALID_INPUT', 400, 'status must be scheduled, held or cancelled.');
  }

  const organisation = await db.one('SELECT id FROM pilot_organisations WHERE id = $1', [organisationId]);
  if (!organisation) {
    throw new GovernanceError('ORGANISATION_NOT_FOUND', 404, 'That organisation does not exist.');
  }
  await requirePerson(db, recordedByPersonId, 'recordedByPersonId');

  const meeting: Meeting = {
    id: newId('MTG'),
    organisationId,
    title,
    scheduledAt,
    location,
    status,
    quorumRequired,
    recordedByPersonId,
  };
  await db.run(
    `INSERT INTO meetings (id, organisation_id, title, scheduled_at, location, status, quorum_required, recorded_by_person_id, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      meeting.id,
      meeting.organisationId,
      meeting.title,
      meeting.scheduledAt,
      meeting.location,
      meeting.status,
      meeting.quorumRequired,
      meeting.recordedByPersonId,
      nowIso(),
    ],
  );
  return meeting;
}

/**
 * Mark a meeting held. This is the transition that matters for governance: it
 * is the moment the record may start deciding. A cancelled meeting does not
 * return to scheduled — a re-convened meeting is a NEW meeting, so settled
 * minutes never quietly inherit an abandoned sitting's attendance.
 */
export async function markMeetingHeld(db: KernelStore, meetingId: string): Promise<Meeting> {
  const row = await getMeetingRow(db, meetingId);
  if (row.status === 'held') return mapMeeting(row);
  if (row.status !== 'scheduled') {
    throw new GovernanceError(
      'MEETING_NOT_SCHEDULED',
      409,
      `A ${row.status} meeting cannot be held. Convene a new meeting instead.`,
    );
  }
  await db.run('UPDATE meetings SET status = $1 WHERE id = $2', ['held', meetingId]);
  return mapMeeting({ ...row, status: 'held' });
}

export async function getMeeting(db: KernelStore, meetingId: string): Promise<Meeting | null> {
  const row = await db.one<MeetingRow>('SELECT * FROM meetings WHERE id = $1', [meetingId]);
  return row ? mapMeeting(row) : null;
}

export async function listMeetings(db: KernelStore, organisationId: string): Promise<Meeting[]> {
  const rows = await db.all<MeetingRow>(
    'SELECT * FROM meetings WHERE organisation_id = $1 ORDER BY scheduled_at DESC',
    [organisationId],
  );
  return rows.map(mapMeeting);
}

export interface RecordAttendanceInput {
  meetingId: string;
  personId: string;
  state: AttendanceState;
}

/**
 * Record one person's attendance. Whether that person is a member of the
 * meeting's organisation is a membership question the caller has already
 * answered; this command's own duty is that the meeting and the person are
 * real, so quorum is never computed over ids nobody holds.
 */
export async function recordAttendance(
  db: KernelStore,
  input: RecordAttendanceInput,
): Promise<AttendanceRecord> {
  const meetingId = requireText(input.meetingId, 'meetingId', 200);
  const personId = requireText(input.personId, 'personId', 200);
  if (input.state !== 'present' && input.state !== 'absent' && input.state !== 'apology') {
    throw new GovernanceError('INVALID_INPUT', 400, 'state must be present, absent or apology.');
  }
  await getMeetingRow(db, meetingId);
  await requirePerson(db, personId, 'personId');

  const record: AttendanceRecord = { meetingId, personId, state: input.state, recordedAt: nowIso() };
  await db.run(
    `INSERT INTO attendance (meeting_id, person_id, state, recorded_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (meeting_id, person_id) DO UPDATE SET state = excluded.state, recorded_at = excluded.recorded_at`,
    [record.meetingId, record.personId, record.state, record.recordedAt],
  );
  return record;
}

export async function listAttendance(db: KernelStore, meetingId: string): Promise<AttendanceRecord[]> {
  const rows = await db.all<AttendanceRow>(
    'SELECT * FROM attendance WHERE meeting_id = $1 ORDER BY recorded_at',
    [meetingId],
  );
  return rows.map(mapAttendance);
}

/**
 * Quorum for one meeting: present + apology against the figure the meeting
 * carries. Attendance that was never recorded is not counted, and a person
 * recorded absent is not counted either — this function never assumes the
 * best case and never reads a chat poll as presence.
 */
export async function computeQuorum(db: KernelStore, meetingId: string): Promise<QuorumResult> {
  const meeting = await getMeetingRow(db, meetingId);
  const row = await db.one<{ present: number | string | null }>(
    `SELECT COUNT(*) AS present FROM attendance
        WHERE meeting_id = $1 AND state IN ('present', 'apology')`,
    [meetingId],
  );
  const present = Number(row?.present ?? 0);
  const required = Number(meeting.quorum_required);
  return { met: present >= required, present, required };
}

export interface RecordResolutionInput {
  meetingId: string;
  title: string;
  proposal: string;
  discussion: string;
  decision: ResolutionDecision;
  votesFor: number;
  votesAgainst: number;
  votesAbstain: number;
  decidedByPersonId: string;
}

/**
 * Constitute a resolution. This is the ONLY writer of a resolution row, and it
 * refuses wherever the record would otherwise be false:
 *
 * - the meeting is not 'held': a scheduled or cancelled meeting decided nothing;
 * - the meeting never reached quorum: the decision would not bind the group;
 * - the tally contradicts the decision: carried needs more for than against,
 *   rejected needs more against than for.
 *
 * `quorumMet` is written from the quorum computed here, never from the
 * caller's word. The row is then immutable. A corrigendum is a new resolution,
 * so the record keeps both the error and its correction rather than losing the
 * first one to an edit.
 */
export async function recordResolution(
  db: KernelStore,
  input: RecordResolutionInput,
): Promise<Resolution> {
  const meetingId = requireText(input.meetingId, 'meetingId', 200);
  const title = requireText(input.title, 'title', 200);
  const proposal = requireText(input.proposal, 'proposal');
  const discussion = typeof input.discussion === 'string' ? input.discussion.trim().slice(0, 20_000) : '';
  const decidedByPersonId = requireText(input.decidedByPersonId, 'decidedByPersonId', 200);
  if (input.decision !== 'carried' && input.decision !== 'rejected' && input.decision !== 'deferred') {
    throw new GovernanceError('INVALID_INPUT', 400, 'decision must be carried, rejected or deferred.');
  }
  const votesFor = requireCount(input.votesFor, 'votesFor');
  const votesAgainst = requireCount(input.votesAgainst, 'votesAgainst');
  const votesAbstain = requireCount(input.votesAbstain, 'votesAbstain');
  if (input.decision === 'carried' && votesFor <= votesAgainst) {
    throw new GovernanceError('INVALID_INPUT', 400, 'A carried resolution needs more votes for than against.');
  }
  if (input.decision === 'rejected' && votesAgainst <= votesFor) {
    throw new GovernanceError('INVALID_INPUT', 400, 'A rejected resolution needs more votes against than for.');
  }

  const meeting = await getMeetingRow(db, meetingId);
  if (meeting.status !== 'held') {
    throw new GovernanceError(
      'MEETING_NOT_HELD',
      409,
      `A meeting that is ${meeting.status} has no decisions. Mark it held before recording a resolution.`,
    );
  }
  const quorum = await computeQuorum(db, meetingId);
  if (!quorum.met) {
    throw new GovernanceError(
      'QUORUM_NOT_MET',
      409,
      `Quorum was not met: ${quorum.present} present or apologised for, ${quorum.required} required. ` +
        'A decision below quorum cannot be recorded as a resolution.',
    );
  }
  await requirePerson(db, decidedByPersonId, 'decidedByPersonId');

  const resolution: Resolution = {
    id: newId('RES'),
    organisationId: meeting.organisation_id,
    meetingId,
    title,
    proposal,
    discussion,
    decision: input.decision,
    votesFor,
    votesAgainst,
    votesAbstain,
    quorumMet: quorum.met,
    producedUndertakingId: null,
    decidedByPersonId,
    decidedAt: nowIso(),
  };
  await db.run(
    `INSERT INTO resolutions (id, organisation_id, meeting_id, title, proposal, discussion, decision,
         votes_for, votes_against, votes_abstain, quorum_met, produced_undertaking_id,
         decided_by_person_id, decided_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
    [
      resolution.id,
      resolution.organisationId,
      resolution.meetingId,
      resolution.title,
      resolution.proposal,
      resolution.discussion,
      resolution.decision,
      resolution.votesFor,
      resolution.votesAgainst,
      resolution.votesAbstain,
      1,
      null,
      resolution.decidedByPersonId,
      resolution.decidedAt,
    ],
  );
  return resolution;
}

export async function getResolution(db: KernelStore, resolutionId: string): Promise<Resolution | null> {
  const row = await db.one<ResolutionRow>('SELECT * FROM resolutions WHERE id = $1', [resolutionId]);
  return row ? mapResolution(row) : null;
}

export async function listResolutions(db: KernelStore, meetingId: string): Promise<Resolution[]> {
  const rows = await db.all<ResolutionRow>(
    'SELECT * FROM resolutions WHERE meeting_id = $1 ORDER BY decided_at',
    [meetingId],
  );
  return rows.map(mapResolution);
}

/**
 * Constitute a carried resolution into an undertaking: the join from "the group
 * decided" to "the group is now doing". Only a carried resolution may become
 * work — a rejected or deferred decision names no work to do — and the link is
 * written once, so an undertaking is never claimed as the fruit of two
 * decisions. The undertaking must exist in the kernel, so a resolution cannot
 * point at an id someone typed.
 */
export async function linkResolutionToUndertaking(
  db: KernelStore,
  resolutionId: string,
  undertakingId: string,
): Promise<Resolution> {
  requireText(resolutionId, 'resolutionId', 200);
  const target = requireText(undertakingId, 'undertakingId', 200);
  const row = await db.one<ResolutionRow>('SELECT * FROM resolutions WHERE id = $1', [resolutionId]);
  if (!row) {
    throw new GovernanceError('RESOLUTION_NOT_FOUND', 404, 'That resolution does not exist.');
  }
  if (row.decision !== 'carried') {
    throw new GovernanceError(
      'RESOLUTION_NOT_CARRIED',
      409,
      `Only a carried resolution can constitute an undertaking; this one was ${row.decision}.`,
    );
  }
  if (row.produced_undertaking_id && row.produced_undertaking_id !== target) {
    throw new GovernanceError(
      'RESOLUTION_ALREADY_LINKED',
      409,
      'That resolution already produced an undertaking.',
    );
  }
  const undertaking = await db.one('SELECT id FROM undertakings WHERE id = $1', [target]);
  if (!undertaking) {
    throw new GovernanceError('UNDERTAKING_NOT_FOUND', 404, 'That undertaking does not exist.');
  }
  if (row.produced_undertaking_id === target) return mapResolution(row);
  await db.run('UPDATE resolutions SET produced_undertaking_id = $1 WHERE id = $2', [target, resolutionId]);
  return mapResolution({ ...row, produced_undertaking_id: target });
}
