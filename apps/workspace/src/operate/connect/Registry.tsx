import { useState } from 'react';
import { api } from '../../api';
import {
  ACCESS_LABEL,
  DIRECTION_LABEL,
  GROUP_LABEL,
  HEALTH_LABEL,
  useRead,
  type ConnectorGroup,
  type ConnectorsPayload,
  type Live,
} from './shared';

/**
 * Integrations — the connector registry.
 *
 * One row per boundary crossing: the direction it carries, the access method,
 * and the health of this host's path. A probe that did not run is `unknown`,
 * never green. No source is endorsed by being listed.
 */

export function Registry() {
  const [group, onGroup] = useState<ConnectorGroup | 'all'>('all');
  const [connectors, reload] = useRead<ConnectorsPayload>('/api/connect/connectors');
  const [checking, setChecking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rows = connectors.state === 'ok' ? connectors.data.connectors : [];
  const shown = group === 'all' ? rows : rows.filter((row) => row.group === group);
  const wired = rows.filter((row) => row.status === 'connected').length;
  const untested = rows.filter((row) => row.health === 'unknown').length;
  const unreachable = rows.filter((row) => row.health === 'unreachable').length;
  const checked = rows.reduce<string | null>(
    (latest, row) => (row.checkedAt && row.checkedAt > (latest ?? '') ? row.checkedAt : latest),
    null,
  );

  const filters: Array<{ id: ConnectorGroup | 'all'; label: string; count: number }> = [
    { id: 'all', label: 'All', count: rows.length },
    ...(Object.keys(GROUP_LABEL) as ConnectorGroup[]).map((id) => ({
      id,
      label: GROUP_LABEL[id],
      count: rows.filter((row) => row.group === id).length,
    })),
  ];

  async function check(id: string) {
    setChecking(id);
    setError(null);
    try {
      await api.checkConnector(id);
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The check did not finish.');
    } finally {
      setChecking(null);
    }
  }

  return (
    <section className="cx-console" aria-label="Registry">
      {connectors.state === 'ok' ? (
        <dl className="cx-readout" aria-label="Registry totals">
          <div className="cx-readout-cell">
            <dt>sources</dt>
            <dd>{String(rows.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>wired</dt>
            <dd>{String(wired).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>not tested</dt>
            <dd>{String(untested).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={unreachable > 0 ? 'broken' : undefined}>
            <dt>unreachable</dt>
            <dd>{String(unreachable).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>checked</dt>
            <dd>{checked ? new Date(checked).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '—'}</dd>
          </div>
        </dl>
      ) : (
        <p className="cx-caption" role="status">
          {connectors.state === 'error' ? 'registry: ' + connectors.message : 'registry: reading'}
        </p>
      )}

      <div className="cx-filters" role="group" aria-label="Filter by class">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className="cx-filter"
            aria-pressed={group === filter.id}
            onClick={() => onGroup(filter.id)}
          >
            {filter.label}
            <span className="cx-filter-count">{filter.count}</span>
          </button>
        ))}
      </div>

      {error ? (
        <p className="cx-note" role="alert">
          {error}
        </p>
      ) : null}

      <RegistryBody
        connectors={connectors}
        shown={shown}
        checking={checking}
        onCheck={check}
      />
    </section>
  );
}

function RegistryBody({
  connectors,
  shown,
  checking,
  onCheck,
}: {
  connectors: Live<ConnectorsPayload>;
  shown: ConnectorsPayload['connectors'];
  checking: string | null;
  onCheck: (id: string) => void;
}) {
  if (connectors.state === 'error') {
    return <p className="cx-note">The registry could not be read — {connectors.message}.</p>;
  }
  if (connectors.state === 'reading') {
    return <p className="cx-note">Reading the registry.</p>;
  }
  if (shown.length === 0) {
    return <p className="cx-note">No source in this class.</p>;
  }
  return (
    <table className="cx-registry-table">
      <caption className="sr-only">Connectors with direction, access, health and licence.</caption>
      <thead>
        <tr>
          <th scope="col">Source</th>
          <th scope="col">Direction</th>
          <th scope="col">Access</th>
          <th scope="col">State</th>
          <th scope="col">Licence</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((row) => (
          <tr key={row.id} data-health={row.health}>
            <th scope="row">
              <span className="cx-registry-name">{row.name}</span>
              <span className="cx-registry-pub">{row.publisher}</span>
            </th>
            <td>{DIRECTION_LABEL[row.direction]}</td>
            <td>{ACCESS_LABEL[row.access]}</td>
            <td data-tone={row.health}>
              {HEALTH_LABEL[row.health]}
              <span className="cx-registry-sub">
                {row.status === 'connected' ? 'wired' : 'not wired'}
                {row.checkedAt ? ' · checked ' + new Date(row.checkedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : ''}
              </span>
              {row.status === 'connected' ? (
                <button
                  type="button"
                  className="cx-check"
                  onClick={() => onCheck(row.id)}
                  disabled={checking === row.id}
                >
                  {checking === row.id ? 'Checking' : 'Check'}
                </button>
              ) : null}
            </td>
            <td>{row.licence}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
