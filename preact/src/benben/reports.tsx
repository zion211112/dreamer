import { useEffect, useMemo, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { day, describeBenbenError, fullName, percent } from './format';
import { useBenbenSession } from './session';
import type { ClassSummary, ReportLearner, ReportPayload, Term } from './types';

const Field = ({ label, children }: { label: string; children: preact.ComponentChildren }) => <label class="bb-field"><span>{label}</span>{children}</label>;
function levelClass(level: string | null) { return `bb-status bb-level-${(level ?? '').toLowerCase()}`; }

export function BenbenReports() {
  useBenbenSession();
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classId, setClassId] = useState('');
  const [termId, setTermId] = useState('');
  const [report, setReport] = useState<ReportPayload | null>(null);
  const [selected, setSelected] = useState<ReportLearner | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function generate(nextClass = classId, nextTerm = termId) {
    if (!nextClass || !nextTerm) return;
    setLoading(true); setError(''); setNotice(''); setSelected(null);
    try {
      const query = new URLSearchParams({ classId: nextClass, termId: nextTerm });
      setReport(await benbenApi.get<ReportPayload>(`/reports?${query}`));
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); setReport(null); }
    finally { setLoading(false); }
  }
  useEffect(() => {
    void (async () => {
      try {
        const [classRows, yearData] = await Promise.all([
          benbenApi.get<ClassSummary[]>('/classes'),
          benbenApi.get<{ terms: Term[]; currentTermId: string | null }>('/years'),
        ]);
        const nextClass = classRows[0]?.id ?? '';
        const nextTerm = yearData.currentTermId ?? yearData.terms[0]?.id ?? '';
        setClasses(classRows); setTerms(yearData.terms); setClassId(nextClass); setTermId(nextTerm);
        if (nextClass && nextTerm) await generate(nextClass, nextTerm);
      } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    })();
  }, []);

  const subjects = useMemo(() => {
    const found = new Map<string, { subjectCode: string; subjectName: string }>();
    for (const learner of report?.learners ?? []) for (const subject of learner.subjects) found.set(subject.subjectCode, subject);
    return [...found.values()].sort((a, b) => a.subjectCode.localeCompare(b.subjectCode));
  }, [report]);
  const average = (key: 'overallPercent' | 'attendanceRate') => {
    const values = (report?.learners ?? []).map((row) => row[key]).filter((value): value is number => value !== null);
    return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  };
  function select(learner: ReportLearner) {
    setSelected(learner);
    setTimeout(() => document.getElementById('bb-report-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">Confirmed marks only</p><h1>Term reports</h1><p class="bb-lede">CBC levels, overall standing, and attendance. Draft marks are excluded.</p></div>{report && <button class="bb-btn" type="button" onClick={() => globalThis.print?.()}>Print</button>}</header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    <section class="bb-card" aria-label="Report filters"><div class="bb-toolbar"><Field label="Class"><select value={classId} onChange={(event) => setClassId(event.currentTarget.value)}><option value="">Choose a class</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Term"><select value={termId} onChange={(event) => setTermId(event.currentTarget.value)}><option value="">Choose a term</option>{terms.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><button class="bb-btn bb-btn-primary" type="button" disabled={loading || !classId || !termId} onClick={() => void generate()}>{loading ? 'Building…' : 'Build reports'}</button></div><p class="bb-copy">Reports use confirmed marks only. Confirm marks in Assessments.</p></section>
    {loading ? <p class="bb-loading" role="status">Building reports…</p> : report && <>
      <section class="bb-kpi-row" aria-label="Cohort summary"><div class="bb-kpi"><span>Learners reported</span><strong>{report.learners.length}</strong></div><div class="bb-kpi"><span>Class average</span><strong>{percent(average('overallPercent'))}</strong></div><div class="bb-kpi"><span>Average attendance</span><strong>{percent(average('attendanceRate'))}</strong></div></section>
      {report.learners.length === 0 ? <div class="bb-empty"><strong>No active learners in this class</strong>Enrol learners before building reports.</div> : <div class="bb-table-wrap"><table class="bb-table"><caption>{report.class.name} · {report.term.name}</caption><thead><tr><th>Learner</th>{subjects.map((subject) => <th class="bb-num" key={subject.subjectCode}>{subject.subjectCode}</th>)}<th class="bb-num">Overall</th><th class="bb-num">Attendance</th><th></th></tr></thead><tbody>{report.learners.map((learner) => <tr key={learner.learnerId}><td><button class="bb-linklike" type="button" onClick={() => select(learner)}>{fullName(learner)}</button><br /><span class="bb-mono">{learner.admissionNo}</span></td>{subjects.map((subject) => <td class="bb-num" key={subject.subjectCode}>{learner.subjects.find((item) => item.subjectCode === subject.subjectCode)?.percent.toFixed(0) ?? '—'}{learner.subjects.some((item) => item.subjectCode === subject.subjectCode) ? '%' : ''}</td>)}<td class="bb-num">{learner.overallLevel ? <><span class={levelClass(learner.overallLevel)}>{learner.overallLevel}</span><br />{percent(learner.overallPercent)}</> : '—'}</td><td class="bb-num">{percent(learner.attendanceRate)}</td><td><button class="bb-btn" type="button" onClick={() => select(learner)}>Report card</button></td></tr>)}</tbody></table></div>}
    </>}
    {selected && report && <section id="bb-report-card" class="bb-card" aria-labelledby="bb-report-title"><div class="bb-detail-head"><div><p class="bb-eyebrow">{report.class.name} · {report.term.name}</p><h2 id="bb-report-title">{fullName(selected)}</h2><p class="bb-copy">{selected.admissionNo}</p></div><button class="bb-btn" type="button" onClick={() => setSelected(null)}>Close</button></div><div class="bb-table-wrap"><table class="bb-table"><thead><tr><th>Subject</th><th class="bb-num">Papers</th><th class="bb-num">Percent</th><th>Level</th></tr></thead><tbody>{selected.subjects.length ? selected.subjects.map((subject) => <tr key={subject.subjectCode}><td>{subject.subjectName}</td><td class="bb-num">{subject.assessments}</td><td class="bb-num">{percent(subject.percent)}</td><td><span class={levelClass(subject.level)}>{subject.level}</span></td></tr>) : <tr><td colspan={4}>No confirmed marks for this term.</td></tr>}</tbody></table></div><dl class="bb-facts"><div><dt>Overall</dt><dd>{percent(selected.overallPercent)}{selected.overallLevel ? ` · ${selected.overallLevel}` : ''}</dd></div><div><dt>Attendance</dt><dd>{percent(selected.attendanceRate)} ({selected.attendance.present} present, {selected.attendance.absent} absent)</dd></div><div><dt>Term</dt><dd>{day(report.term.startsOn)} – {day(report.term.endsOn)}</dd></div></dl><p class="bb-copy">Levels: EE exceeding · ME meeting · AE approaching · BE below expectation.</p></section>}
  </section>;
}
