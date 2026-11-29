import { useEffect, useMemo, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { day, describeBenbenError, fullName, isoToday } from './format';
import { useBenbenSession } from './session';
import type { AttendanceRosterRow, ClassSummary, Term } from './types';

type Status = NonNullable<AttendanceRosterRow['status']>;
const statuses: Status[] = ['present', 'late', 'excused', 'absent'];

export function BenbenAttendance() {
  const { can } = useBenbenSession();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [roster, setRoster] = useState<AttendanceRosterRow[]>([]);
  const [marks, setMarks] = useState<Record<string, Status>>({});
  const [savedMarks, setSavedMarks] = useState<Record<string, Status>>({});
  const [classId, setClassId] = useState('');
  const [selectedDay, setSelectedDay] = useState(isoToday());
  const [term, setTerm] = useState<Term | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dirty = useMemo(() => JSON.stringify(marks) !== JSON.stringify(savedMarks), [marks, savedMarks]);

  async function loadRoster(targetClass = classId, targetDay = selectedDay) {
    setError(''); setNotice('');
    if (!targetClass) { setRoster([]); setMarks({}); setSavedMarks({}); setLoading(false); return; }
    setLoading(true);
    try {
      const payload = await benbenApi.get<{ roster: AttendanceRosterRow[] }>(`/classes/${encodeURIComponent(targetClass)}/attendance?day=${encodeURIComponent(targetDay)}`);
      const current: Record<string, Status> = {};
      for (const row of payload.roster) if (row.status) current[row.learnerId] = row.status;
      setRoster(payload.roster); setMarks(current); setSavedMarks(current);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }

  useEffect(() => {
    void (async () => {
      setLoading(true);
      try {
        const [classRows, years] = await Promise.all([benbenApi.get<ClassSummary[]>('/classes'), benbenApi.get<{ terms: Term[] }>('/years')]);
        setClasses(classRows);
        const today = isoToday();
        setTerm(years.terms.find((item) => item.startsOn <= today && item.endsOn >= today) ?? years.terms[0] ?? null);
        if (classRows[0]) { setClassId(classRows[0].id); await loadRoster(classRows[0].id, selectedDay); }
        else setLoading(false);
      } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); setLoading(false); }
    })();
  }, []);

  function switchTo(nextClassId: string, nextDay: string) {
    if (dirty && !window.confirm('Discard unsaved attendance marks?')) return;
    setClassId(nextClassId); setSelectedDay(nextDay); void loadRoster(nextClassId, nextDay);
  }
  function setStatus(learnerId: string, status: Status) { setMarks((current) => ({ ...current, [learnerId]: status })); setNotice(''); }
  function markAll(status: Status) { setMarks(Object.fromEntries(roster.map((row) => [row.learnerId, status]))); setNotice(''); }

  async function save() {
    if (!classId || !Object.keys(marks).length || saving) return;
    setSaving(true); setError(''); setNotice('');
    const entries = Object.entries(marks);
    try {
      await benbenApi.send('PUT', `/classes/${encodeURIComponent(classId)}/attendance`, { day: selectedDay, records: entries.map(([learnerId, status]) => ({ learnerId, status })) });
      await loadRoster(classId, selectedDay);
      setNotice(`Saved ${entries.length} attendance marks for ${day(selectedDay)}.`);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">Daily register · {term?.name ?? 'school year'}</p><h1>Attendance</h1><p class="bb-lede">Mark each learner once. Saved attendance feeds term reports.</p></div><button type="button" class="bb-btn" onClick={() => void loadRoster()} disabled={loading}>Refresh</button></header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    <section class="bb-card" aria-label="Register filters"><div class="bb-toolbar">
      <label class="bb-field"><span>Class</span><select value={classId} onChange={(event) => switchTo(event.currentTarget.value, selectedDay)}><option value="">Choose a class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label class="bb-field"><span>Date</span><input type="date" value={selectedDay} onChange={(event) => switchTo(classId, event.currentTarget.value)} /></label>
      <div class="bb-toolbar-actions">{can('attendance.write') && roster.length > 0 && <><button class="bb-btn" type="button" onClick={() => markAll('present')}>Mark all present</button><button class="bb-btn bb-btn-primary" type="button" onClick={() => void save()} disabled={saving || !Object.keys(marks).length}>{saving ? 'Saving…' : 'Save register'}</button></>}</div>
    </div><p class="bb-copy">{Object.keys(marks).length} of {roster.length} marked{dirty ? ' · unsaved changes' : ''}</p></section>
    {loading ? <p class="bb-loading" role="status">Loading the register…</p> : !classId ? <div class="bb-empty"><strong>Choose a class</strong>Select a class to open its register.</div> : roster.length === 0 ? <div class="bb-empty"><strong>No active learners in this class</strong>Enrol learners first, then mark the register.</div> : <div class="bb-table-wrap"><table class="bb-table bb-att-table"><caption>{day(selectedDay)} · {roster.length} learners</caption><thead><tr><th scope="col">Admission</th><th scope="col">Learner</th><th scope="col">Status</th></tr></thead><tbody>{roster.map((row) => <tr key={row.learnerId}><td class="bb-mono">{row.admissionNo}</td><td>{fullName(row)}</td><td><div class="bb-seg" role="group" aria-label={`Attendance for ${fullName(row)}`}>{statuses.map((status) => <button key={status} type="button" aria-pressed={marks[row.learnerId] === status} disabled={!can('attendance.write')} onClick={() => setStatus(row.learnerId, status)}>{status}</button>)}</div></td></tr>)}</tbody></table></div>}
  </section>;
}
