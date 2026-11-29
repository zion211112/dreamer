import { useEffect, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { day, describeBenbenError, splitTerms } from './format';
import { useBenbenSession } from './session';
import type { AcademicYear, ClassSummary, Term } from './types';

const Field = ({ label, children }: { label: string; children: preact.ComponentChildren }) => <label class="bb-field"><span>{label}</span>{children}</label>;
export function BenbenSetup() {
  const { can } = useBenbenSession();
  const now = new Date().getFullYear();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [yearBusy, setYearBusy] = useState(false);
  const [termBusy, setTermBusy] = useState(false);
  const [classBusy, setClassBusy] = useState(false);
  const [withTerms, setWithTerms] = useState(true);
  const [yearForm, setYearForm] = useState({ name: String(now + 1), startsOn: `${now + 1}-01-05`, endsOn: `${now + 1}-11-27` });
  const [termForm, setTermForm] = useState({ yearId: '', name: 'Term 1', ordinal: 1, startsOn: '', endsOn: '' });
  const [classForm, setClassForm] = useState({ name: '', gradeLevel: 6, yearId: '' });

  async function load() {
    setLoading(true); setError('');
    try {
      const [yearData, classRows] = await Promise.all([
        benbenApi.get<{ years: AcademicYear[]; terms: Term[]; currentYearId: string | null }>('/years'),
        benbenApi.get<ClassSummary[]>('/classes'),
      ]);
      const preferred = yearData.currentYearId ?? yearData.years[0]?.id ?? '';
      setYears(yearData.years); setTerms(yearData.terms); setClasses(classRows);
      setTermForm((current) => ({ ...current, yearId: current.yearId || preferred }));
      setClassForm((current) => ({ ...current, yearId: current.yearId || preferred }));
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const yearName = (id: string) => years.find((year) => year.id === id)?.name ?? '—';

  async function createYear(event: Event) {
    event.preventDefault(); if (yearBusy) return;
    setYearBusy(true); setError(''); setNotice('');
    try {
      const created = await benbenApi.send<AcademicYear>('POST', '/years', yearForm);
      if (withTerms) for (const term of splitTerms(yearForm.startsOn, yearForm.endsOn)) await benbenApi.send('POST', '/terms', { ...term, yearId: created.id });
      setNotice(`${created.name} created${withTerms ? ' with three terms' : ''}.`); await load();
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setYearBusy(false); }
  }
  async function addTerm(event: Event) {
    event.preventDefault(); if (termBusy) return;
    setTermBusy(true); setError(''); setNotice('');
    try { await benbenApi.send('POST', '/terms', termForm); setNotice(`${termForm.name} added.`); await load(); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setTermBusy(false); }
  }
  async function createClass(event: Event) {
    event.preventDefault(); if (classBusy) return;
    setClassBusy(true); setError(''); setNotice('');
    try { await benbenApi.send('POST', '/classes', classForm); setNotice(`${classForm.name} created.`); setClassForm((current) => ({ ...current, name: '' })); await load(); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setClassBusy(false); }
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">Academic structure</p><h1>School setup</h1><p class="bb-lede">Academic years, terms, and classes. The structure behind enrolment, marking, and fees.</p></div><button class="bb-btn" type="button" onClick={() => void load()} disabled={loading}>Refresh</button></header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    {loading ? <p class="bb-loading" role="status">Loading school structure…</p> : <>
      <div class="bb-grid"><section class="bb-card"><h2>Academic years</h2><p class="bb-copy">Create the year before adding classes and terms.</p>{years.length ? <ul class="bb-list">{years.map((year) => <li key={year.id}><strong>{year.name}</strong><span>{day(year.startsOn)} – {day(year.endsOn)} · {terms.filter((term) => term.yearId === year.id).length} terms</span></li>)}</ul> : <div class="bb-empty"><strong>No academic year</strong>Add one to unlock classes and terms.</div>}{can('classes.write') && <form class="bb-form" onSubmit={(event) => void createYear(event)}><div class="bb-form-grid"><Field label="Label"><input required value={yearForm.name} onInput={(event) => setYearForm({ ...yearForm, name: event.currentTarget.value })} /></Field><Field label="Starts"><input type="date" required value={yearForm.startsOn} onInput={(event) => setYearForm({ ...yearForm, startsOn: event.currentTarget.value })} /></Field><Field label="Ends"><input type="date" required value={yearForm.endsOn} onInput={(event) => setYearForm({ ...yearForm, endsOn: event.currentTarget.value })} /></Field></div><label class="bb-copy"><input type="checkbox" checked={withTerms} onChange={(event) => setWithTerms(event.currentTarget.checked)} /> Split into three terms automatically</label><button class="bb-btn" type="submit" disabled={yearBusy}>{yearBusy ? 'Saving…' : 'Add year'}</button></form>}</section>
      <section class="bb-card"><h2>Terms</h2><p class="bb-copy">Reports and invoices are term-scoped.</p>{terms.length ? <ul class="bb-list">{terms.map((term) => <li key={term.id}><strong>{term.name} · {yearName(term.yearId)}</strong><span>{day(term.startsOn)} – {day(term.endsOn)}</span></li>)}</ul> : <div class="bb-empty"><strong>No terms yet</strong>Add a year with automatic terms, or add one below.</div>}{can('classes.write') && years.length > 0 && <form class="bb-form" onSubmit={(event) => void addTerm(event)}><div class="bb-form-grid"><Field label="Year"><select value={termForm.yearId} onChange={(event) => setTermForm({ ...termForm, yearId: event.currentTarget.value })}>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></Field><Field label="Name"><input required value={termForm.name} onInput={(event) => setTermForm({ ...termForm, name: event.currentTarget.value })} /></Field><Field label="Ordinal"><select value={termForm.ordinal} onChange={(event) => setTermForm({ ...termForm, ordinal: Number(event.currentTarget.value) })}><option value="1">1</option><option value="2">2</option><option value="3">3</option></select></Field><Field label="Starts"><input type="date" required value={termForm.startsOn} onInput={(event) => setTermForm({ ...termForm, startsOn: event.currentTarget.value })} /></Field><Field label="Ends"><input type="date" required value={termForm.endsOn} onInput={(event) => setTermForm({ ...termForm, endsOn: event.currentTarget.value })} /></Field></div><button class="bb-btn" type="submit" disabled={termBusy}>{termBusy ? 'Saving…' : 'Add term'}</button></form>}</section></div>
      <section class="bb-card"><h2>Classes</h2><p class="bb-copy">Each class belongs to one year and one CBC grade.</p>{classes.length ? <div class="bb-table-wrap"><table class="bb-table"><thead><tr><th>Class</th><th>Grade</th><th>Year</th><th class="bb-num">Learners</th></tr></thead><tbody>{classes.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.gradeLevel}</td><td>{yearName(item.yearId)}</td><td class="bb-num">{item.learners}</td></tr>)}</tbody></table></div> : <div class="bb-empty"><strong>No classes yet</strong>Add a class to enrol and mark learners.</div>}{can('classes.write') && years.length > 0 && <form class="bb-form" onSubmit={(event) => void createClass(event)}><div class="bb-form-grid"><Field label="Class name"><input required value={classForm.name} onInput={(event) => setClassForm({ ...classForm, name: event.currentTarget.value })} placeholder="Grade 6 East" /></Field><Field label="Grade"><select value={classForm.gradeLevel} onChange={(event) => setClassForm({ ...classForm, gradeLevel: Number(event.currentTarget.value) })}>{[4,5,6,7,8,9].map((grade) => <option key={grade} value={grade}>Grade {grade}</option>)}</select></Field><Field label="Year"><select value={classForm.yearId} onChange={(event) => setClassForm({ ...classForm, yearId: event.currentTarget.value })}>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></Field></div><button class="bb-btn bb-btn-primary" type="submit" disabled={classBusy}>{classBusy ? 'Saving…' : 'Add class'}</button></form>}</section>
    </>}
  </section>;
}
