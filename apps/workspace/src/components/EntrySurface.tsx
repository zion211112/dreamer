import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { loadDoor, signIn, type Door } from '../auth';
import { AptLabsMark } from './AptLabsMark';
import '../styles/auth.css';

type Props = {
  stage: 'landing' | 'access';
  onStage: (stage: 'landing' | 'access') => void;
  onEnter: (actorId: string) => void;
  onUnlocked: () => void;
  /** Why the visitor was sent back here, when it was not their own choice. */
  notice?: string | null;
};

/**
 * The inner door.
 *
 * There is no shared operator key and no published demo account: a person
 * signs in with credentials of their own. Open work is still free — the
 * unlocked door is offered alongside the form.
 *
 * Two credential sources exist, and the deployment picks one at `/api/auth/config`.
 * A Supabase deployment signs in at Supabase and holds a bearer token that the
 * kernel verifies on every call. A prototype deployment posts to the SQLite
 * door, which issues an HttpOnly session cookie. Until the answer arrives the
 * form shows sign-in only, so no tab appears and then disappears.
 */
export function EntrySurface({ stage, onStage, onEnter, onUnlocked, notice }: Props) {
  const [door, setDoor] = useState<Door | null>(null);
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The door is asked once, when the page mounts.
  useEffect(() => {
    let cancelled = false;
    loadDoor().then((next) => {
      if (!cancelled) setDoor(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const bearer = door?.identity === 'supabase';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (bearer) {
        // Supabase proves the account. The kernel then names the person and the
        // actor, provisioning the person on a first sign-in.
        await signIn(email.trim(), password);
        const session = await api.session();
        if (!session) throw new Error('Sign-in failed.');
        onEnter(session.actorId);
        return;
      }
      const result =
        mode === 'signin'
          ? await api.login(email.trim(), password)
          : await api.register(name.trim(), email.trim(), password);
      if (!result.person.kernelActorId) {
        throw new Error('This account has no workspace identity.');
      }
      onEnter(result.person.kernelActorId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setBusy(false);
    }
  };

  return (
    <div className="au">
      <header className="au-bar">
        <button className="au-brand" type="button" onClick={() => onStage('landing')}>
          <AptLabsMark size={23} />
          <span className="au-brand-word">
            APT<span className="au-brand-dash">—</span>LABS
          </span>
        </button>
        <button className="au-browse" type="button" onClick={onUnlocked}>
          Benben 1.0
        </button>
      </header>

      <main className="au-main">
        <section className="au-editorial">
          <p className="au-eyebrow">Identity</p>
          <h1 className="au-title">
            {mode === 'signin' ? (
              <>
                Sign <em>in</em>.
              </>
            ) : (
              <>Join <em>the factory</em>.</>
            )}
          </h1>
        </section>

        <form className="au-form" onSubmit={submit}>
          {/* Accounts on a Supabase deployment are created by an operator or by
              invitation, so there is no self-serve tab here. */}
          {door?.identity === 'session' ? (
            <div className="au-tabs" role="tablist" aria-label="Sign in or create an account">
              <button
                className={`au-tab ${mode === 'signin' ? 'active' : ''}`}
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                onClick={() => setMode('signin')}
              >
                Sign in
              </button>
              <button
                className={`au-tab ${mode === 'register' ? 'active' : ''}`}
                type="button"
                role="tab"
                aria-selected={mode === 'register'}
                onClick={() => setMode('register')}
              >
                Create account
              </button>
            </div>
          ) : null}

          {mode === 'register' && door?.identity === 'session' ? (
            <div className="au-field">
              <label className="au-label" htmlFor="au-name">
                Your name
              </label>
              <input
                id="au-name"
                className="au-input"
                type="text"
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                spellCheck={false}
                placeholder="e.g. Wanjiru Kamau"
                required
              />
            </div>
          ) : null}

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
              spellCheck={false}
              placeholder="you@institution.example"
              required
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
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              spellCheck={false}
              minLength={mode === 'register' ? 10 : undefined}
              required
            />
            {mode === 'register' ? (
              <p className="au-hint">At least 10 characters. Your password is never shown.</p>
            ) : null}
          </div>

          {notice ? (
            <p className="au-notice" role="status">
              {notice}
            </p>
          ) : null}

          {error ? (
            <p className="au-error" role="alert">
              {error}
            </p>
          ) : null}

          <button className="au-submit" type="submit" disabled={busy}>
            {busy ? (mode === 'signin' ? 'Signing in…' : 'Creating account…') : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </main>

      <footer className="au-foot">
        <span>Kenya</span>
        <button className="au-back" type="button" onClick={() => onStage('landing')}>
          ← Back
        </button>
      </footer>
    </div>
  );
}
