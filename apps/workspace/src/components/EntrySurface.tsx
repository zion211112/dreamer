import { useState, type FormEvent } from 'react';
import { api } from '../api';
import '../styles/auth.css';

/**
 * Published demo identity. It maps to a real person row in the auth layer and
 * to the kernel actor it appears as, so the shell and this screen agree. The
 * password is checked against the stored hash like any other.
 */
const DEMO_EMAIL = 'nadia@demo.aptlabs.local';
const DEMO_PASSWORD = 'PilotDemo!2026';

type Props = {
  stage: 'landing' | 'access';
  onStage: (stage: 'landing' | 'access') => void;
  onEnter: (actorId: string) => void;
  /** Why the visitor was sent back here, when it was not their own choice. */
  notice?: string | null;
};

/**
 * The inner door.
 *
 * Credentials go to the auth layer, which issues an HttpOnly session; only the
 * kernel actor id leaves this screen. There is no sessionless door: entering
 * the workspace means holding a session, and the operator account is a real
 * account with a real password rather than a bypass.
 */
export function EntrySurface({ onStage, onEnter, notice }: Props) {
  const [email, setEmail] = useState(DEMO_EMAIL);
  const [password, setPassword] = useState(DEMO_PASSWORD);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enterWith = async (signIn: () => Promise<{ person: { kernelActorId: string | null } }>) => {
    setBusy(true);
    setError(null);
    try {
      const result = await signIn();
      if (!result.person.kernelActorId) {
        throw new Error('This account has no workspace identity.');
      }
      onEnter(result.person.kernelActorId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void enterWith(() => api.login(email.trim(), password));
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
          <p className="au-lede">
            The workspace acts as one named person. The session you open here decides what you can
            see and what you may sign — there is no guest mode and no shared operator key.
          </p>
        </section>

        <form className="au-form" onSubmit={submit}>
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
              autoComplete="current-password"
              spellCheck={false}
              required
            />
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
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <button
            className="au-pill"
            type="button"
            disabled={busy}
            onClick={() => void enterWith(() => api.demo())}
          >
            <span className="au-dot" aria-hidden="true" />
            Enter the demo workspace
          </button>

          <p className="au-note">
            Seven demo accounts share the published password <code>PilotDemo!2026</code>. Each is an
            ordinary member of its institution; only the named operator holds platform authority,
            and that authority is recorded in the kernel, not assumed from this screen.
          </p>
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
