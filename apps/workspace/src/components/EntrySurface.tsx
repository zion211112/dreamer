import { useState, type FormEvent } from 'react';
import { api } from '../api';
import '../styles/auth.css';

/**
 * Demonstration identity. Maps to a real pilot_persons row linked to the kernel
 * actor it appears as, so the shell and this screen agree on identity.
 */
const DEMO_EMAIL = '';
const DEMO_PASSWORD = '';

type Props = {
  stage: 'landing' | 'access';
  onStage: (stage: 'landing' | 'access') => void;
  onEnter: (actorId: string) => void;
};

/**
 * The inner door.
 *
 * Credentials go to the pilot identity layer, which issues an HttpOnly session;
 * only the kernel actor id leaves this screen. The phone number is carried with
 * the credential set — the pilot API keys sign-in on email today.
 */
export function EntrySurface({ onStage, onEnter }: Props) {
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const enter = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const result = await api.login(email.trim(), password);
      if (!result.person.kernelActorId) {
        throw new Error('This account has no workspace identity.');
      }
      onEnter(result.person.kernelActorId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setBusy(false);
    }
  };

  const sessionless = async () => {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const result = await api.guest();
      if (!result.person.kernelActorId) {
        throw new Error('Guest account has no workspace identity.');
      }
      onEnter(result.person.kernelActorId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Guest sign-in failed.');
      setBusy(false);
    }
  };

  return (
    <div className="au">
      <header className="au-bar">
        <span className="au-brand">
          <img src="/aptlabs-mark.svg" alt="" width={23} height={23} />
          APT—LABS
        </span>
      </header>

      <main className="au-main">
        <section className="au-editorial">
          <p className="au-eyebrow">Identity</p>
          <h1 className="au-title">
            Sign <em>in</em>.
          </h1>
        </section>

        <form className="au-form" onSubmit={enter}>
          <div className="au-field">
            <label className="au-label" htmlFor="au-email">
              Email
            </label>
            <input
              id="au-email"
              className="au-input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="username"
              placeholder="you@example.com"
              required
            />
          </div>

          <div className="au-field">
            <label className="au-label" htmlFor="au-phone">
              Phone
            </label>
            <input
              id="au-phone"
              className="au-input"
              type="tel"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
              placeholder="+254 7XX XXX XXX"
            />
          </div>

          <div className="au-field">
            <label className="au-label" htmlFor="au-password">
              Password
            </label>
            <input
              id="au-password"
              className="au-input"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          {error && (
            <p className="au-error" role="alert">
              {error}
            </p>
          )}

          <button className="au-submit" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <button className="au-pill" type="button" onClick={sessionless}>
            <span className="au-dot" aria-hidden="true" />
            Continue sessionless
          </button>

          {note && <p className="au-note">{note}</p>}
        </form>
      </main>

      <footer className="au-foot">
        <span>Kirinyaga, Kenya</span>
        <button className="au-back" type="button" onClick={() => onStage('landing')}>
          ← Back
        </button>
      </footer>
    </div>
  );
}
