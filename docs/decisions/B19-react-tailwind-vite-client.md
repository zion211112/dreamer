# B19 — Client stack: React 19 + TypeScript + Vite + Tailwind (utility layer)

**Status:** Accepted · 2026-11-30
**Supersedes:** B9 (Vue 3 migration — never implemented), B14 (Preact client direction —
explored and rejected by the owner: React is the required runtime).
**Constrained by:** B18 (task-first workspace) and `docs/design/charter.md`.

## Decision

The browser client is **React 19 + TypeScript + Vite 6**, with **Tailwind v4 as a utility
layer only**. The API is Express 5; persistence stays the SQLite prototype kernel until
B12 (Better Auth + PostgreSQL/Drizzle) is actually implemented.

Preact was trialled and reverted on 2026-11-30. It delivered 380 kB / 91 kB gzip against
React's 519 kB / 131 kB gzip (−27% raw, −30% gzip) with no source changes, but the owner
chose React deliberately for ecosystem and long-term compatibility. The bundle delta is
accepted as a known cost; do not re-litigate it.

## Why this stack

| Choice | Reason |
|---|---|
| React 19 | Required runtime. Concurrent rendering, first-class server components later, widest library support. |
| TypeScript (strict) | Already clean — `tsc --noEmit` passes with zero errors. Not negotiable. |
| Vite 6 | Existing build, 4–5 s. |
| Tailwind v4, utilities only | No preflight, no `tailwind.config.js`. `src/styles/tokens.css` stays authoritative; `@theme inline` maps tokens to utilities so both themes keep working. |

## Binding rules

1. **New UI uses Tailwind utilities + token values.** No new bespoke CSS files.
2. **Existing surfaces migrate incrementally**, one component per change, never mixed with a
   behaviour change.
3. **`e.currentTarget` (not `e.target`)** for reading input values — typed to the element and
   correct in React.
4. **One package manifest of record** (root). The duplicated dependency block in
   `apps/workspace/package.json` is debt.
5. **B9 (Vue) and B14 (Preact) are closed.** No Vue or Preact work is authorised.

## Evidence

- `apps/workspace/vite.config.ts` — `react()` + `tailwindcss()`.
- `apps/workspace/src/main.tsx` — `createRoot` + `StrictMode`; import order Tailwind → tokens → component CSS.
- Gate after the port (2026-11-30): build 5.15 s · 519.47 kB (131.01 kB gzip);
  `tsc --noEmit` 0 errors; Vitest 3 files / 11 tests passing.

## Open work created by this decision

- Migrate 374 CSS classes / 3,161 lines of `workspace.css` to utilities + tokens (per surface).
- Remove the React-era/Preact-era duplicates from `apps/workspace/package.json`.
- Split the single 519 kB chunk per surface (`React.lazy`), the cheapest real bundle win left.
