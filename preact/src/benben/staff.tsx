import { useEffect, useMemo, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { describeBenbenError, moment, roleLabel } from './format';
import { useBenbenSession } from './session';
import type { AssignmentRow, AuditRow, BBRole, ClassSummary, StaffRow, Subject } from './types';

const Field = ({ label, children }: { label: string; children: preact.ComponentChildren }) => <label class="bb-field"><span>{label}</span>{children}</label>;
type StaffDraft = { role: BBRole; status: 'invited' | 'active' | 'disabled' };
export function BenbenStaff() {
  const { can } = useBenbenSession();
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [inviting, setInviting] = useState(false);
  const [savingId, setSavingId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, StaffDraft>>({});
  const [inviteForm, setInviteForm] = useState({ displayName: '', email: '', role: 'teacher' as BBRole });
  const [assignmentForm, setAssignmentForm] = useState({ memberId: '', classId: '', subjectId: '' });

  async function bootstrap() {
    setLoading(true); setError('');
    try {
      const [staffRows, assignmentRows, classRows, subjectRows] = await Promise.all([
        benbenApi.get<StaffRow[]>('/staff'), benbenApi.get<AssignmentRow[]>('/assignments'),
        benbenApi.get<ClassSummary[]>('/classes'), benbenApi.get<Subject[]>('/subjects'),
      ]);
      setStaff(staffRows); setAssignments(assignmentRows); setClasses(classRows); setSubjects(subjectRows);
      if (can('audit.read')) {
        try { setAudit(await benbenApi.get<AuditRow[]>('/audit?limit=50')); } catch { setAudit([]); }
      }
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  useEffect(() => { if (can('staff.manage')) void bootstrap(); else setLoading(false); }, []);
  const teachers = useMemo(() => staff.filter((person) => person.role === 'teacher' && person.status !== 'disabled'), [staff]);
  const draftFor = (person: StaffRow): StaffDraft => drafts[person.id] ?? { role: person.role, status: person.status as StaffDraft['status'] };
  function updateDraft(id: string, patch: Partial<StaffDraft>) {
    const person = staff.find((item) => item.id === id); if (!person) return;
    setDrafts((current) => ({ ...current, [id]: { ...current[id] ?? { role: person.role, status: person.status as StaffDraft['status'] }, ...patch } }));
  }
  async function invite(event: Event) {
    event.preventDefault(); if (inviting) return;
    setInviting(true); setInviteError(''); setNotice('');
    try {
      await benbenApi.send('POST', '/staff', inviteForm);
      setNotice(`Invitation created for ${inviteForm.email}.`); setInviteForm({ displayName: '', email: '', role: 'teacher' }); setStaff(await benbenApi.get<StaffRow[]>('/staff'));
    } catch (cause) { setInviteError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setInviting(false); }
  }
  async function saveMember(person: StaffRow) {
    setSavingId(person.id); setError(''); setNotice('');
    try {
      const draft = draftFor(person);
      await benbenApi.send('PATCH', `/staff/${encodeURIComponent(person.id)}`, draft);
      setNotice(`${person.displayName} updated.`); setStaff(await benbenApi.get<StaffRow[]>('/staff'));
      setDrafts((current) => { const next = { ...current }; delete next[person.id]; return next; });
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSavingId(''); }
  }
  async function addAssignment(event: Event) {
    event.preventDefault(); if (assigning) return;
    setAssigning(true); setError(''); setNotice('');
    try {
      await benbenApi.send('POST', '/assignments', assignmentForm);
      setNotice('Teaching assignment added.'); setAssignments(await benbenApi.get<AssignmentRow[]>('/assignments')); setStaff(await benbenApi.get<StaffRow[]>('/staff'));
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setAssigning(false); }
  }
  async function removeAssignment(id: string) {
    setError('');
    try { await benbenApi.send('DELETE', `/assignments/${encodeURIComponent(id)}`); setAssignments((current) => current.filter((item) => item.id !== id)); setNotice('Assignment removed.'); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
  }

  if (!can('staff.manage')) return <section><header class="bb-page-head"><div><p class="bb-eyebrow">People &amp; authority</p><h1>Staff &amp; access</h1></div></header><p class="bb-alert" role="alert">Your role does not permit staff administration.</p></section>;
  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">People &amp; authority</p><h1>Staff &amp; access</h1><p class="bb-lede">Invite staff, manage school roles, and assign teachers to classes and subjects.</p></div><button class="bb-btn" type="button" disabled={loading} onClick={() => void bootstrap()}>Refresh</button></header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    <section class="bb-card"><h2>Invite a staff member</h2><p class="bb-copy">They claim the invitation by signing up with this email. Server permissions remain authoritative.</p>{inviteError && <p class="bb-alert" role="alert">{inviteError}</p>}<form class="bb-form" onSubmit={(event) => void invite(event)}><div class="bb-form-grid"><Field label="Full name"><input required value={inviteForm.displayName} onInput={(event) => setInviteForm({ ...inviteForm, displayName: event.currentTarget.value })} /></Field><Field label="Email"><input type="email" required value={inviteForm.email} onInput={(event) => setInviteForm({ ...inviteForm, email: event.currentTarget.value })} /></Field><Field label="Role"><select value={inviteForm.role} onChange={(event) => setInviteForm({ ...inviteForm, role: event.currentTarget.value as BBRole })}><option value="registrar">Registrar</option><option value="teacher">Teacher</option><option value="bursar">Bursar</option></select></Field></div><button class="bb-btn bb-btn-primary" type="submit" disabled={inviting}>{inviting ? 'Inviting…' : 'Send invitation'}</button></form></section>
    {loading ? <p class="bb-loading" role="status">Loading staff…</p> : <div class="bb-table-wrap"><table class="bb-table"><caption>{staff.length} school members</caption><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Assignments</th><th></th></tr></thead><tbody>{staff.map((person) => { const draft = draftFor(person); return <tr key={person.id}><td>{person.displayName}<br /><span class="bb-copy">{person.linked ? 'signed in' : 'invitation pending'}</span></td><td class="bb-mono">{person.email}</td><td><select aria-label={`Role for ${person.displayName}`} value={draft.role} onChange={(event) => updateDraft(person.id, { role: event.currentTarget.value as BBRole })}><option value="principal">Principal</option><option value="registrar">Registrar</option><option value="teacher">Teacher</option><option value="bursar">Bursar</option></select></td><td><select aria-label={`Status for ${person.displayName}`} value={draft.status} onChange={(event) => updateDraft(person.id, { status: event.currentTarget.value as StaffDraft['status'] })}><option value="invited">Invited</option><option value="active">Active</option><option value="disabled">Disabled</option></select></td><td class="bb-num">{person.assignments}</td><td><button class="bb-btn" type="button" disabled={savingId === person.id} onClick={() => void saveMember(person)}>Save</button></td></tr>; })}</tbody></table></div>}
    <section class="bb-card"><h2>Teaching assignments</h2><p class="bb-copy">Teacher access is scoped to assigned classes and subjects.</p>{assignments.length ? <ul class="bb-list">{assignments.map((item) => <li key={item.id}><strong>{item.memberName} · {item.className} · {item.subjectName}</strong><button class="bb-btn" type="button" onClick={() => void removeAssignment(item.id)}>Remove</button></li>)}</ul> : <div class="bb-empty"><strong>No assignments yet</strong>Assign a teacher to a class and subject.</div>}<form class="bb-form" onSubmit={(event) => void addAssignment(event)}><div class="bb-form-grid"><Field label="Teacher"><select required value={assignmentForm.memberId} onChange={(event) => setAssignmentForm({ ...assignmentForm, memberId: event.currentTarget.value })}><option value="">Choose a teacher</option>{teachers.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}</select></Field><Field label="Class"><select required value={assignmentForm.classId} onChange={(event) => setAssignmentForm({ ...assignmentForm, classId: event.currentTarget.value })}><option value="">Choose a class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Subject"><select required value={assignmentForm.subjectId} onChange={(event) => setAssignmentForm({ ...assignmentForm, subjectId: event.currentTarget.value })}><option value="">Choose a subject</option>{subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field></div><button class="bb-btn" type="submit" disabled={assigning}>{assigning ? 'Assigning…' : 'Assign teacher'}</button></form></section>
    {can('audit.read') && <section class="bb-card"><h2>Audit trail</h2><p class="bb-copy">Append-only record of school activity.</p>{audit.length ? <ul class="bb-list">{audit.map((event) => <li key={event.id}><strong>{event.memberName ?? 'System'} · {event.action} · {event.subjectType}</strong><span>{moment(event.occurredAt)}</span></li>)}</ul> : <p class="bb-copy">No audit events available.</p>}</section>}
  </section>;
}
