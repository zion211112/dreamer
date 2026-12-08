import type { PersonalWorkTemplate, UndertakingDossier, PersonalWorkTemplateId } from '../../shared/types';
import { PERSONAL_WORK_TEMPLATES, personalWorkTemplate } from '../../shared/types';

/**
 * The template a personal undertaking was opened from is recorded in its mandate
 * text ("Opened from the X template"), so the handover can recover the
 * template's format without a new column. The client may also pass it directly
 * when it is the one that created the undertaking this session.
 */
function templateIdFromDossier(dossier: UndertakingDossier, known?: string | null): string | null {
  if (known) return personalWorkTemplate(known) ? known : null;
  const mandate = dossier.undertaking.mandateText ?? '';
  const match = PERSONAL_WORK_TEMPLATES.find((template) => mandate.includes(`Opened from the ${template.name} template`));
  return (match?.id as PersonalWorkTemplateId | undefined) ?? null;
}

/**
 * A handover is a derived operational summary, not a new kernel stratum. It
 * pulls together what the dossier already records — the acceptance bar, what
 * is done, what is open, the evidence behind it, and who takes it next — so a
 * person who was not in the room can pick the work up without asking.
 */
export interface HandoverSummary {
  title: string;
  template?: PersonalWorkTemplate;
  stage: string;
  lifecycle: string;
  accomplished: string[];
  remains: string[];
  evidence: string[];
  nextOwner: string | null;
  nextAction: string | null;
  /** The full, copy-pasteable block. */
  text: string;
}

export function deriveHandover(
  dossier: UndertakingDossier,
  actorName: (id: string) => string,
  templateId?: string | null
): HandoverSummary {
  const { undertaking, activities, claims } = dossier;
  const resolvedTemplateId = templateIdFromDossier(dossier, templateId);
  const template = resolvedTemplateId ? personalWorkTemplate(resolvedTemplateId) : undefined;

  // What was accomplished: satisfied criteria + recorded activities + accepted
  // claims. Each is concrete work that actually happened.
  const accomplished: string[] = [];
  for (const criterion of undertaking.acceptanceCriteria) {
    if (criterion.satisfied) accomplished.push(criterion.statement ?? criterion.label);
  }
  for (const claim of claims) {
    if (claim.reviewDisposition === 'accepted') {
      accomplished.push(claim.assertionText || claim.title);
    }
  }
  for (const activity of activities) {
    accomplished.push(activity.summary);
  }

  // What remains: the criteria still open.
  const remains = undertaking.acceptanceCriteria
    .filter((criterion) => !criterion.satisfied)
    .map((criterion) => criterion.label);

  // Evidence: the artifacts actually attached to submitted claims.
  const evidence: string[] = [];
  for (const claim of claims) {
    if (claim.reviewDisposition !== 'accepted') continue;
    for (const artifact of claim.evidenceArtifacts) {
      evidence.push(artifact.summary || `${artifact.label} (${artifact.kind})`);
    }
  }

  // Next owner and action, only when the model already records them. The lead
  // institution is always the recorded owner; an explicit next action comes
  // from what is still open, else the template's suggested first step.
  const nextOwner = actorName(undertaking.leadInstitutionId);
  const nextAction = remains.length > 0 ? remains.join('; ') : (template?.firstAction ?? null);

  const lines: string[] = [];
  lines.push(`Handover — ${undertaking.title}`);
  lines.push(`Opened ${new Date(undertaking.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })} · stage ${undertaking.currentStage} · ${undertaking.lifecycleState}`);
  lines.push(`Led by ${actorName(undertaking.leadInstitutionId)} · accountable ${actorName(undertaking.accountableActorId)}`);
  if (template) lines.push(`Started from the ${template.name} template`);
  lines.push('');
  lines.push(`Accomplished: ${accomplished.length ? accomplished.join(' · ') : 'nothing recorded yet'}`);
  lines.push(`Remains: ${remains.length ? remains.join(' · ') : 'nothing open'}`);
  lines.push(`Evidence: ${evidence.length ? evidence.join(' · ') : 'none attached yet'}`);
  lines.push(`Next owner: ${nextOwner ?? 'the accountable holder'}`);
  lines.push(`Next action: ${nextAction ?? 'record the first contribution to this work'}`);
  if (template) lines.push(`Handover format: ${template.handoverFormat}`);

  return {
    title: undertaking.title,
    template,
    stage: undertaking.currentStage,
    lifecycle: undertaking.lifecycleState,
    accomplished,
    remains,
    evidence,
    nextOwner,
    nextAction,
    text: lines.join('\n'),
  };
}
