# B24 — Connect as the Exchange Layer

| Field | Value |
|---|---|
| Decision ID | B24 |
| Date | 2026-12-10 |
| Status | Proposed — Foundations 1–3 and the Agent Gateway have a prototype implementation (registry, signed dispatcher, inbound exchange API, connections with a credential vault, class ceilings, human approval and an execution registry, Connect console). Federation, payments and the public verification page are not built. |
| Scope | Connect surface, inbound/outbound integration, payment rails, agent gateway, developer access |
| Decision | Connect is the two-way exchange layer of APT-LABS, presented as five named surfaces: **APT API**, **APT Integration Fabric**, **APT Event Network**, **APT Agent Gateway**, **APT Federation**. All five run on the same kernel commands, mandates and provenance as every workspace write. Connect never bypasses `executeCommand`. Only the first three are built first; the other two grow on their foundation. |
| Relates to | B15 (Connect as outward exchange environment), B18 (task-first navigation — Connect stays contextual), B23 §4.5 (representation on write), B22 (identity), charter A8 (no reputation score, no blockchain prerequisite) |
| Supersedes | The 2026-12-10 working-tree rewrite of Connect as a static "protocol view" (`apps/workspace/src/operate/Connect.tsx`), which deleted the integration host (`src/components/ConnectModule.tsx`) without replacing its operational surface. The four-deal narrative survives as the page's intro, not as its whole. |

## 1. Context and the drift

The last committed direction (mandates, governance, channels, representation on write) is sound: every
action now names the mandate that allowed it. That is the correct foundation for an exchange layer,
because an external party acting on the platform is exactly a mandate holder with a machine identity.

The working-tree rewrite of Connect drifted. It replaced the integration host — a catalogue of sources
with connection state — with a four-part protocol essay. The essay is honest and well-labelled, but it
is documentation. A commercial platform needs Connect to **do** four things the current page cannot:

1. **List and manage connections** — which external systems are wired, in which direction, under which
   credentials, with what health.
2. **Move data out** — webhooks and events to partner systems, with delivery guarantees.
3. **Accept writes in** — an API that partners, schools, counties and suppliers call, scoped and attributed.
4. **Move money** — M-PESA, cards, bank, and cross-border rails, because the charter's investment and
   procurement flows end in settlement.

The deleted `ConnectModule.tsx` was already the start of (1). `outbox_events`, `connect_dispatch_webhook`,
`channel_outbox` and `channels.ts` are already the start of (2) and the messaging leg of (4). Nothing in
the tree implements (3). `integrations.ts` correctly lists Daraja as "payments, not data — sandbox free,
production needs a live shortcode": payments were always intended here.

## 2. The five surfaces, and the order they are proven

A product that aims to be connective infrastructure must not try to own every system. APT-LABS
becomes the layer that lets systems cooperate: anything able to communicate digitally gets a
defined, secure, documented way in, and anything APT-LABS is authorised to reach is reached through
a governed interface. The five surfaces below are the whole of that claim.

| Surface | Who uses it | What it is | Status |
|---|---|---|---|
| **APT API** | Companies and developers building applications on APT-LABS | Inbound HTTP API: scoped keys, idempotency, rate limits, command validation | Foundation — build first |
| **APT Integration Fabric** | Institutions connecting existing software | Connector registry: each system a row with direction, auth, health | Foundation — build first |
| **APT Event Network** | Systems that publish and respond across boundaries | Outbound dispatcher: signed events, subscriptions, retries, delivery log | Foundation — build first |
| **APT Agent Gateway** | Independent AI agents acting under delegation | Model and agent access with scoped tools, quota, audit | Prototype on the foundation (2026-12-11) |
| **APT Federation** | Independent institutional networks | Inter-network peering: shared records and events across sovereign kernels | Grows on the foundation |

**Build rule (explicit direction, 2026-12-10):** the first implementation proves the API gateway,
the event infrastructure and the connector architecture. Those three establish the foundation on
which the agent gateway and federation grow. Do not build a speculative platform before the three
are proven with real partners and real payloads.

## 3. Decision details

### 3.0 Connect is a console over a registry, with the protocol page as its intro

The workspace navigator is the surface switch: Connect lists Integrations, Catalog, Connections, Tools, Data, Events, API keys and Protocol, and there is no second set of tabs inside the page. Each surface is one file — `operate/Connect.tsx` (shell), `operate/connect/Registry.tsx`, `Catalog.tsx`, `Connections.tsx`, `Tools.tsx`, `Data.tsx`, `Events.tsx`, `Keys.tsx`, `Protocol.tsx`, plus `connect/shared.ts` for the read hook and payload shapes. Each view owns its own reads and its own copy, so a surface is finished and tested alone. The console carries 44–140 words per view; the protocol is the reading, not the landing.

- **The protocol** (today's four deals): why delegation, consent, durable records and refusals exist.
  Kept, as the introduction a partner reads once.
- **The console** (new): the working surface — connectors, keys, webhooks, deliveries, payments,
  the agent gateway and the verification portal.

Evidence labels stay on the console too. A connector is `CONNECTED` only when a read or write path
exists in this process; a logo is never evidence.

### 3.1 APT Integration Fabric — every connector is a record, and every record declares its direction

```
connectors
  id, organisation_id, kind, direction ('in' | 'out' | 'duplex'),
  auth_kind ('api_key' | 'oauth2_client' | 'hmac' | 'none'),
  credential_ref (pointer, never the secret), scopes_json,
  rate_limit_per_min, health ('ok' | 'degraded' | 'unreachable'),
  status ('connected' | 'unconnected' | 'planned'), created_at, updated_at
```

Every inbound call carries a credential bound to a connector row. The connector row carries the
organisation. The organisation carries the mandate that the call acts under. That chain is the whole
authorization model, and it is the same one the workspace already uses.

### 3.2 APT Event Network — one dispatcher, signed deliveries, visible attempts

The existing `outbox_events` table and `connect_dispatch_webhook` command become a real dispatcher:

- Subscriptions: `webhook_subscriptions (connector_id, event_type, endpoint_url, secret_hash, active)`.
- Delivery: outbox row → dispatcher → HTTPS POST with `X-APT-Signature: t=<unix>,v1=<HMAC-SHA256(t.body)>`.
- Retries: exponential backoff (1s, 5s, 30s, 5m, 1h), max 8 attempts, then `dead_letter`.
- Every attempt is a row: status, response code, duration, next attempt. The console shows the log;
  a failed delivery is visible, never silent.
- Replay: an operator with the dispatch mandate may re-send one event. Replay creates a new attempt
  row; it never edits history.

Event names are versioned and owned by the kernel: `undertaking.created`, `commitment.bound`,
`claim.submitted`, `claim.delivered`, `decision.recorded`, `payment.settled`, `mandate.granted`,
`mandate.revoked`. The payload is the command result plus the provenance entry id — a partner can
verify the chain from the entry, not from our word.

### 3.3 APT API — keys, idempotency, rate limits, no raw SQL

Partners write through the same command path as the browser:

```
POST /api/exchange/v1/:command      (Authorization: Bearer <key>)
Idempotency-Key: <uuid>
```

- Keys: generated server-side, shown once, stored as `sha256(key)` with a prefix for display.
  `api_keys (id, connector_id, prefix, hash, scopes_json, created_at, revoked_at, last_used_at)`.
- Resolution: key → connector → organisation → mandate. No mandate, no call (`403 MANDATE_REQUIRED`).
- Every call runs `executeCommand` with the resolved actor and `representation`. The command's own
  validation and provenance entry apply unchanged.
- Idempotency: the `idempotency_keys` table is honoured; a repeated key returns the first result.
- Rate limit: per connector, token bucket in-process for the prototype; the contract stays the same
  under a Redis or Postgres-backed limiter later.
- Scopes: a key may call only the commands its mandate covers. The allow-list is data, not code.

### 3.4 Payments: money in, money out, no token

| Rail | Direction | Mechanism | Evidence |
|---|---|---|---|
| M-PESA (Daraja) | in + out | STK Push (C2B) for payment in; B2C for payouts; validation/confirmation callbacks map to `payment.settled` / `payment.failed` | API exists, sandbox free, production needs a shortcode. Unbuilt here. |
| Cards / bank | in + out | Licensed PSP (Stripe, Flutterwave, Paystack or M-PESA partner) — APT-LABS never stores card data | Unbuilt. PSP terms govern. |
| Stablecoin (USDC) | in + out | Licensed processor only; KYC/AML at the processor | Unbuilt. Never a participation prerequisite (A8). |
| Bitcoin / Lightning | in + out | Non-custodial processor (e.g. BTCPay Server) or exchange payout | Unbuilt. Never a participation prerequisite (A8). |

Rules that do not bend:

- A payment is a `wallet_movement` row plus a provenance entry; it is never a balance edited in place.
- The pilot token ledger (`wallet.ts`) stays separate and unreachable from money. No rail may convert it.
- Every inbound payment callback is signature-verified, idempotent by provider reference, and attributed
  to the connector that received it. A callback is an assertion by the provider, checked against the
  provider's own API before it becomes a settled movement.
- Investment pledges release on a verified outcome (charter's investment module). The rail moves money;
  the outcome gate is a kernel command, not a PSP setting.

### 3.5 APT Agent Gateway — the model is a connector too

`server/agent.ts` already treats the provider as a server-held secret with an allow-list of read tools.
Connect owns its configuration as a connector row (`kind: 'model'`), which gives it the same health,
quota and audit story as every other external system. Agent writes stay refused until B23 §4.8's
approval step exists. The agent gateway is: key in the process, tools by name, every call attributed
to the person's mandate, spend metered per connector.

**As built (prototype, 2026-12-11).** One canonical connection entity and one vault:
`server/connections.ts` (identity classes personal/institutional/machine, credential material behind a
reference and a fingerprint, scope list and class ceiling, lifecycle, audit, sync runs and mappings),
`server/adapters.ts` (adapter methods — no method mandatory, an unwired method is a refusal with a
reason — and the catalog with its evidence labels), `server/gateway.ts` (discovery filtered before it
is shown; every call re-checks connection, owner, scopes and class here; a consequential action opens
an approval row and a human other than the requester decides; every call lands in
`connect_tool_calls`), and `server/ktda.ts` (the first real-world target written as a contract, proven
against a sample drop file). The console surfaces are the Catalog, Connections, Tools and Data views.
Agent identity (`actorKind: 'agent'`), quota and spend metering remain TARGET.

### 3.6 Verification portal: the second party needs a page

`GET /api/claims/:id/vc-bundle` and `POST /api/vc/verify` exist. Connect serves the pages around them:

- A public verify page: paste or upload a bundle, get a verdict, no account required.
- A sandbox: a sample bundle and a sample failure, so a partner can test before trusting.
- A bundle history per claim for the issuing organisation.

### 3.7 APT Federation — peering between sovereign kernels (growth)

A federation is not a shared database. Two APT-LABS instances (or an APT-LABS instance and an
independent institutional network) exchange through the same three foundations: a connector row per
peer, signed events in both directions, and an inbound API scoped to the peer's mandate. Records
stay sovereign: a federated read returns a signed bundle and its provenance, never a remote row
that this kernel then pretends to own. Federation ships only after the API, event and connector
foundations are proven — the peering contract is written on top of them, not beside them.

### 3.8 Developer access is a first-class surface

- API reference generated from the command allow-list, not hand-written prose.
- A sandbox environment with seeded data and a test key, separate from production keys.
- A webhook tester that shows the exact signed request and expects a 2xx.
- Status: connector health, delivery lag, last error. The console shows what is broken before a partner
  reports it.

## 4. UI plan (shadcn/ui, themed to the workspace design system)

The console is built from shadcn/ui components copied into `apps/workspace/src/components/ui/`, themed
with the existing warm-monochrome variables so it reads as the same product. The protocol page keeps its
custom CSS; the console uses the primitives because tables, dialogs and forms need correct focus,
keyboard and ARIA behaviour that hand-rolled markup keeps getting wrong.

| Surface | Components |
|---|---|
| Connector registry | `Table` + `Badge` (direction, health) + `Dialog` (connect flow, auth-specific fields) |
| Webhook log | `Table` + `Virtuoso` for long logs + `Dialog` for one payload |
| API keys | `Dialog` with one-time reveal and copy, `AlertDialog` for revoke |
| Payment rail | `Tabs` per rail, `Form` (react-hook-form + `Input`/`Label`), `Dialog` confirmation |
| Verification portal | `Card` + `Badge` verdict, file drop with `Input type=file` |
| Global | `cmdk` command menu, Sonner toasts, `clsx`/`cva` for variants |

Palette: bone canvas, hairline borders, pastel badges — VERIFIED pale green, PLANNED pale yellow,
UNREACHABLE pale red. No shadows, no gradients, no pill buttons.

## 5. Alternatives considered

- **An iPaaS (n8n, Zapier) as the exchange layer.** Rejected as the authority: the provenance chain must
  name every actor and mandate, and a workflow tool would write outside the kernel. n8n stays a possible
  internal tool for scheduled pulls, never the write path.
- **Per-integration route handlers.** Rejected: every new partner would repeat authentication,
  idempotency, scoping and audit. The registry makes each connector a row, not a code branch.
- **Direct kernel access for partners.** Rejected outright: no external caller gets a database handle.
- **Keep the protocol page as Connect's whole.** Rejected: it documents the exchange without providing it.

## 6. Sequencing — prove the three foundations, then grow

**Step 0 — done (2026-12-10).** The Connect page is a console with four views: Integrations, Events,
API keys, Protocol. The registry carries `direction` (`in` / `out` / `duplex`), `health` (`ok` /
`unknown` / `unreachable`) and `group` (`government` / `school` / `external` / `payments`) per source.
The protocol essay remains as the reading behind the console. A source is never shown green because
it is listed; only a probe that ran can set `ok`.

**Foundation 1 — APT Integration Fabric — prototype implemented.** `server/connect.ts` seeds the
registry from the integration catalogue, lists it, and records a real probe of the one wired source
(UN SDG Kenya). `GET /api/connect/connectors`, `POST /api/connect/connectors/:id/check`.

**Foundation 2 — APT Event Network — prototype implemented.** Subscriptions are records; delivery is
an HMAC-signed POST (`X-APT-Signature: t=…,v1=…`); every attempt is stored with its response code or
its error; the outbox is marked delivered only on a 2xx; replay is explicit. Dispatch is
operator-triggered (`POST /api/connect/dispatch`) — no timer loop, because one instance without a
lease would double-send. Exponential backoff and a dead-letter state after eight attempts are in
`dispatchOutbox`; the scheduling of attempts is the remaining work.

**Foundation 3 — APT API — prototype implemented.** `POST /api/exchange/v1/:command` verifies a
hashed `aptk_` key, resolves the minting person's live mandate, refuses without one, rate-limits at
60 calls a minute per key, and runs the command through `executeCommand` with `representation`. The
key is never an actor. Keys are minted in the console and shown once.

Evidence: `server/connect.test.ts` (12 tests) covers seeding, hashed keys, revocation codes,
signature verification, delivery success and failure, and subscription refusals. `server/gateway.test.ts`
(20 tests) covers identity classes, the vault, filtered discovery, execution, the human approval gate
and lineage. The browser suite proves the console opens and reads the registry, and walks the gateway
journey — open a connection from the console, run a tool, read the run lineage (`tests/workspace.spec.ts`).

**Growth — APT Agent Gateway — prototype implemented (2026-12-11).** Connections with identity
classes, a credential vault with fingerprinted rotation, scope and class ceilings, discovery filtered
before display, a human approval gate on consequential tools, and an execution registry — with the
KTDA drop-file fixture as the first arrangement. Agent attribution, quota and spend metering remain
TARGET. Agent kernel writes through the model stay refused until B23 §4.8's approval step exists.

**Growth — APT Federation.** Peer connectors, signed cross-network events, sovereign record bundles.

**Growth — payments and verification.** Daraja sandbox → production shortcode, then other rails; the
public verification portal and developer docs.

Each step is independently shippable and leaves the console honest: a surface not shipped shows
`PLANNED`, never a dead control.

## 6. Consequences

- Connect becomes the most security-sensitive surface in the workspace. Every inbound route is a new
  attack surface; the mandate chain, hashed keys, HMAC verification and idempotency are the minimum,
  not a hardening pass to add later.
- The console needs tenant scoping. Today `GET /api/channels` returns the whole prototype register; the
  console must not ship on that read. Organisation scoping is a prerequisite for step 0's live counts.
- The protocol page's legacy tab shim (`DEAL_FOR_TAB`) disappears once the console owns its own route.
- A partner can verify a record without trusting APT-LABS. That is the commercial claim this layer exists
  to make true.
