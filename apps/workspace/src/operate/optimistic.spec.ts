import { describe, expect, it } from 'vitest';
import { applyOptimistic, rollbackOptimistic } from './optimistic';
import type { BootstrapPayload, KnowledgeRecord, WorkOpportunity } from '../../shared/types';

/**
 * Optimistic commit contracts. The rule these tests enforce is honesty:
 * only fully-known local effects get a preview, every preview is marked
 * pending, a refused write restores the pre-write world exactly, and an
 * unknown command never fakes state.
 */

const NOW = '2026-12-06T20:00:00.000Z';

function opportunity(overrides: Partial<WorkOpportunity> = {}): WorkOpportunity {
  return {
    id: 'WRK-05',
    code: 'WRK-05',
    title: 'Masonry repair',
    community: 'Builders',
    assetId: null,
    assetName: null,
    rewardKes: 20000,
    commitmentType: 'labour',
    description: 'Repair the wall.',
    postedByActorId: 'ACT-A',
    claimedByActorId: null,
    claimedByName: null,
    status: 'open',
    createdAt: NOW,
    ...overrides,
  };
}

function bootstrap(overrides: Partial<BootstrapPayload> = {}): BootstrapPayload {
  const lesson: KnowledgeRecord = {
    id: 'KNW-2026-095',
    code: 'KNW-2026-095',
    undertakingId: null,
    resourceId: null,
    kind: 'lesson',
    title: 'Existing lesson',
    summary: '',
    body: '',
    reusableTags: [],
    authorId: 'ACT-A',
    institutionId: 'INST-A',
    visibilityScope: 'public_commons',
    reuseCount: 0,
    createdAt: NOW,
  };
  return {
    knowledge: [lesson],
    human: {
      opportunities: [opportunity()],
    },
    currentActor: {
      id: 'ACT-ME',
      name: 'Ada',
      institutionId: 'INST-ME',
    },
    ...overrides,
  } as unknown as BootstrapPayload;
}

describe('applyOptimistic', () => {
  it('prepends a pending knowledge record with the session actor as author', () => {
    const result = applyOptimistic(bootstrap(), 'publish_knowledge_record', { title: 'New lesson', kind: 'method' }, NOW);
    expect(result).not.toBeNull();
    expect(result!.pendingIds).toHaveLength(1);
    const [record] = result!.data.knowledge;
    expect(record.title).toBe('New lesson');
    expect(record.kind).toBe('method');
    expect(record.pending).toBe(true);
    expect(record.authorId).toBe('ACT-ME');
    expect(result!.data.knowledge).toHaveLength(2);
  });

  it('refuses to preview a publish with no title', () => {
    expect(applyOptimistic(bootstrap(), 'publish_knowledge_record', { title: '   ' }, NOW)).toBeNull();
  });

  it('marks an open opportunity claimed by the session actor', () => {
    const result = applyOptimistic(bootstrap(), 'claim_work_opportunity', { workId: 'WRK-05' }, NOW);
    expect(result).not.toBeNull();
    const claimed = result!.data.human.opportunities[0];
    expect(claimed.status).toBe('claimed');
    expect(claimed.claimedByActorId).toBe('ACT-ME');
    expect(claimed.pending).toBe(true);
  });

  it('does not fake a claim on an already-claimed opportunity', () => {
    const busy = bootstrap();
    (busy.human.opportunities[0] as WorkOpportunity).status = 'claimed';
    expect(applyOptimistic(busy, 'claim_work_opportunity', { workId: 'WRK-05' }, NOW)).toBeNull();
  });

  it('returns null for an unknown command — no fake optimism', () => {
    expect(applyOptimistic(bootstrap(), 'verify_claim', { claimId: 'CLM-1' }, NOW)).toBeNull();
  });
});

describe('rollbackOptimistic', () => {
  it('removes a pending knowledge record and restores the claimed opportunity', () => {
    const claimed = applyOptimistic(bootstrap(), 'claim_work_opportunity', { workId: 'WRK-05' }, NOW)!;
    const restored = rollbackOptimistic(claimed.data, claimed.pendingIds);
    expect(restored.human.opportunities[0]).toMatchObject({
      id: 'WRK-05',
      status: 'open',
      claimedByActorId: null,
      claimedByName: null,
      pending: false,
    });

    const published = applyOptimistic(bootstrap(), 'publish_knowledge_record', { title: 'Gone' }, NOW)!;
    const rolled = rollbackOptimistic(published.data, published.pendingIds);
    expect(rolled.knowledge).toHaveLength(1);
    expect(rolled.knowledge[0].id).toBe('KNW-2026-095');
  });

  it('leaves the world untouched when nothing is pending', () => {
    const before = bootstrap();
    expect(rollbackOptimistic(before, [])).toBe(before);
  });
});
