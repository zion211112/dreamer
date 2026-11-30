# Parallel lanes — operating setup for multi-agent speed

Read `OPERATING_MODEL.md`, `ROLE_CARDS.md`, `QUALITY_GATES.md` first. This file is the
routing table, not a replacement. If they conflict, they govern.

## The gate (one command, ~20 s)

```sh
cd apps/workspace && npx tsc --noEmit && npx vitest run --no-file-parallelism && \
  TEMP="$PWD/.tmp-build" TMPDIR="$PWD/.tmp-build" npm run build
```

Run it before calling anything done. On this Windows host, Vitest workers crash under load —
`--no-file-parallelism` and one spec at a time is the documented workaround, not a config change.

## Lanes — disjoint write scopes, one owner each

| Lane | Owns (write) | Never touches | Ships |
|---|---|---|---|
| **A · Tokens & CSS** | `src/styles/tokens.css`, `workspace.css`, `app.css` | component `.tsx` | one surface's styling per change |
| **B · Surfaces** | one `src/components/*.tsx` at a time | `tokens.css`, other components | one component per change |
| **C · Server & data** | `server/**`, `shared/types.ts` | `src/**` | one route or contract |
| **D · Icons & primitives** | `src/components/icons.tsx`, `scripts/gen-icons.mjs` | `tokens.css` | regenerated icon module |
| **E · Docs & records** | `docs/**`, `AGENTS.md`, `README.md` | all code | one decision or index |

Rules:

1. **One owner per file per task.** Two agents editing `workspace.css` is a merge conflict with
   extra steps — sequence those tasks instead of splitting them.
2. **Lane A changes land alone.** A token edit restyles every surface; bundling it with component
   work makes the visual diff unattributable.
3. **No lane writes across its scope.** The orchestrator merges; workers report.
4. **Every worker gets fresh context** plus: the task, its write scope, the gate command, and the
   current `git rev-parse --short HEAD`. Not the whole conversation.
5. **Evidence is labelled** VERIFIED / PROTOTYPE / TARGET / PLANNED / UNKNOWN in every report.

## Ready-to-run task units (small enough to finish in one pass)

- `BenbenosPilotSurface.test.tsx` worker crash: switch `icons.tsx` to per-icon subpath imports
  (`@phosphor-icons/react/dist/csr/<Name>`), regenerate, run the gate. Lane D.
- Legacy `rgba()` sweep: 24 literals left in `workspace.css` → tokens. Lane A.
- Surface audit: Today, Commons, Network, My work, Records, Studio, Connect at 1440 + 390 with a
  screenshot each. Lane B, read-only findings.
- `React.lazy` per surface: 566 kB single chunk → per-surface split. Lane B.
- npm workspaces consolidation (removes the duplicate `apps/workspace/node_modules`). Lane C.

## Known debt that will bite a new agent

- Two `node_modules` trees exist (repo root + `apps/workspace`). A dependency must be installed in
  the tree that resolves it — Vitest resolves from `apps/workspace`.
- esbuild fails with `Access is denied` on `%TEMP%`; always build with a project-local TEMP.
- **Vite port drift.** When 5173 is taken, Vite silently moves to 5174, then 5175, and says so
  only in its own log line (`Port 5173 is in use, trying another one...`). A preview registered
  against the original port then points at a **dead or hung** instance while HTTP still answers,
  which reads as "the preview will not draw" or makes JS evaluation time out at 10 s. It is not a
  window-focus problem.

  Before registering any preview, assert exactly one listener on the expected port:

  ```sh
  netstat -ano | grep LISTENING | grep -E ":517[0-9] "   # must print ONE line
  ```

  Kill strays with the Windows force-kill idiom — plain `kill` is silently ignored for detached
  Windows processes, so the listener survives and the next boot drifts again:

  ```sh
  MSYS2_ARG_CONV_EXCL='*' taskkill /F /PID <pid>          # NOT kill <pid>
  ```

  Then start one server, confirm `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:5173/`
  returns 200, and only then register the preview with that exact port and PID.
- The Preact-era `settings.json` allowlist and the Graphify MCP both assume the current checkout:
  refresh the graph with `npm run graph:update` after structural moves.
