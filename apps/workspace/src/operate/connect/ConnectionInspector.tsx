import { useRef, type KeyboardEvent } from 'react';
import { clockTime, shortDate } from '../ui';
import {
  KIND_LABEL,
  STATUS_LABEL,
  useRead,
  type AuditPayload,
  type ConnectionPayload,
  type DataPayload,
  type LifecycleStatus,
} from './shared';

/**
 * The connection inspector. One connection, read completely, beside the list.
 *
 * A selection updates this panel and nothing else: the list keeps its scroll
 * position and the audit table below it refreshes on its own. Every field is
 * read off the connection record; where the record has no value the panel says
 * so rather than filling the gap.
 */

export type ConnectionAction = 'pause' | 'agent' | 'revoke' | 'rotate';

export function ConnectionInspector({
  connection,
  audit,
  busy,
  onAction,
  onClear,
  onEscape,
}: {
  connection: ConnectionPayload | null;
  audit: AuditPayload[];
  busy: string | null;
  onAction: (action: ConnectionAction, row: ConnectionPayload) => void;
  onClear: () => void;
  onEscape: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  // Lineage is read per connection. With nothing selected the panel shows the
  // empty state and does not spend a request.
  const [data, reloadData] = useRead<DataPayload>(
    connection ? '/api/connect/data?connectionId=' + encodeURIComponent(connection.id) : '/api/connect/data',
    { enabled: connection !== null },
  );

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onEscape();
  }

  if (!connection) {
    return (
      <aside className="cx-inspector" aria-label="Connection inspector" tabIndex={-1} ref={ref} onKeyDown={onKeyDown}>
        <div className="cx-inspector-empty">
          <p className="cx-inspector-empty-title">Select a connection</p>
          <p className="cx-inspector-empty-hint">
            Choose a row to read its method, owner, scopes, last run and agent access here. The list stays where it is.
          </p>
        </div>
      </aside>
    );
  }

  const row = connection;
  const runs = data.state === 'ok' ? data.data.runs.filter((run) => run.connectionId === row.id) : [];
  const mappings = data.state === 'ok' ? data.data.mappings.filter((item) => item.connectionId === row.id) : [];
  const history = audit.filter((entry) => entry.connectionId === row.id);
  const canPause = row.status === 'active' || row.status === 'paused';
  const canRotate = row.status !== 'revoked';
  const working = busy !== null;

  return (
    <aside
      className="cx-inspector"
      aria-label={'Connection inspector — ' + row.provider}
      tabIndex={-1}
      ref={ref}
      onKeyDown={onKeyDown}
    >
      <header className="cx-inspector-head">
        <p className="cx-inspector-kicker">
          {row.provider} · {row.id}
        </p>
        <h2 className="cx-inspector-title">{row.externalRef}</h2>
        <p className="cx-inspector-status" data-status={row.status}>
          <span className="cx-inspector-dot" aria-hidden="true" />
          {STATUS_LABEL[row.status]}
        </p>
      </header>

      <dl className="cx-inspector-fields">
        <Field label="Method" value={row.method + ' · ' + row.authMethod} />
        <Field label="Owner" value={KIND_LABEL[row.kind] + ' · ' + (row.ownerLabel || row.ownerId)} />
        <Field label="Status" value={STATUS_LABEL[row.status] + ' · ceiling ' + row.maxClass} />
        <Field label="Scopes" value={row.scopes.length ? row.scopes.join(' · ') : 'No scope held'} />
        <Field
          label="Last run"
          value={
            row.lastSyncAt
              ? clockTime(row.lastSyncAt) + ' · ' + shortDate(row.lastSyncAt) + (row.lastSyncStatus ? ' · ' + row.lastSyncStatus : '')
              : 'No run yet'
          }
        />
        <Field
          label="Lineage"
          value={
            data.state === 'reading'
              ? 'Reading runs and mappings'
              : data.state === 'error'
                ? 'Not available — the lineage read failed (' + data.message + ')'
                : runs.length === 0
                  ? 'No lineage yet: this connection has produced no run'
                  : runs.length + (runs.length === 1 ? ' run' : ' runs') + ' · ' + mappings.length + ' mappings'
          }
        />
        <Field
          label="Agent access"
          value={
            row.agentDiscoverable
              ? 'Visible to agents' + (row.agentActors.length ? ' · ' + row.agentActors.join(' ') : '')
              : 'Hidden from agents'
          }
        />
        <Field
          label="Credential"
          value={row.credentialFingerprint ? 'Vault ' + row.credentialFingerprint.slice(0, 12) : 'No credential held'}
        />
        <Field label="Sync" value={row.syncMode + (row.syncIntervalMin ? ' · every ' + row.syncIntervalMin + ' min' : '')} />
        <Field label="Opened" value={shortDate(row.createdAt)} />
      </dl>

      <section className="cx-inspector-block" aria-labelledby="cx-inspector-actions">
        <h3 className="cx-subhead" id="cx-inspector-actions">
          Actions
        </h3>
        {row.status === 'revoked' ? (
          <p className="cx-note">Revoked. Its credential is dead and nothing here can make it live again.</p>
        ) : (
          <div className="cx-inspector-actions">
            <button
              type="button"
              className="cx-check"
              disabled={working || !canPause}
              onClick={() => onAction('pause', row)}
            >
              {row.status === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="cx-check" disabled={working} onClick={() => onAction('agent', row)}>
              {row.agentDiscoverable ? 'Hide from agents' : 'Show to agents'}
            </button>
            <button type="button" className="cx-check" disabled={working || !canRotate} onClick={() => onAction('rotate', row)}>
              Rotate credential
            </button>
            <button type="button" className="cx-check cx-check--danger" disabled={working} onClick={() => onAction('revoke', row)}>
              Revoke
            </button>
          </div>
        )}
        {working ? (
          <p className="cx-note" role="status">
            Waiting for the kernel to answer.
          </p>
        ) : null}
      </section>

      <section className="cx-inspector-block" aria-labelledby="cx-inspector-history">
        <h3 className="cx-subhead" id="cx-inspector-history">
          History
        </h3>
        {history.length === 0 ? (
          <p className="cx-note">No audit entry names this connection yet.</p>
        ) : (
          <ul className="cx-inspector-history">
            {history.slice(0, 6).map((entry) => (
              <li key={entry.id}>
                <span className="cx-inspector-history-action">{entry.action}</span>
                <span className="cx-inspector-history-meta">
                  {clockTime(entry.at)} · {entry.actorPersonId ?? 'kernel'}
                  {entry.detail ? ' · ' + entry.detail : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="cx-inspector-foot">
        <button type="button" className="cx-check" onClick={onClear}>
          Clear selection
        </button>
        <button type="button" className="cx-check" onClick={() => reloadData()}>
          Refresh lineage
        </button>
      </div>
    </aside>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="cx-inspector-field">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** The status a connection is grouped under in the list. */
export function groupStatus(status: LifecycleStatus): 'active' | 'requested' | 'paused' | 'revoked' {
  if (status === 'active') return 'active';
  if (status === 'paused') return 'paused';
  if (status === 'revoked') return 'revoked';
  // `provisioned` is recorded but not live: it belongs with what is still asked for.
  return 'requested';
}

export const GROUP_ORDER: Array<{ id: ReturnType<typeof groupStatus>; label: string }> = [
  { id: 'active', label: 'Active' },
  { id: 'requested', label: 'Requested' },
  { id: 'paused', label: 'Paused' },
  { id: 'revoked', label: 'Revoked' },
];

