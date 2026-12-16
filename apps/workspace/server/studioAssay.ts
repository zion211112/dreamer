import type {
  BootstrapPayload,
  WorkflowStageDef,
  WorkflowTransitionDef,
} from '../shared/types';

/* ==========================================================================
   STUDIO ASSAY — a deterministic, fixture-only scenario lab.

   The reader picks a named preset or builds their own: who acts, how much
   evidence they bring, whether the submitter is also the verifier, whether a
   guard holds, whether the SLA clock is inside its limit, and whether the
   organisation's resources are free. The kernel answers from the workflow's
   own stage machine, with its own authority and separation-of-duties rules.

   Determinism is the point: the same workflow and the same scenario always
   yield the same verdict. No timestamp, no clock, no branch on the now.
   ========================================================================== */

/** One named scenario. A preset is data, not code: the UI can ship any. */
export interface AssayScenario {
  key: string;
  label: string;
  note: string;
  /** The fixture actor the assay runs as. Must exist in the seeded dataset. */
  actorId: string;
  artifactCount: number;
  sameSubmitterAsVerifier: boolean;
  guardHolds: boolean;
  slaWithinLimit: boolean;
  resourceFree: boolean;
}

export interface AssayStep {
  stageId: string;
  stageLabel: string;
  requiredAuthority: string;
  minEvidence: number;
  slaHours: number;
  enforceSod: boolean;
  passed: boolean;
  reasons: string[];
}

export interface AssayResult {
  scenario: AssayScenario;
  workflowId: string;
  workflowVersion: string;
  testedActor: string;
  testedRole: string;
  summary: string;
  steps: AssayStep[];
}

/* Three presets the kernel already understands plus one the reader builds.
   Every actor id below is a seeded fixture, not a production identity. */
export const ASSAY_PRESETS: AssayScenario[] = [
  {
    key: 'valid',
    label: 'Valid completion',
    note: 'A well-credentialed verifier brings the required evidence and the guard holds.',
    actorId: 'ACT-VERIFIER',
    artifactCount: 4,
    sameSubmitterAsVerifier: false,
    guardHolds: true,
    slaWithinLimit: true,
    resourceFree: true,
  },
  {
    key: 'missing-evidence',
    label: 'Missing evidence',
    note: 'The verifier has authority but brings fewer artifacts than the stage requires.',
    actorId: 'ACT-VERIFIER',
    artifactCount: 0,
    sameSubmitterAsVerifier: false,
    guardHolds: true,
    slaWithinLimit: true,
    resourceFree: true,
  },
  {
    key: 'sod-violation',
    label: 'Separation-of-duties violation',
    note: 'The submitter also verifies. A stage that enforces SOD must refuse this.',
    actorId: 'ACT-VERIFIER',
    artifactCount: 4,
    sameSubmitterAsVerifier: true,
    guardHolds: true,
    slaWithinLimit: true,
    resourceFree: true,
  },
];

/** Pick the fixture actor with the broadest authority: the verifier. */
export function pickFixtureActor(payload: BootstrapPayload): string {
  const actors = payload.actors ?? [];
  const ranked = [...actors].sort(
    (a, b) =>
      b.permissions.length - a.permissions.length ||
      a.id.localeCompare(b.id)
  );
  return ranked[0]?.id ?? 'ACT-AMINA';
}

/**
 * Run one assay scenario against a workflow the reader holds in hand. Pure:
 * no database, no clock, no identity. The caller supplies the stages and
 * transitions; this function is a total function of its inputs.
 *
 * A stage passes when every gate the kernel enforces passes:
 *   - the actor holds the stage's required authority
 *   - the supplied evidence count clears the stage's minimum
 *   - a separation-of-duties stage is not met by the submitter alone
 *   - the scenario's guard holds
 *   - the scenario's SLA clock is inside the stage's limit
 *   - the scenario's resource is free where the stage needs it
 *
 * The reasons list names every gate that failed, so the console can show
 * the exact cause instead of a bare "REFUSED".
 */
export function runAssay(
  scenario: AssayScenario,
  actor: { id: string; name: string; role: string; permissions: string[] },
  stages: WorkflowStageDef[],
  transitions: WorkflowTransitionDef[],
  workflowId: string,
  workflowVersion: string
): AssayResult {
  const steps: AssayStep[] = stages.map((stage) => {
    const hasAuthority = actor.permissions.includes(stage.requiredAuthority);
    const minEvidence = stage.minEvidenceArtifacts;
    const evidenceMet = scenario.artifactCount >= minEvidence;
    const sodPassed =
      stage.enforceSeparationOfDuties && scenario.sameSubmitterAsVerifier
        ? false
        : true;
    const guardPassed = scenario.guardHolds;
    const slaPassed = scenario.slaWithinLimit;
    const resourcePassed = scenario.resourceFree;

    const reasons: string[] = [];
    if (!hasAuthority)
      reasons.push(`actor lacks required authority "${stage.requiredAuthority}"`);
    if (!evidenceMet)
      reasons.push(
        `evidence gate failed: supplied ${scenario.artifactCount}, stage requires >= ${minEvidence}`
      );
    if (!sodPassed)
      reasons.push('separation of duties: the submitter cannot independently verify');
    if (!guardPassed)
      reasons.push('scenario guard is false: the transition condition does not hold');
    if (!slaPassed)
      reasons.push(`sla clock breached: outside the ${stage.slaHours}h limit`);
    if (!resourcePassed)
      reasons.push('resource gate: the required commitment is not available');

    const passed =
      hasAuthority &&
      evidenceMet &&
      sodPassed &&
      guardPassed &&
      slaPassed &&
      resourcePassed;

    return {
      stageId: stage.id,
      stageLabel: stage.label,
      requiredAuthority: stage.requiredAuthority,
      minEvidence,
      slaHours: stage.slaHours,
      enforceSod: stage.enforceSeparationOfDuties,
      passed,
      reasons,
    };
  });

  const blocked = steps.filter((step) => !step.passed).length;
  const summary =
    blocked === 0
      ? `All ${steps.length} stage gates passed for ${actor.name} (${actor.role}).`
      : `${blocked} of ${steps.length} stage gates blocked this scenario: the workflow refuses to proceed until each named gate clears.`;

  return {
    scenario,
    workflowId,
    workflowVersion,
    testedActor: actor.name,
    testedRole: actor.role,
    summary,
    steps,
  };
}
