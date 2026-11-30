# APT-LABS (dreamer)

Makes fragmented productive capacity visible, connectable, governable, locally retained, and
cumulative.

## Stack (B19)

- **Client:** React 19 + TypeScript + Vite 6, in `apps/workspace/src/`
- **Styling:** Tailwind v4 utility layer over `src/styles/tokens.css` (design tokens are authoritative)
- **API:** Express 5 in `apps/workspace/server/`, shared contracts in `apps/workspace/shared/types.ts`
- **Data:** SQLite prototype kernel. B12 (Better Auth + PostgreSQL/Drizzle) is **not** implemented.
- **Test:** Vitest. Playwright is not wired.

## Commands

```sh
npm install          # once, at the repo root
npm run dev          # API (3000) + client (5173)
npm run build        # client bundle
npm run build:api    # tsc --noEmit
npm test             # vitest
npm run test:server  # SQLite kernel contracts
npm run graph:build  # refresh the Graphify code graph (MCP reads graphify-out/graph.json)
```

## Orientation

`AGENTS.md` is the single source of truth for agents. Design intent lives in
`docs/design/charter.md` and `docs/ontology.md`; binding decisions are ADRs in `docs/decisions/`
(current: B19 client stack, B18 task-first navigation, B12 identity infrastructure).

This is a prototype: seeded demo records and browser-supplied actor identity are **not**
authentication or tenant isolation.
