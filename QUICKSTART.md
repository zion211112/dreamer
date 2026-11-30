# APT-LABS — Coding Session Quickstart

Single source of truth for tools, skills, MCPs, and setup. Read this before starting any coding session.

> **Verified 2026-11-30.** The current runnable workspace is React/Vite + Express in `apps/workspace/`,
> with a SQLite prototype engine. B12 requires Better Auth + PostgreSQL/Drizzle; do not treat the
> existing database dependencies or local Docker service as evidence that the full auth migration is done.

## Canonical locations

| What | Where | Notes |
|------|-------|-------|
| Agent instructions | `AGENTS.md` | Guardrails, commands, architecture |
| Design constitution | `docs/design/charter.md` | Principles + current decisions (B1–B18) |
| Design system | `docs/design/superior-fusion-design-system.md` | 11-source fusion; tokens in `src/styles.css` |
| Skills (all agents) | `.agents/skills/` | Canonical repository skills |
| MCP servers (shared) | `.mcp.json` | better-design, Graphify, sakaniui, systembridge, designlang |
| MCP servers (Kilo) | `.kilo/kilo.jsonc` | playwright, context7 |
| Code graph | `graphify-out/` | Graphify local AST graph; branch snapshots merged for cross-branch queries |
| DSH design engine | `scripts/apt-dsh-tools.mjs` | drives dsh-ui-ux-pro-max offline (see below) |
| Engine (Python) | `engine/` | llm-exec-engine, venv at `engine/.venv/` |

> **Junctions:** `.claude/skills`, `.github/skills`, `.kilo/skills` are Windows junctions pointing to
> `.agents/skills/`. Edit `.agents/skills/`, never the junctions.

## Fast setup (30 seconds)

```bash
# 1. Install workspace deps
npm install

# 2. Run prototype API + client (current runtime uses SQLite)
npm run dev           # API + Vite client; see apps/workspace/vite.config.ts for port

# 3. Build and verify
npm run build
npm run build:api
npm test
npm run test:server  # SQLite prototype kernel contracts

# Disposable Postgres test service (tmpfs; disappears when stopped)
npm run db:test:up
npm run db:test:down

# Local-only email catcher: SMTP 127.0.0.1:1025, inbox http://127.0.0.1:8025
npm run mail:local:up
npm run mail:local:down

# Never run migrations against the existing persistent `postgres` service
# until its volume contents are explicitly backed up and reviewed.
# Stop local PostgreSQL without deleting its volume
npm run db:local:down
```

Run scripts from the repository root. Check `package.json` and `apps/workspace/package.json` for the current runtime and test commands.

## Engine (Python) quick setup

```bash
python -m venv engine/.venv            # skip if engine/.venv/ exists
uv pip install --python engine/.venv/Scripts/python.exe httpx pydantic pyyaml rich
engine/.venv/Scripts/python.exe -m engine.cli
engine/.venv/Scripts/python.exe engine/bench_models.py   # needs FCC at 127.0.0.1:8082
```

## Skills — what's available

| Skill | Use when |
|-------|----------|
| `premium-frontend-ui` | Premium frontend refinements, motion, and visual polish |
| `impeccable` | UI/UX design, front-end polish, audit, critique |
| `diagram-design` | Architecture, flowchart, state machine, ER diagram |
| `ui-workflow` | Web UI build/design/test in this repo |
| `design-taste-frontend` | Design direction, palettes, motion, component recipes |
| `agent-md-refactor` | Refactor bloated AGENTS.md / CLAUDE.md |
| `webapp-testing` | Playwright-based web app testing |
| `ponytail` | Lazy senior dev mode — smallest change that ships |
| `caveman` / `megacave` / `ultracave` | Terse caveman voice (3 compression levels) |

Apply `premium-frontend-ui` selectively: preserve this app's design system, accessibility, and
performance constraints; add elaborate motion, preloaders, or libraries only when the request calls
for them.

## DSH design engine — offline, local, deeper than any hosted MCP

The DeepSeek Harness plugin `dsh-ui-ux-pro-max` is installed in the DSH profile and carries a
4,319-line offline knowledge base: **88 design styles, 192 palettes, 74 font pairings, 195 UX
rules, 25 chart types, 192 product recipes** — plus `dsh-design` (design discipline) and
`dsh-commercial-ui-ux` (commercial product quality gates).

`scripts/apt-dsh-tools.mjs` drives it directly from the repo, no DSH host and no network:

```bash
node scripts/apt-dsh-tools.mjs list
node scripts/apt-dsh-tools.mjs recommend "operational ontology dashboard dark institutional" \
  --project "APT-LABS" --stack angular --variance 7 --motion 4 --density 8
node scripts/apt-dsh-tools.mjs review "workspace rail navigation, dense table, empty states" --max 10
node scripts/apt-dsh-tools.mjs search "data-dense dashboard" --domain style --max 5
```

Use it for style selection, palette and type pairings, UX rule lookup, and chart-type choice.
**This repo already has its own design system** (`src/styles.css` + the fusion doc) — the engine
supplies the *vocabulary and rules*, the repo's tokens supply the *identity*.

## MCP servers

| Server | Transport | Purpose |
|--------|-----------|---------|
| `better-design` | HTTP (`better-design.com/api/mcp`) | Design principles, review rules, comprehension, spacing |
| `graphify` | stdio (`graphify-mcp`) | Local code graph queries; no hosted service or repository upload |
| `systembridge-mcp` | stdio (global bin) | Design-token management, transformation, validation |
| `designlang` | stdio (global bin) | Extract a site's design language to tokens |
| `sakaniui` | stdio (global bin) | SakaniUI component reference (Vue) |

All stdio servers call **globally installed binaries** so no session pays a cold `npx` download.
If one times out at startup, check the global install rather than the config. Graphify uses
`uv tool install 'graphifyy[mcp,sql]'`; generated graphs stay gitignored in `graphify-out/`.

## Build & test

`npm run build` and `npm test` should be green before shipping. Run them as needed — not as a gate
that blocks every edit.

## Known conflicts

- **Design tokens:** governed by `docs/design/charter.md`; implementation in
  `src/styles.css`. Any token change needs a charter update.
- **Frontend:** the Angular CLI app at the repository root is the sole product UI. Historical
  Vue and investor-deck references are archive material, not active code.
