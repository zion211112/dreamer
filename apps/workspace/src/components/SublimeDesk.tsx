import { ArrowRight } from './icons';
import type { BootstrapPayload } from '../../shared/types';

type TodayExceptionData = Pick<BootstrapPayload, 'currentActor'> & {
  undertakings: Array<
    Pick<
      BootstrapPayload['undertakings'][number],
      'id' | 'accountableActorId' | 'leadInstitutionId' | 'participatingInstitutionIds'
    >
  >;
  resources: Array<
    Pick<BootstrapPayload['resources'][number], 'id' | 'ownerInstitutionId' | 'custodianInstitutionId'>
  >;
  encumbrances: Array<
    Pick<BootstrapPayload['encumbrances'][number], 'id' | 'resourceId' | 'undertakingId' | 'reservedBy' | 'status'>
  >;
  claims: Array<
    Pick<BootstrapPayload['claims'][number], 'id' | 'institutionId' | 'undertakingId' | 'assuranceState' | 'reviewDisposition'>
  >;
  activities: Array<
    Pick<BootstrapPayload['activities'][number], 'id' | 'actorId' | 'institutionId' | 'undertakingId' | 'syncConflict'>
  >;
};

interface TodayException {
  id: 'resource-conflicts' | 'contested-claims' | 'activity-sync-conflicts';
  count: number;
  title: string;
  detail: string;
  source: string;
  destination: string;
  destinationTab: 'workbench' | 'records';
}

export function deriveTodayExceptions(data: TodayExceptionData): TodayException[] {
  const { currentActor } = data;
  const relevantUndertakingIds = new Set(
    data.undertakings
      .filter(
        (undertaking) =>
          undertaking.accountableActorId === currentActor.id ||
          undertaking.leadInstitutionId === currentActor.institutionId ||
          undertaking.participatingInstitutionIds.includes(currentActor.institutionId),
      )
      .map((undertaking) => undertaking.id),
  );
  const relevantResourceIds = new Set(
    data.resources
      .filter(
        (resource) =>
          resource.ownerInstitutionId === currentActor.institutionId ||
          resource.custodianInstitutionId === currentActor.institutionId,
      )
      .map((resource) => resource.id),
  );

  const resourceConflictCount = data.encumbrances.filter(
    (encumbrance) =>
      encumbrance.status === 'conflict' &&
      (encumbrance.reservedBy === currentActor.id ||
        relevantResourceIds.has(encumbrance.resourceId) ||
        relevantUndertakingIds.has(encumbrance.undertakingId)),
  ).length;
  const canReviewClaims =
    currentActor.permissions.includes('verify_claim') ||
    currentActor.permissions.includes('corroborate_delivery');
  const contestedClaimCount = canReviewClaims
    ? data.claims.filter(
        (claim) =>
          (claim.assuranceState === 'contested' || claim.reviewDisposition === 'challenged') &&
          (claim.institutionId === currentActor.institutionId ||
            relevantUndertakingIds.has(claim.undertakingId)),
      ).length
    : 0;
  const activitySyncConflictCount = data.activities.filter(
    (activity) =>
      activity.syncConflict !== null &&
      !activity.syncConflict.resolved &&
      (activity.actorId === currentActor.id ||
        activity.institutionId === currentActor.institutionId ||
        relevantUndertakingIds.has(activity.undertakingId)),
  ).length;

  return [
    resourceConflictCount > 0 && {
      id: 'resource-conflicts',
      count: resourceConflictCount,
      title: 'Resource reservations conflict',
      detail: 'Conflicting reservations are affecting connected work.',
      source: 'Network',
      destination: 'My work',
      destinationTab: 'workbench',
    },
    contestedClaimCount > 0 && {
      id: 'contested-claims',
      count: contestedClaimCount,
      title: 'Evidence is contested',
      detail: 'Disputed claims need resolution in the record.',
      source: 'My work',
      destination: 'Records',
      destinationTab: 'records',
    },
    activitySyncConflictCount > 0 && {
      id: 'activity-sync-conflicts',
      count: activitySyncConflictCount,
      title: 'Activity records are out of sync',
      detail: 'Unresolved field updates need reconciliation.',
      source: 'Field',
      destination: 'My work',
      destinationTab: 'workbench',
    },
  ].filter((exception): exception is TodayException => Boolean(exception));
}

interface Props {
  data: BootstrapPayload;
  onNavigate: (surface: 'operate' | 'studio' | 'connect', tab: string) => void;
}

export function SublimeDesk({ data, onNavigate }: Props) {
  const exceptions = deriveTodayExceptions(data);

  return (
    <div className="sublime-shell-scroll">
      <main className="today-exceptions">
        <header className="today-exceptions-header">
          <div>
            <h1>Cross-module exceptions</h1>
            <p>Only conflicts that interrupt work. Open the owning module to resolve each one.</p>
          </div>
        </header>

        {exceptions.length > 0 ? (
          <section className="today-exception-list" aria-label="Exceptions needing attention">
            {exceptions.map((exception) => (
              <button
                className="today-exception-row"
                key={exception.id}
                onClick={() => onNavigate('operate', exception.destinationTab)}
                aria-label={`Open ${exception.title} in ${exception.destination}`}
              >
                <span className="today-exception-copy">
                  <span className="today-exception-flow">
                    {exception.source}
                    <ArrowRight size={12} />
                    {exception.destination}
                  </span>
                  <span className="today-exception-title">{exception.title}</span>
                  <span className="today-exception-detail">{exception.detail}</span>
                </span>
                <span className="today-exception-action">
                  <span className="today-exception-count">
                    {exception.count} {exception.count === 1 ? 'record' : 'records'}
                  </span>
                  <span className="today-exception-open">
                    Open {exception.destination}
                    <ArrowRight size={13} />
                  </span>
                </span>
              </button>
            ))}
          </section>
        ) : (
          <p className="today-exceptions-empty" role="status">
            No cross-module exceptions in your current view.
          </p>
        )}
      </main>
    </div>
  );
}
