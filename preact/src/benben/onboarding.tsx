import { useState } from 'preact/hooks';
import { BenbenApiError } from './api';
import { useBenbenSession } from './session';
import { describeBenbenError, splitTerms } from './format';
import type { ComponentChildren } from 'preact';

export function BenbenOnboarding({ onCreated }: { onCreated: () => Promise<void> }) {
  const { createSchool } = useBenbenSession();
  const year = String(new Date().getFullYear());
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [county, setCounty] = useState('');
  const [yearName, setYearName] = useState(year);
  const [startsOn, setStartsOn] = useState(`${year}-01-05`);
  const [endsOn, setEndsOn] = useState(`${year}-11-27`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: Event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const terms = splitTerms(startsOn, endsOn);
      if (terms.length !== 3) { setError('Choose an end date after the start date.'); return; }
      await createSchool({
        name, code: code.toUpperCase(), county: county || null,
        year: { name: yearName, startsOn, endsOn }, terms,
      });
      await onCreated();
    } catch (cause) {
      setError(describeBenbenError(cause instanceof BenbenApiError ? cause.code : null));
    } finally { setBusy(false); }
  }

  return <section class="bb-onboard" aria-labelledby="bb-onboard-title">
    <p class="bb-eyebrow">First run</p><h1 id="bb-onboard-title">Set up your school</h1>
    <p class="bb-lede">Create the school record and first academic year. Your account becomes its principal.</p>
    {error && <p class="bb-alert" role="alert">{error}</p>}
    <form class="bb-form" onSubmit={submit}>
      <Field label="School name"><input required maxLength={200} value={name} onInput={(event) => setName(event.currentTarget.value)} autoComplete="organization" /></Field>
      <div class="bb-form-grid">
        <Field label="School code"><input required minLength={3} maxLength={30} value={code} onInput={(event) => setCode(event.currentTarget.value)} autoComplete="off" /></Field>
        <Field label="County"><input maxLength={80} value={county} onInput={(event) => setCounty(event.currentTarget.value)} /></Field>
      </div>
      <h2>Academic year</h2>
      <div class="bb-form-grid">
        <Field label="Year label"><input required maxLength={40} value={yearName} onInput={(event) => setYearName(event.currentTarget.value)} /></Field>
        <Field label="Year starts"><input required type="date" value={startsOn} onInput={(event) => setStartsOn(event.currentTarget.value)} /></Field>
        <Field label="Year ends"><input required type="date" value={endsOn} onInput={(event) => setEndsOn(event.currentTarget.value)} /></Field>
      </div>
      <button class="bb-btn bb-btn-primary" type="submit" disabled={busy}>{busy ? 'Creating school…' : 'Create school'}</button>
    </form>
  </section>;
}

function Field({ label, children }: { label: string; children: ComponentChildren }) {
  return <label class="bb-field"><span>{label}</span>{children}</label>;
}
