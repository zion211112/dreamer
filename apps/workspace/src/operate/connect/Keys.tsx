import { useEffect, useState } from 'react';
import { api } from '../../api';
import { FieldFrame, clockTime } from '../ui';
import { useRead, type ConnectorsPayload, type ContextsPayload, type KeysPayload } from './shared';

/**
 * API keys — the inbound side of the exchange.
 *
 * A key is minted by a person who holds an organisation mandate. On a call, the
 * kernel re-checks that mandate, then runs the command as that person for that
 * organisation. Revoking the mandate revokes the key's authority. The raw key is
 * shown once; only its hash is stored.
 */

export function Keys() {
  const [keys, reload] = useRead<KeysPayload>('/api/connect/keys');
  const [connectors] = useRead<ConnectorsPayload>('/api/connect/connectors');
  const [contexts] = useRead<ContextsPayload>('/api/contexts');

  const [label, setLabel] = useState('');
  const [organisationId, setOrganisationId] = useState('');
  const [connectorId, setConnectorId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const orgs = contexts.state === 'ok' ? contexts.data.contexts : [];
  const rows = keys.state === 'ok' ? keys.data.keys : [];
  const connectorRows = connectors.state === 'ok' ? connectors.data.connectors : [];

  useEffect(() => {
    if (connectorId || connectorRows.length === 0) return;
    const wired = connectorRows.find((row) => row.status === 'connected') ?? connectorRows[0];
    if (wired) setConnectorId(wired.id);
  }, [connectorRows, connectorId]);

  async function create() {
    setBusy(true);
    setError(null);
    setCreated(null);
    try {
      if (!organisationId) throw new Error('Choose the organisation.');
      if (!connectorId) throw new Error('Choose the connector.');
      const answer = await api.createConnectKey({ organisationId, connectorId, label });
      setCreated(answer.key);
      setLabel('');
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The key was not created.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cx-console" aria-label="API keys">
      <p className="cx-caption">
        POST /api/exchange/v1/&lt;command&gt; · 60/min/key · Idempotency-Key · scope: minting mandate
      </p>

      {created ? (
        <div className="cx-secret" role="status">
          <p className="cx-secret-title">key · shown once</p>
          <code className="cx-secret-value">{created}</code>
          <p className="cx-secret-note">
            <code>Authorization: Bearer &lt;key&gt;</code>
          </p>
        </div>
      ) : null}

      <div className="cx-console-grid">
        <div>
          <h3 className="cx-subhead">Active keys</h3>
          {keys.state === 'error' ? (
            <p className="cx-note">keys: {keys.message}</p>
          ) : keys.state === 'reading' ? (
            <p className="cx-note" role="status">keys: reading</p>
          ) : rows.length === 0 ? (
            <p className="cx-note">keys: none</p>
          ) : (
            <table className="cx-mini-table">
              <caption className="sr-only">API keys by label, connection and state</caption>
              <thead>
                <tr>
                  <th scope="col">Key</th>
                  <th scope="col">State</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const connector = connectorRows.find((item) => item.id === row.connectorId);
                  return (
                    <tr key={row.id}>
                      <th scope="row">
                        <span className="cx-registry-name">{row.label}</span>
                        <span className="cx-registry-pub">
                          aptk_{row.prefix}… · {connector?.name ?? row.connectorId} · {row.organisationId}
                        </span>
                      </th>
                      <td data-tone={row.revokedAt ? 'unreachable' : 'ok'}>
                        {row.revokedAt ? 'revoked' : 'active'}
                        <span className="cx-registry-sub">
                          {row.lastUsedAt ? 'last used ' + clockTime(row.lastUsedAt) : 'never used'}
                        </span>
                      </td>
                      <td>
                        {row.revokedAt ? null : (
                          <button
                            type="button"
                            className="cx-check"
                            disabled={busy}
                            onClick={async () => {
                              await api.revokeConnectKey(row.id);
                              reload();
                            }}
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div>
          <h3 className="cx-subhead">Mint</h3>
          <form
            className="cx-form"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <FieldFrame label="Label">
              <input
                type="text"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="Kirinyaga schools sync"
                required
              />
            </FieldFrame>
            <FieldFrame label="Organisation">
              <select value={organisationId} onChange={(event) => setOrganisationId(event.target.value)} required>
                <option value="">Choose a context</option>
                {orgs.map((org) => (
                  <option key={org.organisationId} value={org.organisationId}>
                    {org.organisationName} · {org.role}
                  </option>
                ))}
              </select>
            </FieldFrame>
            <FieldFrame label="Connector">
              <select value={connectorId} onChange={(event) => setConnectorId(event.target.value)} required>
                {connectorRows.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.name}
                  </option>
                ))}
              </select>
            </FieldFrame>
            {orgs.length === 0 ? <p className="cx-note">mint blocked: no organisation mandate</p> : null}
            {error ? <p className="cx-note" role="alert">{error}</p> : null}
            <div className="op-actions">
              <button className="op-btn" type="submit" disabled={busy || orgs.length === 0}>
                Mint
              </button>
            </div>
          </form>
        </div>
      </div>
    </section>
  );
}
