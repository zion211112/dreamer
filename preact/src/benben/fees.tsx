import { useEffect, useState } from 'preact/hooks';
import { benbenApi, BenbenApiError } from './api';
import { describeBenbenError, fullName, kes } from './format';
import { useBenbenSession } from './session';
import type { AcademicYear, ClassSummary, FeeStructure, Ledger, LearnerRow, Term } from './types';

const Field = ({ label, children }: { label: string; children: preact.ComponentChildren }) => <label class="bb-field"><span>{label}</span>{children}</label>;
export function BenbenFees() {
  const { can } = useBenbenSession();
  const [years, setYears] = useState<AcademicYear[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [classes, setClasses] = useState<ClassSummary[]>([]);
  const [learners, setLearners] = useState<LearnerRow[]>([]);
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [termId, setTermId] = useState('');
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [payError, setPayError] = useState('');
  const [feeError, setFeeError] = useState('');
  const [paying, setPaying] = useState(false);
  const [invoicing, setInvoicing] = useState(false);
  const [feeSaving, setFeeSaving] = useState(false);
  const [payment, setPayment] = useState({ learnerId: '', amount: '', method: 'mpesa', reference: '' });
  const [invoice, setInvoice] = useState({ feeStructureId: '', classId: '' });
  const [fee, setFee] = useState({ yearId: '', name: '', gradeLevel: 0, amount: '' });

  async function loadLedger(id = termId) {
    if (!id) { setLedger(null); return; }
    setLoading(true); setError('');
    try { setLedger(await benbenApi.get<Ledger>(`/fees/ledger?termId=${encodeURIComponent(id)}`)); }
    catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setLoading(false); }
  }
  async function bootstrap() {
    setLoading(true); setError('');
    try {
      const [yearData, classRows, learnerRows, feeRows] = await Promise.all([
        benbenApi.get<{ years: AcademicYear[]; terms: Term[]; currentTermId: string | null }>('/years'),
        benbenApi.get<ClassSummary[]>('/classes'), benbenApi.get<LearnerRow[]>('/learners'), benbenApi.get<FeeStructure[]>('/fees/structures'),
      ]);
      const nextTerm = yearData.currentTermId ?? yearData.terms[0]?.id ?? '';
      setYears(yearData.years); setTerms(yearData.terms); setClasses(classRows); setLearners(learnerRows); setStructures(feeRows); setTermId(nextTerm);
      setFee((current) => ({ ...current, yearId: yearData.years[0]?.id ?? '' }));
      if (nextTerm) await loadLedger(nextTerm); else setLoading(false);
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); setLoading(false); }
  }
  useEffect(() => { void bootstrap(); }, []);

  async function recordPayment(event: Event) {
    event.preventDefault(); if (paying) return;
    setPaying(true); setPayError(''); setNotice('');
    try {
      await benbenApi.send('POST', '/fees/payments', { learnerId: payment.learnerId, amountKes: payment.amount, method: payment.method, reference: payment.reference || null });
      setNotice(`Payment of ${kes(Math.round(Number(payment.amount.replaceAll(',', '')) * 100))} recorded.`);
      setPayment((current) => ({ ...current, amount: '', reference: '' })); await loadLedger();
    } catch (cause) { setPayError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setPaying(false); }
  }
  async function generateInvoices(event: Event) {
    event.preventDefault(); if (invoicing) return;
    setInvoicing(true); setError(''); setNotice('');
    try {
      const result = await benbenApi.send<{ created: number; skipped: number }>('POST', '/fees/invoices', { termId, feeStructureId: invoice.feeStructureId, classId: invoice.classId || null });
      setNotice(`${result.created} invoices created; ${result.skipped} already existed.`); await loadLedger();
    } catch (cause) { setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setInvoicing(false); }
  }
  async function createStructure(event: Event) {
    event.preventDefault(); if (feeSaving) return;
    setFeeSaving(true); setFeeError(''); setNotice('');
    try {
      await benbenApi.send('POST', '/fees/structures', { yearId: fee.yearId, name: fee.name, gradeLevel: fee.gradeLevel || null, amountKes: fee.amount });
      setNotice('Fee structure added.'); setFee((current) => ({ ...current, name: '', amount: '' }));
      setStructures(await benbenApi.get<FeeStructure[]>('/fees/structures'));
    } catch (cause) { setFeeError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null)); }
    finally { setFeeSaving(false); }
  }

  return <section>
    <header class="bb-page-head"><div><p class="bb-eyebrow">Ledger</p><h1>Fees</h1><p class="bb-lede">Invoice a term, record payments, and review outstanding balances.</p></div></header>
    {error && <p class="bb-alert" role="alert">{error}</p>}{notice && <p class="bb-notice" role="status">{notice}</p>}
    <section class="bb-card" aria-label="Term selector"><div class="bb-toolbar"><Field label="Term"><select value={termId} onChange={(event) => { const value = event.currentTarget.value; setTermId(value); void loadLedger(value); }}><option value="">Choose a term</option>{terms.map((term) => <option key={term.id} value={term.id}>{term.name}</option>)}</select></Field>{ledger && <span class="bb-copy">{ledger.learners.length} learners on ledger</span>}</div></section>
    {loading ? <p class="bb-loading" role="status">Loading ledger…</p> : ledger && <>
      <section class="bb-kpi-row" aria-label="Fee totals"><div class="bb-kpi"><span>Invoiced</span><strong>{kes(ledger.totals.invoicedCents)}</strong></div><div class="bb-kpi"><span>Collected</span><strong>{kes(ledger.totals.paidCents)}</strong></div><div class="bb-kpi"><span>Outstanding</span><strong>{kes(ledger.totals.balanceCents)}</strong></div></section>
      <div class="bb-grid"><div class="bb-table-wrap"><table class="bb-table"><caption>Learner ledger · {ledger.term.name}</caption><thead><tr><th>Learner</th><th class="bb-num">Invoiced</th><th class="bb-num">Paid</th><th class="bb-num">Balance</th></tr></thead><tbody>{ledger.learners.map((row) => <tr key={row.learnerId}><td>{fullName(row)}<br /><span class="bb-copy">{row.className ?? '—'} · {row.admissionNo}</span></td><td class="bb-num">{kes(row.invoicedCents)}</td><td class="bb-num">{kes(row.paidCents)}</td><td class="bb-num">{row.balanceCents > 0 ? <span class="bb-status">{kes(row.balanceCents)}</span> : row.balanceCents < 0 ? `Credit ${kes(-row.balanceCents)}` : 'Settled'}</td></tr>)}</tbody></table>{ledger.learners.length === 0 && <div class="bb-empty"><strong>No learners on ledger</strong>Enrol learners and generate invoices first.</div>}</div>
      {can('fees.write') && <div><section class="bb-card"><h2>Record a payment</h2><p class="bb-copy">Bank slip, M-Pesa, or cash received at the office.</p>{payError && <p class="bb-alert" role="alert">{payError}</p>}<form class="bb-form" onSubmit={(event) => void recordPayment(event)}><Field label="Learner"><select required value={payment.learnerId} onChange={(event) => setPayment({ ...payment, learnerId: event.currentTarget.value })}><option value="">Choose a learner</option>{learners.map((row) => <option key={row.id} value={row.id}>{row.lastName}, {row.firstName} · {row.admissionNo}</option>)}</select></Field><Field label="Amount (KES)"><input required inputMode="decimal" value={payment.amount} onInput={(event) => setPayment({ ...payment, amount: event.currentTarget.value })} placeholder="12500" /></Field><Field label="Method"><select value={payment.method} onChange={(event) => setPayment({ ...payment, method: event.currentTarget.value })}><option value="mpesa">M-Pesa</option><option value="bank">Bank</option><option value="cash">Cash</option><option value="cheque">Cheque</option></select></Field><Field label="Reference · optional"><input value={payment.reference} onInput={(event) => setPayment({ ...payment, reference: event.currentTarget.value })} /></Field><button class="bb-btn bb-btn-primary" type="submit" disabled={paying}>{paying ? 'Recording…' : 'Record payment'}</button></form></section>
      <section class="bb-card"><h2>Generate invoices</h2><p class="bb-copy">Existing invoices are skipped.</p><form class="bb-form" onSubmit={(event) => void generateInvoices(event)}><Field label="Fee structure"><select required value={invoice.feeStructureId} onChange={(event) => setInvoice({ ...invoice, feeStructureId: event.currentTarget.value })}><option value="">Choose a fee structure</option>{structures.map((item) => <option key={item.id} value={item.id}>{item.name} · {kes(item.amountCents)}{item.gradeLevel ? ` · Grade ${item.gradeLevel}` : ''}</option>)}</select></Field><Field label="Class · optional"><select value={invoice.classId} onChange={(event) => setInvoice({ ...invoice, classId: event.currentTarget.value })}><option value="">All classes</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><button class="bb-btn" type="submit" disabled={invoicing || !termId}>{invoicing ? 'Generating…' : 'Generate for term'}</button></form></section></div>}
      </div>
    </>}
    <section class="bb-card"><h2>Fee structures</h2><p class="bb-copy">Term charges by grade or whole school.</p>{structures.length ? <ul class="bb-list">{structures.map((item) => <li key={item.id}><strong>{item.name} · {item.gradeLevel ? `Grade ${item.gradeLevel}` : 'All grades'}</strong><span>{kes(item.amountCents)} · {item.yearName}</span></li>)}</ul> : <div class="bb-empty"><strong>No fee structure yet</strong>Add one before generating invoices.</div>}{can('fees.write') && <>{feeError && <p class="bb-alert" role="alert">{feeError}</p>}<form class="bb-form" onSubmit={(event) => void createStructure(event)}><div class="bb-form-grid"><Field label="Academic year"><select required value={fee.yearId} onChange={(event) => setFee({ ...fee, yearId: event.currentTarget.value })}><option value="">Choose a year</option>{years.map((year) => <option key={year.id} value={year.id}>{year.name}</option>)}</select></Field><Field label="Name"><input required value={fee.name} onInput={(event) => setFee({ ...fee, name: event.currentTarget.value })} placeholder="Term tuition" /></Field><Field label="Grade"><select value={fee.gradeLevel} onChange={(event) => setFee({ ...fee, gradeLevel: Number(event.currentTarget.value) })}><option value="0">All grades</option>{[4,5,6,7,8,9].map((grade) => <option key={grade} value={grade}>Grade {grade}</option>)}</select></Field><Field label="Amount (KES)"><input required inputMode="decimal" value={fee.amount} onInput={(event) => setFee({ ...fee, amount: event.currentTarget.value })} /></Field></div><button class="bb-btn" type="submit" disabled={feeSaving}>{feeSaving ? 'Saving…' : 'Add fee structure'}</button></form></>}</section>
  </section>;
}
