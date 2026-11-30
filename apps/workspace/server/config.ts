export type NodeEnv = 'development' | 'test' | 'production';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  databaseUrl: string;
  betterAuthSecret: string;
  betterAuthUrl: string;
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

  const betterAuthSecret = required(env, 'BETTER_AUTH_SECRET');
  if (production && betterAuthSecret.length < 32) {
    throw new Error('BETTER_AUTH_SECRET must be at least 32 characters in production.');
  }

  const betterAuthUrl = parseOrigin(required(env, 'BETTER_AUTH_URL'), 'BETTER_AUTH_URL', production);
  const trustedOrigins = new Set([betterAuthUrl]);
  for (const origin of (env.APT_EXTRA_TRUSTED_ORIGINS || '').split(',').map((item) => item.trim()).filter(Boolean)) {
    if (origin.includes('*')) throw new Error('Trusted origins must be exact origins; wildcards are not allowed.');
    trustedOrigins.add(parseOrigin(origin, 'Trusted origin', production));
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

  return { nodeEnv, port, databaseUrl, betterAuthSecret, betterAuthUrl, trustedOrigins: [...trustedOrigins], smtp };
}
