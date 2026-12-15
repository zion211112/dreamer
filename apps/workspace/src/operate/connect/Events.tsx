import { useState } from 'react';
import { api, type ConnectDispatchResult } from '../../api';
import { FieldFrame, clockTime } from '../ui';
import { plural, useRead, type ConnectorsPayload, type ContextsPayload, type EventsPayload, type Live, type SubscriptionsPayload } from './shared';

/**
 * Events — the outbound network.
 *
 * A subscription names an endpoint and the event types it wants. Each delivery
 * carries an HMAC-SHA256 signature over "<unix time>.<body>", so the receiver
 * can check it without trusting us. Every attempt is a row; a failure stays
 * visible. Dispatch is manual in this prototype, and the page says so.
 */

export function Events() {
  const [events, reloadEvents] = useRead<EventsPayload>('/api/connect/events?limit=40');
  const [subscriptions, reloadSubscriptions] = useRead<SubscriptionsPayload>('/api/connect/subscriptions');
  const [connectors] = useRead<ConnectorsPayload>('/api/connect/connectors');
  const [contexts] = useRead<ContextsPayload>('/api/contexts');

  const [endpointUrl, setEndpointUrl] = useState('');
  const [eventType, setEventType] = useState('*');
  const [organisationId, setOrganisationId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const orgs = contexts.state === 'ok' ? contexts.data.contexts : [];
  const wired =
    connectors.state === 'ok' ? connectors.data.connectors.filter((row) => row.status === 'connected') : [];
  const active = subscriptions.state === 'ok' ? subscriptions.data.subscriptions.filter((row) => row.active) : [];
  const log = events.state === 'ok' ? events.data.events : [];

  async function create() {
    setBusy(true);
    setError(null);
    setMessage(null);
    setSecret(null);
    try {
      if (!organisationId) throw new Error('Choose the organisation.');
      const connectorId = wired[0]?.id ?? '';
      if (!connectorId) throw new Error('No connector is registered.');
      const created = await api.createSubscription({ organisationId, connectorId, eventType, endpointUrl });
      setSecret(created.secret);
      setEndpointUrl('');
      reloadSubscriptions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The subscription was not created.');
    } finally {
      setBusy(false);
    }
  }

  async function act(run: () => Promise<ConnectDispatchResult[]>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const results = await run();
      setMessage(
        results.length === 0
          ? 'Nothing pending.'
          : 'Attempted ' + plural(results.length, 'delivery') + ', ' +
            results.filter((row) => row.status === 'delivered').length + ' delivered.',
      );
      reloadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The dispatch did not run.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="cx-console" aria-label="Events">
      <p className="cx-caption">
        dispatch: manual · signature: hmac-sha256 · attempts: 8 then dead
      </p>

      {secret ? (
        <div className="cx-secret" role="status">
          <p className="cx-secret-title">signing secret · shown once</p>
          <code className="cx-secret-value">{secret}</code>
          <p className="cx-secret-note">
            <code>X-APT-Signature: t=…,v1=…</code> over <code>&lt;t&gt;.&lt;body&gt;</code>
          </p>
          <button
            type="button"
            className="op-btn"
            data-variant="quiet"
            onClick={() => void navigator.clipboard?.writeText(secret)}
          >
            Copy
          </button>
        </div>
      ) : null}

      <div className="cx-console-grid">
        <div>
          <h3 className="cx-subhead">Subscriptions</h3>
          <SubscriptionList
            subscriptions={subscriptions}
            active={active}
            busy={busy}
            onRevoke={async (id) => {
              await api.revokeSubscription(id);
              reloadSubscriptions();
            }}
          />

          <form
            className="cx-form"
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            <FieldFrame label="Endpoint" hint="https, or http on localhost.">
              <input
                type="url"
                value={endpointUrl}
                onChange={(event) => setEndpointUrl(event.target.value)}
                placeholder="https://partner.example/events"
                required
              />
            </FieldFrame>
            <FieldFrame label="Events" hint="A dotted name, or * for all.">
              <input type="text" value={eventType} onChange={(event) => setEventType(event.target.value)} />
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
            {orgs.length === 0 ? <p className="cx-note">No organisation mandate.</p> : null}
            <div className="op-actions">
              <button className="op-btn" type="submit" disabled={busy || orgs.length === 0}>
                Create
              </button>
            </div>
          </form>
        </div>

        <div>
          <div className="cx-subhead-row">
            <h3 className="cx-subhead">Deliveries</h3>
            <button
              className="op-btn"
              data-variant="quiet"
              type="button"
              disabled={busy}
              onClick={() => void act(() => api.dispatchEvents().then((answer) => answer.results))}
            >
              Dispatch
            </button>
          </div>
          {message ? <p className="cx-note" role="status">{message}</p> : null}
          {error ? <p className="cx-note" role="alert">{error}</p> : null}
          <DeliveryLog
            events={events}
            log={log}
            busy={busy}
            onReplay={(id) => act(() => api.replayEvent(id).then((answer) => answer.results))}
          />
        </div>
      </div>
    </section>
  );
}

function SubscriptionList({
  subscriptions,
  active,
  busy,
  onRevoke,
}: {
  subscriptions: Live<SubscriptionsPayload>;
  active: SubscriptionsPayload['subscriptions'];
  busy: boolean;
  onRevoke: (id: string) => Promise<void>;
}) {
  if (subscriptions.state === 'error') {
    return <p className="cx-note">subscriptions: {subscriptions.message}</p>;
  }
  if (active.length === 0) {
    return <p className="cx-note">subscriptions: none</p>;
  }
  return (
    <table className="cx-mini-table">
      <caption className="sr-only">Active webhook subscriptions</caption>
      <thead>
        <tr>
          <th scope="col">Endpoint</th>
          <th scope="col">Events</th>
          <th scope="col" />
        </tr>
      </thead>
      <tbody>
        {active.map((row) => (
          <tr key={row.id}>
            <th scope="row">
              <span className="cx-registry-name">{row.endpointUrl}</span>
              <span className="cx-registry-pub">{row.id}</span>
            </th>
            <td>{row.eventType === '*' ? 'all' : row.eventType}</td>
            <td>
              <button type="button" className="cx-check" disabled={busy} onClick={() => void onRevoke(row.id)}>
                Revoke
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DeliveryLog({
  events,
  log,
  busy,
  onReplay,
}: {
  events: Live<EventsPayload>;
  log: EventsPayload['events'];
  busy: boolean;
  onReplay: (id: string) => void;
}) {
  if (events.state === 'error') {
    return <p className="cx-note">outbox: {events.message}</p>;
  }
  if (events.state === 'reading') {
    return <p className="cx-note" role="status">outbox: reading</p>;
  }
  if (log.length === 0) {
    return <p className="cx-note">outbox: none</p>;
  }
  return (
    <table className="cx-mini-table">
      <caption className="sr-only">Outbox events and their delivery attempts</caption>
      <thead>
        <tr>
          <th scope="col">Event</th>
          <th scope="col">State</th>
          <th scope="col" />
        </tr>
      </thead>
      <tbody>
        {log.map((row) => {
          const last = row.attempts[0];
          return (
            <tr key={row.id}>
              <th scope="row">
                <span className="cx-registry-name">{row.eventType}</span>
                <span className="cx-registry-pub">
                  {row.aggregateId} · {clockTime(row.createdAt)}
                </span>
              </th>
              <td data-tone={row.deliveryStatus === 'delivered' ? 'ok' : undefined}>
                {row.deliveryStatus}
                <span className="cx-registry-sub">
                  {last
                    ? last.status + (last.responseCode ? ' · ' + last.responseCode : '') + ' · ' + clockTime(last.attemptedAt)
                    : row.deliveryStatus === 'pending'
                      ? 'no attempt yet'
                      : 'no attempt on record'}
                </span>
              </td>
              <td>
                <button type="button" className="cx-check" disabled={busy} onClick={() => onReplay(row.id)}>
                  Replay
                </button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
