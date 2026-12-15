import type { TodayPayload, TodayItem } from '../../shared/types';
import { ArrowRight } from '../components/icons';
import { Empty, ErrorNote, Loading, Row, Section, Stats, Surface, shortDate } from './ui';

/**
 * Today is not a dashboard. It is the short list of things that will not move
 * without this person, derived from the same governed records the rest of the
 * workspace reads, at the scope they are allowed to see.
 */

function leadFor(today: TodayPayload): string {
  const critical = today.counts.critical;
  const attention = today.counts.attention;
  if (critical > 0) {
    const opening =
      critical === 1 ? 'One item needs your decision' : critical + ' items need your decision';
    return attention > 0 ? opening + '; a further ' + attention + ' are waiting on you.' : opening + '.';
  }
  if (attention > 0) {
    return attention === 1 ? 'One item is waiting on you. Nothing is blocked.' : attention + ' items are waiting on you. Nothing is blocked.';
  }
  return 'Nothing needs you. The portfolio is holding.';
}

function metaFor(item: TodayItem): string {
  const parts = [item.meta, item.undertakingCode ?? 'Network'].filter(Boolean);
  return parts.join(' · ');
}

export function TodaySurface({
  today,
  loading,
  error,
  onRetry,
  onOpen,
  institutionName,
  onBrowse,
  onStartNew,
}: {
  today: TodayPayload | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpen: (item: TodayItem) => void;
  institutionName: string;
  onBrowse: () => void;
  /** Open My Work with the template picker up — the entry for a person with no
   * external institution. Offered when there is nothing else that needs them. */
  onStartNew: () => void;
}) {
  const items = today?.items ?? [];
  const critical = items.filter((item) => item.severity === 'critical');
  const attention = items.filter((item) => item.severity === 'attention');
  const info = items.filter((item) => item.severity === 'info');

  return (
    <Surface
      eyebrow={<span>{institutionName}</span>}
      title="Today"
      lead={today ? leadFor(today) : 'Reading the register.'}
      aside={
        today ? (
          <>
            <span className="op-aside-line">{shortDate(today.generatedAt)}</span>
            <span className="op-aside-line">
              {today.scope.visibleUndertakings} of {today.scope.totalUndertakings} undertakings in scope
            </span>
          </>
        ) : null
      }
    >
      {loading && !today ? <Loading rows={5} /> : null}
      {error ? <ErrorNote message={error} onRetry={onRetry} /> : null}

      {today ? (
        <>
          <Stats
            items={[
              {
                label: 'Critical',
                value: today.counts.critical,
                hint: 'Cannot settle without you',
                tone: 'critical',
              },
              {
                label: 'Attention',
                value: today.counts.attention,
                hint: 'Waiting, not blocking',
                tone: 'attention',
              },
              {
                label: 'Context',
                value: today.counts.info,
                hint: 'Scope and sync notes',
                tone: 'info',
              },
            ]}
          />

          {items.length === 0 ? (
            <Empty
              title="Nothing needs you right now."
              hint="Every claim in your scope has evidence, every commitment is inside its window, and no resource is double-booked."
              action={
                <>
                  <button className="op-btn" data-variant="primary" type="button" onClick={onStartNew}>
                    Start something new
                  </button>
                  {/* Nuance, not a second primary: this is a real exit from the
                      empty state, so it carries the same Forest mark as the
                      My work control, one step quieter in weight. */}
                  <button className="op-btn" data-variant="forest-quiet" type="button" onClick={onBrowse}>
                    Browse the portfolio
                    <ArrowRight size={12} aria-hidden="true" />
                  </button>
                </>
              }
            />
          ) : null}

          {critical.length > 0 ? (
            <Section title="Needs a decision" meta={critical.length + (critical.length === 1 ? ' item' : ' items')}>
              <div className="op-rows">
                {critical.map((item) => (
                  <Row
                    key={item.id}
                    severity="critical"
                    title={item.title}
                    note={item.detail}
                    meta={metaFor(item)}
                    action={item.actionLabel}
                    onClick={() => onOpen(item)}
                  />
                ))}
              </div>
            </Section>
          ) : null}

          {attention.length > 0 ? (
            <Section title="Waiting on you" meta={attention.length + (attention.length === 1 ? ' item' : ' items')}>
              <div className="op-rows">
                {attention.map((item) => (
                  <Row
                    key={item.id}
                    severity="attention"
                    title={item.title}
                    note={item.detail}
                    meta={metaFor(item)}
                    action={item.actionLabel}
                    onClick={() => onOpen(item)}
                  />
                ))}
              </div>
            </Section>
          ) : null}

          {info.length > 0 ? (
            <Section title="Context" meta={info.length + (info.length === 1 ? ' item' : ' items')}>
              <div className="op-rows">
                {info.map((item) => (
                  <Row
                    key={item.id}
                    severity="info"
                    title={item.title}
                    note={item.detail}
                    meta={metaFor(item)}
                    action={item.actionLabel}
                    onClick={() => onOpen(item)}
                  />
                ))}
              </div>
            </Section>
          ) : null}

          <p className="op-note">
            A claim settles only on evidence a second party can check. Nothing on this page is a
            reputation score, and nothing can be cleared by editing it — only by recording what
            happened.
          </p>
        </>
      ) : null}
    </Surface>
  );
}
