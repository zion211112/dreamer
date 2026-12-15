import { clockTime } from '../ui';
import { useRead, type DataPayload, type KtdaPayload, type MappingPayload, type SyncRunPayload } from './shared';

/**
 * Data — what came in, and the arrangement it came under.
 *
 * This is lineage, not restatement. A run records how many rows were read and
 * how many were already known; a mapping is the citation from an external row
 * to the record it supports. The originating system stays the authority for
 * its own numbers, and nothing here overwrites it.
 */

export function Data() {
  const [data, reloadData] = useRead<DataPayload>('/api/connect/data');
  const [ktda] = useRead<KtdaPayload>('/api/connect/ktda');

  const runs = data.state === 'ok' ? data.data.runs : [];
  const mappings = data.state === 'ok' ? data.data.mappings : [];
  const connections = data.state === 'ok' ? data.data.connections : [];

  const nameOf = (connectionId: string) =>
    connections.find((row) => row.id === connectionId)?.provider ?? connectionId;

  return (
    <section className="cx-console" aria-label="Data">
      <p className="cx-caption">
        lineage, not restatement · every row keeps its citation · the source stays the authority for its own numbers
      </p>

      {data.state === 'ok' ? (
        <dl className="cx-readout" aria-label="Lineage totals">
          <div className="cx-readout-cell">
            <dt>runs</dt>
            <dd>{String(runs.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>rows read</dt>
            <dd>{String(runs.reduce((sum, run) => sum + run.rowsRead, 0)).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>new</dt>
            <dd>{String(runs.reduce((sum, run) => sum + run.rowsNew, 0)).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>duplicates</dt>
            <dd>{String(runs.reduce((sum, run) => sum + run.rowsDuplicate, 0)).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={runs.some((run) => run.rowsConflict > 0) ? 'broken' : undefined}>
            <dt>conflicts</dt>
            <dd>{String(runs.reduce((sum, run) => sum + run.rowsConflict, 0)).padStart(2, '0')}</dd>
          </div>
        </dl>
      ) : (
        <p className="cx-caption" role="status">
          {data.state === 'error' ? 'data: ' + data.message : 'data: reading'}
        </p>
      )}

      <h3 className="cx-subhead">Sync runs</h3>
      <Runs runs={runs} nameOf={nameOf} state={data.state} message={data.state === 'error' ? data.message : null} />

      <h3 className="cx-subhead" style={{ marginTop: 36 }}>Mappings</h3>
      <Mappings
        mappings={mappings}
        nameOf={nameOf}
        state={data.state}
        message={data.state === 'error' ? data.message : null}
      />

      <h3 className="cx-subhead" style={{ marginTop: 36 }}>Arrangement on file</h3>
      {ktda.state === 'error' ? (
        <p className="cx-note">arrangement: {ktda.message}</p>
      ) : ktda.state === 'reading' ? (
        <p className="cx-note" role="status">arrangement: reading</p>
      ) : (
        <>
          <p className="cx-note">
            {ktda.data.contract.provider} publishes no public API. What exists is narrower and checkable:{' '}
            {ktda.data.contract.arrangement}, over {ktda.data.contract.transports.join(' or ')} — and{' '}
            {ktda.data.contract.writeBack ? 'records may be written back' : 'nothing is ever written back'}.
          </p>
          <table className="cx-mini-table">
            <caption className="sr-only">The domains the arrangement covers, and what each one needs</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col">Fields</th>
                <th scope="col">Standing</th>
              </tr>
            </thead>
            <tbody>
              {ktda.data.contract.domains.map((domain) => (
                <tr key={domain.id} data-evidence={domain.personal ? 'POLICY' : domain.inSample ? 'prototype' : 'TARGET'}>
                  <th scope="row">
                    <span className="cx-registry-name">{domain.label}</span>
                    <span className="cx-registry-pub">{domain.id}</span>
                  </th>
                  <td>{domain.fields.join(', ')}</td>
                  <td data-tone={domain.personal ? 'unreachable' : domain.inSample ? 'ok' : 'unknown'}>
                    {domain.personal ? 'personal data' : 'operational data'}
                    <span className="cx-registry-sub">
                      {domain.personal ? 'separate lawful basis' : domain.inSample ? 'in the sample' : 'not in the sample'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function Runs({
  runs,
  nameOf,
  state,
  message,
}: {
  runs: SyncRunPayload[];
  nameOf: (id: string) => string;
  state: 'reading' | 'ok' | 'error';
  message: string | null;
}) {
  if (state === 'error') return <p className="cx-note">runs: {message}</p>;
  if (state === 'reading') return <p className="cx-note" role="status">runs: reading</p>;
  if (runs.length === 0) return <p className="cx-note">runs: none yet. A read through the gateway lands here.</p>;
  return (
    <table className="cx-registry-table">
      <caption className="sr-only">Sync runs with row counts and the cursor they left</caption>
      <thead>
        <tr>
          <th scope="col">Run</th>
          <th scope="col">Rows</th>
          <th scope="col">Cursor</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <tr key={run.id} data-evidence="prototype">
            <th scope="row">
              <span className="cx-registry-name">{nameOf(run.connectionId)}</span>
              <span className="cx-registry-pub">
                {run.toolId ?? '—'} · {clockTime(run.startedAt)}
                {run.finishedAt ? ' → ' + clockTime(run.finishedAt) : ''}
              </span>
              {run.note ? <span className="cx-registry-note">{run.note}</span> : null}
              <span className="cx-entry-meta">
                {run.id} · schema v{run.schemaVersion} · transform {run.transformVersion}
              </span>
            </th>
            <td>
              {run.rowsRead} read
              <span className="cx-registry-sub">{run.rowsNew} new</span>
              <span className="cx-registry-sub">{run.rowsDuplicate} duplicates</span>
              {run.rowsConflict ? <span className="cx-registry-sub">{run.rowsConflict} conflicts</span> : null}
            </td>
            <td>
              <code>{run.cursorAfter ?? '—'}</code>
            </td>
            <td data-tone={run.status === 'ok' || run.status === 'completed' ? 'ok' : 'unreachable'}>{run.status}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Mappings({
  mappings,
  nameOf,
  state,
  message,
}: {
  mappings: MappingPayload[];
  nameOf: (id: string) => string;
  state: 'reading' | 'ok' | 'error';
  message: string | null;
}) {
  if (state === 'error') return <p className="cx-note">mappings: {message}</p>;
  if (state === 'reading') return <p className="cx-note" role="status">mappings: reading</p>;
  if (mappings.length === 0) return <p className="cx-note">mappings: none yet</p>;
  return (
    <table className="cx-mini-table">
      <caption className="sr-only">One citation per external row, from the source to the record it supports</caption>
      <thead>
        <tr>
          <th scope="col">External</th>
          <th scope="col">Internal</th>
          <th scope="col">Retrieved</th>
        </tr>
      </thead>
      <tbody>
        {mappings.map((mapping) => (
          <tr key={mapping.id}>
            <th scope="row">
              <span className="cx-registry-name">{mapping.externalRef}</span>
              <span className="cx-registry-pub">
                {nameOf(mapping.connectionId)}
                {mapping.externalTs ? ' · ' + mapping.externalTs : ''}
              </span>
            </th>
            <td>
              {mapping.internalEntity}
              <span className="cx-registry-sub">{mapping.internalRef}</span>
              <span className="cx-registry-sub">transform {mapping.transformVersion}</span>
            </td>
            <td>{clockTime(mapping.retrievedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
