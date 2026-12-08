import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://apt_labs_test:test-only@127.0.0.1:54330/apt_labs_test',
  SUPABASE_URL: 'http://127.0.0.1:9999',
  SUPABASE_ANON_KEY: 'local-development-anon-key',
  SUPABASE_JWT_SECRET: 'local-development-jwt-secret-change-me',
  APT_EXTRA_TRUSTED_ORIGINS: 'http://127.0.0.1:5173',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_FROM: 'APT-LABS <no-reply@localhost>',
};

const production = {
  ...base,
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://apt:secret@db.internal:5432/apt',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_JWT_SECRET: 'x'.repeat(48),
  APT_EXTRA_TRUSTED_ORIGINS: 'https://app.example',
  SMTP_HOST: 'smtp.example',
  SMTP_PORT: '587',
  SMTP_FROM: 'no-reply@apt.example',
  SMTP_USER: 'mailer',
  SMTP_PASSWORD: 'secret',
};

describe('loadConfig', () => {
  it('requires a database URL', () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-PostgreSQL database URL', () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: 'mysql://nope' })).toThrow(/PostgreSQL protocol/);
  });

  it('derives the JWKS address from the Supabase URL', () => {
    expect(loadConfig(base).supabase).toMatchObject({
      url: 'http://127.0.0.1:9999',
      jwksUrl: 'http://127.0.0.1:9999/auth/v1/.well-known/jwks.json',
    });
  });

  it('accepts a local test configuration without Supabase settings', () => {
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: base.DATABASE_URL,
      APT_EXTRA_TRUSTED_ORIGINS: base.APT_EXTRA_TRUSTED_ORIGINS,
    });
    expect(config).toMatchObject({
      nodeEnv: 'test',
      databaseUrl: base.DATABASE_URL,
      supabase: null,
      trustedOrigins: ['http://127.0.0.1:5173'],
    });
  });

  it('requires Supabase settings and an exact trusted origin in production', () => {
    expect(() => loadConfig({ ...production, SUPABASE_URL: '', SUPABASE_ANON_KEY: '' })).toThrow(/SUPABASE_URL/);
    expect(() => loadConfig({ ...production, SUPABASE_ANON_KEY: '' })).toThrow(/together/);
    expect(() => loadConfig({ ...production, SUPABASE_URL: 'http://project.supabase.co' })).toThrow(/HTTPS/);
    expect(() => loadConfig({ ...production, APT_EXTRA_TRUSTED_ORIGINS: '' })).toThrow(/APT_EXTRA_TRUSTED_ORIGINS/);
    expect(() => loadConfig({ ...production, APT_EXTRA_TRUSTED_ORIGINS: 'https://*.example' })).toThrow(/wildcard/i);
  });

  it('rejects a weak production JWT secret', () => {
    expect(() => loadConfig({ ...production, SUPABASE_JWT_SECRET: 'short' })).toThrow(/32 characters/);
  });

  it('requires production SMTP credentials and rejects incomplete local SMTP settings', () => {
    expect(() =>
      loadConfig({ ...production, SMTP_HOST: '', SMTP_PORT: '', SMTP_FROM: '' }),
    ).toThrow(/SMTP_HOST/);
    expect(() => loadConfig({ ...base, SMTP_PORT: '' })).toThrow(/SMTP_HOST/);
    expect(() => loadConfig({ ...production, SMTP_USER: '', SMTP_PASSWORD: '' })).toThrow(
      /SMTP_USER and SMTP_PASSWORD/,
    );
  });

  it('accepts the complete production configuration', () => {
    expect(loadConfig(production)).toMatchObject({
      nodeEnv: 'production',
      supabase: { url: 'https://project.supabase.co', anonKey: 'anon-key' },
      trustedOrigins: ['https://app.example'],
      smtp: { host: 'smtp.example', port: 587, user: 'mailer' },
    });
  });
});
