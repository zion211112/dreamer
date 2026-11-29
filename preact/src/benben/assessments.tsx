import { useEffect, useMemo, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { describeBenbenError, fullName } from './format';
import { useBenbenSession } from './session';
import type { AssessmentDetail, AssessmentRow, ClassSummary, SchemeQuestion, Subject, Term } from './types';

type SchemeDraft = { type: 'mcq' | 'keyword'; marks: number; correctOption: number; keywords: string };
type AnswerValue = string | number;
const Field = ({ label, children }: { label: string; children: preact.ComponentChildren }) => <label class="bb-field"><span>{label}</span>{children}</label>;

export function BenbenAssessments() {
  const { can } = useBenbenSession();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [rows, setRows] = useState<AssessmentRow[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [termFilter, setTermFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ classId: '', subjectId: '', termId: '', title: '', kind: 'formative' as 'formative' | 'summative', maxScore: 10 });
  const [schemeDrafts, setSchemeDrafts] = useState<SchemeDraft[]>([]);
  const [detail, setDetail] = useState<AssessmentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [answers, setAnswers] = useState<Record<string, Record<string, AnswerValue>>>({});
  const [scores, setScores] = useState<Record<string, string>>({});
  const schemeTotal = useMemo(() => schemeDrafts.reduce((sum, item) => sum + (Number(item.marks) || 0), 0), [schemeDrafts]);

  async function loadRows(nextClass = classFilter, nextTerm = termFilter) {
    setLoading(true); setError('');
    try {
      const query = new URLSearchParams(); if (nextClass) query.set('classId', nextClass); if (nextTerm) query.set('termId', nextTerm);
      setRows(await benbenApi.get<AssessmentRow[]>(`/assessments${query.size ? `?${query}` : ''}`));
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    void (async () => {
      try {
        const [classRows, subjectRows, yearData] = await Promise.all([
          benbenApi.get<ClassSummary[]>('/classes'), benbenApi.get<Subject[]>('/subjects'),
          benbenApi.get<{ terms: Term[]; currentTermId: string | null }>('/years'),
        ]);
        setClasses(classRows); setSubjects(subjectRows); setTerms(yearData.terms);
        const current = yearData.currentTermId ?? yearData.terms[0]?.id ?? '';
        setTermFilter(current); setForm((currentForm) => ({ ...currentForm, termId: current }));
        await loadRows('', current);
      } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); setLoading(false); }
    })();
  }, []);

  function updateScheme(index: number, patch: Partial<SchemeDraft>) {
    setSchemeDrafts((current) => current.map((item, i) => i === index ? { ...item, ...patch } : item));
  }
  async function create(event: Event) {
    event.preventDefault(); if (saving) return;
    setFormError(''); setNotice('');
    const scheme: SchemeQuestion[] | null = schemeDrafts.length ? schemeDrafts.map((item, index) => item.type === 'mcq'
      ? { id: `q${index + 1}`, type: 'mcq', marks: Number(item.marks), correctOption: Number(item.correctOption) }
      : { id: `q${index + 1}`, type: 'keyword', marks: Number(item.marks), keywords: item.keywords.split(',').map((word) => word.trim()).filter(Boolean) }) : null;
    if (scheme && schemeTotal !== Number(form.maxScore)) { setFormError(`Question marks total ${schemeTotal}; match the maximum score.`); return; }
    setSaving(true);
    try {
      await benbenApi.send('POST', '/assessments', { ...form, maxScore: Number(form.maxScore), scheme });
      setNotice('Assessment created.'); setFormOpen(false); setForm((current) => ({ ...current, title: '' })); setSchemeDrafts([]); await loadRows();
    } catch (cause) { setFormError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }
  async function open(id: string, preserveNotice = false) {
    setDetailLoading(true); setError(''); if (!preserveNotice) setNotice(''); setAnswers({}); setScores({});
    try {
      const record = await benbenApi.get<AssessmentDetail>(`/assessments/${encodeURIComponent(id)}`);
      setDetail(record); setMode(record.assessment.scheme ? 'auto' : 'manual');
      const initial: Record<string, Record<string, AnswerValue>> = {};
      for (const learner of record.roster) for (const [questionId, value] of Object.entries(learner.mark?.answers?.responses ?? {})) if (value !== null) (initial[learner.learnerId] ??= {})[questionId] = value;
      setAnswers(initial);
      setTimeout(() => document.getElementById('bb-assessment-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setDetailLoading(false); }
  }
  function setAnswer(learnerId: string, questionId: string, value: string) {
    setAnswers((current) => ({ ...current, [learnerId]: { ...(current[learnerId] ?? {}), [questionId]: value } }));
  }
  async function saveScores() {
    if (!detail || saving) return;
    const entries = Object.entries(scores).filter(([, score]) => score !== '').map(([learnerId, score]) => ({ learnerId, score: Number(score) }));
    if (!entries.length) { setNotice('Enter at least one score.'); return; }
    setSaving(true); setError('');
    try { await benbenApi.send('PUT', `/assessments/${detail.assessment.id}/marks`, { entries }); setNotice(`Saved ${entries.length} marks as drafts.`); setScores({}); await open(detail.assessment.id, true); await loadRows(); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }
  async function autoMark() {
    if (!detail?.assessment.scheme || saving) return;
    const confirmed = new Set(detail.roster.filter((row) => row.mark?.status === 'confirmed').map((row) => row.learnerId));
    const entries = Object.entries(answers).filter(([id]) => !confirmed.has(id)).flatMap(([learnerId, values]) => {
      const filled = Object.fromEntries(Object.entries(values).filter(([, value]) => value !== ''));
      return Object.keys(filled).length ? [{ learnerId, answers: Object.fromEntries(Object.entries(filled).map(([id, value]) => [id, detail.assessment.scheme?.find((q) => q.id === id)?.type === 'mcq' ? Number(value) : String(value)])) }] : [];
    });
    if (!entries.length) { setNotice('Enter at least one answer before auto-marking.'); return; }
    setSaving(true); setError('');
    try { const result = await benbenApi.send<{ saved: number }>('POST', `/assessments/${detail.assessment.id}/auto-mark`, { entries }); setNotice(`Auto-marked ${result.saved} sheets as drafts.`); await open(detail.assessment.id, true); await loadRows(); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }
  async function transition(action: 'confirm' | 'reopen') {
    if (!detail || saving) return;
    setSaving(true); setError('');
    try {
      const result = await benbenApi.send<{ confirmed?: number; reopened?: number }>('POST', `/assessments/${detail.assessment.id}/${action}`, {});
      setNotice(action === 'confirm' ? `Confirmed ${result.confirmed ?? 0} marks. Reports now include them.` : `Reopened ${result.reopened ?? 0} marks for correction.`);
      await open(detail.assessment.id, true); await loadRows();
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setSaving(false); }
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">Teaching &amp; marking</p><h1>Assessments</h1><p class="bb-lede">Review scores before confirmation. Only confirmed marks appear in reports.</p></div>{can('marks.write') && <button type="button" class="bb-btn bb-btn-primary" onClick={() => setFormOpen(!formOpen)} aria-expanded={formOpen}>{formOpen ? 'Close' : 'New assessment'}</button>}</header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    {formOpen && can('marks.write') && <section class="bb-card"><h2>New assessment</h2><p class="bb-copy">Add a marking key for objective questions, or enter scores manually.</p>{formError && <p class="bb-alert" role="alert">{formError}</p>}<form class="bb-form" onSubmit={(event) => void create(event)}>
      <div class="bb-form-grid"><Field label="Class"><select required value={form.classId} onChange={(event) => setForm({ ...form, classId: event.currentTarget.value })}><option value="">Choose a class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Subject"><select required value={form.subjectId} onChange={(event) => setForm({ ...form, subjectId: event.currentTarget.value })}><option value="">Choose a subject</option>{subjects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Term"><select required value={form.termId} onChange={(event) => setForm({ ...form, termId: event.currentTarget.value })}><option value="">Choose a term</option>{terms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Title"><input required maxLength={160} value={form.title} onInput={(event) => setForm({ ...form, title: event.currentTarget.value })} /></Field><Field label="Kind"><select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.currentTarget.value as typeof form.kind })}><option value="formative">Formative</option><option value="summative">Summative</option></select></Field><Field label="Maximum score"><input type="number" min="1" max="1000" required value={form.maxScore} onInput={(event) => setForm({ ...form, maxScore: Number(event.currentTarget.value) })} /></Field></div>
      <fieldset class="bb-card"><legend>Auto-marking key · optional</legend>{schemeDrafts.map((item, index) => <div class="bb-form-grid" key={index}><Field label={`Question ${index + 1} type`}><select value={item.type} onChange={(event) => updateScheme(index, { type: event.currentTarget.value as SchemeDraft['type'] })}><option value="mcq">Multiple choice</option><option value="keyword">Keyword</option></select></Field><Field label="Marks"><input type="number" min="1" required value={item.marks} onInput={(event) => updateScheme(index, { marks: Number(event.currentTarget.value) })} /></Field>{item.type === 'mcq' ? <Field label="Correct option (A=0)"><input type="number" min="0" max="3" value={item.correctOption} onInput={(event) => updateScheme(index, { correctOption: Number(event.currentTarget.value) })} /></Field> : <Field label="Keywords · comma separated"><input required value={item.keywords} onInput={(event) => updateScheme(index, { keywords: event.currentTarget.value })} /></Field>}<button class="bb-btn" type="button" onClick={() => setSchemeDrafts((current) => current.filter((_, i) => i !== index))}>Remove question</button></div>)}<div class="bb-toolbar"><button class="bb-btn" type="button" onClick={() => setSchemeDrafts((current) => [...current, { type: 'mcq', marks: 1, correctOption: 0, keywords: '' }])}>Add multiple choice</button><button class="bb-btn" type="button" onClick={() => setSchemeDrafts((current) => [...current, { type: 'keyword', marks: 1, correctOption: 0, keywords: '' }])}>Add keyword</button>{schemeDrafts.length > 0 && <span class="bb-copy">Question total {schemeTotal} / {form.maxScore}</span>}</div></fieldset>
      <button class="bb-btn bb-btn-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create assessment'}</button>
    </form></section>}
    <section class="bb-card" aria-label="Assessment filters"><div class="bb-toolbar"><Field label="Class"><select value={classFilter} onChange={(event) => { const value = event.currentTarget.value; setClassFilter(value); void loadRows(value, termFilter); }}><option value="">All classes</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Term"><select value={termFilter} onChange={(event) => { const value = event.currentTarget.value; setTermFilter(value); void loadRows(classFilter, value); }}><option value="">All terms</option>{terms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><button class="bb-btn" type="button" onClick={() => void loadRows()} disabled={loading}>Refresh</button></div></section>
    {loading ? <p class="bb-loading" role="status">Loading assessments…</p> : rows.length === 0 ? <div class="bb-empty"><strong>No assessments yet</strong>Create one to start marking.</div> : <div class="bb-table-wrap"><table class="bb-table"><caption>{rows.length} assessments</caption><thead><tr><th>Assessment</th><th>Class</th><th>Subject</th><th>Marks</th><th></th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td>{row.title}<br /><span class="bb-copy">{row.kind}{row.hasScheme ? ' · auto-marking key' : ''}</span></td><td>{row.className}</td><td>{row.subjectName}</td><td>{row.marked} marked · {row.confirmed} confirmed · {row.drafts} draft</td><td><button class="bb-btn" type="button" onClick={() => void open(row.id)}>Open</button></td></tr>)}</tbody></table></div>}
    {detailLoading && <p class="bb-loading" role="status">Opening assessment…</p>}
    {detail && <section id="bb-assessment-detail" class="bb-card"><div class="bb-detail-head"><div><p class="bb-eyebrow">{detail.assessment.kind} · max {detail.assessment.maxScore}</p><h2>{detail.assessment.title}</h2><p class="bb-copy">{detail.roster.length} learners on the roster</p></div><div class="bb-toolbar-actions">{can('marks.confirm') && <><button class="bb-btn" type="button" onClick={() => void transition('confirm')} disabled={saving}>Confirm drafts</button><button class="bb-btn" type="button" onClick={() => void transition('reopen')} disabled={saving}>Reopen</button></>}<button class="bb-btn" type="button" onClick={() => setDetail(null)}>Close</button></div></div>
      {detail.assessment.scheme && <div class="bb-seg" role="group" aria-label="Marking mode"><button type="button" aria-pressed={mode === 'auto'} onClick={() => setMode('auto')}>Answer sheets</button><button type="button" aria-pressed={mode === 'manual'} onClick={() => setMode('manual')}>Scores</button></div>}
      {mode === 'auto' && detail.assessment.scheme ? <><p class="bb-copy">Auto-marked results remain drafts until confirmed.</p><div class="bb-table-wrap"><table class="bb-table"><thead><tr><th>Learner</th>{detail.assessment.scheme.map((question, index) => <th key={question.id}>Q{index + 1} {question.type === 'mcq' ? 'option' : 'answer'}</th>)}<th>Saved</th></tr></thead><tbody>{detail.roster.map((row) => <tr key={row.learnerId}><td>{fullName(row)}<br /><span class="bb-mono">{row.admissionNo}</span></td>{detail.assessment.scheme!.map((question) => <td key={question.id}>{question.type === 'mcq' ? <select aria-label={`${fullName(row)} ${question.id}`} value={answers[row.learnerId]?.[question.id] ?? ''} disabled={!can('marks.write') || row.mark?.status === 'confirmed'} onChange={(event) => setAnswer(row.learnerId, question.id, event.currentTarget.value)}><option value="">—</option><option value="0">A</option><option value="1">B</option><option value="2">C</option><option value="3">D</option></select> : <input aria-label={`${fullName(row)} ${question.id}`} value={answers[row.learnerId]?.[question.id] ?? ''} disabled={!can('marks.write') || row.mark?.status === 'confirmed'} onInput={(event) => setAnswer(row.learnerId, question.id, event.currentTarget.value)} />}</td>)}<td>{row.mark ? <span class={`bb-status bb-status-${row.mark.status}`}>{row.mark.score}/{detail.assessment.maxScore} · {row.mark.status}</span> : '—'}</td></tr>)}</tbody></table></div>{can('marks.write') && <button class="bb-btn bb-btn-primary" type="button" disabled={saving} onClick={() => void autoMark()}>{saving ? 'Marking…' : 'Auto-mark entered sheets'}</button>}</> : <><div class="bb-table-wrap"><table class="bb-table"><thead><tr><th>Learner</th><th>Score / {detail.assessment.maxScore}</th><th>Saved</th></tr></thead><tbody>{detail.roster.map((row) => <tr key={row.learnerId}><td>{fullName(row)}<br /><span class="bb-mono">{row.admissionNo}</span></td><td><input aria-label={`Score for ${fullName(row)}`} type="number" min="0" max={detail.assessment.maxScore} value={scores[row.learnerId] ?? row.mark?.score ?? ''} disabled={!can('marks.write') || row.mark?.status === 'confirmed'} onInput={(event) => setScores((current) => ({ ...current, [row.learnerId]: event.currentTarget.value }))} /></td><td>{row.mark ? <span class={`bb-status bb-status-${row.mark.status}`}>{row.mark.score} · {row.mark.status}</span> : '—'}</td></tr>)}</tbody></table></div>{can('marks.write') && <button class="bb-btn bb-btn-primary" type="button" disabled={saving} onClick={() => void saveScores()}>{saving ? 'Saving…' : 'Save scores as drafts'}</button>}</>}
    </section>}
  </section>;
}
