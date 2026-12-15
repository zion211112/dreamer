import { useState } from 'react';
import { api } from '../../api';
import {
  EVIDENCE_LABEL,
  useRead,
  type CatalogEntryPayload,
  type CatalogPayload,
  type Evidence,
  type Live,
} from './shared';

/**
 * Catalog — what can be connected, and on what evidence.
 *
 * One row per provider. The evidence label is a fact about this build:
 * prototype means a call runs here, documented means a published interface we
 * have not called, requested means no arrangement exists yet. A probe button
 * appears only where a path is wired, because a probe that did not run is not
 * a pass.
 */

function connectorIdFor(entryId: string): string {
  return 'CON-' + entryId.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function Catalog() {
  const [catalog, reload] = useRead<CatalogPayload>('/api/connect/catalog');
  const [evidence, setEvidence] = useState<Evidence | 'all'>('all');
  const [checking, setChecking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const entries = catalog.state === 'ok' ? catalog.data.entries : [];
  const adapters = catalog.state === 'ok' ? catalog.data.adapters : [];
  const shown = evidence === 'all' ? entries : entries.filter((entry) => entry.evidence === evidence);

  const counts: Array<{ id: Evidence | 'all'; label: string; count: number }> = [
    { id: 'all', label: 'All', count: entries.length },
    ...(Object.keys(EVIDENCE_LABEL) as Evidence[]).map((id) => ({
      id,
      label: EVIDENCE_LABEL[id],
      count: entries.filter((entry) => entry.evidence === id).length,
    })),
  ];

  async function probe(entry: CatalogEntryPayload) {
    setChecking(entry.id);
    setError(null);
    try {
      await api.checkConnector(connectorIdFor(entry.id));
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The probe did not finish.');
    } finally {
      setChecking(null);
    }
  }

  return (
    <section className="cx-console" aria-label="Catalog">
      {catalog.state === 'ok' ? (
        <dl className="cx-readout" aria-label="Catalog totals">
          <div className="cx-readout-cell">
            <dt>providers</dt>
            <dd>{String(catalog.data.summary.total).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>wired</dt>
            <dd>{String(catalog.data.summary.wired).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>documented</dt>
            <dd>{String(catalog.data.summary.documented).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={catalog.data.summary.requested > 0 ? 'warn' : undefined}>
            <dt>requested</dt>
            <dd>{String(catalog.data.summary.requested).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>adapters</dt>
            <dd>
              {catalog.data.summary.adaptersWired}/{adapters.length}
            </dd>
          </div>
        </dl>
      ) : (
        <p className="cx-caption" role="status">
          {catalog.state === 'error' ? 'catalog: ' + catalog.message : 'catalog: reading'}
        </p>
      )}

      <div className="cx-filters" role="group" aria-label="Filter by evidence">
        {counts.map((filter) => (
          <button
            key={filter.id}
            type="button"
            className="cx-filter"
            aria-pressed={evidence === filter.id}
            onClick={() => setEvidence(filter.id)}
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

      <CatalogBody
        catalog={catalog}
        shown={shown}
        checking={checking}
        onProbe={probe}
      />

      <h3 className="cx-subhead">Methods</h3>
      <table className="cx-mini-table">
        <caption className="sr-only">Adapter methods, what they accept and whether they run here</caption>
        <thead>
          <tr>
            <th scope="col">Method</th>
            <th scope="col">Auth</th>
            <th scope="col">Read / write</th>
            <th scope="col">Runs here</th>
          </tr>
        </thead>
        <tbody>
          {adapters.map((adapter) => (
            <tr key={adapter.method} data-evidence={adapter.wired ? 'prototype' : 'requested'}>
              <th scope="row">
                <span className="cx-registry-name">{adapter.label}</span>
                <span className="cx-registry-pub">{adapter.contract}</span>
              </th>
              <td>{adapter.auth.join(' · ')}</td>
              <td>
                {adapter.reads ? 'read' : '—'} / {adapter.writes ? 'write' : '—'}
              </td>
              <td data-tone={adapter.wired ? 'ok' : 'unreachable'}>{adapter.wired ? 'yes' : 'no'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function CatalogBody({
  catalog,
  shown,
  checking,
  onProbe,
}: {
  catalog: Live<CatalogPayload>;
  shown: CatalogEntryPayload[];
  checking: string | null;
  onProbe: (entry: CatalogEntryPayload) => void;
}) {
  if (catalog.state === 'error') {
    return <p className="cx-note">catalog: {catalog.message}</p>;
  }
  if (catalog.state === 'reading') {
    return <p className="cx-note" role="status">catalog: reading</p>;
  }
  if (shown.length === 0) {
    return <p className="cx-note">no provider in this class</p>;
  }
  return (
    <table className="cx-registry-table">
      <caption className="sr-only">Providers with capabilities, data, permissions and evidence</caption>
      <thead>
        <tr>
          <th scope="col">Provider</th>
          <th scope="col">Methods</th>
          <th scope="col">Evidence</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((entry) => (
          <tr key={entry.id} data-evidence={entry.evidence}>
            <th scope="row">
              <span className="cx-registry-name">{entry.provider}</span>
              <span className="cx-registry-pub">{entry.capabilities.join(' · ')}</span>
              <span className="cx-entry-meta">
                data: {entry.data.join(', ')}
                <br />
                needs: {entry.permissions.join(', ')}
                {entry.limitations.length ? (
                  <>
                    <br />
                    limits: {entry.limitations.join(' ')}
                  </>
                ) : null}
                {entry.tools.length ? (
                  <>
                    <br />
                    tools: {entry.tools.map((tool) => tool.id + ' [' + tool.class + ']').join(' ')}
                  </>
                ) : null}
              </span>
            </th>
            <td>
              {entry.methods.join(' · ')}
              <span className="cx-registry-sub">{entry.reads ? 'reads' : 'no read'}</span>
              <span className="cx-registry-sub">{entry.writes ? 'writes' : 'no write'}</span>
            </td>
            <td data-tone={entry.evidence === 'prototype' ? 'ok' : entry.evidence === 'requested' ? 'unreachable' : undefined}>
              {EVIDENCE_LABEL[entry.evidence]}
            </td>
            <td>
              {entry.status}
              {/* The endpoint is a machine fact in a sentence-length string: it
                  wraps (cx-entry-meta) instead of stretching the row. */}
              <span className="cx-entry-meta">{entry.endpoint}</span>
              {entry.status === 'wired' ? (
                <button
                  type="button"
                  className="cx-check"
                  onClick={() => onProbe(entry)}
                  disabled={checking === entry.id}
                >
                  {checking === entry.id ? 'Checking' : 'Probe'}
                </button>
              ) : null}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}