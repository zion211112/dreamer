import { useEffect, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { day, describeBenbenError, kes, moment, percent } from './format';
import { useBenbenSession } from './session';
import type { Overview } from './types';

export function BenbenOverview() {
  const { me, can } = useBenbenSession();
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  async function load() {
    setLoading(true); setError('');
    try { setData(await benbenApi.get<Overview>('/overview')); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const attendanceTotal = data ? data.attendance.present + data.attendance.absent + data.attendance.late + data.attendance.excused : 0;
  const attendanceRate = data && attendanceTotal ? (data.attendance.present / attendanceTotal) * 100 : null;

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">School operations · {data?.term?.name ?? 'today'}</p><h1>Today at {me?.school.name ?? 'your school'}</h1><p class="bb-lede">{day(data?.attendance.day)}</p></div><button class="bb-btn" type="button" onClick={() => void load()} disabled={loading}>Refresh</button></header>
    {error && <p class="bb-alert" role="alert">{error}</p>}
    {loading && !data ? <p class="bb-loading" role="status">Loading school summary…</p> : data && <>
      <div class="bb-kpi-row" aria-label="School summary">
        <Metric label="Active learners" value={data.counts.learners} />
        <Metric label="Classes" value={data.counts.classes} />
        <Metric label="Staff" value={data.counts.staff} />
        <Metric label="Draft marks" value={data.counts.draftMarks} />
      </div>
      <div class="bb-grid">
        {can('attendance.write') && <section class="bb-section"><h2>Attendance today</h2><dl class="bb-facts"><div><dt>Present</dt><dd>{data.attendance.present}</dd></div><div><dt>Absent</dt><dd>{data.attendance.absent}</dd></div><div><dt>Late / excused</dt><dd>{data.attendance.late + data.attendance.excused}</dd></div><div><dt>Present rate</dt><dd>{percent(attendanceRate)}</dd></div></dl><a class="bb-text-link" href="/benben-os/attendance">Open register →</a></section>}
        {can('fees.read') && <section class="bb-section"><h2>Fee position</h2><dl class="bb-facts"><div><dt>Invoiced</dt><dd>{kes(data.fees.invoicedCents)}</dd></div><div><dt>Paid</dt><dd>{kes(data.fees.paidCents)}</dd></div><div><dt>Outstanding</dt><dd>{kes(data.fees.invoicedCents - data.fees.paidCents)}</dd></div></dl><a class="bb-text-link" href="/benben-os/fees">Open ledger →</a></section>}
      {can('marks.confirm') && <section class="bb-section"><h2>Assessments</h2><p class="bb-copy">{data.counts.assessments} assessments · {data.counts.draftMarks} draft marks</p><a class="bb-text-link" href="/benben-os/assessments">Review marks →</a></section>}
        <section class="bb-section"><h2>Recent activity</h2>{data.recentAudit.length ? <ol class="bb-audit-list">{data.recentAudit.map((event) => <li key={event.id}><strong>{event.action.replaceAll('.', ' ')}</strong><span>{event.memberName ?? 'System'} · {moment(event.occurredAt)}</span></li>)}</ol> : <p class="bb-copy">No school activity recorded.</p>}</section>
      </div>
    </>}
  </section>;
}

function Metric({ label, value }: { label: string; value: number }) { return <div class="bb-kpi"><span>{label}</span><strong>{value}</strong></div>; }
