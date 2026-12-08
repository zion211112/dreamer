import { useEffect, useRef, useState } from 'react';
import type { BootstrapPayload, ChainVerification, Claim, ProvenanceEntry } from '../../shared/types';
import { api } from '../api';
import { Chip, Empty, SearchField, Segmented, Section, Stats, Surface, clockTime, money, shortDate } from './ui';

export type RecordsLens = 'ledger' | 'claims' | 'outbox' | 'money';
type Lens = RecordsLens;

function matches(entry: ProvenanceEntry, query: string): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  return (
    entry.entityId.toLowerCase().includes(needle) ||
    entry.commandName.toLowerCase().includes(needle) ||
    entry.rationale.toLowerCase().includes(needle) ||
    entry.actorId.toLowerCase().includes(needle)
  );
}

/** The ledger as an auditor would take it away: one row per appended entry. */
function ledgerCsv(entries: ProvenanceEntry[]): string {
  const head = [
    'seq',
    'recorded_at',
    'command',
    'entity_type',
    'entity_id',
    'actor',
    'institution',
    'rationale',
    'payload_hash',
    'prev_log_hash',
    'entry_hash',
  ];
  const cell = (value: unknown) => {
    const text = String(value ?? '');
    return /[",\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const rows = entries.map((entry) => [
    entry.seq,
    entry.createdAt,
    entry.commandName,
    entry.entityType,
    entry.entityId,
    entry.actorId,
    entry.institutionId,
    entry.rationale,
    entry.payloadHash,
    entry.prevLogHash,
    entry.entryHash,
  ]);
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
}

function exportLedger(entries: ProvenanceEntry[]): void {
  const blob = new Blob([ledgerCsv(entries)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'aptlabs-ledger-' + new Date().toISOString().slice(0, 10) + '.csv';
  link.click();
  URL.revokeObjectURL(url);
}

/**
 * Records is the canon: what was appended, by whom, in what order. It is the
 * only surface where the answer to "why is this like this?" is literally a list.
 */
export function RecordsSurface({
  data,
  initialLens,
  onLensConsumed,
  onDispatch,
  dispatchingId,
  onOpenClaim,
}: {
  data: BootstrapPayload;
  initialLens?: Lens;
  onLensConsumed?: () => void;
  onDispatch?: (outboxId: string) => void;
  dispatchingId?: string | null;
  onOpenClaim?: (undertakingId: string) => void;
}) {
  const [lens, setLens] = useState<Lens>(initialLens ?? 'ledger');
  const [query, setQuery] = useState('');
  const [older, setOlder] = useState<ProvenanceEntry[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState<string | null>(null);
  const [chain, setChain] = useState<ChainVerification | null>(null);
  const [checkingChain, setCheckingChain] = useState(false);
  const canDispatch = data.currentActor.permissions.includes('connect_dispatch');

  useEffect(() => {
    onLensConsumed?.();
    // The lens is a one-shot request from Today, not a binding.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The bootstrap window plus whatever older pages the reader has asked for.
  const ledger = (() => {
    const seen = new Set(data.provenance.map((entry) => entry.seq));
    return [...data.provenance, ...older.filter((entry) => !seen.has(entry.seq))];
  })();
  const entries = ledger.filter((entry) => matches(entry, query));
  const claims = data.claims.filter((claim) =>
    query ? (claim.code + ' ' + claim.title).toLowerCase().includes(query.toLowerCase()) : true
  );
  const outbox = data.outbox.filter((event) =>
    query ? (event.eventType + ' ' + event.aggregateId).toLowerCase().includes(query.toLowerCase()) : true
  );
  const movements = data.human.movements.filter((movement) =>
    query
      ? (movement.kind + ' ' + movement.note + ' ' + movement.rail + ' ' + movement.id + ' ' + movement.status)
          .toLowerCase()
          .includes(query.toLowerCase())
      : true
  );
  const pending = data.outbox.filter((event) => event.deliveryStatus !== 'delivered').length;
  const settled = data.claims.filter((claim) => claim.assuranceState === 'independently_verified').length;
  // The payload carries the newest window; the total is what the window hides.
  const ledgerTotal = data.provenanceTotal ?? ledger.length;
  const windowed = ledgerTotal > data.provenance.length;
  const canPage = !query && ledger.length < ledgerTotal;

  async function loadOlder() {
    const last = ledger[ledger.length - 1];
    if (!last || loadingOlder) return;
    setLoadingOlder(true);
    setOlderError(null);
    try {
      const page = await api.provenance(last.seq);
      setOlder((prev) => [...prev, ...page.entries]);
      // A wider window is a new claim; the old answer no longer covers it.
      setChain(null);
    } catch (err) {
      setOlderError(err instanceof Error ? err.message : 'Older entries could not be read.');
    } finally {
      setLoadingOlder(false);
    }
  }

  // A search answers for the ledger, not for the page in view: when a query is
  // present and the reader still holds only the newest window, read the rest.
  const searchPaging = useRef(false);
  useEffect(() => {
    if (!query || searchPaging.current) return;
    const last = ledger[ledger.length - 1];
    if (!last || ledger.length >= ledgerTotal) return;
    searchPaging.current = true;
    setLoadingOlder(true);
    (async () => {
      let cursor = last.seq;
      let held = ledger.length;
      let total = ledgerTotal;
      const collected: ProvenanceEntry[] = [];
      for (let page = 0; page < 20 && held < total && cursor > 1; page += 1) {
        const next = await api.provenance(cursor);
        if (next.entries.length === 0) break;
        collected.push(...next.entries);
        held += next.entries.length;
        total = next.total;
        cursor = next.entries[next.entries.length - 1].seq;
      }
      if (collected.length > 0) {
        setOlder((prev) => [...prev, ...collected]);
        setChain(null);
      }
    })()
      .catch((err) => {
        setOlderError(err instanceof Error ? err.message : 'Older entries could not be read.');
      })
      .finally(() => {
        searchPaging.current = false;
        setLoadingOlder(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, ledger.length, ledgerTotal]);

  async function verifyChain() {
    const newest = ledger[0];
    const oldest = ledger[ledger.length - 1];
    if (!newest || !oldest || checkingChain) return;
    setCheckingChain(true);
    setOlderError(null);
    try {
      setChain(await api.verifyProvenance(oldest.seq, newest.seq));
    } catch (err) {
      setOlderError(err instanceof Error ? err.message : 'The chain could not be verified.');
    } finally {
      setCheckingChain(false);
    }
  }

  const padSeq = (seq: number) => String(seq).padStart(4, '0');

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="Records"
      lead="Every governed action is appended with a hash that names its predecessor. Nothing here can be edited, only superseded — which is what makes the rest of the workspace arguable."
      aside={
        <>
          <span className="op-aside-line">
            {`${ledgerTotal.toLocaleString('en-KE')} entries in the ledger`}
          </span>
          <span className="op-aside-line">{data.sovereigntyStats.activeScopeLabel}</span>
        </>
      }
    >
      <Stats
        items={[
          {
            label: 'Entries',
            value: ledger.length,
            hint: windowed
              ? `${ledgerTotal.toLocaleString('en-KE')} in the ledger`
              : 'Newest first in this view',
          },
          { label: 'Settled claims', value: settled, hint: 'Independently verified' },
          { label: 'Undelivered', value: pending, hint: 'Outbox events awaiting dispatch' },
        ]}
      />

      <div className="op-toolbar">
        <Segmented
          label="Records lens"
          value={lens}
          onChange={setLens}
          options={[
            { value: 'ledger', label: 'Ledger' },
            { value: 'claims', label: 'Claims' },
            { value: 'outbox', label: 'Outbox' },
            { value: 'money', label: 'Money' },
          ]}
        />
        <SearchField
          label="Search records"
          value={query}
          onChange={setQuery}
          placeholder="Search by code, command or actor"
        />
      </div>

      {lens === 'ledger' ? (
        <Section
          title="Provenance ledger"
          meta={
            query
              ? loadingOlder && ledger.length < ledgerTotal
                ? 'searching ' + ledgerTotal.toLocaleString('en-KE') + ' entries…'
                : (entries.length === 1 ? '1 match' : entries.length + ' matches') +
                  ' in ' +
                  ledgerTotal.toLocaleString('en-KE') +
                  ' entries'
              : !windowed
                ? entries.length + ' entries'
                : ledger.length + ' of ' + ledgerTotal.toLocaleString('en-KE') + ' entries'
          }
          action={
            <>
              {ledger.length > 0 && !query ? (
                <button
                  className="op-inline-action"
                  type="button"
                  onClick={verifyChain}
                  disabled={checkingChain}
                  title={'Recheck the predecessor links across the ' + ledger.length + ' entries loaded'}
                >
                  {checkingChain ? 'Checking…' : 'Verify chain'}
                </button>
              ) : null}
              {canPage ? (
                <button
                  className="op-inline-action"
                  type="button"
                  onClick={loadOlder}
                  disabled={loadingOlder}
                  title={'Read the entries before seq ' + (ledger[ledger.length - 1]?.seq ?? '')}
                >
                  {loadingOlder ? 'Reading…' : 'Older entries'}
                </button>
              ) : null}
              {entries.length > 0 ? (
                <button
                  className="op-inline-action"
                  type="button"
                  onClick={() => exportLedger(entries)}
                  title={'Download these ' + entries.length + ' entries as CSV'}
                >
                  Export CSV
                </button>
              ) : null}
            </>
          }
        >
          {olderError ? (
            <p className="op-flash" data-tone="error" role="alert">
              {olderError}
            </p>
          ) : null}
          {chain ? (
            <p className="op-chain" data-state={chain.verified ? 'intact' : 'broken'} role="status">
              {chain.verified
                ? `Chain intact · ${chain.checked} entries checked · seq ${padSeq(chain.fromSeq ?? 0)}–${padSeq(chain.toSeq ?? 0)} of ${chain.total.toLocaleString('en-KE')}`
                : chain.brokenLinkAt !== null
                  ? `Break at seq ${padSeq(chain.brokenLinkAt)} — this entry does not name its predecessor.`
                  : 'The chain could not be checked.'}
            </p>
          ) : null}
          {entries.length === 0 ? (
            <Empty
              title="No entries match."
              hint={
                windowed
                  ? 'Search covers the ' +
                    ledger.length +
                    ' entries loaded so far. Try a command such as verify_claim, an entity code, or an actor id.'
                  : 'Try a command such as verify_claim, an entity code, or an actor id.'
              }
              action={
                query ? (
                  <button className="op-btn" type="button" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div
              className="op-ledger-wrap"
              role="region"
              aria-label="Provenance ledger, scrollable"
              tabIndex={0}
            >
              <table className="op-ledger op-ledger--proof">
                <caption className="sr-only">Provenance ledger, newest first</caption>
                <colgroup>
                  <col style={{ width: 52 }} />
                  <col style={{ width: 142 }} />
                  <col style={{ width: 228 }} />
                  <col style={{ width: 142 }} />
                  <col />
                  <col style={{ width: 92 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Seq</th>
                    <th scope="col">When</th>
                    <th scope="col">Command</th>
                    <th scope="col">Entity</th>
                    <th scope="col">Rationale</th>
                    <th scope="col">Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {[...entries]
                    .sort((a, b) => b.seq - a.seq)
                    .map((entry) => (
                      <tr key={entry.id}>
                        <td className="op-mono">{String(entry.seq).padStart(4, '0')}</td>
                        <td className="op-quiet op-nowrap">
                          {shortDate(entry.createdAt)} · {clockTime(entry.createdAt)}
                        </td>
                        <td className="op-mono" title={entry.commandName}>
                          {entry.commandName}
                        </td>
                        <td className="op-mono" title={entry.entityId}>
                          {entry.entityId}
                        </td>
                        <td>{entry.rationale}</td>
                        <td className="op-hash">{entry.entryHash.slice(0, 10)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      ) : null}

      {lens === 'claims' ? (
        <Section title="Claims register" meta={claims.length + ' claims'}>
          {claims.length === 0 ? (
            <Empty
              title="No claims match."
              hint="Claims appear here the moment an institution asserts delivery."
              action={
                query ? (
                  <button className="op-btn" type="button" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="op-entries">
              {claims.map((claim: Claim) => (
                <div className="op-entry" key={claim.id}>
                  <span className="op-entry-label">{claim.code}</span>
                  <div className="op-entry-body">
                    <p className="op-entry-title">{claim.title}</p>
                    <p className="op-entry-text">{claim.assertionText}</p>
                    <div className="op-entry-chips">
                      <Chip state={claim.assuranceState} />
                      <Chip label={claim.reviewDisposition} tone="neutral" />
                      <Chip label={claim.evidenceArtifacts.length + ' artifacts'} tone="neutral" />
                      <Chip label={claim.undertakingId} tone="neutral" />
                    </div>
                    <p className="op-entry-meta">
                      Recorded {shortDate(claim.recordedAt)} · payload {claim.payloadHash.slice(0, 12)}
                    </p>
                    {onOpenClaim ? (
                      <button
                        className="op-inline-action"
                        type="button"
                        onClick={() => onOpenClaim(claim.undertakingId)}
                      >
                        Open dossier
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Section>
      ) : null}

      {lens === 'outbox' ? (
        <Section title="Dispatch outbox" meta={outbox.length + ' events'}>
          {outbox.length === 0 ? (
            <Empty
              title="Nothing queued."
              hint="Outbound integration events appear here before they leave the institution."
              action={
                query ? (
                  <button className="op-btn" type="button" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div
              className="op-ledger-wrap"
              role="region"
              aria-label="Outbox, scrollable"
              tabIndex={0}
            >
              <table className="op-ledger op-ledger--outbox">
              <caption className="sr-only">Outbox events and their delivery state</caption>
                <colgroup>
                  <col />
                  <col style={{ width: 132 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 124 }} />
                  <col style={{ width: 108 }} />
                  <col style={{ width: 104 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    <th scope="col">Aggregate</th>
                    <th scope="col">Target</th>
                    <th scope="col">Status</th>
                    <th scope="col">Recorded</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {outbox.map((event) => {
                    const delivered = event.deliveryStatus === 'delivered';
                    return (
                      <tr key={event.id}>
                        <td className="op-mono">{event.eventType}</td>
                        <td className="op-mono">{event.aggregateId}</td>
                        <td className="op-quiet">{event.targetSystem}</td>
                        <td>
                          <Chip
                            label={event.deliveryStatus.replace(/_/g, ' ')}
                            tone={delivered ? 'verified' : event.deliveryStatus === 'dead_letter' ? 'breach' : 'contested'}
                          />
                        </td>
                        <td className="op-quiet">{shortDate(event.createdAt)}</td>
                        <td>
                          {delivered || !onDispatch || !canDispatch ? null : (
                            <button
                              className="op-inline-action"
                              type="button"
                              disabled={dispatchingId === event.id}
                              onClick={() => onDispatch(event.id)}
                            >
                              {dispatchingId === event.id ? 'Sending…' : 'Dispatch'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      ) : null}

      {lens === 'money' ? (
        <Section title="Money ledger" meta={movements.length + ' movements'}>
          <Stats
            items={[
              { label: 'Spendable', value: money(data.human.wallet.cashKes), hint: 'Settled balance' },
              {
                label: 'Pending',
                value: money(data.human.wallet.pendingKes),
                hint: 'Sent to a rail, not yet confirmed',
                tone: data.human.wallet.pendingKes > 0 ? 'attention' : undefined,
              },
              { label: 'Invested', value: money(data.human.wallet.investedKes), hint: 'Committed to assets' },
            ]}
          />
          {movements.length === 0 ? (
            <Empty
              title="No movements yet."
              hint="A deposit, an investment and a payout each append a line here. A balance with no lines is not a balance — it is a claim."
              action={
                query ? (
                  <button className="op-btn" type="button" onClick={() => setQuery('')}>
                    Clear search
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="op-ledger-wrap" role="region" aria-label="Money movements, scrollable" tabIndex={0}>
              <table className="op-ledger op-ledger--outbox">
                <caption className="sr-only">Wallet movements and their settlement state</caption>
                <thead>
                  <tr>
                    <th scope="col">Movement</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Rail</th>
                    <th scope="col">Status</th>
                    <th scope="col">Reference</th>
                    <th scope="col">Recorded</th>
                  </tr>
                </thead>
                <tbody>
                  {movements.map((movement) => (
                    <tr key={movement.id}>
                      <td>
                        <span className="op-mono">{movement.kind.replace(/_/g, ' ')}</span>
                        <span className="op-quiet" style={{ display: 'block' }}>
                          {movement.note}
                        </span>
                      </td>
                      <td className="op-mono">{money(movement.amountKes)}</td>
                      <td className="op-quiet">{movement.rail}</td>
                      <td>
                        <Chip
                          label={movement.status}
                          tone={
                            movement.status === 'settled'
                              ? 'verified'
                              : movement.status === 'failed'
                                ? 'breach'
                                : 'contested'
                          }
                        />
                      </td>
                      <td className="op-quiet">{movement.referenceId ?? '—'}</td>
                      <td className="op-quiet">{shortDate(movement.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      ) : null}

      <p className="op-note">
        <strong>Verify chain</strong> rechecks the entries in view: each one carries the hash of the
        entry before it, so a rewritten history would have to be rewritten forwards from the change.
        Order and continuity are what this proves — not the payload, which is stored only as a hash.
      </p>
    </Surface>
  );
}
