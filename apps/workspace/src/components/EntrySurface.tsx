import { useState, type FormEvent } from 'react';
import { api } from '../api';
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
 * Credentials go to the auth layer, which issues an HttpOnly session. There is
 * no shared operator key and no published demo account: a person signs in or
 * creates their own account. Open work is still free — the unlocked door is
 * offered alongside the form.
 */
export function EntrySurface({ stage, onStage, onEnter, onUnlocked, notice }: Props) {
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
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
          APT—LABS
        </button>
        <button className="au-browse" type="button" onClick={onUnlocked}>
          Browse open work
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
              <>
                Join <em>the factory</em>.
              </>
            )}
          </h1>
          <p className="au-lede">
            The workspace acts as one named person. The session you open here decides what you can
            see and what you may sign — open work is free for anyone, your own work is yours.
          </p>

          <div className="au-flow" aria-label="What you get">
            <div className="au-flow-item">
              <span className="au-flow-num">01</span>
              <span className="au-flow-text">See work posted by BenbenOS and the community</span>
            </div>
            <div className="au-flow-item">
              <span className="au-flow-num">02</span>
              <span className="au-flow-text">Claim work, post research, raise visions</span>
            </div>
            <div className="au-flow-item">
              <span className="au-flow-num">03</span>
              <span className="au-flow-text">Verify skills and mint SBTS — non-transferable, bound to you</span>
            </div>
          </div>
        </section>

        <form className="au-form" onSubmit={submit}>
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

          {mode === 'register' ? (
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
              minLength={10}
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

          <p className="au-note">
            Sign-in is required for work you own. Open work — the community feed, open needs and
            visions — is free for anyone.
          </p>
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
