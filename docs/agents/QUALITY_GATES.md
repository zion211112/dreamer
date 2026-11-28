# APT-LABS — Quality Gates

Completion in this repository is supported by observable criteria and proportionate evidence.
A build that compiles, a file that exists, or a summary alone does not establish behavior. Report
what changed, which checks ran, what they showed, and any remaining gaps.

These gates apply when a task is proposed as complete, when work is integrated, and before
shipping. They do not block every edit (charter B8). `OPERATING_MODEL.md` defines who may act;
`ROLE_CARDS.md` defines where; this document defines what counts as proof.

---

## 1. Claims and evidence

- **A status word is a claim.** "Done", "complete", "fixed", "tested", and "works" carry no
  authority on their own.
- Use `VERIFIED` only for criteria actually checked against current evidence; the person doing the work may run and report that check.
- **A green build proves compilation, not correctness.** A passing test proves the tested path
  under the tested conditions, not general completion.
- **A demo proves a demo.** Demo data is labelled as demo data; it is never evidence of
  production behavior.
- **Evidence carries a label.**

| Label | Meaning | May support |
|-------|---------|-------------|
| `VERIFIED` | Checked against current evidence, with the result recorded | A completed criterion or task |
| `PROTOTYPE` | Exists and runs in a limited or demo scope; not production-ready | Exploration, design feedback |
| `TARGET` | Intended future behavior; not implemented | Planning, acceptance criteria |
| `PLANNED` | Scheduled or designed; work not started | Roadmap |
| `UNKNOWN` | Not established; must not be guessed | An open question |

`TARGET` and `PLANNED` work is never described as delivered. Demo or synthetic data is never
presented as real. `UNKNOWN` is a legitimate answer; a guess labelled `VERIFIED` is not.

---

## 2. Gate sequence

| Gate | Question | Required evidence | Cleared by |
|------|----------|-------------------|------------|
| **G0 — Scope and authorization** | Is the work inside a recorded write scope, with no protected path, new dependency, or architecture change? | Task card with write scope; `git diff --name-only`; authorization record for any exception | Build Director |
| **G1 — Artifact completeness** | Do the claimed outputs exist, contain real content, and avoid placeholders? | File listing with non-zero sizes; placeholder scan; rendered artifact where applicable | Task owner |
| **G2 — Static correctness** | Does the repository type-check and lint under its configured tooling? | `npx tsc --noEmit` output; lint result or an explicit "not configured" record | Task owner |
| **G3 — Tests** | Do the relevant tests pass on the current tree? | `npm test` output; targeted or end-to-end runs where the task requires them | Task owner |
| **G4 — Evidence report** | Are checks and remaining gaps described accurately? | Concise record of commands, observed results, and known gaps | Task owner |
| **G5 — Integration** | Does the merged tree still build and test, and does the final diff stay in scope? | Merged-tree build and test output; final diff review | Build Director |
| **G6 — Release authorization** | Has a human authorized the irreversible action? | Explicit authorization for push, deploy, data deletion, or infrastructure change | Human |

Apply the checks relevant to the task. G5 applies when work is merged; G6 applies only when a
release, deployment, or destructive operation is proposed.

### 2.1 Check tiers — match checks to the size of the change

Running the whole check suite after every small edit is waste, and a process that is expensive
gets skipped. Checks are **tiered by blast radius**; choose the relevant checks for the change.

| Tier | When it applies | Expected checks | Explicitly NOT required |
|------|-----------------|-----------------|--------------------------|
| **T0 — Per edit** | Every individual change an agent makes while working | Read back the file you changed; placeholder scan on **touched files only**; `git diff --name-only` stays in scope | Full test suite, full type check, build |
| **T1 — Per task** | When a task's own work is complete | Targeted tests for the touched modules (`npx vitest run <path>`); `npx tsc --noEmit` | Full suite, build |
| **T2 — Integration** | Before merge / at a lifecycle gate | Full `npm test`, full `npx tsc --noEmit`, `npm run build`, full scope review | — |
| **T3 — Release** | Irreversible action proposed | T2 plus human authorization (G6) | — |

Rules for applying tiers:

- **Escalate checks with blast radius.** If a T0 change touches a shared contract, a schema, a public interface, or more than one module, use T2 checks.
- **Targeted tests are scoped evidence.** A T1 targeted pass supports only exercised criteria; run the full suite at T2 when integration is in scope. Record which tier produced each result.
- **Never claim a tier you did not run.** Do not present a T1 run as a T2 result.
- **Report the checks actually run.** Tiering reduces redundant commands; it does not justify overstating results.
- **Docs-only and instruction-only changes** need T0 plus a read-back; they do not require a full product suite.


---

## 3. Evidence and checks

### 3.1 Optional task summary

For complex tasks, a concise handoff can help another person review the work. It is optional and
is not a prerequisite to completion. A separate review is also optional.

### 3.2 Useful summary fields

A task summary may include these fields:

| Field | Content |
|-------|---------|
| `claimed_outputs` | Exact repository paths or URLs produced or changed |
| `completion_criteria` | Numbered, observable, binary conditions that define done |
| `proof_references` | Commands, paths, or artifacts that show the result for each criterion |

Illustrative shape only — not an execution record:

```json
{
  "claimed_outputs": ["src/lib/ontology/types.ts"],
  "completion_criteria": [
    "Person and Asset remain distinct exported types",
    "The distinction is covered in src/lib/ontology/types.test.ts"
  ],
  "proof_references": ["src/lib/ontology/types.ts", "src/lib/ontology/types.test.ts"]
}
```

Prefer observable criteria. For behavior that cannot be checked in the current environment,
report that limitation as a gap.

### 3.3 Checks to consider

Choose checks that match the scope and risk of the task:

1. **Run the proof where practical.** Do not present pasted output, screenshots of terminal text, or a summary as a command result unless the check actually ran.
2. **File existence and content.** Each claimed output exists and is non-empty. A zero-byte file,
   a stub, or a missing path fails the criterion.
3. **Placeholder scan.** Search each claimed output for `TODO`, `TBD`, `FIXME`, `[INSERT]`, and
   obvious stubs. A match fails unless the task explicitly permits a tracked placeholder and the
   criterion says so.
4. **Compile.** Run the relevant type check; report diagnostics.
5. **Lint.** Run the configured linter if one exists; if none is configured, note that it is unavailable.
6. **Tests.** Run the relevant unit/integration tests. A skipped or filtered suite is not a full pass; report exactly what ran.
7. **Build.** Run the relevant production build and report its result. Report failures; do not waive them silently.
8. **Scope.** Compare `git diff --name-only` against the task scope. Preserve unrelated edits and report any out-of-scope changes.
9. **Evidence labels.** Confirm that `TARGET`, `PLANNED`, and `PROTOTYPE` work is labelled and not
   described as delivered; confirm demo data is labelled.
10. **Security and blast radius.** Check that no secret, token, credential, live endpoint, or destructive command was introduced, and that no production data or infrastructure is touched.
11. **Record results.** Note the command or path and observed result in a concise summary or ledger, as appropriate.

### 3.4 Repository commands

| Check | Command | Pass condition |
|-------|---------|----------------|
| Type check | `npx tsc --noEmit` | Exit 0, no diagnostics |
| Unit tests | `npm test` | Exit 0, every test passes |
| Targeted tests | `npx vitest run <path>` | Exit 0; supports a criterion but does not replace the full suite |
| Build | `npm run build` | Exit 0, no TypeScript or build errors, `dist/` produced |
| Placeholder scan | `git grep -n -E 'TODO\|TBD\|FIXME\|\[INSERT\]' -- <claimed paths>` | No matches (exit 1 with no output is the expected clean result) |
| Scope check | `git diff --name-only <base>...HEAD` | Every path is inside the recorded write scope |

Run commands from the repository root. Record the exact command and result where relevant; do not
claim checks that were skipped, filtered, blocked, or unavailable.

---

## 4. Evidence ledger

For complex changes, an evidence ledger can be a useful durable record. It is optional; the task
owner may record relevant checks in the normal task summary.

| criterion | evidence command/path | observed result | verdict (PASS/FAIL/UNVERIFIED) | timestamp |
|-----------|-----------------------|-----------------|--------------------------------|-----------|
| Type check clean | `npx tsc --noEmit` | Exit 0, no diagnostics | PASS | `YYYY-MM-DDThh:mm:ssZ` |
| Unit suite green | `npm test` | Exit 0, all tests pass | PASS | `YYYY-MM-DDThh:mm:ssZ` |
| No placeholders in claimed files | Scan of `src/lib/...` | No matches for TODO/TBD/FIXME/[INSERT] | PASS | `YYYY-MM-DDThh:mm:ssZ` |
| Lint clean | Configured linter | No linter configured in `package.json` | UNVERIFIED | `YYYY-MM-DDThh:mm:ssZ` |

*Illustrative format only. The example is not an execution record; a real ledger records actual
observations, exit codes, and run timestamps.*

Ledger rules:

1. **One row per criterion.** Do not batch multiple criteria into one row.
2. **Evidence is reproducible.** A command plus its output, or a path plus what was inspected.
3. **Observed result is factual.** Record exit codes and output, not an interpretation.
4. **Unrun is not passed.** State plainly when a check is unavailable or has not been run.
5. **Timestamp is when the check ran**, in ISO 8601 UTC.
6. **The record names relevant tree context** (branch and commit) when it helps reproduce results.
7. **No secrets, credentials, personal data, or production identifiers** appear in evidence.
8. **Append, do not overwrite.** A re-run adds rows; it does not erase the earlier verdict.

---

## 5. Prohibitions

No agent may do any of the following without explicit human authorization:

- Push to a remote, or open or merge a merge request against a protected branch.
- Deploy, publish, promote, or release any build.
- Delete important data, records, seeds, migrations, or user-owned files.
- Modify production infrastructure, live Supabase projects, live n8n workflows, or
  environment/credential stores.

No agent may do any of the following at all:

- Fabricate evidence, timestamps, command output, or test results.
- Mark a task done on a green build alone or while known criteria remain unchecked; report those gaps.
- Present `TARGET`, `PLANNED`, or `PROTOTYPE` work as delivered functionality.
- Present demo or synthetic data as real data.
- Weaken, skip, or rewrite a test to make a failure pass without a changed acceptance criterion.
- Hide a known failure, blocker, or out-of-scope edit.
- Put secrets or credentials in code, evidence, task comments, or logs.

A prohibited action is a freeze condition: stop, preserve the current state, and escalate.

---

## 6. Failure handling

1. **Fix failures deliberately.** Use failing checks to guide the next change; report unresolved failures and blockers.
2. **Regressions reopen work.** A change that breaks earlier behavior requires a fix or an explicit gap; do not silently absorb it.
3. **Defects are recorded, not whispered.** A defect found during implementation or review should be recorded with the task that exposed it.
4. **Integration failure matters.** If the merged tree does not build or test, report the result and address it before claiming integration success.

---

## 7. Document map

| Document | Answers |
|----------|---------|
| `AGENTS.md` | Stack, commands, repository layout, mechanical rules |
| `docs/design/charter.md` | Enduring principles and mutable decisions |
| `docs/ontology.md` | What APT-LABS is and how it thinks |
| `docs/agents/OPERATING_MODEL.md` | Roles, decomposition, write scopes, budgets |
| `docs/agents/ROLE_CARDS.md` | Per-role boundary contracts and path ownership |
| `docs/agents/QUALITY_GATES.md` | This document: checks, evidence, and release authorization |
