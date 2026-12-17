import type { BootstrapPayload, KnowledgeRecord, VisibilityScope, WorkOpportunity } from '../../shared/types.js';

/**
 * Optimistic commit — a pure, honest preview of a governed write.
 *
 * The rule is honesty over theater: only commands whose local effect is fully
 * known get a preview. A published lesson is prepended to institutional
 * memory; a claimed opportunity is marked claimed by the session actor.
 * Everything else returns null and waits for the server like it always did —
 * the in-flight line already reports the round-trip, and inventing state the
 * kernel might refuse would be a lie with extra steps.
 *
 * The preview is provisional: it carries `pending: true`, and `refreshAll`
 * replaces it with kernel truth the moment the write settles (or the
 * snapshot restores it if the write is refused).
 */
export function applyOptimistic(
  data: BootstrapPayload,
  command: string,
  payload: Record<string, unknown>,
  nowIso: string
): { data: BootstrapPayload; pendingIds: string[] } | null {
  const actor = data.currentActor;

  if (command === 'publish_knowledge_record') {
    const title = String(payload.title ?? '').trim();
    if (!title) return null;
    const kinds: KnowledgeRecord['kind'][] = ['method', 'standard', 'asset_history', 'lesson', 'preventive_trigger'];
    const requested = String(payload.kind ?? 'lesson') as KnowledgeRecord['kind'];
    // The preview must show the scope the reader chose, not a default: a lesson
    // marked institution-private must not appear public while it waits.
    const scopes: VisibilityScope[] = ['public_commons', 'undertaking_scoped', 'institutional_private', 'bilateral'];
    const requestedScope = String(payload.visibilityScope ?? 'public_commons') as VisibilityScope;
    const provisionalId = `PENDING-KNW-${nowIso}`;
    const record: KnowledgeRecord = {
      id: provisionalId,
      code: provisionalId,
      undertakingId: payload.undertakingId ? String(payload.undertakingId) : null,
      resourceId: payload.resourceId ? String(payload.resourceId) : null,
      kind: kinds.includes(requested) ? requested : 'lesson',
      title,
      summary: String(payload.summary ?? 'Provisional — waiting for the kernel to seal this record.'),
      body: String(payload.body ?? ''),
      reusableTags: Array.isArray(payload.reusableTags) ? (payload.reusableTags as string[]) : [],
      authorId: actor.id,
      institutionId: actor.institutionId,
      visibilityScope: scopes.includes(requestedScope) ? requestedScope : 'public_commons',
      reuseCount: 0,
      createdAt: nowIso,
      pending: true,
    };
    return { data: { ...data, knowledge: [record, ...data.knowledge] }, pendingIds: [provisionalId] };
  }

  if (command === 'claim_work_opportunity') {
    const workId = String(payload.workId ?? '');
    const target = data.human.opportunities.find((work) => work.id === workId);
    if (!target || target.status !== 'open') return null;
    const patched: WorkOpportunity = {
      ...target,
      status: 'claimed',
      claimedByActorId: actor.id,
      claimedByName: actor.name,
      pending: true,
    };
    return {
      data: {
        ...data,
        human: {
          ...data.human,
          opportunities: data.human.opportunities.map((work) => (work.id === workId ? patched : work)),
        },
      },
      pendingIds: [workId],
    };
  }

  return null;
}

/** Restore the pre-write snapshot for the entities a command touched. */
export function rollbackOptimistic(data: BootstrapPayload, pendingIds: string[]): BootstrapPayload {
  if (pendingIds.length === 0) return data;
  const pending = new Set(pendingIds);
  return {
    ...data,
    knowledge: data.knowledge.filter((record) => !pending.has(record.id)),
    human: {
      ...data.human,
      opportunities: data.human.opportunities.map((work) =>
        pending.has(work.id) ? { ...work, status: 'open', claimedByActorId: null, claimedByName: null, pending: false } : work
      ),
    },
  };
}
