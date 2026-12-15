import { useState } from 'react';
import { api } from '../../api';
import { clockTime, distanceTo } from '../ui';
import {
  CLASS_LABEL,
  useRead,
  type ApprovalPayload,
  type ApprovalsPayload,
  type CallsPayload,
  type Live,
  type ToolsPayload,
  type ToolRunPayload,
} from './shared';

/**
 * Tools — what a caller may discover, what waited for a human, what ran.
 *
 * Three tables, one story. Discovery is filtered before it is shown: a tool
 * the caller cannot run is absent or carries the refusal that explains it. A
 * consequential action opens an approval row and waits; a human other than the
 * requester decides. Every call lands in the log, allowed or refused.
 */

export function Tools() {
  const [tools, reloadTools] = useRead<ToolsPayload>('/api/connect/tools');
  const [approvals, reloadApprovals] = useRead<ApprovalsPayload>('/api/connect/approvals');
  const [calls, reloadCalls] = useRead<CallsPayload>('/api/connect/calls?limit=40');

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<ToolRunPayload | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  const toolRows = tools.state === 'ok' ? tools.data.tools : [];
  const refused = tools.state === 'ok' ? tools.data.refused : [];
  const approvalRows = approvals.state === 'ok' ? approvals.data.approvals : [];
  const callRows = calls.state === 'ok' ? calls.data.calls : [];
  const pending = approvalRows.filter((row) => row.status === 'pending');

  async function call(toolId: string) {
    setBusy(toolId);
    setError(null);
    setRun(null);
    try {
      const answer = await api.connectCallTool({ toolId });
      setRun(answer);
      reloadTools();
      reloadApprovals();
      reloadCalls();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The call did not run.');
    } finally {
      setBusy(null);
    }
  }

  async function decide(approval: ApprovalPayload, decision: 'approved' | 'refused') {
    setBusy('decide:' + approval.id);
    setError(null);
    try {
      await api.connectDecide(approval.id, decision, reasons[approval.id] ?? '');
      reloadApprovals();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The decision did not land.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="cx-console" aria-label="Tools">
      <p className="cx-caption">
        discovery filtered before it is shown · a consequential action waits for a human · every call is a row
      </p>

      {tools.state === 'ok' ? (
        <dl className="cx-readout cx-readout--four" aria-label="Gateway totals">
          <div className="cx-readout-cell">
            <dt>tools offered</dt>
            <dd>{String(toolRows.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={refused.length > 0 ? 'broken' : undefined}>
            <dt>refused connections</dt>
            <dd>{String(refused.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell" data-tone={pending.length > 0 ? 'broken' : undefined}>
            <dt>awaiting a human</dt>
            <dd>{String(pending.length).padStart(2, '0')}</dd>
          </div>
          <div className="cx-readout-cell">
            <dt>calls logged</dt>
            <dd>{String(callRows.length).padStart(2, '0')}</dd>
          </div>
        </dl>
      ) : (
        <p className="cx-caption" role="status">
          {tools.state === 'error' ? 'tools: ' + tools.message : 'tools: reading'}
        </p>
      )}

      {error ? (
        <p className="cx-note" role="alert">{error}</p>
      ) : null}

      {run ? (
        <div className="cx-secret" role="status">
          <p className="cx-secret-title">
            {run.toolId} · {run.status === 'executed' ? 'executed' : run.status === 'awaiting_approval' ? 'waiting for a human' : 'refused'}
          </p>
          <code className="cx-secret-value">
            {run.message ?? 'ran in ' + run.durationMs + ' ms'}
            {run.code ? '\ncode: ' + run.code : ''}
            {run.status === 'executed' ? '\n' + summarize(run.result) : ''}
          </code>
          {run.approvalId ? (
            <p className="cx-secret-note">
              Approval <code>{run.approvalId}</code> is waiting. A human other than the requester decides it below.
            </p>
          ) : null}
        </div>
      ) : null}

      <h3 className="cx-subhead">Discoverable</h3>
      <ToolsBody live={tools} rows={toolRows} busy={busy} onCall={call} />

      {refused.length > 0 ? (
        <>
          <h3 className="cx-subhead" style={{ marginTop: 36 }}>Not discoverable</h3>
          <table className="cx-mini-table">
            <caption className="sr-only">Connections withheld from discovery, with the reason</caption>
            <thead>
              <tr>
                <th scope="col">Connection</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {refused.map((row) => (
                <tr key={row.connectionId}>
                  <th scope="row">
                    <span className="cx-registry-name">{row.provider}</span>
                    <span className="cx-registry-pub">{row.connectionId}</span>
                  </th>
                  <td data-tone="unknown">{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <h3 className="cx-subhead" style={{ marginTop: 36 }}>Approvals</h3>
      {approvals.state === 'error' ? (
        <p className="cx-note">approvals: {approvals.message}</p>
      ) : approvals.state === 'reading' ? (
        <p className="cx-note" role="status">approvals: reading</p>
      ) : approvalRows.length === 0 ? (
        <p className="cx-note">approvals: none. A consequential action opens one here.</p>
      ) : (
        <table className="cx-mini-table">
          <caption className="sr-only">Approval rows: a request, then a decision by someone else</caption>
          <thead>
            <tr>
              <th scope="col">Request</th>
              <th scope="col">Status</th>
              <th scope="col">Decision</th>
            </tr>
          </thead>
          <tbody>
            {approvalRows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  <span className="cx-registry-name">{row.toolId}</span>
                  <span className="cx-registry-pub">
                    {row.id} · asked by {row.requestedByPersonId} · payload {row.payloadHash.slice(0, 12)}
                  </span>
                  <span className="cx-entry-meta">
                    {row.status === 'pending'
                      ? 'expires ' + distanceTo(row.expiresAt)
                      : row.decidedAt
                        ? 'decided ' + clockTime(row.decidedAt) + (row.decisionReason ? ' · ' + row.decisionReason : '')
                        : ''}
                  </span>
                </th>
                <td data-tone={row.status === 'approved' ? 'ok' : row.status === 'pending' ? 'unknown' : 'unreachable'}>
                  {row.status}
                  <span className="cx-registry-sub">{row.decidedByPersonId ? 'by ' + row.decidedByPersonId : 'nobody yet'}</span>
                </td>
                <td>
                  {row.status === 'pending' ? (
                    <>
                      <input
                        type="text"
                        className="op-input"
                        style={{ marginBottom: 6 }}
                        placeholder="reason (optional)"
                        aria-label={'Reason for the decision on ' + row.id}
                        value={reasons[row.id] ?? ''}
                        onChange={(event) => setReasons((all) => ({ ...all, [row.id]: event.target.value }))}
                      />
                      <button
                        type="button"
                        className="cx-check"
                        disabled={busy !== null}
                        onClick={() => void decide(row, 'approved')}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        className="cx-check"
                        disabled={busy !== null}
                        onClick={() => void decide(row, 'refused')}
                      >
                        Refuse
                      </button>
                      <span className="cx-registry-sub">a request you approve yourself is not a check</span>
                    </>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h3 className="cx-subhead" style={{ marginTop: 36 }}>Call log</h3>
      {calls.state === 'error' ? (
        <p className="cx-note">calls: {calls.message}</p>
      ) : calls.state === 'reading' ? (
        <p className="cx-note" role="status">calls: reading</p>
      ) : callRows.length === 0 ? (
        <p className="cx-note">calls: none yet</p>
      ) : (
        <table className="cx-mini-table">
          <caption className="sr-only">Every call through the gateway, allowed or refused, newest first</caption>
          <thead>
            <tr>
              <th scope="col">Call</th>
              <th scope="col">Class</th>
              <th scope="col">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {callRows.map((row) => (
              <tr key={row.id}>
                <th scope="row">
                  <span className="cx-registry-name">{row.toolId}</span>
                  <span className="cx-registry-pub">
                    {clockTime(row.createdAt)} · {row.actorKind} {row.actorPersonId ?? '—'} · {row.connectionId}
                  </span>
                  {row.resultRef ? <span className="cx-entry-meta">produced {row.resultRef}</span> : null}
                </th>
                <td>
                  {CLASS_LABEL[row.toolClass as keyof typeof CLASS_LABEL] ?? row.toolClass}
                  <span className="cx-registry-sub">{row.durationMs === null ? '—' : row.durationMs + ' ms'}</span>
                </td>
                <td data-tone={row.status === 'executed' ? 'ok' : row.status === 'refused' ? 'unreachable' : 'unknown'}>
                  {row.status}
                  <span className="cx-registry-sub">{row.code ?? '—'}</span>
                  {row.message ? <span className="cx-entry-meta">{row.message}</span> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function ToolsBody({
  live,
  rows,
  busy,
  onCall,
}: {
  live: Live<ToolsPayload>;
  rows: ToolsPayload['tools'];
  busy: string | null;
  onCall: (toolId: string) => void;
}) {
  if (live.state === 'error') {
    return <p className="cx-note">tools: {live.message}</p>;
  }
  if (live.state === 'reading') {
    return <p className="cx-note" role="status">tools: reading</p>;
  }
  if (rows.length === 0) {
    return (
      <p className="cx-note">
        no tool is discoverable to you. Open a connection with the scopes a tool needs, and turn on agent access.
      </p>
    );
  }
  return (
    <table className="cx-registry-table">
      <caption className="sr-only">Tools this caller may discover, with class, scopes and availability</caption>
      <thead>
        <tr>
          <th scope="col">Tool</th>
          <th scope="col">Class</th>
          <th scope="col">Scopes</th>
          <th scope="col">State</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((tool) => (
          <tr key={tool.connectionId + ':' + tool.id} data-evidence={tool.available ? 'prototype' : 'requested'}>
            <th scope="row">
              <span className="cx-registry-name">{tool.id}</span>
              <span className="cx-registry-pub">{tool.label}</span>
              <span className="cx-registry-note">{tool.note}</span>
              <span className="cx-entry-meta">
                {tool.provider} · {tool.connectionId}
              </span>
            </th>
            <td data-tone={tool.class === 'consequential' ? 'unreachable' : 'ok'}>
              {CLASS_LABEL[tool.class]}
              <span className="cx-registry-sub">{tool.confirmation === 'human' ? 'needs a human' : 'no confirmation'}</span>
            </td>
            <td>
              {tool.scopes.join(' · ')}
              <span className="cx-registry-sub">holds {tool.heldScopes.join(' · ') || 'nothing'}</span>
              <span className="cx-registry-sub">ceiling {tool.maxClass}</span>
            </td>
            <td data-tone={tool.available ? 'ok' : 'unreachable'}>
              {tool.available ? 'runs here' : 'refused'}
              {tool.available ? (
                <button
                  type="button"
                  className="cx-check"
                  disabled={busy !== null}
                  onClick={() => onCall(tool.id)}
                >
                  {busy === tool.id ? 'Running' : 'Run'}
                </button>
              ) : (
                <span className="cx-entry-meta">{tool.refusal}</span>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** What an executor answered, in one short block. The shape is the executor's. */
function summarize(result: unknown): string {
  if (result === null || result === undefined) return 'no result';
  if (typeof result !== 'object') return String(result);
  const record = result as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ['rows', 'duplicates', 'source', 'readAt', 'runId', 'resultRef', 'intentionId']) {
    const value = record[key];
    if (value === undefined || value === null) continue;
    parts.push(key + ': ' + (Array.isArray(value) ? value.length + ' rows' : String(value)));
  }
  return parts.length ? parts.join(' · ') : JSON.stringify(result).slice(0, 240);
}