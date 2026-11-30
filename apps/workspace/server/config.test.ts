import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://apt_labs_test:test-only@127.0.0.1:54330/apt_labs_test',
  BETTER_AUTH_SECRET: 'test-only-secret-that-is-long-enough-for-auth-tests',
  BETTER_AUTH_URL: 'http://localhost:5173',
  APT_EXTRA_TRUSTED_ORIGINS: 'http://127.0.0.1:5173',
  SMTP_HOST: '127.0.0.1',
  SMTP_PORT: '1025',
  SMTP_FROM: 'APT-LABS <no-reply@localhost>',
};

describe('loadConfig', () => {
  it('requires a database URL', () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: '' })).toThrow(/DATABASE_URL/);
  });

  it('rejects a missing production secret', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', BETTER_AUTH_SECRET: '' })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it('rejects weak production secrets', () => {
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'production', BETTER_AUTH_SECRET: 'short' }),
    ).toThrow(/32 characters/);
  });

  it('allows an explicit local test configuration without production secrets', () => {
    expect(loadConfig(base)).toMatchObject({
      nodeEnv: 'test',
      databaseUrl: base.DATABASE_URL,
      betterAuthUrl: base.BETTER_AUTH_URL,
      trustedOrigins: ['http://localhost:5173', 'http://127.0.0.1:5173'],
      smtp: { host: '127.0.0.1', port: 1025, from: 'APT-LABS <no-reply@localhost>' },
    });
  });

  it('requires production SMTP credentials and rejects incomplete local SMTP settings', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        BETTER_AUTH_URL: 'https://apt.example',
        BETTER_AUTH_SECRET: 'x'.repeat(48),
        SMTP_HOST: '',
        SMTP_PORT: '',
        SMTP_FROM: '',
        APT_EXTRA_TRUSTED_ORIGINS: '',
      }),
    ).toThrow(/SMTP_HOST/);
    expect(() => loadConfig({ ...base, SMTP_PORT: '' })).toThrow(/SMTP_HOST/);
  });

  it('requires authenticated SMTP credentials in production', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        BETTER_AUTH_URL: 'https://apt.example',
        APT_EXTRA_TRUSTED_ORIGINS: 'https://app.example',
        BETTER_AUTH_SECRET: 'x'.repeat(48),
        SMTP_HOST: 'smtp.example',
        SMTP_PORT: '587',
        SMTP_FROM: 'no-reply@apt.example',
        SMTP_USER: '',
        SMTP_PASSWORD: '',
      }),
    ).toThrow(/SMTP_USER and SMTP_PASSWORD/);
  });

  it('rejects wildcard and non-HTTPS production trusted origins', () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        BETTER_AUTH_URL: 'https://apt.example',
        BETTER_AUTH_SECRET: 'x'.repeat(48),
        APT_EXTRA_TRUSTED_ORIGINS: 'https://*.example',
      }),
    ).toThrow(/trusted origin/i);

    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: 'production',
        BETTER_AUTH_URL: 'https://apt.example',
        BETTER_AUTH_SECRET: 'x'.repeat(48),
        APT_EXTRA_TRUSTED_ORIGINS: 'http://app.example',
      }),
    ).toThrow(/HTTPS/);
  });
});
