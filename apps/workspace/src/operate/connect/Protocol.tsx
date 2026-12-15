import { clockTime } from '../ui';
import { plural, useRead, type ConnectorsPayload, type ContextsPayload, type SdgPayload } from './shared';

/**
 * Protocol — the spec sheet, not the essay.
 *
 * Every row states a rule, the endpoint that enforces it, and what is missing.
 * Evidence stays labelled: VERIFIED, PROTOTYPE, TARGET, POLICY. A failed read
 * shows the error instead of a summary.
 */

type Evidence = 'VERIFIED' | 'PROTOTYPE' | 'TARGET' | 'POLICY';

interface SpecRow {
  name: string;
  rule: string;
  route: string;
  state: Evidence;
  gap: string;
}

const SPEC: SpecRow[] = [
  {
    name: 'Delegation',
    rule: 'Authority is a mandate. A self-grant is refused.',
    route: 'GET /api/contexts',
    state: 'VERIFIED',
    gap: 'agent actor',
  },
  {
    name: 'Exchange',
    rule: 'A key acts as the minting mandate. 60 calls/min. Replays are safe.',
    route: 'POST /api/exchange/v1/<command>',
    state: 'VERIFIED',
    gap: 'quota per plan',
  },
  {
    name: 'Fabric',
    rule: 'One connector registry. Health comes from a probe, never from a listing.',
    route: 'GET /api/connect/connectors',
    state: 'PROTOTYPE',
    gap: 'live probe per source',
  },
  {
    name: 'Events',
    rule: 'HMAC-SHA256 over <t>.<body>. Every attempt stored. 8 then dead.',
    route: 'GET /api/connect/events',
    state: 'PROTOTYPE',
    gap: 'scheduled dispatch',
  },
  {
    name: 'Channels',
    rule: 'Consent is per purpose, read at queue time, withdrawn without asking.',
    route: 'GET /api/channels',
    state: 'PROTOTYPE',
    gap: 'sender',
  },
  {
    name: 'Records',
    rule: 'Entries are hash-linked. A claim leaves as a signed bundle.',
    route: 'GET /api/provenance/verify',
    state: 'VERIFIED',
    gap: 'public reader',
  },
  {
    name: 'Refusals',
    rule: 'No reputation score. No tradable token. No blockchain prerequisite.',
    route: '—',
    state: 'POLICY',
    gap: '—',
  },
];

const REFUSALS = [
  'No reputation score',
  'No tradable token',
  'No blockchain prerequisite',
  'No shared group login',
  'No unofficial WhatsApp clients',
];

export function Protocol() {
  const [chain, recheck] = useRead<import('../../../shared/types').ChainVerification>('/api/provenance/verify');
  const [contexts] = useRead<ContextsPayload>('/api/contexts');
  const [sdg] = useRead<SdgPayload>('/api/integrations/sdg/kenya');
  const [connectors] = useRead<ConnectorsPayload>('/api/connect/connectors');

  return (
    <section className="cx-console" aria-label="Protocol">
      <p className="cx-caption">
        B24 · five surfaces · three foundations · {SPEC.length} rules
      </p>

      <table className="cx-mini-table cx-spec">
        <caption className="sr-only">
          Each rule, the endpoint that enforces it, its evidence state and what is missing.
        </caption>
        <thead>
          <tr>
            <th scope="col">Rule</th>
            <th scope="col">Endpoint</th>
            <th scope="col">State</th>
            <th scope="col">Missing</th>
          </tr>
        </thead>
        <tbody>
          {SPEC.map((row) => (
            <tr key={row.name} data-evidence={row.state}>
              <th scope="row">
                <span className="cx-registry-name">{row.name}</span>
                <span className="cx-registry-pub">{row.rule}</span>
              </th>
              <td>
                <code className="cx-route">{row.route}</code>
              </td>
              <td data-tone={row.state === 'VERIFIED' ? 'ok' : undefined}>{row.state}</td>
              <td>{row.gap}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="cx-console-grid cx-spec-readout">
        <div>
          <h3 className="cx-subhead">Live checks</h3>
          <dl className="cx-receipt" aria-live="polite">
            <div className="cx-receipt-row">
              <dt>Chain</dt>
              <dd data-tone={chain.state === 'ok' && !chain.data.verified ? 'broken' : undefined}>
                {chain.state === 'reading'
                  ? 'checking'
                  : chain.state === 'error'
                    ? chain.message
                    : chain.data.verified
                      ? 'verified'
                      : 'broken at ' + chain.data.brokenLinkAt}
              </dd>
            </div>
            <div className="cx-receipt-row">
              <dt>Entries</dt>
              <dd>
                {chain.state === 'ok'
                  ? chain.data.checked + ' checked · ' + chain.data.total + ' total'
                  : '—'}
              </dd>
            </div>
            <div className="cx-receipt-row">
              <dt>Mandates</dt>
              <dd>{contexts.state === 'ok' ? contexts.data.contexts.length : '—'}</dd>
            </div>
            <div className="cx-receipt-row">
              <dt>Wired</dt>
              <dd>
                {connectors.state === 'ok'
                  ? connectors.data.summary.wired + ' of ' + connectors.data.summary.total
                  : '—'}
              </dd>
            </div>
            <div className="cx-receipt-row">
              <dt>Read in</dt>
              <dd>
                {sdg.state === 'ok'
                  ? sdg.data.status === 'connected'
                    ? plural(sdg.data.observations.length, 'observation') + ' · ' + clockTime(sdg.data.fetchedAt)
                    : 'unreachable'
                  : sdg.state === 'error'
                    ? 'no answer'
                    : 'reading'}
              </dd>
            </div>
            <div className="cx-receipt-row">
              <dt>Checked</dt>
              <dd>{chain.state === 'ok' ? clockTime(new Date(chain.at).toISOString()) : '—'}</dd>
            </div>
          </dl>
          <div className="op-actions">
            <button
              className="op-btn"
              data-variant="quiet"
              type="button"
              onClick={recheck}
              disabled={chain.state === 'reading'}
            >
              Check chain
            </button>
          </div>
        </div>

        <div>
          <h3 className="cx-subhead">Refusals</h3>
          <ol className="cx-refusals">
            {REFUSALS.map((line, index) => (
              <li className="cx-refusal" key={line}>
                <span className="cx-refusal-mark">R{index + 1}</span>
                <p className="cx-refusal-line">{line}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
