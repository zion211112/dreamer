import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { day, describeBenbenError, fullName, kes, percent } from './format';
import { useBenbenSession } from './session';
import type { ClassSummary, LearnerDetail, LearnerRow } from './types';

export function BenbenLearners() {
  const { can } = useBenbenSession();
  const [rows, setRows] = useState<LearnerRow[]>([]);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState<LearnerDetail | null>(null);
  const [detailError, setDetailError] = useState('');
  const [enrolClassId, setEnrolClassId] = useState('');
  const [enrolBusy, setEnrolBusy] = useState(false);
  const [form, setForm] = useState({ admissionNo: '', firstName: '', lastName: '', dateOfBirth: '', classId: '', guardianName: '', guardianPhone: '', guardianRelationship: '' });

  async function load() {
    setLoading(true); setError('');
    try {
      const [learnerRows, classRows] = await Promise.all([
        benbenApi.get<LearnerRow[]>('/learners'), benbenApi.get<ClassSummary[]>('/classes'),
      ]);
      setRows(learnerRows); setClasses(classRows);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => (!needle || `${row.admissionNo} ${row.firstName} ${row.lastName}`.toLowerCase().includes(needle)) && (!classFilter || row.className === classFilter));
  }, [rows, query, classFilter]);

  async function open(learnerId: string) {
    setDetail(null); setDetailError('');
    try { setDetail(await benbenApi.get<LearnerDetail>(`/learners/${encodeURIComponent(learnerId)}`)); }
    catch (cause) { setDetailError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
  }
  async function create(event: Event) {
    event.preventDefault(); if (saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const created = await benbenApi.send<{ id: string }>('POST', '/learners', {
        admissionNo: form.admissionNo, firstName: form.firstName, lastName: form.lastName,
        dateOfBirth: form.dateOfBirth || null, classId: form.classId || null,
        guardian: form.guardianName ? { name: form.guardianName, phone: form.guardianPhone || null, relationship: form.guardianRelationship || null } : undefined,
      });
      setForm({ admissionNo: '', firstName: '', lastName: '', dateOfBirth: '', classId: '', guardianName: '', guardianPhone: '', guardianRelationship: '' });
      setFormOpen(false); setNotice('Learner added.'); await load(); await open(created.id);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }
  async function enrol(event: Event) {
    event.preventDefault(); if (!detail || !enrolClassId || enrolBusy) return;
    setEnrolBusy(true); setDetailError('');
    try {
      await benbenApi.send('POST', '/enrolments', { learnerId: detail.learner.id, classId: enrolClassId });
      setEnrolClassId(''); await open(detail.learner.id); await load();
    } catch (cause) { setDetailError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setEnrolBusy(false); }
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">School register</p><h1>Learners</h1><p class="bb-lede">Find an enrolled learner, inspect their school record, or add a learner.</p></div>{can('learners.write') && <button class="bb-btn bb-btn-primary" type="button" onClick={() => setFormOpen(!formOpen)} aria-expanded={formOpen}>{formOpen ? 'Close' : 'New learner'}</button>}</header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    {formOpen && can('learners.write') && <section class="bb-card" aria-labelledby="bb-learner-create"><h2 id="bb-learner-create">New learner</h2><form class="bb-form" onSubmit={(event) => void create(event)}>
      <div class="bb-form-grid"><Field label="Admission number"><input required maxLength={40} value={form.admissionNo} onInput={(event) => setForm({ ...form, admissionNo: event.currentTarget.value })} /></Field><Field label="First name"><input required maxLength={100} value={form.firstName} onInput={(event) => setForm({ ...form, firstName: event.currentTarget.value })} /></Field><Field label="Last name"><input required maxLength={100} value={form.lastName} onInput={(event) => setForm({ ...form, lastName: event.currentTarget.value })} /></Field><Field label="Date of birth"><input type="date" value={form.dateOfBirth} onInput={(event) => setForm({ ...form, dateOfBirth: event.currentTarget.value })} /></Field>
        <Field label="Class"><select value={form.classId} onChange={(event) => setForm({ ...form, classId: event.currentTarget.value })}><option value="">Not enrolled yet</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
      </div><h3>Guardian · optional</h3><div class="bb-form-grid"><Field label="Guardian name"><input value={form.guardianName} onInput={(event) => setForm({ ...form, guardianName: event.currentTarget.value })} /></Field><Field label="Phone"><input type="tel" value={form.guardianPhone} onInput={(event) => setForm({ ...form, guardianPhone: event.currentTarget.value })} /></Field><Field label="Relationship"><input value={form.guardianRelationship} onInput={(event) => setForm({ ...form, guardianRelationship: event.currentTarget.value })} /></Field></div><button class="bb-btn bb-btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save learner'}</button>
    </form></section>}
    <div class="bb-toolbar"><label class="bb-field"><span>Find learner</span><input type="search" placeholder="Name or admission number" value={query} onInput={(event) => setQuery(event.currentTarget.value)} /></label><label class="bb-field"><span>Class</span><select value={classFilter} onChange={(event) => setClassFilter(event.currentTarget.value)}><option value="">All classes</option>{[...new Set(rows.map((row) => row.className).filter((value): value is string => !!value))].map((name) => <option key={name}>{name}</option>)}</select></label><button type="button" class="bb-btn" onClick={() => void load()} disabled={loading}>Refresh</button></div>
    {loading && !rows.length ? <p class="bb-loading" role="status">Loading learners…</p> : filtered.length === 0 ? <div class="bb-empty"><strong>{rows.length ? 'No learners match' : 'No learners recorded'}</strong>{rows.length ? 'Change the search or class filter.' : 'Add the first learner to begin the register.'}</div> : <div class="bb-table-wrap"><table class="bb-table"><caption>{filtered.length} learners · school-authorized view</caption><thead><tr><th scope="col">Admission</th><th scope="col">Learner</th><th scope="col">Class</th><th scope="col">Status</th><th scope="col">Record</th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}><td class="bb-mono">{row.admissionNo}</td><td>{fullName(row)}</td><td>{row.className ?? '—'}</td><td><span class={`bb-status bb-status-${row.status}`}>{row.status}</span></td><td><button class="bb-linklike" type="button" onClick={() => void open(row.id)}>Open</button></td></tr>)}</tbody></table></div>}
    {detailError && <p class="bb-alert" role="alert">{detailError}</p>}
    {detail && <section class="bb-card" aria-labelledby="bb-learner-detail"><div class="bb-detail-head"><div><p class="bb-eyebrow">Learner record · {detail.learner.admissionNo}</p><h2 id="bb-learner-detail">{fullName(detail.learner)}</h2></div><button type="button" class="bb-btn" onClick={() => setDetail(null)} aria-label="Close learner detail">Close</button></div>
      <dl class="bb-facts"><div><dt>Status</dt><dd>{detail.learner.status}</dd></div><div><dt>Date of birth</dt><dd>{day(detail.learner.dateOfBirth)}</dd></div><div><dt>Attendance</dt><dd>{percent(detail.attendance.rate)}</dd></div><div><dt>Fees invoiced</dt><dd>{kes(detail.fees.invoicedCents)}</dd></div><div><dt>Fees paid</dt><dd>{kes(detail.fees.paidCents)}</dd></div></dl>
      <section class="bb-section"><h3>Guardians</h3>{detail.guardians.length ? <ul class="bb-list">{detail.guardians.map((guardian) => <li key={guardian.id}><strong>{guardian.name}</strong><span>{guardian.relationship ?? 'Relationship not recorded'} · {guardian.phone ?? 'No phone'}{guardian.isPrimary ? ' · primary' : ''}</span></li>)}</ul> : <p class="bb-copy">No guardian recorded.</p>}</section>
      <section class="bb-section"><h3>Enrolments</h3>{detail.enrolments.length ? <ul class="bb-list">{detail.enrolments.map((enrolment) => <li key={enrolment.id}><strong>{enrolment.className}</strong><span>{enrolment.yearName} · Grade {enrolment.gradeLevel}</span></li>)}</ul> : <p class="bb-copy">No enrolment recorded.</p>}
        {can('learners.write') && classes.length > 0 && <form class="bb-toolbar" onSubmit={(event) => void enrol(event)}><label class="bb-field"><span>Enrol in class</span><select required value={enrolClassId} onChange={(event) => setEnrolClassId(event.currentTarget.value)}><option value="">Choose class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><button class="bb-btn" type="submit" disabled={enrolBusy}>{enrolBusy ? 'Enrolling…' : 'Enrol'}</button></form>}</section>
    </section>}
  </section>;
}

function Field({ label, children }: { label: string; children: ComponentChildren }) { return <label class="bb-field"><span>{label}</span>{children}</label>; }
