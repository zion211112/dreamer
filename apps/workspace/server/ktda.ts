/**
 * KTDA — the first real-world integration target, written as a contract.
 *
 * Nothing here claims KTDA publishes an API. It does not, as far as this build
 * knows. What is claimed is narrower and checkable:
 *
 *   The arrangement  A signed institutional data agreement, approved by a named
 *                    person with a mandate, before any read.
 *   The transport    A signed drop folder for files, or an approved private
 *                    gateway when KTDA can offer one. Both are adapter methods
 *                    this kernel already models.
 *   The authority    KTDA stays the source of truth for its own records. We map
 *                    and cite; we never write back and never restate a number
 *                    as our own.
 *   The scope        Batches and laboratory lots are the sample layout. Grower
 *                    records are personal data and need a separate lawful basis;
 *                    they are deliberately absent from the fixture.
 *
 * The fixture is a sample layout, not KTDA data. It exists so the mapping, the
 * duplicate guard, the lineage and the approval gate can be proven today.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { KernelStore } from './db/kernel/store.js';
import { ConnectionError, finishSyncRun, recordMapping, startSyncRun, type Connection } from './connections.js';
import type { GatewayActor, ToolExecutor } from './gateway.js';
import { executeCommand } from './engine.js';

export interface KtdaDomain {
  id: string;
  label: string;
  fields: string[];
  /** Whether this domain carries personal data, and so needs its own basis. */
  personal: boolean;
  inSample: boolean;
}

export const KTDA_CONTRACT = {
  provider: 'Kenya Tea Development Agency',
  publicApi: false,
  arrangement: 'signed institutional data agreement, approved by a mandate holder',
  transports: ['file', 'gateway'] as const,
  writeBack: false,
  domains: [
    { id: 'batches', label: 'Production batches', fields: ['batch_ref', 'factory', 'week', 'green_leaf_kg', 'made_tea_kg', 'harvested_at'], personal: false, inSample: true },
    { id: 'laboratory', label: 'Laboratory measurements', fields: ['lab_lot', 'moisture_pct', 'infusion_grade'], personal: false, inSample: true },
    { id: 'processing', label: 'Processing and quality records', fields: ['factory', 'week', 'made_tea_kg', 'infusion_grade'], personal: false, inSample: true },
    { id: 'growers', label: 'Grower information', fields: ['grower_ref', 'delivery', 'payment'], personal: true, inSample: false },
    { id: 'technical', label: 'Technical documentation', fields: ['document_ref', 'title', 'revision'], personal: false, inSample: false },
  ] satisfies KtdaDomain[],
} as const;

/** The bundled sample layout. An operator may point at a real drop file. */
const FIXTURE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'ktda-batches-2026-11.csv');

export function ktdaSamplePath(): string {
  return FIXTURE;
}

export interface KtdaRow {
  batchRef: string;
  factory: string;
  week: string;
  greenLeafKg: number;
  madeTeaKg: number;
  moisturePct: number;
  infusionGrade: string;
  labLot: string;
  harvestedAt: string;
}

function num(value: string | undefined): number {
  const parsed = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Read the drop file. A missing or malformed file is a refusal with a reason:
 * an empty result must never look like a clean read.
 */
export async function readKtdaFile(file: string = ktdaSamplePath()): Promise<{ rows: KtdaRow[]; source: string; readAt: string }> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    throw new ConnectionError('CREDENTIAL_MISSING', 404, `The drop file is not readable: ${path.basename(file)}`);
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length);
  const header = (lines.shift() ?? '').split(',').map((cell) => cell.trim());
  if (!header.includes('batch_ref')) {
    throw new ConnectionError('INVALID_INPUT', 422, 'The drop file has no batch_ref column.');
  }
  const rows = lines.map<KtdaRow>((line) => {
    const cells = line.split(',');
    const at = (name: string) => cells[header.indexOf(name)]?.trim() ?? '';
    return {
      batchRef: at('batch_ref'),
      factory: at('factory'),
      week: at('week'),
      greenLeafKg: num(at('green_leaf_kg')),
      madeTeaKg: num(at('made_tea_kg')),
      moisturePct: num(at('moisture_pct')),
      infusionGrade: at('infusion_grade'),
      labLot: at('lab_lot'),
      harvestedAt: at('harvested_at'),
    };
  });
  const bad = rows.filter((row) => !row.batchRef);
  if (bad.length) {
    throw new ConnectionError('INVALID_INPUT', 422, bad.length + ' rows have no batch_ref.');
  }
  return { rows, source: path.basename(file), readAt: new Date().toISOString() };
}

/** A stable citation for one batch, so a record can point at it later. */
export function ktdaRef(row: KtdaRow): string {
  return `ktda:${row.batchRef}@${row.harvestedAt || 'undated'}`;
}

/* ---------- executors ---------- */

interface ReadOutcome {
  connection: Connection;
  rows: KtdaRow[];
  source: string;
  readAt: string;
  runId: string;
  duplicates: number;
}

/**
 * One read of the drop file, recorded as a sync run. The run carries the row
 * counts and the cursor, so a later view can say when this was last read and
 * what came back, without asking the source again.
 */
async function readBatches(context: { db: KernelStore; connection: Connection; args: Record<string, unknown> }): Promise<ReadOutcome> {
  const { db, connection, args } = context;
  const requested = typeof args.file === 'string' && args.file.trim() ? args.file.trim() : ktdaSamplePath();
  const run = await startSyncRun(db, {
    connectionId: connection.id,
    toolId: 'ktda.batches.read',
    cursorBefore: connection.syncCursor,
    note: path.basename(requested),
  });
  try {
    const { rows, source, readAt } = await readKtdaFile(requested);
    const seen = new Set<string>();
    let duplicates = 0;
    for (const row of rows) {
      if (seen.has(row.batchRef)) duplicates += 1;
      seen.add(row.batchRef);
    }
    await finishSyncRun(db, run.id, {
      status: 'ok',
      rowsRead: rows.length,
      rowsNew: seen.size,
      rowsDuplicate: duplicates,
      rowsConflict: 0,
      cursorAfter: readAt,
    });
    return { connection, rows, source, readAt, runId: run.id, duplicates };
  } catch (err) {
    await finishSyncRun(db, run.id, {
      status: 'failed',
      rowsRead: 0,
      rowsNew: 0,
      rowsDuplicate: 0,
      rowsConflict: 0,
      note: err instanceof Error ? err.message : 'the read failed',
    });
    throw err;
  }
}

export function ktdaExecutors(): Record<string, ToolExecutor> {
  return {
    'ktda.batches.read': async (context) => {
      const read = await readBatches(context);
      return {
        result: {
          provider: KTDA_CONTRACT.provider,
          source: read.source,
          readAt: read.readAt,
          runId: read.runId,
          duplicates: read.duplicates,
          writeBack: KTDA_CONTRACT.writeBack,
          rows: read.rows.map((row) => ({ ref: ktdaRef(row), ...row })),
        },
        resultRef: read.runId,
      };
    },

    'ktda.laboratory.read': async (context) => {
      const read = await readBatches(context);
      // Only the permitted columns: the quality and laboratory fields.
      return {
        result: {
          provider: KTDA_CONTRACT.provider,
          source: read.source,
          readAt: read.readAt,
          domain: 'laboratory',
          lots: read.rows.map((row) => ({
            labLot: row.labLot,
            batchRef: row.batchRef,
            factory: row.factory,
            moisturePct: row.moisturePct,
            infusionGrade: row.infusionGrade,
          })),
        },
        resultRef: read.runId,
      };
    },

    'ktda.investigation.draft': async (context) => {
      const read = await readBatches(context);
      const factory = String(context.args.factory ?? read.rows[0]?.factory ?? 'unassigned');
      const week = String(context.args.week ?? read.rows[0]?.week ?? 'unassigned');
      const cited = read.rows.filter((row) => row.factory === factory);
      return {
        // A draft writes nothing. It shows what an approval would carry.
        result: {
          writes: false,
          title: `Tea quality review: ${factory} ${week}`,
          description: draftDescription(factory, week, cited, read),
          citations: cited.map(ktdaRef),
          domain: 'batches',
        },
        resultRef: null,
      };
    },

    'ktda.investigation.open': async (context) => {
      const read = await readBatches(context);
      const { db, actor, connection } = context;
      if (!actor.actorId) {
        throw new ConnectionError('OWNER_KIND_DENIED', 403, 'This session holds no kernel actor, so it cannot open a record.');
      }
      const factory = String(context.args.factory ?? read.rows[0]?.factory ?? 'unassigned');
      const week = String(context.args.week ?? read.rows[0]?.week ?? 'unassigned');
      const cited = read.rows.filter((row) => row.factory === factory);
      if (cited.length === 0) {
        throw new ConnectionError('INVALID_INPUT', 422, `No permitted batch matches ${factory}.`);
      }
      const organisation =
        actor.organisations.find((org) => org.organisationId === String(context.args.organisationId ?? '')) ??
        actor.organisations[0];
      if (!organisation) {
        throw new ConnectionError('OWNER_KIND_DENIED', 403, 'An investigation needs an organisation mandate.');
      }

      const outcome = (await executeCommand(db, {
        actorId: actor.actorId,
        command: 'submit_intention',
        payload: {
          title: `Tea quality review: ${factory} ${week}`,
          description: draftDescription(factory, week, cited, read),
          location: 'Kirinyaga County',
          domainPackId: 'pack/facilities-maintenance',
          observedAt: read.readAt,
        },
        idempotencyKey: context.approvalId ? `ktda-${context.approvalId}` : undefined,
        representation: { organisationId: organisation.organisationId, mandateId: organisation.mandateId },
      })) as { intentionId?: string; code?: string };

      const intentionId = String(outcome?.intentionId ?? outcome?.code ?? '');
      for (const row of cited) {
        await recordMapping(db, {
          connectionId: connection.id,
          externalRef: row.batchRef,
          externalTs: row.harvestedAt,
          internalEntity: 'intention',
          internalRef: intentionId,
          retrievedAt: read.readAt,
        });
      }
      return {
        result: {
          intentionId,
          code: outcome?.code ?? null,
          citations: cited.map(ktdaRef),
          connectionId: connection.id,
          readAt: read.readAt,
        },
        resultRef: intentionId || null,
      };
    },
  };
}

/** The citation block every draft and every opened record carries. */
function draftDescription(factory: string, week: string, rows: KtdaRow[], read: ReadOutcome): string {
  const leaf = rows.reduce((sum, row) => sum + row.greenLeafKg, 0);
  const made = rows.reduce((sum, row) => sum + row.madeTeaKg, 0);
  const moisture = rows.length ? rows.reduce((sum, row) => sum + row.moisturePct, 0) / rows.length : 0;
  return [
    `Factory ${factory}, week ${week}. ${rows.length} batches read from the signed drop file.`,
    `Green leaf ${leaf.toFixed(1)} kg, made tea ${made.toFixed(1)} kg, mean moisture ${moisture.toFixed(2)}%.`,
    `Source: ${read.source}, read at ${read.readAt}, connection ${read.connection.id}.`,
    `Citations: ${rows.map(ktdaRef).join(' ')}.`,
    'KTDA remains the authority for these records. APT-LABS holds the mapping only.',
  ].join(' ');
}