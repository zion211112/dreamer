export type NodeEnv = 'development' | 'test' | 'production';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
  /** HS256 shared secret. Absent in production when the project uses JWKS. */
  jwtSecret: string | null;
  jwksUrl: string;
}

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  databaseUrl: string;
  supabase: SupabaseConfig | null;
  trustedOrigins: string[];
  smtp: { host: string; port: number; user?: string; password?: string; from: string } | null;
}

function required(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) throw new Error(`${key} is required.`);
  return value;
}

function parseOrigin(value: string, label: string, production: boolean): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid absolute origin.`);
  }
  if (url.origin === 'null' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${label} must be an origin without credentials, path, query, or fragment.`);
  }
  if (production && url.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS in production.`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`${label} must use HTTP or HTTPS.`);
  }
  return url.origin;
}

/**
 * Identity is Supabase's (B22). Better Auth is gone, so its two settings are
 * gone with it: a config that still demanded them would fail at boot for a
 * reason the architecture no longer has.
 */
function loadSupabase(env: NodeJS.ProcessEnv, production: boolean): SupabaseConfig | null {
  const rawUrl = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  if (!rawUrl && !anonKey) {
    if (production) throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY are required in production.');
    return null;
  }
  if (!rawUrl || !anonKey) {
    throw new Error('SUPABASE_URL and SUPABASE_ANON_KEY must be configured together.');
  }
  const url = parseOrigin(rawUrl, 'SUPABASE_URL', production);

  const jwtSecret = env.SUPABASE_JWT_SECRET?.trim() || null;
  if (jwtSecret && production && jwtSecret.length < 32) {
    throw new Error('SUPABASE_JWT_SECRET must be at least 32 characters in production.');
  }

  return {
    url,
    anonKey,
    jwtSecret,
    jwksUrl: `${url}/auth/v1/.well-known/jwks.json`,
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnvRaw = env.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnvRaw)) {
    throw new Error(`NODE_ENV must be development, test, or production; received ${nodeEnvRaw}.`);
  }
  const nodeEnv = nodeEnvRaw as NodeEnv;
  const production = nodeEnv === 'production';
  const databaseUrl = required(env, 'DATABASE_URL');
  let database: URL;
  try {
    database = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL URL.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
    throw new Error('DATABASE_URL must use the PostgreSQL protocol.');
  }

  const supabase = loadSupabase(env, production);

  const trustedOrigins = new Set<string>();
  for (const origin of (env.APT_EXTRA_TRUSTED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean)) {
    if (origin.includes('*')) throw new Error('Trusted origins must be exact origins; wildcards are not allowed.');
    trustedOrigins.add(parseOrigin(origin, 'Trusted origin', production));
  }
  if (production && trustedOrigins.size === 0) {
    throw new Error('APT_EXTRA_TRUSTED_ORIGINS must name at least one exact origin in production.');
  }

  const portText = env.PORT || '3000';
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer from 1 to 65535.');

  const smtpHost = env.SMTP_HOST?.trim();
  const smtpFrom = env.SMTP_FROM?.trim();
  const smtpPortText = env.SMTP_PORT?.trim();
  const smtpPort = smtpPortText ? Number(smtpPortText) : NaN;
  const smtpConfigured = Boolean(smtpHost || smtpFrom || smtpPortText || env.SMTP_USER || env.SMTP_PASSWORD);
  if (production && !smtpConfigured) throw new Error('SMTP_HOST, SMTP_PORT, and SMTP_FROM are required in production.');
  if (smtpConfigured && (!smtpHost || !smtpFrom || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535)) {
    throw new Error('SMTP_HOST, SMTP_PORT (1–65535), and SMTP_FROM must all be configured together.');
  }
  if (production && (!env.SMTP_USER?.trim() || !env.SMTP_PASSWORD?.trim())) {
    throw new Error('SMTP_USER and SMTP_PASSWORD are required in production.');
  }
  const smtp = smtpConfigured
    ? {
        host: smtpHost!,
        port: smtpPort,
        ...(env.SMTP_USER?.trim() ? { user: env.SMTP_USER.trim() } : {}),
        ...(env.SMTP_PASSWORD?.trim() ? { password: env.SMTP_PASSWORD.trim() } : {}),
        from: smtpFrom!,
      }
    : null;

  return { nodeEnv, port, databaseUrl, supabase, trustedOrigins: [...trustedOrigins], smtp };
}
