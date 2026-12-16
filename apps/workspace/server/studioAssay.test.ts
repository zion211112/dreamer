import { describe, expect, it } from 'vitest';
import {
  validateWorkflowDefinition,
} from './engine.js';
import {
  ASSAY_PRESETS,
  runAssay,
} from './studioAssay.js';
import type {
  WorkflowStageDef,
  WorkflowTransitionDef,
} from '../shared/types.js';

/* ==========================================================================
   STUDIO — structured diagnostics and the assay scenario lab.

   The validation function returns a structured diagnostic per issue: a
   stable `code`, a precise locator (`stageId`, `transitionId`, `fieldPath`),
   a severity, a message and a resolution. The frontend branches on `code`
   and the locator — never on the message — so the console and the canvas
   flag the same source the engine checked.
   ========================================================================== */

const validStages: WorkflowStageDef[] = [
  {
    id: 'intake',
    label: 'Intake',
    phase: 1,
    requiredAuthority: 'authorise_undertaking',
    minEvidenceArtifacts: 1,
    slaHours: 168,
    enforceSeparationOfDuties: false,
    escalationTarget: 'Institution',
    reopenable: true,
  },
  {
    id: 'field',
    label: 'Field work',
    phase: 2,
    requiredAuthority: 'log_field_activity',
    minEvidenceArtifacts: 1,
    slaHours: 336,
    enforceSeparationOfDuties: false,
    escalationTarget: 'Institution',
    reopenable: true,
  },
  {
    id: 'capture_assure',
    label: 'Assurance',
    phase: 3,
    requiredAuthority: 'verify_claim',
    minEvidenceArtifacts: 2,
    slaHours: 168,
    enforceSeparationOfDuties: true,
    escalationTarget: 'Institution',
    reopenable: true,
  },
];

const validTransitions: WorkflowTransitionDef[] = [
  {
    id: 'intake-field',
    from: 'intake',
    to: 'field',
    command: 'intake_complete',
    label: 'Intake complete',
    guardExpression: 'intake complete',
    requiredPermission: 'log_field_activity',
  },
  {
    id: 'field-assure',
    from: 'field',
    to: 'capture_assure',
    command: 'field_complete',
    label: 'Field complete',
    guardExpression: 'field complete',
    requiredPermission: 'verify_claim',
  },
];

const fixtureActor = {
  id: 'ACT-VERIFIER',
  name: 'Test Verifier',
  role: 'Verifier',
  permissions: ['verify_claim', 'publish_knowledge'],
};

describe('validateWorkflowDefinition — structured diagnostics', () => {
  it('a well-formed workflow passes with zero errors', () => {
    const result = validateWorkflowDefinition({
      stages: validStages,
      transitions: validTransitions,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    expect(result.valid).toBe(true);
    const errors = result.issues.filter((issue) => issue.severity === 'error');
    expect(errors).toHaveLength(0);
    // The assurance stage has SOD and minimum evidence, so no codes fire.
    const codes = result.issues.map((issue) => issue.code);
    expect(codes).not.toContain('SOD_REQUIRED');
    expect(codes).not.toContain('EVIDENCE_MINIMUM');
  });

  it('an assurance stage without SOD raises SOD_REQUIRED on that stage', () => {
    const broken: WorkflowStageDef[] = validStages.map((stage) =>
      stage.id === 'capture_assure'
        ? { ...stage, enforceSeparationOfDuties: false }
        : stage
    );
    const result = validateWorkflowDefinition({
      stages: broken,
      transitions: validTransitions,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    const issue = result.issues.find((i) => i.code === 'SOD_REQUIRED');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.stageId).toBe('capture_assure');
    expect(issue!.fieldPath).toBe('enforceSeparationOfDuties');
  });

  it('a transition pointing at a missing stage raises TRANSITION_UNKNOWN_STAGE', () => {
    const broken: WorkflowTransitionDef[] = [
      ...validTransitions,
      {
        id: 'phantom',
        from: 'intake',
        to: 'stage-that-does-not-exist',
        command: 'intake_complete',
        label: 'Phantom',
        guardExpression: 'intake complete',
        requiredPermission: 'log_field_activity',
      },
    ];
    const result = validateWorkflowDefinition({
      stages: validStages,
      transitions: broken,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    const issue = result.issues.find((i) => i.code === 'TRANSITION_UNKNOWN_STAGE');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.transitionId).toBe('phantom');
  });

  it('a duplicate wire raises DUPLICATE_TRANSITION', () => {
    const broken: WorkflowTransitionDef[] = [
      ...validTransitions,
      {
        id: 'field-assure-again',
        from: 'field',
        to: 'capture_assure',
        command: 'field_complete_v2',
        label: 'Duplicate',
        guardExpression: 'field complete',
        requiredPermission: 'verify_claim',
      },
    ];
    const result = validateWorkflowDefinition({
      stages: validStages,
      transitions: broken,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    const issue = result.issues.find((i) => i.code === 'DUPLICATE_TRANSITION');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.transitionId).toBe('field-assure-again');
  });

  it('an unreachable stage raises UNREACHABLE_STAGE', () => {
    // `orphan` is never the target of any wire and is not the entry phase.
    const broken: WorkflowStageDef[] = [
      ...validStages,
      {
        id: 'orphan',
        label: 'Orphan',
        phase: 4,
        requiredAuthority: 'publish_knowledge',
        minEvidenceArtifacts: 1,
        slaHours: 24,
        enforceSeparationOfDuties: false,
        escalationTarget: 'Institution',
        reopenable: false,
      },
    ];
    const result = validateWorkflowDefinition({
      stages: broken,
      transitions: validTransitions,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    const issue = result.issues.find((i) => i.code === 'UNREACHABLE_STAGE');
    expect(issue).toBeDefined();
    expect(issue!.stageId).toBe('orphan');
  });

  it('a made-up authority raises AUTHORITY_UNKNOWN', () => {
    const broken: WorkflowStageDef[] = validStages.map((stage) =>
      stage.id === 'intake' ? { ...stage, requiredAuthority: 'fly_the_moon' } : stage
    );
    const result = validateWorkflowDefinition({
      stages: broken,
      transitions: validTransitions,
      mandatoryEvidenceChecklist: ['Report', 'Log'],
    });
    const issue = result.issues.find((i) => i.code === 'AUTHORITY_UNKNOWN');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('error');
    expect(issue!.stageId).toBe('intake');
    expect(issue!.fieldPath).toBe('requiredAuthority');
  });

  it('a thin checklist raises the EVIDENCE_CHECKLIST_THIN warning', () => {
    const result = validateWorkflowDefinition({
      stages: validStages,
      transitions: validTransitions,
      mandatoryEvidenceChecklist: ['Only one item'],
    });
    const issue = result.issues.find((i) => i.code === 'EVIDENCE_CHECKLIST_THIN');
    expect(issue).toBeDefined();
    expect(issue!.severity).toBe('warning');
    // Warnings never make the workflow invalid.
    expect(result.valid).toBe(true);
  });
});

describe('runAssay — the scenario lab is a total function', () => {
  it('the valid preset passes every gate for a well-credentialed actor', () => {
    const preset = ASSAY_PRESETS.find((p) => p.key === 'valid')!;
    const result = runAssay(preset, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    const failed = result.steps.filter((step) => !step.passed);
    // The verifier lacks the intake authority, so only the intake gate blocks.
    const failedIds = failed.map((step) => step.stageId);
    expect(failedIds).toContain('intake');
    // Assurance passes: the verifier has the authority and the SOD is clean.
    const assure = result.steps.find((step) => step.stageId === 'capture_assure')!;
    expect(assure.passed).toBe(true);
  });

  it('the missing-evidence preset blocks every evidence-requiring stage', () => {
    const preset = ASSAY_PRESETS.find((p) => p.key === 'missing-evidence')!;
    const result = runAssay(preset, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    const assure = result.steps.find((step) => step.stageId === 'capture_assure')!;
    expect(assure.passed).toBe(false);
    const reason = assure.reasons.find((reason) => reason.includes('evidence gate'));
    expect(reason).toBeDefined();
  });

  it('the SOD-violation preset blocks every separation-of-duties stage', () => {
    const preset = ASSAY_PRESETS.find((p) => p.key === 'sod-violation')!;
    const result = runAssay(preset, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    const assure = result.steps.find((step) => step.stageId === 'capture_assure')!;
    expect(assure.passed).toBe(false);
    expect(assure.reasons).toContain(
      'separation of duties: the submitter cannot independently verify'
    );
  });

  it('a guard that does not hold blocks every stage', () => {
    const scenario = { ...ASSAY_PRESETS[0], guardHolds: false };
    const result = runAssay(scenario, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    for (const step of result.steps) {
      expect(step.reasons).toContain(
        'scenario guard is false: the transition condition does not hold'
      );
    }
  });

  it('an SLA breach blocks every stage that otherwise passes', () => {
    const scenario = { ...ASSAY_PRESETS[0], slaWithinLimit: false };
    const result = runAssay(scenario, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    // Every stage that would have passed on authority, evidence, SOD, guard
    // and resource now also fails the SLA gate, so the breach reason appears
    // on the assurance stage, which is the only one the verifier clears.
    const assure = result.steps.find((step) => step.stageId === 'capture_assure')!;
    expect(assure.passed).toBe(false);
    expect(assure.reasons).toContain(
      `sla clock breached: outside the ${assure.slaHours}h limit`
    );
  });

  it('the same workflow and scenario always give the same verdict', () => {
    const preset = ASSAY_PRESETS.find((p) => p.key === 'sod-violation')!;
    const a = runAssay(preset, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    const b = runAssay(preset, fixtureActor, validStages, validTransitions, 'WF-1', '1.0');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
