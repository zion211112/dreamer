# APT-LABS — Canonical Agent Instructions

Single source of truth for agents working in this repository. Replaces duplicated instruction
files. Where this file conflicts with `docs/design/charter.md` or `docs/ontology.md`, the charter
and ontology govern.

This file anchors **facts about the current tree** and **how to run it**. It does not pin design
decisions: the stack, layout, and module set below are *descriptive as of today* and are free to
evolve. Design intent lives in `docs/design/charter.md` (constitution and current decisions) and
`docs/ontology.md`; durable structural decisions are recorded as ADRs in `docs/decisions/`. Read
those before treating anything this file implies as a constraint.

## Stack

**Current runnable workspace (verified 2026-11-30):** React 19 + Vite 6
+ TypeScript + Tailwind v4 utility layer, client in
`apps/workspace/`, Express 5 API, and a SQLite prototype kernel. Root scripts delegate build/test
commands to this workspace. Better Auth, PostgreSQL/Drizzle dependencies and B12 decisions exist,
but do not infer that runtime integration, tenant isolation, or production operations are complete.

- Client shell: `apps/workspace/src/App.tsx`; Vite entry/config under `apps/workspace/`.
- API: `apps/workspace/server/index.ts`; domain/kernel files in `apps/workspace/server/`.
- Shared prototype contracts: `apps/workspace/shared/types.ts`.
- The SQLite engine and demo records are prototype/reference data, not authenticated identities or a
  production source of truth. Preserve local DB files and never treat seeded actors as authority.
- The selected product navigation is task-first under B18: Today, My work, Community, Records.
  Existing Commons, Network, Workbench, Records and specialist capabilities remain contextual.
  B14's Preact direction and B15's environment model are separate accepted decisions; they do not
  describe the current runnable client or override B18's primary presentation.
- Demo identity is now session-derived: the entry gate signs in against the SQLite identity layer,
workspace writes ignore any client-supplied actor id, and reads use the session actor by default
(ADR B20). Production identity is still not evidenced, and B12's Better Auth + PostgreSQL/Drizzle
remains the target; no localStorage auth fallback is supported.

The stack can evolve: architectural moves require an ADR in `docs/decisions/`. Legacy Angular and
older client trees must be assessed from the actual routes/scripts before being called active.

## Key commands (from the repository root)

- `npm run dev` — workspace API + Vite client
- `npm run build` — Vite client build
- `npm test` — workspace Vitest suite
- `npm run build:api` — TypeScript API check
- `npm run test:server` — SQLite prototype kernel contracts
- `npm run test:e2e` — Playwright smoke of the landing door, the demo sign-in, and the four
  task surfaces; it boots its own servers against a throwaway database

Check root `package.json` and `apps/workspace/package.json` for current scripts. The root
`npm run test:server` executes the kernel contract suite; do not call prototype SQLite tests evidence
of authenticated tenant isolation.

On shared Windows hosts, run builds and tests sequentially. If Vitest reports worker-startup
timeouts under `npm test -- --watch=false`, run each spec separately with
`npm test -- --watch=false --include=src/app/path/to/file.spec.ts`; do not change runner
configuration for a transient worker-pool failure.

## Where things live

Current runnable workspace:

```
apps/workspace/
  src/App.tsx          — React workspace shell
  src/api.ts           — browser API client (prototype actor parameter is not authorization)
  server/index.ts      — Express 5 routes
  server/db.ts         — SQLite prototype persistence
  server/engine.ts     — shared-kernel prototype
  shared/types.ts      — workspace payload contracts
```

The following is a **legacy Angular tree**, not the current root-script client. It remains useful
for existing domain/library code; trust the actual package scripts and routes over this map.

```
src/
  main.ts              — entry
  app.ts               — root component
  app/
    app.routes.ts      — route table (source of truth for routes)
    app.config.ts      — provideZonelessChangeDetection + browser config
    features/          — one folder per screen, standalone components
      landing/ commons/ network/ records/ workbench/ value/ intelligence/
      ontology/ sovereignty/ workspace/ auth/
libs/
  ontology/            — @apt-labs/ontology: domain types, cycles, commitment lifecycle,
                         evidence standing
  domain/              — @apt-labs/domain
  shared/
    state/             — @apt-labs/shared/state: Angular services and signal projections;
                         WorkspaceDataService reads authorized network/record state from the API,
                         CoordinationService still holds local drafting state
    ui/                — @apt-labs/shared/ui: shared UI primitives
  shell/               — @apt-labs/shell: app shell / layout
public/                — static assets (only configured assets are copied to the build)
```

Older implementation paths and migration decisions must be checked against active package scripts
and routing. The active runnable workspace and UI workflow are under `apps/workspace/`; inspect the
actual tree rather than assuming Angular or Preact is the served client.

## Workspace modules (intended set — not a fixed contract)

The *intended* module set. Legacy Angular features (`src/app/features/`) cover a subset
of it; the runnable workspace is `apps/workspace/`. These are domain capabilities, not the B18
primary navigation. Add, merge, or drop modules as the charter directs — this describes intent, not
a lock. Check active package scripts and `apps/workspace/src/App.tsx` for what is currently wired.

| Module | Job | Intended route |
|--------|-----|-------|
| Commons | Discover needs, offers, resources, opportunities | `/workspace/commons` |
| Network | People, crews, institutions, assets, capabilities | `/workspace/network/{people,institutions,capabilities}` |
| Workbench | Scope, assemble, coordinate productive work | `/workspace/workbench`, `/workspace/workbench/:undertakingId` |
| Records | Canon, Annals, Roll lenses | `/workspace/records/{canon,annals,roll}` |
| Intelligence | Agents, matching, forecasting, analytics | `/workspace/intelligence` |
| Tenders | Government and institutional tenders — who bids, who wins, what was delivered | `/workspace/tenders` |
| Failed Projects | Audit and reclaim abandoned public works | `/workspace/failed-projects` |
| Investment | Fund founders and innovators — pledges release on verified outcomes | `/workspace/investment` |
| University | Universities post research needs, host students, issue credentials | `/workspace/university` |
| High School | Students learn skills on real community projects | `/workspace/highschool` |

School Console currently sits under Workbench (an operational boundary — where people take jobs —
rather than a static record). That placement is a decision, not a law; revisit it per the charter
if the reasoning stops holding.

## Auth

Identity is Supabase Auth under B22 (B12 and Better Auth are superseded). Two paths exist:

- **Production path (verified at the API, not yet used by the browser).**
  `apps/workspace/server/identity.ts` verifies a Supabase JWT and resolves the person, the actor
  and the active memberships in one PostgreSQL transaction. Send `Authorization: Bearer <token>`.
  A token with no provisioned person answers 403 `PERSON_NOT_PROVISIONED`; this is deliberate.
- **Prototype path (what the browser uses).** The SQLite door in `apps/workspace/server/auth.ts`:
  scrypt hashes, hashed session tokens in an HttpOnly SameSite=Lax cookie, per-session CSRF, and a
  SQLite sign-in throttle (ADR B20).

Neither path accepts a client-supplied actor id as authority. The two-account tenant boundary is
proven by `npm run test:rls` and `npm run test:identity` against real PostgreSQL. Do not present
localStorage, a client-supplied actor id, or a legacy Supabase path as authorization. Recovery,
email delivery, backups, provisioning and production operations are not yet verified. Platform
and actor role/type vocabulary is governed by the identity contract and current code; do not
assume a client role or actor label confers authority.

The kernel still reads the SQLite prototype store. A bearer token therefore resolves to a real
PostgreSQL actor that the kernel does not know (`ACTOR_NOT_FOUND`) until the kernel moves onto
PostgreSQL. Do not read the bearer path as an end-to-end deployment.

No universal reputation score (charter A8). No blockchain prerequisite for participation (charter A8).

## Guardrails

1. **Read the file before changing it.**
2. **Preserve user-owned and unrelated changes.**
3. **Report failures honestly.**

## Build & test

Before shipping, run `npm run build`, `npm run build:api`, `npm test`, `npm run test:server` and
`npm run test:e2e` from the repository root (or whatever `package.json` scripts name them today). This is a check to run before you call something done —
not a gate that blocks every edit.

## Agent workforce

Multi-agent work in this repo is governed by three canonical documents. Read them before
orchestrating or delegating:

- `docs/agents/OPERATING_MODEL.md` — team structure, delegation lifecycle, write-scope policy, budgets
- `docs/agents/ROLE_CARDS.md` — six roles, each with a boundary contract (scope, protected areas, escalation)
- `docs/agents/QUALITY_GATES.md` — evidence-gated completion, verification protocol, evidence ledger

Operating invariants that override convenience:

1. **Decompose by context boundary and write scope, not by role type alone.** Splitting purely by role
   creates a telephone game where every handoff loses fidelity. A sub-agent that constantly needs
   another's in-context state was a bad split. Give each worker fresh context, a bounded write scope,
   and the shared task board as the only state the orchestrator mutates directly.
2. **One owner per task, disjoint write scopes.** The orchestrator merges; workers do not write across scopes.
3. **Evidence is labelled.** VERIFIED / PROTOTYPE / TARGET / PLANNED / UNKNOWN — never blur them.

## Reference docs

**The documentation set is five files.** Start with `docs/APT-LABS.md` (the model), then
`docs/ontology.md` (vocabulary), `docs/design/charter.md` (constitution), `docs/decisions/`
(binding decisions), and `docs/agents/` (how we work). Anything else under `docs/` is history or
input material and does not constrain implementation.

- `docs/ontology.md` — APT-LABS ontology: thesis, aetiology, six structures, transformation chain, design principles, what-this-is-NOT (read first for domain work)
- `QUICKSTART.md` — tools, skills, MCPs, setup, design gates (read first for coding sessions)
- `docs/architecture.md` — current technical architecture
- `docs/domain-model.md` — six-structure quick reference (points to ontology.md)
- `docs/decisions/` — accepted ADRs (including B12/B13); check each decision's status and supersession notice
- `docs/design/charter.md` — constitution (principles + decisions, including current B13)

## Tool / skill / MCP layout

- **Skills** live in `.agents/skills/` (canonical). `.claude/skills`, `.github/skills`, `.kilo/skills` are junctions to it.
- **MCP** — `.mcp.json` is the shared config; tool-specific configs (`.kilo/kilo.jsonc`, `.claude/settings.json`, etc.) override per-tool.
- **Code graph** — `graphify-out/` (Graphify local AST graph across current and branch snapshots).
- **Engine (Python)** — `engine/` with `.venv/`. Install via `uv pip install --python engine/.venv/Scripts/python.exe <pkg>`.

## Codebase graph (Graphify)

Graphify is the preferred code-navigation tool; use it before broad grep for structural questions.
The local graph is AST-derived, private, and queried from `graphify-out/aptlabs-all-branches.json`.
It merges the current checkout, `main`, and distinct local branch/worktree snapshots. Treat the
current checkout as authoritative for behavior; branch snapshots are historical comparisons, not
merged truth. Graphify is a navigator, not proof: inspect exact source/tests before conclusions.

```bash
# Focused local graph refresh (no hosted model/API required)
graphify . --code-only --no-cluster --max-workers 4
graphify merge-graphs graphify-out/graph.json   C:/Users/zION/Documents/dreamer.worktrees/approved/graphify-out/graph.json   C:/Users/zION/AppData/Local/Temp/aptshell/aptlabs-main-snapshot/graphify-out/graph.json   --out graphify-out/aptlabs-all-branches.json

graphify query "narrow structural question" --graph graphify-out/graph.json
npm run graph:update   # after edits/deletions: incremental refresh, no LLM; the graphify MCP reads graphify-out/graph.json
graphify path "SourceSymbol" "TargetSymbol" --graph graphify-out/graph.json
```

Generated graphs are gitignored. Refresh the current graph, refresh or archive changed worktree/branch snapshots under
`graphify-out/branches/`, then merge all snapshots. Graphify AST extraction does not establish runtime behavior, and SQL support
requires the installed `graphifyy[sql]` extra. Use `grep`/read for exact text, missing-coverage checks,
or when a graph result is ambiguous. Graphify integration is configured in `.mcp.json` as the
`graphify` stdio MCP server.
