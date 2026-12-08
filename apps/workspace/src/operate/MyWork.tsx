import { useState } from 'react';
import type { Actor, BootstrapPayload, Undertaking, UndertakingDossier } from '../../shared/types';
import { ChevronRight } from '../components/icons';
import { UndertakingDetail, type Strata } from './Undertaking';
import { Chip, Empty, ErrorNote, Loading, Segmented, Surface, dueLabel, money, shortDate } from './ui';

type Filter = 'all' | 'attention';

function institutionLabel(data: BootstrapPayload, id: string): string {
  const found = data.institutions.find((institution) => institution.id === id);
  return found ? found.name : id.replace('INST-', '');
}

function conditionFor(data: BootstrapPayload, undertaking: Undertaking) {
  const claims = data.claims.filter((claim) => claim.undertakingId === undertaking.id);
  const commitments = data.commitments.filter((commitment) => commitment.undertakingId === undertaking.id);
  const disputed = claims.filter(
    (claim) =>
      claim.assuranceState === 'contested' ||
      claim.reviewDisposition === 'challenged' ||
      claim.assuranceState === 'rejected'
  ).length;
  const overdue = commitments.filter((commitment) => {
    if (commitment.obligationState === 'fulfilled' || commitment.obligationState === 'discharged') return false;
    return new Date(commitment.dueDate).getTime() < Date.now();
  }).length;
  const due = commitments
    .filter((commitment) => commitment.obligationState !== 'fulfilled' && commitment.obligationState !== 'discharged')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];
  return { claims, commitments, disputed, overdue, due, needsAttention: disputed > 0 || overdue > 0 };
}

export function MyWorkSurface({
  data,
  selectedId,
  onSelect,
  onClear,
  backLabel,
  dossier,
  dossierLoading,
  dossierError,
  onRetryDossier,
  actor,
  initialStrata,
  onDeclareBaseline,
}: {
  data: BootstrapPayload;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
  backLabel?: string;
  dossier: UndertakingDossier | null;
  dossierLoading: boolean;
  dossierError: string | null;
  onRetryDossier: () => void;
  actor: Actor;
  initialStrata?: Strata;
  onDeclareBaseline?: (
    undertakingId: string,
    input: { capability: string; asset: string; need: string }
  ) => Promise<void>;
}) {
  const [filter, setFilter] = useState<Filter>('all');

  if (selectedId) {
    return (
      <UndertakingDetail
        dossier={dossier}
        loading={dossierLoading}
        error={dossierError}
        onBack={onClear}
        backLabel={backLabel}
        onRetry={onRetryDossier}
        actor={actor}
        initialStrata={initialStrata}
        onDeclare={
          onDeclareBaseline && selectedId
            ? (input) => onDeclareBaseline(selectedId, input)
            : undefined
        }
      />
    );
  }

  const scoped = data.undertakings.map((undertaking) => ({
    undertaking,
    condition: conditionFor(data, undertaking),
  }));
  const attention = scoped.filter((entry) => entry.condition.needsAttention);
  const visible = filter === 'attention' ? attention : scoped;
  const envelope = data.undertakings.reduce(
    (total, undertaking) => total + (undertaking.budgetRedacted ? 0 : undertaking.budgetEnvelopeKes ?? 0),
    0
  );

  const lead =
    data.undertakings.length + ' undertakings are in your scope, holding ' + money(envelope) + ' in authorised envelopes. ' +
    (attention.length > 0
      ? attention.length === 1
        ? 'One of them needs attention before it can close.'
        : attention.length + ' of them need attention before they can close.'
      : 'None of them are blocked.');

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="My work"
      lead={lead}
      aside={
        <>
          <span className="op-aside-line">{attention.length} need attention</span>
          <span className="op-aside-line">{data.sovereigntyStats.activeScopeLabel}</span>
        </>
      }
    >
      <div className="op-toolbar">
        <Segmented
          label="Filter undertakings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All (' + scoped.length + ')' },
            { value: 'attention', label: 'Needs attention (' + attention.length + ')' },
          ]}
        />
        <span className="op-section-meta">{data.claims.length} claims · {data.commitments.length} commitments</span>
      </div>

      {visible.length === 0 ? (
        <Empty
          title={filter === 'attention' ? 'Nothing is blocked.' : 'No undertakings in your scope yet.'}
          hint={
            filter === 'attention'
              ? 'Every claim here has evidence, and every commitment is inside its window.'
              : 'When an institution authorises work you can see, it appears here with its obligations.'
          }
        />
      ) : (
        <div className="op-rows" style={{ marginTop: 8 }}>
          {visible.map(({ undertaking, condition }) => (
            <button
              className="op-und"
              key={undertaking.id}
              type="button"
              aria-current={selectedId === undertaking.id}
              onClick={() => onSelect(undertaking.id)}
            >
              <span>
                <span className="op-und-code">{undertaking.code}</span>
                <span className="op-und-title">{undertaking.title}</span>
                <span className="op-und-sub">
                  {undertaking.currentStage.replace(/_/g, ' ')} · lead {institutionLabel(data, undertaking.leadInstitutionId)}
                </span>
                <span className="op-und-chips">
                  <Chip state={undertaking.obligationState} />
                  <Chip state={undertaking.assuranceState} />
                  {condition.disputed > 0 ? (
                    <Chip
                      label={condition.disputed + (condition.disputed === 1 ? ' claim contested' : ' claims contested')}
                      tone="breach"
                    />
                  ) : null}
                  {condition.overdue > 0 ? (
                    <Chip label={condition.overdue + ' overdue'} tone="breach" />
                  ) : null}
                </span>
              </span>
              <span className="op-und-side">
                <span className="op-und-amount">
                  {money(undertaking.budgetEnvelopeKes, undertaking.budgetRedacted)}
                </span>
                <span className="op-meta">
                  {condition.due ? dueLabel(condition.due.dueDate) : 'No open due date'}
                </span>
                <span className="op-meta">Updated {shortDate(undertaking.updatedAt)}</span>
                <span className="op-row-action">
                  Open dossier
                  <ChevronRight size={11} aria-hidden="true" />
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </Surface>
  );
}
