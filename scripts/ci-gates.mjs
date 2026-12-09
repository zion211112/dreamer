#!/usr/bin/env node
/**
 * ci-gates.mjs — the production-cutover runbook for all-user deployment.
 *
 * This is the script to run when you are ready to close every gap in the
 * "production readiness" audit. It runs, in order, every gate the B22
 * decision names, and it is honest about which ones it could not run:
 *
 *   - Gated on live infrastructure: anything that needs a Supabase/GoTrue
 *     stack and a PostgreSQL it can reach. Without them the gate is
 *     SKIPPED, never PASSED.
 *   - Gated on the environment: `npm run build`, `npm run build:api`,
 *     `npm test`, `npm run test:server` — pure, always run.
 *
 * The exit code is 0 only when every gate that COULD run passed, and the
 * report lists exactly which gates were skipped and why. A skipped gate is a
 * gap you must close by hand (usually: stand up the stack, then re-run).
 *
 * Usage:
 *   node scripts/ci-gates.mjs [--with-live]
 *
 * Without --with-live the script assumes no live Supabase/Postgres is
 * available and skips those gates. With --with-live it expects the
 * environment to be set up (see docs/decisions/B22-supabase-identity-and-rls.md)
 * and the live gates to actually pass; a failure in a live gate fails the run.
 */
import { execSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const withLive = process.argv.includes('--with-live');
// The runbook is invoked from the repository root; do not walk up from here.
const root = process.cwd();

function shell(cmd, opts = {}) {
  console.log(`\n$ ${cmd}`);
  const res = spawnSync(cmd, {
    cwd: root,
    stdio: 'inherit',
    shell: os.platform() === 'win32',
    ...opts,
  });
  return res.status ?? 1;
}

function shellText(cmd, opts = {}) {
  const res = spawnSync(cmd, {
    cwd: root,
    encoding: 'utf8',
    shell: os.platform() === 'win32',
    ...opts,
  });
  return (res.stdout || '').trim();
}

const results = [];
function record(gate, ran, passed, note = '') {
  results.push({ gate, ran, passed, note });
  const state = ran ? (passed ? 'PASS' : 'FAIL') : 'SKIP';
  console.log(`  ${state}  ${gate}${note ? ` — ${note}` : ''}`);
}

console.log('APT-LABS production cutover runbook');
console.log('Live gates:', withLive ? 'enabled' : 'skipped (use --with-live after standing up the stack)');

// ---------------------------------------------------------------------------
// Pure gates — always run, no external dependency.
// ---------------------------------------------------------------------------
record('build', true, shell('npm run build') === 0, 'Vite client build');
record('build:api', true, shell('npm run build:api') === 0, 'TypeScript check of the API');
record('test', true, shell('npm test') === 0, 'Workspace Vitest suite');
record('test:server', true, shell('npm run test:server') === 0, 'SQLite prototype kernel contracts');

// ---------------------------------------------------------------------------
// Live gates — gated on a reachable Supabase + PostgreSQL stack.
// ---------------------------------------------------------------------------
const rlsUrl = process.env.RLS_DATABASE_URL ?? 'postgres://apt_labs:local-only-change-me@127.0.0.1:54322/apt_labs';

function pgReachable() {
  try {
    const psql = shellText(`psql "${rlsUrl}" -c "select 1" -t`, { stdio: ['pipe', 'pipe', 'pipe'] });
    return psql.trim().length > 0;
  } catch {
    return false;
  }
}

if (!withLive) {
  record('test:db', false, false, 'Needs live Postgres (Drizzle schema against apt_labs)');
  record('test:bearer', false, false, 'Needs live Postgres + GoTrue (the Supabase door: identity + RLS)');
  record('test:provision', false, false, 'Needs live Postgres + seeded institutions');
  record('test:memberships', false, false, 'Needs live Postgres + GoTrue');
  record('test:e2e', true, shell('npm run test:e2e') === 0, 'Browser suite against the SQLite door (always runs)');
  record('backup', withLive ? true : false, withLive && shell('npm run backup') === 0, 'Kernel backup');
} else {
  // Live path: stand up the stack, apply migrations, run the gates.
  const stackUp = shell('docker compose -f docker-compose.supabase.yml up -d --wait');
  if (stackUp !== 0) {
    record('stack', true, false, 'docker compose could not bring up the identity stack');
    console.log('Stack is down. Live gates are being treated as failures.');
  } else {
    record('stack', true, true, 'docker-compose.supabase.yml up -d --wait');
    // Apply migrations so `apt_persons`, `auth.users`, `organizations`, etc.
    // all exist.
    const mig = shell('npm run db:migrate');
    const rlsReachable = pgReachable();
    record('db:migrate', true, mig === 0 && rlsReachable, 'Drizzle + identity SQL applied to live Postgres');
  }
  record('test:db', true, shell('npm run test:db') === 0, 'Drizzle schema against apt_labs');
  record('test:bearer', true, shell('npm run test:bearer') === 0, 'Supabase door: identity + RLS');
  record('test:provision', true, shell('npm run test:provision') === 0, 'Provisioning flow');
  record('test:memberships', true, shell('npm run test:memberships') === 0, 'Membership admin');
  record('test:e2e', true, shell('npm run test:e2e') === 0, 'Browser suite against the SQLite door');
  // Bearer E2E is only reachable when the server is configured to serve the
  // Supabase door. Check by hitting /api/auth/config and looking for
  // `identity: "supabase"`. The local stack publishes GoTrue on 9999.
  // In the live path the user is expected to have run `npm run dev` (or equivalent)
// with the Supabase env set, so the bearer door is reachable on :3000. If
// nothing answers, record it honestly as a failure rather than inventing a
// result.
const cfg = shellText('curl -s http://127.0.0.1:3000/api/auth/config');
  const bearer = cfg.includes('"identity":"supabase"');
  record('/api/auth/config offers bearer door', true, bearer, bearer ? '' : cfg || '(no answer from :3000)');
  record('backup', true, shell('npm run backup') === 0, 'Kernel backup against live Postgres');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log('\n--- Summary ---');
for (const r of results) {
  const mark = !r.ran ? '·' : r.passed ? '✓' : '✗';
  console.log(` ${mark} ${r.gate}${r.note ? `  — ${r.note}` : ''}`);
}
const failed = results.filter((r) => r.ran && !r.passed);
const skipped = results.filter((r) => !r.ran);
if (failed.length) {
  console.log(`\n${failed.length} gate(s) failed.`);
  process.exit(1);
}
if (skipped.length) {
  console.log(`\n${skipped.length} gate(s) skipped — close them by hand before claiming production:`);
  for (const s of skipped) console.log(`  · ${s.gate} — ${s.note}`);
  process.exit(2);
}
console.log('\nAll gates that could run passed. No skips.');
