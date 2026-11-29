# APT-LABS — Coding Session Quickstart

Single source of truth for tools, skills, MCPs, and setup. Read this before starting any coding session.

> **Verified 2026-11-25.** The product frontend is the root-level Angular 22.3 app (standalone,
> zoneless components). The retired Vite/Vue setup and investor deck are removed.

## Canonical locations

| What | Where | Notes |
|------|-------|-------|
| Agent instructions | `AGENTS.md` | Guardrails, commands, architecture |
| Design constitution | `docs/design/charter.md` | Principles + decisions B1–B9 |
| Design system | `docs/design/superior-fusion-design-system.md` | 11-source fusion; tokens in `src/styles.css` |
| Skills (all agents) | `.agents/skills/` | 11 skills (canonical) |
| MCP servers (shared) | `.mcp.json` | better-design, Graphify, sakaniui, systembridge, designlang |
| MCP servers (Kilo) | `.kilo/kilo.jsonc` | playwright, context7 |
| Code graph | `graphify-out/` | Graphify local AST graph; branch snapshots merged for cross-branch queries |
| DSH design engine | `scripts/apt-dsh-tools.mjs` | drives dsh-ui-ux-pro-max offline (see below) |
| Engine (Python) | `engine/` | llm-exec-engine, venv at `engine/.venv/` |

> **Junctions:** `.claude/skills`, `.github/skills`, `.kilo/skills` are Windows junctions pointing to
> `.agents/skills/`. Edit `.agents/skills/`, never the junctions.

## Fast setup (30 seconds)

```bash
# 1. Install frontend deps
npm install

# 2. Local identity prototype (requires Docker Desktop running)
cp .env.example .env
npm run db:local:up
npm run db:migrate
npm start            # API + Angular dev server; http://localhost:4200

# 3. Production build
npm run build

# 4. Test gate
npm test              # Angular unit tests
npm run test:e2e:chromium  # Playwright route smoke tests

# 5. Type check
npm run typecheck

# Stop local PostgreSQL without deleting its volume
npm run db:local:down
```

Run `npm run build` from the repository root; the Angular CLI app is the sole frontend build.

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
