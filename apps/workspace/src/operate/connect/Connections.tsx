import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { api } from '../../api';
import { FieldFrame, clockTime } from '../ui';
import { ConnectionInspector, GROUP_ORDER, groupStatus, type ConnectionAction } from './ConnectionInspector';
import {
  KIND_LABEL,
  STATUS_LABEL,
  useRead,
  type CatalogPayload,
  type ConnectionPayload,
  type ConnectionsPayload,
  type ContextsPayload,
  type Live,
  type OwnerKind,
} from './shared';

/**
 * Connections — the one record per outside system this workspace may reach.
 *
 * The two halves are separate panels, the way a list beside an inspector is:
 * the list on the left, grouped by status with a count per group, and the
 * selected connection read completely on the right. Selecting a row updates the
 * inspector and nothing else — the list keeps its scroll position, and the
 * audit table and both forms below keep their own state when the list refreshes.
 *
 * Identity class, credential reference, scope and class ceiling sit on the
 * record itself, because each one is a limit a later call will be checked
 * against. The credential material goes in and never comes back: the record
 * carries a fingerprint, so a rotation is visible without a secret being shown.
 * A pause is reversible; a revoke is not, and it says so before it happens.
 */

const KIND_FILTERS: Array<OwnerKind | 'all'> = ['all', 'personal', 'institutional', 'machine'];
const FILTER_LABEL: Record<OwnerKind | 'all', string> = { all: 'All', ...KIND_LABEL };

interface StatusCount {
  id: ReturnType<typeof groupStatus>;
  label: string;
  count: number;
  rows: ConnectionPayload[];
}

/** The list and its group counts read the same predicate, so they agree. */
export function groupConnections(rows: ConnectionPayload[], kind: OwnerKind | 'all'): StatusCount[] {
  return GROUP_ORDER.map((group) => {
    const matching = rows.filter((row) => row.kind === (kind === 'all' ? row.kind : kind) && groupStatus(row.status) === group.id);
    return { ...group, count: matching.length, rows: matching };
  });
}

export function Connections() {
  const [live, reload] = useRead<ConnectionsPayload>('/api/connect/connections');
  const [catalog] = useRead<CatalogPayload>('/api/connect/catalog');
  const [contexts] = useRead<ContextsPayload>('/api/contexts');

  const [kind, setKind] = useState<OwnerKind | 'all'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The last payload seen for the selected row, so a refresh that is still in
  // flight cannot blank the inspector.
  const [snapshot, setSnapshot] = useState<ConnectionPayload | null>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const inspectorRef = useRef<HTMLDivElement>(null);

  // The open form.
  const [catalogId, setCatalogId] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [ownerKind, setOwnerKind] = useState<OwnerKind>('institutional');
  const [ownerId, setOwnerId] = useState('');
  const [method, setMethod] = useState('');
  const [scopes, setScopes] = useState('');
  const [maxClass, setMaxClass] = useState('read');
  const [credential, setCredential] = useState('');
  const [agentDiscoverable, setAgentDiscoverable] = useState(false);

  // The rotate form.
  const [rotateId, setRotateId] = useState('');
  const [rotateMaterial, setRotateMaterial] = useState('');

  const rows = live.state === 'ok' ? live.data.connections : [];
  const audit = live.state === 'ok' ? live.data.audit : [];
  const entries = catalog.state === 'ok' ? catalog.data.entries : [];
  const orgs = contexts.state === 'ok' ? contexts.data.contexts : [];
  const groups = useMemo(() => groupConnections(rows, kind), [rows, kind]);

  const selected = snapshot && snapshot.id === selectedId ? snapshot : null;
  const activeId = selectedId && rows.some((row) => row.id === selectedId) ? selectedId : null;

  useEffect(() => {
    if (!selectedId) {
      setSnapshot(null);
      return;
    }
    const current = rows.find((row) => row.id === selectedId);
    if (current) setSnapshot(current);
  }, [rows, selectedId]);

  // A selection that the refreshed list no longer holds is dropped, so the
  // inspector never shows a record that is gone.
  useEffect(() => {
    if (selectedId && live.state === 'ok' && !live.data.connections.some((row) => row.id === selectedId)) {
      setSelectedId(null);
      setSnapshot(null);
    }
  }, [live, selectedId]);

  const entry = entries.find((item) => item.id === catalogId) ?? entries[0] ?? null;
  const methods = entry ? entry.methods : [];

  useEffect(() => {
    if (!entry) return;
    if (!entry.methods.includes(method)) setMethod(entry.methods[0] ?? '');
    // A provider names the identity classes it can be owned as. Switching to a
    // provider that refuses the current one must not leave a stale choice that
    // the kernel would only refuse later.
    if (!entry.ownerKinds.includes(ownerKind)) setOwnerKind(entry.ownerKinds[0] ?? 'personal');
  }, [entry, method, ownerKind]);

  useEffect(() => {
    if (ownerKind !== 'institutional') return;
    if (!ownerId && orgs[0]) setOwnerId(orgs[0].organisationId);
  }, [ownerKind, ownerId, orgs]);

  function select(id: string) {
    setSelectedId(id);
    const row = rows.find((item) => item.id === id);
    if (row) setSnapshot(row);
    setError(null);
  }

  function focusRow(id: string | null) {
    if (!id) return;
    document.getElementById('cx-connection-' + id)?.focus();
  }

  function onRowKeyDown(event: KeyboardEvent<HTMLButtonElement>, row: ConnectionPayload, index: number) {
    const flat = groups.flatMap((group) => group.rows);
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      let next = index;
      if (event.key === 'ArrowDown') next = Math.min(flat.length - 1, index + 1);
      if (event.key === 'ArrowUp') next = Math.max(0, index - 1);
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = flat.length - 1;
      const target = flat[next];
      if (target) {
        select(target.id);
        focusRow(target.id);
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      select(row.id);
      inspectorRef.current?.focus();
    }
  }

  function onInspectorKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    focusRow(selectedId ?? groups.flatMap((group) => group.rows)[0]?.id ?? null);
  }

  async function act(key: string, run: () => Promise<unknown>, done: string) {
    setBusy(key);
    setError(null);
    setNote(null);
    try {
      await run();
      setNote(done);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The connection was not changed.');
    } finally {
      setBusy(null);
    }
  }

  function onAction(action: ConnectionAction, row: ConnectionPayload) {
    if (action === 'pause') {
      void act(
        'pause:' + row.id,
        () => api.connectPause(row.id),
        row.status === 'paused' ? 'Resumed.' : 'Paused. Calls through it stop until it is resumed.',
      );
      return;
    }
    if (action === 'agent') {
      void act(
        'agent:' + row.id,
        () => api.connectAgentAccess(row.id, !row.agentDiscoverable, row.agentActors),
        row.agentDiscoverable ? 'Hidden from agents.' : 'Visible to agents that hold the scopes.',
      );
      return;
    }
    if (action === 'rotate') {
      setRotateId(row.id);
      setNote('Rotation is prepared below: name the new material there and submit.');
      return;
    }
    void act(
      'revoke:' + row.id,
      () => api.connectRevoke(row.id, 'revoked from the console'),
      'Revoked. Its credential is dead and the next call stops.',
    );
  }

  async function open() {
    if (!entry) return;
    setBusy('open');
    setError(null);
    setNote(null);
    try {
      const answer = await api.connectCreate({
        catalogId: entry.id,
        method,
        kind: ownerKind,
        ownerId: ownerKind === 'institutional' ? ownerId : undefined,
        externalRef,
        scopes: scopes.split(',').map((scope) => scope.trim()).filter(Boolean),
        maxClass,
        credential: credential || undefined,
        agentDiscoverable,
      });
      setNote(
        answer.requested
          ? 'Recorded, not live — ' + answer.reason
          : 'Open and live. ' + entry.provider + ' is now reachable through the gateway.',
      );
      setExternalRef('');
      setCredential('');
      setSelectedId(answer.connection.id);
      setSnapshot(answer.connection);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The connection was not opened.');
    } finally {
      setBusy(null);
    }
  }

  async function rotate() {
    if (!rotateId || !rotateMaterial) return;
    setBusy('rotate');
    setError(null);
    setNote(null);
    try {
      const answer = await api.connectRotate(rotateId, rotateMaterial);
      setNote('Rotated. The new fingerprint is ' + answer.fingerprint + '.');
      setRotateMaterial('');
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The credential was not replaced.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="cx-console" aria-label="Connections">
      <p className="cx-caption">
        identity class · vault reference · class ceiling · agent visibility · the material never comes back
      </p>

      {live.state === 'ok' ? (
        <dl className="cx-readout" aria-label="Connection totals">
          <div className="cx-readout-cell">
            <dt>connections</dt>
            <dd>{String(rows.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>live</dt>
            <dd>{String(rows.filter((row) => row.status === 'active').length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>agent visible</dt>
            <dd>{String(rows.filter((row) => row.agentDiscoverable).length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={rows.some((row) => row.status === 'revoked') ? 'broken' : undefined}>
            <dt>revoked</dt>
            <dd>{String(rows.filter((row) => row.status === 'revoked').length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>audit entries</dt>
            <dd>{String(audit.length).padStart(2, '0')}</dd>
          </div>
        </dl>
      ) : (
        <p className="cx-caption" role="status">
          {live.state === 'error' ? 'connections: ' + live.message : 'connections: reading'}
        </p>
      )}

      <div className="cx-filters" role="group" aria-label="Filter by identity class">
        {KIND_FILTERS.map((id) => (
          <button key={id} type="button" className="cx-filter" aria-pressed={kind === id} onClick={() => setKind(id)}>
            {FILTER_LABEL[id]}
            <span className="cx-filter-count">{id === 'all' ? rows.length : rows.filter((row) => row.kind === id).length}</span>
          </button>
        ))}
      </div>

      {error ? (
        <p className="cx-note cx-note--breach" role="alert">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="cx-note" role="status">
          {note}
        </p>
      ) : null}

      <div className="cx-split">
        <div className="cx-split-list">
          <ConnectionsList
            live={live}
            kind={kind}
            groups={groups}
            activeId={activeId}
            busy={busy}
            onReload={reload}
            onSelect={select}
            onKeyDown={onRowKeyDown}
          />
        </div>
        <div
          className="cx-split-inspector"
          ref={inspectorRef}
          onKeyDown={onInspectorKeyDown}
        >
          <ConnectionInspector
            connection={selected}
            audit={audit}
            busy={busy}
            onAction={onAction}
            onClear={() => {
              setSelectedId(null);
              setSnapshot(null);
            }}
            onEscape={() => focusRow(selectedId ?? groups.flatMap((group) => group.rows)[0]?.id ?? null)}
          />
        </div>
      </div>

      <div className="cx-console-grid">
        <div>
          <h3 className="cx-subhead">Audit</h3>
          {audit.length === 0 ? (
            <p className="cx-note">audit: none yet</p>
          ) : (
            <table className="cx-mini-table">
              <caption className="sr-only">Every change to a connection, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Action</th>
                  <th scope="col">By</th>
                </tr>
              </thead>
              <tbody>
                {audit.map((entry) => (
                  <tr key={entry.id} data-connection-id={entry.connectionId}>
                    <th scope="row">
                      <span className="cx-registry-name">{entry.action}</span>
                      <span className="cx-registry-pub">{entry.connectionId} · {entry.detail || '—'}</span>
                    </th>
                    <td>{clockTime(entry.at)}</td>
                    <td>{entry.actorPersonId ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div>
          <h3 className="cx-subhead">Open a connection</h3>
          <form
            className="cx-form"
            onSubmit={(event) => {
              event.preventDefault();
              void open();
            }}
          >
            <FieldFrame label="Provider" hint={entry ? entry.limitations[0] ?? entry.auth.join(' · ') : undefined}>
              <select
                value={entry?.id ?? ''}
                onChange={(event) => {
                  setCatalogId(event.target.value);
                  setMethod('');
                }}
                required
              >
                {entries.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.provider}
                  </option>
                ))}
              </select>
            </FieldFrame>
            <FieldFrame label="External account or system" hint="The name the other side knows itself by.">
              <input
                type="text"
                value={externalRef}
                onChange={(event) => setExternalRef(event.target.value)}
                placeholder="ktda drop share 2026-11"
                required
              />
            </FieldFrame>
            <FieldFrame
              label="Identity class"
              hint={
                ownerKind === 'personal'
                  ? 'Your own account. It reaches nothing of an employer.'
                  : ownerKind === 'institutional'
                    ? 'The owning body, approved under a live mandate.'
                    : 'A service identity. An operator approves it; it owns nothing a person did not.'
              }
            >
              <select value={ownerKind} onChange={(event) => setOwnerKind(event.target.value as OwnerKind)}>
                {(Object.keys(KIND_LABEL) as OwnerKind[])
                  .filter((id) => entry?.ownerKinds.includes(id) ?? true)
                  .map((id) => (
                    <option key={id} value={id}>
                      {KIND_LABEL[id]}
                    </option>
                  ))}
              </select>
            </FieldFrame>
            {ownerKind === 'institutional' ? (
              <FieldFrame label="Owning organisation">
                <select value={ownerId} onChange={(event) => setOwnerId(event.target.value)} required>
                  <option value="">Choose a context</option>
                  {orgs.map((org) => (
                    <option key={org.organisationId} value={org.organisationId}>
                      {org.organisationName} · {org.role}
                    </option>
                  ))}
                </select>
              </FieldFrame>
            ) : null}
            <FieldFrame label="Method" hint={entry ? entry.methods.map((item) => item).join(' · ') : undefined}>
              <select value={method} onChange={(event) => setMethod(event.target.value)} required>
                {methods.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
            </FieldFrame>
            <FieldFrame label="Scopes" hint="Comma separated. Every tool checks its own scope against this list.">
              <input
                type="text"
                value={scopes}
                onChange={(event) => setScopes(event.target.value)}
                placeholder="read:ktda:batches, read:ktda:laboratory"
                required
              />
            </FieldFrame>
            <FieldFrame label="Class ceiling" hint="The most this connection may ever do.">
              <select value={maxClass} onChange={(event) => setMaxClass(event.target.value)}>
                <option value="read">read</option>
                <option value="draft">draft</option>
                <option value="write">write</option>
                <option value="consequential">consequential</option>
              </select>
            </FieldFrame>
            <FieldFrame label="Credential" optional hint="Stored in the vault. Only a fingerprint comes back.">
              <input
                type="password"
                value={credential}
                onChange={(event) => setCredential(event.target.value)}
                autoComplete="new-password"
              />
            </FieldFrame>
            <label className="op-field">
              <span className="op-field-q">Agent access</span>
              <input
                type="checkbox"
                checked={agentDiscoverable}
                onChange={(event) => setAgentDiscoverable(event.target.checked)}
              />
              <span className="op-field-hint">Tools on this connection are discoverable by agents holding the scopes.</span>
            </label>
            {entry && !entry.methods.includes('rest') ? (
              <p className="cx-note">
                {entry.provider} is offered over {entry.methods.join(' · ')} — the kernel checks that the method is
                wired before the connection goes live.
              </p>
            ) : null}
            {orgs.length === 0 && ownerKind === 'institutional' ? (
              <p className="cx-note">institutional blocked: no organisation mandate</p>
            ) : null}
            <div className="op-actions">
              <button
                className="op-btn"
                type="submit"
                disabled={busy === 'open' || !entry || (ownerKind === 'institutional' && orgs.length === 0)}
              >
                {busy === 'open' ? 'Opening…' : 'Open'}
              </button>
            </div>
            {busy === 'open' ? (
              <p className="cx-note" role="status">
                Waiting for the kernel to answer.
              </p>
            ) : null}
          </form>

          <h3 className="cx-subhead" style={{ marginTop: 36 }}>
            Rotate a credential
          </h3>
          <form
            className="cx-form"
            onSubmit={(event) => {
              event.preventDefault();
              void rotate();
            }}
          >
            <FieldFrame label="Connection">
              <select value={rotateId} onChange={(event) => setRotateId(event.target.value)} required>
                <option value="">Choose a connection</option>
                {rows
                  .filter((row) => row.status !== 'revoked')
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.provider} · {row.id}
                    </option>
                  ))}
              </select>
            </FieldFrame>
            <FieldFrame label="New material" hint="The old credential is revoked as the new one lands.">
              <input
                type="password"
                value={rotateMaterial}
                onChange={(event) => setRotateMaterial(event.target.value)}
                autoComplete="new-password"
                required
              />
            </FieldFrame>
            <div className="op-actions">
              <button className="op-btn" type="submit" disabled={busy === 'rotate' || !rotateId || !rotateMaterial}>
                {busy === 'rotate' ? 'Rotating…' : 'Rotate'}
              </button>
            </div>
            {rotateId ? (
              <p className="cx-note">The old credential is revoked as the new one lands. Nothing is claimed until the answer arrives.</p>
            ) : null}
          </form>
        </div>
      </div>
    </section>
  );
}

function ConnectionsList({
  live,
  kind,
  groups,
  activeId,
  busy,
  onReload,
  onSelect,
  onKeyDown,
}: {
  live: Live<ConnectionsPayload>;
  kind: OwnerKind | 'all';
  groups: StatusCount[];
  activeId: string | null;
  busy: string | null;
  onReload: () => void;
  onSelect: (id: string) => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>, row: ConnectionPayload, index: number) => void;
}) {
  if (live.state === 'error') {
    return (
      <div className="cx-list-state" role="alert">
        <p className="cx-note">The connection list could not be read — {live.message}.</p>
        <button className="op-btn" type="button" onClick={onReload}>
          Try again
        </button>
      </div>
    );
  }
  if (live.state === 'reading') {
    return (
      <div className="cx-list-state" role="status" aria-live="polite">
        <p className="cx-note">Reading connections.</p>
        <div className="op-skeleton" aria-hidden="true">
          <div className="op-skeleton-line" />
          <div className="op-skeleton-line" />
          <div className="op-skeleton-line" />
        </div>
      </div>
    );
  }

  const flat = groups.flatMap((group) => group.rows);
  if (flat.length === 0) {
    const filtered = kind !== 'all';
    return (
      <div className="cx-list-state">
        <p className="cx-inspector-empty-title">No connection in this class</p>
        <p className="cx-inspector-empty-hint">
          {filtered
            ? 'Choose All, or open a connection in this identity class with the form below.'
            : 'Open the first one with the form below. The provider list says what is documented, and what is only requested.'}
        </p>
      </div>
    );
  }

  return (
    <div className="cx-connection-groups">
      {groups.map((group) => (
        <section key={group.id} className="cx-connection-group" aria-labelledby={'cx-group-' + group.id}>
          <h3 className="cx-group-heading" id={'cx-group-' + group.id}>
            <span>{group.label}</span>
            <span className="cx-group-count" aria-hidden="true">
              · {group.count}
            </span>
            <span className="sr-only">, {group.count === 1 ? '1 connection' : group.count + ' connections'}</span>
          </h3>
          {group.rows.length === 0 ? (
            <p className="cx-group-empty">none in this state</p>
          ) : (
            <ul className="cx-connection-list" aria-label={group.label + ' connections'}>
              {group.rows.map((row) => {
                const index = flat.indexOf(row);
                const isActive = activeId === row.id;
                return (
                  <li key={row.id} data-connection-row={row.id}>
                    <button
                      type="button"
                      id={'cx-connection-' + row.id}
                      className="cx-connection-row"
                      aria-current={isActive ? 'true' : undefined}
                      tabIndex={isActive || (!activeId && index === 0) ? 0 : -1}
                      onClick={() => onSelect(row.id)}
                      onKeyDown={(event) => onKeyDown(event, row, index)}
                    >
                      <span className="cx-connection-row-main">
                        <span className="cx-connection-row-ref">{row.externalRef}</span>
                        <span className="cx-connection-row-provider">{row.provider}</span>
                        <span className="cx-connection-row-meta">
                          {KIND_LABEL[row.kind]} · {row.method} · {row.scopes.length} scopes
                          {busy && busy.endsWith(row.id) ? ' · waiting for the kernel' : ''}
                        </span>
                      </span>
                      <span className="cx-connection-row-state">
                        <span className="cx-connection-status" data-status={row.status}>
                          {STATUS_LABEL[row.status]}
                        </span>
                        <span className="cx-connection-row-last">{row.lastSyncAt ? clockTime(row.lastSyncAt) : 'no run'}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
