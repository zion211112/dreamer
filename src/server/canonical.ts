import { createHash } from 'node:crypto';

/**
 * Canonical JSON shared by every hash anchor: keys sorted, no incidental
 * whitespace, same serialization style as the Phase 6 verifier expects
 * (report-hash.ts KEY_ORDER generalizes to sorted keys).
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, v]) => `${JSON.stringify(key)}:${canonicalJson(v)}`).join(',')}}`;
}

export function sha256Hex(input: string | unknown): string {
  return createHash('sha256').update(typeof input === 'string' ? input : canonicalJson(input), 'utf8').digest('hex');
}
