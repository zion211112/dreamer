/**
 * The Supabase door, client side.
 *
 * Signing in here produces a Supabase access token. The token is the only
 * credential this module holds; the kernel re-verifies it on every request
 * (server/identity.ts), so nothing stored in the browser is ever treated as
 * authority. The token lives in `sessionStorage`: it survives a reload in the
 * same tab and dies with the tab, which is the weakest storage that still
 * keeps a reader signed in.
 *
 * There is no Supabase library here. The project verifies tokens by hand on
 * the server, and the two Auth REST calls below are the whole client surface.
 */

const STORE_KEY = 'apt.bearer.session';

export interface BearerSession {
  accessToken: string;
  refreshToken: string;
  /** Milliseconds since the epoch when the access token stops working. */
  expiresAt: number;
  email: string;
}

export interface SupabaseDoor {
  identity: 'supabase';
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export interface SessionDoor {
  identity: 'session';
}

export type Door = SupabaseDoor | SessionDoor;

let door: Door | null = null;
let current: BearerSession | null = null;

/** Refresh a minute early, so a request never leaves with a dying token. */
const REFRESH_MARGIN_MS = 60_000;

function readStored(): BearerSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BearerSession;
    return parsed.accessToken && parsed.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

function writeStored(session: BearerSession | null): void {
  try {
    if (session) window.sessionStorage.setItem(STORE_KEY, JSON.stringify(session));
    else window.sessionStorage.removeItem(STORE_KEY);
  } catch {
    /* storage full or blocked: the tab simply will not remember the sign-in */
  }
}

/** Supabase answers errors as `{ msg }` or `{ error_description }`. */
async function authError(res: Response): Promise<Error> {
  const data = (await res.json().catch(() => ({}))) as {
    msg?: string;
    error_description?: string;
    error_code?: string;
  };
  const message = data.msg || data.error_description || `Supabase sign-in failed (${res.status}).`;
  const err = new Error(message) as Error & { code?: string };
  err.code = data.error_code;
  return err;
}

async function post(config: SupabaseDoor, grant: string, body: Record<string, string>): Promise<BearerSession> {
  const res = await fetch(`${config.supabaseUrl}/auth/v1/token?grant_type=${grant}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await authError(res);
  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    user?: { email?: string };
  };
  return {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + data.expires_in * 1000,
    email: data.user?.email ?? '',
  };
}

/** Read the door once per page load. Any failure means the session door. */
export async function loadDoor(): Promise<Door> {
  if (door) return door;
  try {
    const res = await fetch('/api/auth/config');
    const config = (await res.json()) as Door;
    door = config.identity === 'supabase' && config.supabaseUrl ? config : { identity: 'session' };
  } catch {
    door = { identity: 'session' };
  }
  return door;
}

export function isSupabaseDoor(): boolean {
  return door?.identity === 'supabase';
}

/** The stored session, or null. Does not refresh. */
export function bearerSession(): BearerSession | null {
  if (!current) current = readStored();
  return current;
}

export function hasBearerSession(): boolean {
  return bearerSession() !== null;
}

/**
 * A usable access token, refreshed when it is close to expiry. Null when there
 * is no session or the refresh token no longer works — the caller then treats
 * the reader as signed out.
 */
export async function accessToken(): Promise<string | null> {
  const session = bearerSession();
  if (!session) return null;
  if (session.expiresAt - REFRESH_MARGIN_MS > Date.now()) return session.accessToken;
  // The door is asked for here too: a request can outrun the config read on a
  // cold page, and refreshing without it would send the reader out early.
  const config = await loadDoor();
  if (config.identity !== 'supabase') return null;
  try {
    current = await post(config, 'refresh_token', {
      refresh_token: session.refreshToken,
    });
    writeStored(current);
    return current.accessToken;
  } catch {
    clear();
    return null;
  }
}

/** Exchange an email and password for a session and keep it for this tab. */
export async function signIn(email: string, password: string): Promise<BearerSession> {
  const config = await loadDoor();
  if (config.identity !== 'supabase') {
    throw new Error('This deployment does not sign in through Supabase.');
  }
  current = await post(config, 'password', { email, password });
  writeStored(current);
  return current;
}

export function clear(): void {
  current = null;
  writeStored(null);
}

/**
 * Drop the local session and ask Supabase to drop the refresh token too. The
 * second call is best effort: a reader who is already signed out locally has
 * nothing to lose from it failing.
 */
export async function signOut(): Promise<void> {
  const session = current;
  clear();
  if (!session) return;
  const config = await loadDoor();
  if (config.identity !== 'supabase') return;
  await fetch(`${config.supabaseUrl}/auth/v1/logout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: config.supabaseAnonKey,
      Authorization: `Bearer ${session.accessToken}`,
    },
  }).catch(() => undefined);
}