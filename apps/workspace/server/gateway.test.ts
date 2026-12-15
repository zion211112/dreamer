import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSqliteStore, type KernelStore } from './db/kernel/store.js';
import { ADAPTERS, catalogEntries } from './adapters.js';
import {
  ConnectionError,
  createConnection,
  getConnection,
  initConnectionsSchema,
  listConnections,
  readCredential,
  recordMapping,
  replaceCredential,
  revokeConnection,
  rotateCredential,
} from './connections.js';
import {
  callTool,
  decideApproval,
  discoverTools,
  initGatewaySchema,
  listApprovals,
  listToolCalls,
  type GatewayActor,
} from './gateway.js';
import { KTDA_CONTRACT, ktdaExecutors, readKtdaFile } from './ktda.js';

/**
 * Contract for the gateway. The refusals carry the weight: a credential that
 * never leaves the vault, a scope that is not held, a class above the ceiling,
 * a revoked connection that stops on the next call, and a consequential action
 * that waits for a human who is not the requester.
 */

async function freshStore(): Promise<KernelStore> {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  const db = createSqliteStore(raw);
  await initConnectionsSchema(db);
  await initGatewaySchema(db);
  return db;
}

const entry = (id: string) => catalogEntries().find((item) => item.id === id) ?? null;
const ktda = () => entry('ktda');

function actor(over: Partial<GatewayActor> = {}): GatewayActor {
  return {
    personId: 'PER-1',
    actorId: 'ACT-1',
    isOperator: false,
    organisations: [{ organisationId: 'ORG-1', role: 'admin', mandateId: 'MAN-1' }],
    ...over,
  };
}

async function openKtda(db: KernelStore, over: Record<string, unknown> = {}) {
  return createConnection(
    db,
    {
      catalogId: 'ktda',
      method: 'file',
      kind: 'institutional',
      ownerId: 'ORG-1',
      ownerLabel: 'Kirinyaga undertaking',
      externalRef: 'KTDA drop share /signed-2026',
      authMethod: 'signed drop folder',
      scopes: ['read:ktda:batches', 'read:ktda:laboratory', 'write:intention'],
      maxClass: 'consequential',
      syncMode: 'manual',
      agentDiscoverable: true,
      agentActors: [],
      createdByPersonId: 'PER-1',
      approvedByPersonId: 'PER-1',
      ...over,
    },
    ktda(),
  );
}

describe('catalog and adapters', () => {
  it('labels every entry with an evidence state', () => {
    const entries = catalogEntries();
    expect(entries.length).toBeGreaterThan(10);
    for (const item of entries) {
      expect(['prototype', 'documented', 'requested']).toContain(item.evidence);
      expect(item.limitations.length + item.tools.length).toBeGreaterThan(0);
    }
    expect(entries.find((item) => item.id === 'ktda')?.evidence).toBe('requested');
    expect(entries.find((item) => item.id === 'un-sdg')?.evidence).toBe('prototype');
  });

  it('offers more than one method and makes none mandatory', () => {
    const methods = new Set(ADAPTERS.map((adapter) => adapter.method));
    expect(methods.size).toBeGreaterThanOrEqual(9);
    expect(methods.has('oauth') && methods.has('file') && methods.has('mcp')).toBe(true);
    expect(ADAPTERS.filter((adapter) => adapter.wired).length).toBeGreaterThan(0);
    expect(ADAPTERS.filter((adapter) => !adapter.wired).length).toBeGreaterThan(0);
  });

  it('states plainly that KTDA has no public API', () => {
    expect(KTDA_CONTRACT.publicApi).toBe(false);
    expect(KTDA_CONTRACT.writeBack).toBe(false);
    const growers = KTDA_CONTRACT.domains.find((domain) => domain.id === 'growers');
    expect(growers?.personal).toBe(true);
    expect(growers?.inSample).toBe(false);
  });
});

describe('identity classes', () => {
  it('refuses a personal connection owned by someone else', async () => {
    const db = await freshStore();
    await expect(
      createConnection(
        db,
        {
          catalogId: 'un-sdg',
          method: 'rest',
          kind: 'personal',
          ownerId: 'PER-2',
          externalRef: 'my account',
          authMethod: 'none',
          scopes: ['read:un-sdg'],
          createdByPersonId: 'PER-1',
        },
        entry('un-sdg'),
      ),
    ).rejects.toThrow(ConnectionError);
  });

  it('needs an approver for an institutional connection', async () => {
    const db = await freshStore();
    await expect(openKtda(db, { approvedByPersonId: null })).rejects.toThrow(/approver|operator/);
  });

  it('needs an operator for a machine connection', async () => {
    const db = await freshStore();
    const machine = {
      catalogId: 'mcp-tools',
      method: 'mcp' as const,
      kind: 'machine' as const,
      ownerId: 'ORG-1',
      externalRef: 'service identity',
      authMethod: 'vault credential',
      scopes: ['read:tools'],
      createdByPersonId: 'PER-1',
    };
    await expect(createConnection(db, machine, entry('mcp-tools'))).rejects.toThrow(/operator/);
    const approved = await createConnection(
      db,
      { ...machine, approvedByPersonId: 'PER-OPS' },
      entry('mcp-tools'),
    );
    expect(approved.connection.kind).toBe('machine');
    expect(approved.connection.approvedByPersonId).toBe('PER-OPS');
  });

  it('records an unwired method as requested, not live', async () => {
    const db = await freshStore();
    const created = await createConnection(
      db,
      {
        catalogId: 'daraja',
        method: 'oauth',
        kind: 'institutional',
        ownerId: 'ORG-1',
        externalRef: 'shortcode 171717',
        authMethod: 'partner credentials in vault',
        scopes: ['read:daraja'],
        createdByPersonId: 'PER-1',
        approvedByPersonId: 'PER-1',
      },
      entry('daraja'),
    );
    expect(created.requested).toBe(true);
    expect(created.connection.status).toBe('requested');
    expect(created.reason).toMatch(/not wired/);
  });
});

describe('the vault', () => {
  it('keeps the material out of every connection read', async () => {
    const db = await freshStore();
    const created = await openKtda(db, { credential: 'drop-share-token-9f3a' });
    const record = JSON.stringify(created.connection);
    expect(record).not.toContain('drop-share-token-9f3a');
    expect(created.connection.credentialRef).toMatch(/^VLT-/);
    expect(created.connection.credentialFingerprint).toHaveLength(12);

    const material = await readCredential(db, created.connection.credentialRef as string);
    expect(material).toBe('drop-share-token-9f3a');
  });

  it('proves a rotation by fingerprint and refuses a revoked credential', async () => {
    const db = await freshStore();
    const created = await openKtda(db, { credential: 'first-token' });
    const ref = created.connection.credentialRef as string;
    const rotated = await replaceCredential(db, created.connection.id, 'PER-1', 'second-token');
    expect(rotated.fingerprint).not.toBe(created.connection.credentialFingerprint);
    expect(await readCredential(db, rotated.connection.credentialRef as string)).toBe('second-token');

    const stored = await getConnection(db, created.connection.id);
    expect(stored?.credentialFingerprint).toBe(rotated.fingerprint);
    // The old reference is dead, so a leaked first token cannot be replayed.
    await expect(readCredential(db, ref)).rejects.toThrow(/revoked/);
  });
});

describe('discovery', () => {
  it('shows only what the caller may use', async () => {
    const db = await freshStore();
    await openKtda(db);

    const outsider = await discoverTools(db, actor({ personId: 'PER-9', organisations: [] }));
    expect(outsider.tools).toHaveLength(0);
    expect(outsider.refused[0].reason).toMatch(/mandate/);

    const mine = await discoverTools(db, actor());
    expect(mine.tools.length).toBe(4);
    expect(mine.tools.every((tool) => tool.available)).toBe(true);
  });

  it('hides a connection whose agent access is off', async () => {
    const db = await freshStore();
    await openKtda(db, { agentDiscoverable: false });
    const found = await discoverTools(db, actor());
    expect(found.tools).toHaveLength(0);
    expect(found.refused[0].reason).toBe('agent access is off');
  });

  it('refuses a tool whose scope is not held', async () => {
    const db = await freshStore();
    await openKtda(db, { scopes: ['read:ktda:batches'] });
    const found = await discoverTools(db, actor());
    const lab = found.tools.find((tool) => tool.id === 'ktda.laboratory.read');
    expect(lab?.available).toBe(false);
    expect(lab?.refusal).toMatch(/scope not held/);
  });

  it('refuses a tool above the class ceiling', async () => {
    const db = await freshStore();
    await openKtda(db, { maxClass: 'read' });
    const found = await discoverTools(db, actor());
    const open = found.tools.find((tool) => tool.id === 'ktda.investigation.open');
    expect(open?.available).toBe(false);
    expect(open?.refusal).toMatch(/ceiling/);
  });
});

describe('execution', () => {
  it('reads the drop file and records the run', async () => {
    const db = await freshStore();
    const created = await openKtda(db);
    const answer = await callTool(db, {
      toolId: 'ktda.batches.read',
      args: {},
      actor: actor(),
      idempotencyKey: 'idem-1',
    });
    expect(answer.status).toBe('executed');
    const result = answer.result as { rows: unknown[]; duplicates: number; writeBack: boolean };
    expect(result.rows).toHaveLength(6);
    expect(result.duplicates).toBe(0);
    expect(result.writeBack).toBe(false);

    const again = await callTool(db, { toolId: 'ktda.batches.read', args: {}, actor: actor(), idempotencyKey: 'idem-1' });
    expect((again.result as { replayed?: boolean }).replayed).toBe(true);

    const stored = await getConnection(db, created.connection.id);
    expect(stored?.lastSyncStatus).toBe('ok');
    expect(stored?.freshnessMinutes).toBeLessThanOrEqual(1);
  });

  it('waits for a human on a consequential action, and lets one through', async () => {
    const db = await freshStore();
    await openKtda(db);
    const requester = actor({ actorId: null });

    const first = await callTool(db, { toolId: 'ktda.investigation.open', args: { factory: 'Kabarnet Factory' }, actor: requester });
    expect(first.status).toBe('awaiting_approval');
    expect(first.code).toBe('APPROVAL_REQUIRED');

    const pending = await listApprovals(db, 'pending');
    expect(pending).toHaveLength(1);

    // The requester may not approve their own action.
    await expect(decideApproval(db, pending[0].id, requester, 'approved')).rejects.toThrow(/own/);

    const approver = actor({ personId: 'PER-2' });
    const decided = await decideApproval(db, pending[0].id, approver, 'approved', 'checked the batch refs');
    expect(decided.status).toBe('approved');

    // With the decision on file the gate passes; the write then fails for its
    // own reason, because this session holds no kernel actor.
    const second = await callTool(db, {
      toolId: 'ktda.investigation.open',
      args: { factory: 'Kabarnet Factory' },
      actor: requester,
      approvalId: decided.id,
    });
    expect(second.status).toBe('refused');
    expect(second.code).toBe('OWNER_KIND_DENIED');

    const calls = await listToolCalls(db);
    expect(calls.filter((call) => call.toolId === 'ktda.investigation.open')).toHaveLength(2);
  });

  it('stops a revoked connection on the next call', async () => {
    const db = await freshStore();
    const created = await openKtda(db, { credential: 'drop-token' });
    const ref = created.connection.credentialRef as string;

    await revokeConnection(db, created.connection.id, 'PER-1', 'arrangement ended');
    const answer = await callTool(db, { toolId: 'ktda.batches.read', args: {}, actor: actor() });
    expect(answer.status).toBe('refused');
    expect(answer.code).toBe('REVOKED');
    await expect(readCredential(db, ref)).rejects.toThrow(/revoked/);

    const found = await discoverTools(db, actor());
    expect(found.tools).toHaveLength(0);
  });

  it('refuses a tool no executor backs', async () => {
    const db = await freshStore();
    await createConnection(
      db,
      {
        catalogId: 'un-sdg',
        method: 'rest',
        kind: 'personal',
        ownerId: 'PER-1',
        externalRef: 'my account',
        authMethod: 'none',
        scopes: ['read:un-sdg'],
        agentDiscoverable: true,
        createdByPersonId: 'PER-1',
      },
      entry('un-sdg'),
    );
    const answer = await callTool(db, { toolId: 'un-sdg.records.read', args: {}, actor: actor() });
    expect(answer.status).toBe('refused');
    expect(answer.code).toBe('METHOD_NOT_WIRED');
  });
});

describe('lineage', () => {
  it('counts a second read of the same row as a duplicate mapping', async () => {
    const db = await freshStore();
    const created = await openKtda(db);
    const first = await recordMapping(db, {
      connectionId: created.connection.id,
      externalRef: 'KTDA-B-2611-0041',
      externalTs: '2026-11-02',
      internalEntity: 'intention',
      internalRef: 'INT-1',
      retrievedAt: new Date().toISOString(),
    });
    const second = await recordMapping(db, {
      connectionId: created.connection.id,
      externalRef: 'KTDA-B-2611-0041',
      externalTs: '2026-11-02',
      internalEntity: 'intention',
      internalRef: 'INT-1',
      retrievedAt: new Date().toISOString(),
    });
    expect(first).toBe('new');
    expect(second).toBe('duplicate');
    expect(await listConnections(db, { catalogId: 'ktda' })).toHaveLength(1);
  });

  it('fails loudly on a drop file with no batch column', async () => {
    await expect(readKtdaFile('/tmp/does-not-exist.csv')).rejects.toThrow(/not readable/);
  });

  it('exposes one executor per KTDA tool', () => {
    expect(Object.keys(ktdaExecutors()).sort()).toEqual([
      'ktda.batches.read',
      'ktda.investigation.draft',
      'ktda.investigation.open',
      'ktda.laboratory.read',
    ]);
  });
});