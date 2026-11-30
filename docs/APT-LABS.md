# APT-LABS — the model, minimal and complete

This is the shortest true description of the product. If another document disagrees with this
one and is not a decision record, this one wins. Decisions live in `docs/decisions/`; the
constitution lives in `docs/design/charter.md`; the domain vocabulary lives in
`docs/ontology.md`. Those three plus this page are the entire documentation set.

## Thesis

Productive capacity already exists everywhere and is wasted because it is invisible, disconnected,
ungoverned, and extracted. APT-LABS makes it **visible, connectable, governable, locally retained,
and cumulative**.

Not a social network, not a marketplace, not a dashboard over other people's data. It is
infrastructure for making work legible and its outcomes durable.

## Six structures

Everything in the domain is one of these. If a feature does not touch one of them, it is not core.

| Structure | What it is | Exists to answer |
|---|---|---|
| **Actor** | A person, crew, institution, or agent that can hold and exercise capacity | Who can do this? |
| **Undertaking** | A bounded piece of productive work with an intent and an owner | What are we making? |
| **Commitment** | A promise by an actor to deliver part of an undertaking | Who owes what, to whom, by when? |
| **Claim** | An assertion about reality, including "this was delivered" | What is said to be true? |
| **Evidence** | What stands behind a claim, with a standing | How do we know? |
| **Record** | The durable, append-only trace of what happened | What actually happened? |

The loop that binds them: **intent → commitment → work → claim → evidence → settlement → record**.
Value and authority move only along that loop, and only forward.

## The one hard rule

**Claims without evidence do not settle.** Everything else — matching, forecasting, capital,
credentials — is downstream of that gate. This is why the product is about evidence standing and
not about reputation scores.

Corollaries:

- No universal reputation score. Standing is per claim, per domain, per verifier.
- No blockchain prerequisite. Durability comes from records, not consensus theatre.
- Evidence states are explicit and mutually exclusive: `authority`, `verified`, `provisional`,
  `contested`, `breach`, `federated`, `neutral`. Colour is semantics, never decoration.

## Surfaces

Task-first navigation (B18). Four primary contexts, everything else is contextual:

**Today** (what needs you now) · **My work** (undertakings and commitments you own) ·
**Community** (needs, offers, opportunities) · **Records** (canon, annals, roll).

Contextual capabilities stay reachable but are not primary: Network, Workbench, Intelligence,
Studio (workflow/ontology/authority configuration), Connect (interop, capital rail, VC verifier).

## What is real today

| Layer | Status |
|---|---|
| Client | **VERIFIED** — React 19 + TypeScript + Vite + Tailwind utilities, renders Today from the API |
| API | **VERIFIED** — Express 5, 10 routes, bootstrap + command execution + evidence bundle |
| Kernel | **PROTOTYPE** — SQLite, actor identity passed by the browser |
| Identity | **TARGET** — B12 requires Better Auth + PostgreSQL/Drizzle; not implemented |
| Tenant isolation | **UNKNOWN** — no evidence; do not claim it |
| Offline field sync | **PLANNED** — B17 accepts the direction, nothing ships it |
| Deployment | **PLANNED** — no production environment exists |

The prototype's seeded actors and browser-supplied `actorId` are demo plumbing. They are not
authorisation. Nothing in the UI should imply otherwise.

## How to judge a change

1. Does it make capacity more **visible, connectable, governable, retained, or cumulative**? If no,
   it is scope, not progress.
2. Does it respect the evidence gate, or does it let a claim settle without standing?
3. Can a person who did the work still prove they did it in a year?
4. Does it add a structure? There are six. Adding a seventh requires a decision record.
