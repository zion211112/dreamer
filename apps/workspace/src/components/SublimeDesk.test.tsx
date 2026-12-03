import { describe, expect, it } from 'vitest';

import { deriveTodayExceptions } from './SublimeDesk';

type TodayExceptionData = Parameters<typeof deriveTodayExceptions>[0];

function makeData(overrides: Partial<TodayExceptionData> = {}): TodayExceptionData {
  return {
    currentActor: {
      id: 'ACT-1',
      name: 'Amina Otieno',
      role: 'Verifier',
      institutionId: 'INST-1',
      actorType: 'human',
      monogram: 'AO',
      capabilities: [],
      certifications: [],
      permissions: ['verify_claim'],
      summary: '',
    },
    undertakings: [
      {
        id: 'UND-1',
        accountableActorId: 'ACT-2',
        leadInstitutionId: 'INST-2',
        participatingInstitutionIds: ['INST-1'],
      },
    ],
    resources: [
      { id: 'RES-1', ownerInstitutionId: 'INST-1', custodianInstitutionId: 'INST-2' },
    ],
    encumbrances: [],
    claims: [],
    activities: [],
    ...overrides,
  };
}

describe('Today exceptions', () => {
  it('surfaces only unresolved cross-module exceptions relevant to the active actor', () => {
    const exceptions = deriveTodayExceptions(
      makeData({
        encumbrances: [
          {
            id: 'ENC-1',
            resourceId: 'RES-1',
            undertakingId: 'UND-1',
            reservedBy: 'ACT-2',
            status: 'conflict',
          },
          {
            id: 'ENC-2',
            resourceId: 'RES-OTHER',
            undertakingId: 'UND-OTHER',
            reservedBy: 'ACT-2',
            status: 'conflict',
          },
        ],
        claims: [
          {
            id: 'CLM-1',
            institutionId: 'INST-2',
            undertakingId: 'UND-1',
            assuranceState: 'contested',
            reviewDisposition: 'challenged',
          },
          {
            id: 'CLM-2',
            institutionId: 'INST-1',
            undertakingId: 'UND-1',
            assuranceState: 'unverified',
            reviewDisposition: 'pending',
          },
        ],
        activities: [
          {
            id: 'ACTIVITY-1',
            actorId: 'ACT-2',
            institutionId: 'INST-2',
            undertakingId: 'UND-1',
            syncConflict: {
              conflictId: 'SYNC-1',
              field: 'summary',
              serverValue: 'Server value',
              fieldValue: 'Device value',
              serverRecordedAt: '2026-01-01T10:00:00Z',
              deviceObservedAt: '2026-01-01T09:00:00Z',
              deviceId: 'DEVICE-1',
              resolved: false,
            },
          },
        ],
      }),
    );

    expect(
      exceptions.map(({ id, count, destinationTab }) => ({ id, count, destinationTab })),
    ).toEqual([
      { id: 'resource-conflicts', count: 1, destinationTab: 'workbench' },
      { id: 'contested-claims', count: 1, destinationTab: 'records' },
      { id: 'activity-sync-conflicts', count: 1, destinationTab: 'workbench' },
    ]);
  });

  it('does not expose evidence disputes to actors without review authority', () => {
    const data = makeData({
      currentActor: {
        ...makeData().currentActor,
        permissions: [],
      },
      claims: [
        {
          id: 'CLM-1',
          institutionId: 'INST-1',
          undertakingId: 'UND-1',
          assuranceState: 'contested',
          reviewDisposition: 'challenged',
        },
      ],
    });

    expect(deriveTodayExceptions(data)).toEqual([]);
  });
});
