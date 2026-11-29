import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  LayoutGrid,
  Lock,
  Search,
  Table2,
  X,
} from 'lucide-react';
import type { BootstrapPayload, VisibilityScope } from '../../shared/types';
import {
  EpistemicPill,
  HashBadge,
  ScopeBadge,
  formatKes,
  formatShortTime,
} from './EpistemicUI';
import { EntityEmblem, type EmblemKind } from './OntologyGlyphs';
import type { UndertakingStratum } from './UndertakingWorkspace';

type RegisterTable =
  | 'ledgers'
  | 'undertakings'
  | 'claims'
  | 'commitments'
  | 'activities'
  | 'resources'
  | 'actors'
  | 'institutions'
  | 'provenance';

type RegisterView = 'grid' | 'timeline' | 'gallery';

interface UnifiedRecordRow {
  id: string;
  table: RegisterTable;
  emblem: EmblemKind;
  code: string;
  title: string;
  subtitle: string;
  status: string;
  timestamp: string;
  scope?: VisibilityScope;
  hash?: string;
  undertakingId?: string | null;
  attributes: Array<[string, string]>;
  claimId?: string;
}

interface Props {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onExportVcToVerifier: (claimId: string) => Promise<any>;
}

export function RecordsModule({ data, onOpenUndertaking, onExportVcToVerifier }: Props) {
  const [table, setTable] = useState<RegisterTable>('ledgers');
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'compute' | 'production_rights' | 'monetary_settlement'>('all');
  const [view, setView] = useState<RegisterView>('grid');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);
  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);

  const tables: Array<{ id: RegisterTable; label: string; count: number; emblem: EmblemKind }> = [
    { id: 'ledgers', label: '3 Authoritative Ledgers', count: data.ppe.ledgers.length, emblem: 'commitment' },
    { id: 'undertakings', label: 'Undertakings', count: data.undertakings.length, emblem: 'undertaking' },
    { id: 'claims', label: 'Claims & Evidence', count: data.claims.length, emblem: 'claim' },
    { id: 'commitments', label: 'Commitments', count: data.commitments.length, emblem: 'commitment' },
    { id: 'activities', label: 'Activities', count: data.activities.length, emblem: 'activity' },
    { id: 'resources', label: 'Resources', count: data.resources.length, emblem: 'resource' },
    { id: 'actors', label: 'People & Actors', count: data.actors.length, emblem: 'actor' },
    { id: 'institutions', label: 'Institutions', count: data.institutions.length, emblem: 'institution' },
    { id: 'provenance', label: 'Provenance Log', count: data.provenance.length, emblem: 'decision' },
  ];

  const rows: UnifiedRecordRow[] = useMemo(() => {
    if (table === 'ledgers') {
      return data.ppe.ledgers
        .filter((l) => ledgerFilter === 'all' || l.ledgerType === ledgerFilter)
        .map((l) => ({
          id: l.id,
          table: 'ledgers',
          emblem:
            l.ledgerType === 'compute'
              ? 'workflow'
              : l.ledgerType === 'production_rights'
              ? 'knowledge'
              : 'commitment',
          code: l.code,
          title: l.title,
          subtitle: `${l.ledgerType.replace(/_/g, ' ').toUpperCase()} · ${l.counterparty} · ${l.metricValue}`,
          status: l.standing,
          timestamp: l.recordedAt,
          hash: l.evidenceHash,
          undertakingId: l.undertakingId,
          attributes: [
            ['Ledger', l.ledgerType.replace(/_/g, ' ').toUpperCase()],
            ['Entry Code', l.code],
            ['Production Cell', l.cellId ?? 'Network-Wide'],
            ['Counterparty', l.counterparty],
            ['Verified Metric', l.metricValue],
            ['Value (KES)', l.amountKes != null ? formatKes(l.amountKes) : 'Non-Monetary / Credited'],
            ['Rights Holder', l.rightsHolder ?? 'N/A (Settlement / Metering Entry)'],
            ['Creator Royalty', l.royaltyPct != null ? `${l.royaltyPct}% per unit (Protected)` : 'None'],
            ['Evidence SHA-256', l.evidenceHash],
          ],
        }));
    }

    if (table === 'undertakings') {
      return data.undertakings.map((u) => ({
        id: u.id,
        table: 'undertakings',
        emblem: 'undertaking',
        code: u.code,
        title: u.title,
        subtitle: `wf@${u.workflowVersion} · ${u.currentStage.replace(/_/g, ' ')}`,
        status: u.assuranceState,
        timestamp: u.updatedAt,
        scope: 'undertaking_scoped',
        undertakingId: u.id,
        attributes: [
          ['Code', u.code],
          ['Workflow Version', `${u.workflowId} (${u.workflowVersion})`],
          ['Stage', u.currentStage],
          ['Lifecycle / Obligation', `${u.lifecycleState} · ${u.obligationState}`],
          ['Execution / Assurance', `${u.executionState} · ${u.assuranceState}`],
          ['Budget Envelope', formatKes(u.budgetEnvelopeKes, u.budgetRedacted)],
          ['Lead Institution', instMap.get(u.leadInstitutionId)?.name ?? u.leadInstitutionId],
          ['External ERP Ref', u.externalErpRef ?? 'None'],
        ],
      }));
    }

    if (table === 'claims') {
      return data.claims.map((c) => ({
        id: c.id,
        table: 'claims',
        emblem: 'claim',
        code: c.code,
        title: c.title,
        subtitle: `${c.claimType} · ${c.evidenceArtifacts.length} sealed artifacts`,
        status: c.assuranceState,
        timestamp: c.recordedAt,
        scope: c.visibilityScope,
        hash: c.payloadHash,
        undertakingId: c.undertakingId,
        claimId: c.id,
        attributes: [
          ['Claim Code', c.code],
          ['Undertaking', c.undertakingId],
          ['Type', c.claimType],
          ['Submitter', actorMap.get(c.submittedBy)?.name ?? c.submittedBy],
          ['Observed At', formatShortTime(c.observedAt)],
          ['Recorded At', formatShortTime(c.recordedAt)],
          ['Review Disposition', c.reviewDisposition],
          ['Payload SHA-256', c.payloadHash],
        ],
      }));
    }

    if (table === 'commitments') {
      return data.commitments.map((c) => ({
        id: c.id,
        table: 'commitments',
        emblem: 'commitment',
        code: c.code,
        title: c.title,
        subtitle: `${formatKes(c.amountKes)} · Due ${c.dueDate}`,
        status: c.obligationState,
        timestamp: c.createdAt,
        scope: c.visibilityScope,
        undertakingId: c.undertakingId,
        attributes: [
          ['Commitment Code', c.code],
          ['Undertaking', c.undertakingId],
          ['Promisor', actorMap.get(c.promisorActorId)?.name ?? c.promisorActorId],
          ['Promisor Institution', instMap.get(c.promisorInstitutionId)?.name ?? c.promisorInstitutionId],
          ['Value', formatKes(c.amountKes)],
          ['Due Date', c.dueDate],
          ['Obligation State', c.obligationState],
          ['Deliverable', c.deliverableSummary],
        ],
      }));
    }

    if (table === 'activities') {
      return data.activities.map((a) => ({
        id: a.id,
        table: 'activities',
        emblem: 'activity',
        code: a.code,
        title: a.workPackageTitle,
        subtitle: `${a.activityType} · ${a.locationCoords}${a.syncConflict && !a.syncConflict.resolved ? ' · SYNC CONFLICT' : ''}`,
        status: a.syncConflict && !a.syncConflict.resolved ? 'conflict' : a.executionState,
        timestamp: a.observedAt,
        scope: a.visibilityScope,
        undertakingId: a.undertakingId,
        attributes: [
          ['Activity Code', a.code],
          ['Undertaking', a.undertakingId],
          ['Actor', actorMap.get(a.actorId)?.name ?? a.actorId],
          ['Observed At (Field)', formatShortTime(a.observedAt)],
          ['Recorded At (Server)', formatShortTime(a.recordedAt)],
          ['Device ID', a.deviceId ?? 'Desk client'],
          ['Execution State', a.executionState],
          ['Summary', a.summary],
        ],
      }));
    }

    if (table === 'resources') {
      return data.resources.map((r) => ({
        id: r.id,
        table: 'resources',
        emblem: 'resource',
        code: r.code,
        title: r.name,
        subtitle: `${r.location} · ${r.capabilityTags.join(', ')}`,
        status: r.conditionState,
        timestamp: '2026-11-26T00:00:00Z',
        attributes: [
          ['Asset Code', r.code],
          ['Type', r.resourceType],
          ['Legal Owner', instMap.get(r.ownerInstitutionId)?.name ?? r.ownerInstitutionId],
          ['Active Custodian', instMap.get(r.custodianInstitutionId)?.name ?? r.custodianInstitutionId],
          ['Location', r.location],
          ['Condition', r.conditionState],
          ['Capabilities', r.capabilityTags.join(', ')],
        ],
      }));
    }

    if (table === 'actors') {
      return data.actors.map((a) => ({
        id: a.id,
        table: 'actors',
        emblem: 'actor',
        code: a.id,
        title: a.name,
        subtitle: `${a.role} · ${instMap.get(a.institutionId)?.code ?? a.institutionId}`,
        status: a.actorType,
        timestamp: '2026-11-26T00:00:00Z',
        attributes: [
          ['Actor ID', a.id],
          ['Name', a.name],
          ['Role', a.role],
          ['Type', a.actorType],
          ['Institution', instMap.get(a.institutionId)?.name ?? a.institutionId],
          ['Permissions', a.permissions.join(', ')],
        ],
      }));
    }

    if (table === 'institutions') {
      return data.institutions.map((i) => ({
        id: i.id,
        table: 'institutions',
        emblem: 'institution',
        code: i.code,
        title: i.name,
        subtitle: `${i.jurisdiction} · ${i.publicKeyFingerprint}`,
        status: i.accentRole,
        timestamp: '2026-11-26T00:00:00Z',
        hash: i.publicKeyFingerprint,
        attributes: [
          ['Institution Code', i.code],
          ['Name', i.name],
          ['Jurisdiction', i.jurisdiction],
          ['Role', i.accentRole],
          ['Ed25519 Fingerprint', i.publicKeyFingerprint],
        ],
      }));
    }

    return data.provenance.map((p) => ({
      id: p.id,
      table: 'provenance',
      emblem: 'decision',
      code: `#${p.seq} · ${p.commandName}`,
      title: p.rationale,
      subtitle: `${p.entityType}:${p.entityId} · ${actorMap.get(p.actorId)?.name ?? p.actorId}`,
      status: 'independently_verified',
      timestamp: p.createdAt,
      hash: p.entryHash,
      undertakingId: p.entityType === 'undertaking' ? p.entityId : null,
      attributes: [
        ['Sequence', `#${p.seq}`],
        ['Command', p.commandName],
        ['Entity', `${p.entityType} (${p.entityId})`],
        ['Actor', actorMap.get(p.actorId)?.name ?? p.actorId],
        ['Institution', instMap.get(p.institutionId)?.name ?? p.institutionId],
        ['Entry Hash', p.entryHash],
        ['Previous Hash', p.prevLogHash],
        ['Timestamp', formatShortTime(p.createdAt)],
      ],
    }));
  }, [actorMap, data, instMap, ledgerFilter, table]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      `${r.code} ${r.title} ${r.subtitle} ${r.status}`.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const selectedRow = filteredRows.find((r) => r.id === selectedId) ?? null;

  return (
    <div className="canvas-scroll">
      <div className="oma-page-head">
        <div>
          <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            04 · RECORDS · AUTHORITATIVE PERSISTENT REGISTER &amp; PROVENANCE LEDGER
          </div>
          <h1 className="constitutional-title">Authoritative Network Records</h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {data.sovereigntyStats.redactedPrivateCount > 0 && (
            <span className="ep-pill federated">
              <Lock size={9.5} /> {data.sovereigntyStats.redactedPrivateCount} private hidden by policy
            </span>
          )}
          <div className="view-switch">
            <button
              className={`view-switch-btn ${view === 'grid' ? 'active' : ''}`}
              onClick={() => setView('grid')}
            >
              <Table2 size={12} /> Grid
            </button>
            <button
              className={`view-switch-btn ${view === 'timeline' ? 'active' : ''}`}
              onClick={() => setView('timeline')}
            >
              <Clock size={12} /> Timeline
            </button>
            <button
              className={`view-switch-btn ${view === 'gallery' ? 'active' : ''}`}
              onClick={() => setView('gallery')}
            >
              <LayoutGrid size={12} /> Gallery
            </button>
          </div>
        </div>
      </div>

      {/* Calm Human Summary: Wallet, Minted Units & Backed Positions */}
      <div className="sublime-card" style={{ padding: '18px 22px', marginBottom: 18, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 18 }}>
        <div className="sublime-stat-row">
          <div>
            <div className="sublime-stat-val">{formatKes(data.human.wallet.cashKes)}</div>
            <div className="sublime-stat-label">{data.currentActor.name}&apos;s Wallet Balance</div>
          </div>
          <div>
            <div className="sublime-stat-val sublime-gold-text">{data.human.wallet.mintedUnits.toLocaleString()}</div>
            <div className="sublime-stat-label">Verified Minted Units</div>
          </div>
          <div>
            <div className="sublime-stat-val sublime-sage-text">{formatKes(data.human.wallet.investedKes)}</div>
            <div className="sublime-stat-label">Backed Across Local Assets</div>
          </div>
        </div>
        <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', maxWidth: 340 }}>
          Every commit, deposit, and asset backing below is reconciled automatically by background agents into three authoritative ledgers.
        </div>
      </div>

      {/* Table Register Selector Strip */}
      <div className="module-toolbar">
        <div className="channel-strip">
          {tables.map((t) => (
            <button
              key={t.id}
              className={`channel-pill ${table === t.id ? 'active' : ''}`}
              onClick={() => {
                setTable(t.id);
                setSelectedId(null);
              }}
            >
              <EntityEmblem kind={t.emblem} size={15} />
              <span>{t.label}</span>
              <span className="mono" style={{ fontSize: 10, opacity: 0.7 }}>{t.count}</span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Search size={13} style={{ color: 'var(--ink-tertiary)' }} />
          <input
            className="input"
            style={{ width: 220, padding: '5px 9px', fontSize: 12 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Filter ${table}…`}
          />
        </div>
      </div>

      {/* THREE AUTHORITATIVE LEDGERS TRIAD (ZERO SPECULATIVE TOKENS) */}
      {table === 'ledgers' && (
        <div className="ledger-triad-grid">
          <button
            className={`ledger-triad-card ${ledgerFilter === 'compute' ? 'active' : ''}`}
            onClick={() => setLedgerFilter((f) => (f === 'compute' ? 'all' : 'compute'))}
          >
            <div className="mono" style={{ fontSize: 10, color: 'var(--ep-authority)' }}>
              LEDGER 01 · COMPUTE &amp; SIMULATION METERING
            </div>
            <strong style={{ fontSize: 13.5 }}>Compute Ledger</strong>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              Meters AI/PPE graph inference, BOM thermal simulation &amp; storage transparently without speculative tokens.
            </div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)', marginTop: 3 }}>
              {data.ppe.ledgers.filter((l) => l.ledgerType === 'compute').length} sealed metering entries
            </div>
          </button>

          <button
            className={`ledger-triad-card ${ledgerFilter === 'production_rights' ? 'active' : ''}`}
            onClick={() => setLedgerFilter((f) => (f === 'production_rights' ? 'all' : 'production_rights'))}
          >
            <div className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
              LEDGER 02 · IP, ROYALTIES &amp; VERIFIED OUTPUT
            </div>
            <strong style={{ fontSize: 13.5 }}>Production &amp; Rights Ledger</strong>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              Protects local creators&apos; engineering blueprints, BOM IP, royalty shares &amp; verified output against extraction.
            </div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)', marginTop: 3 }}>
              {data.ppe.ledgers.filter((l) => l.ledgerType === 'production_rights').length} protected IP &amp; output records
            </div>
          </button>

          <button
            className={`ledger-triad-card ${ledgerFilter === 'monetary_settlement' ? 'active' : ''}`}
            onClick={() => setLedgerFilter((f) => (f === 'monetary_settlement' ? 'all' : 'monetary_settlement'))}
          >
            <div className="mono" style={{ fontSize: 10, color: 'var(--ep-provisional)' }}>
              LEDGER 03 · REAL-CURRENCY PO &amp; SETTLEMENT
            </div>
            <strong style={{ fontSize: 13.5 }}>Monetary Settlement Ledger</strong>
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              Real KES purchase orders, Proof-to-Capital disbursements &amp; verified milestone payouts. Credentials kept separate.
            </div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)', marginTop: 3 }}>
              {data.ppe.ledgers.filter((l) => l.ledgerType === 'monetary_settlement').length} settlement commitments
            </div>
          </button>
        </div>
      )}

      {/* Main Split: Selected Register + Connected Object Drawer */}
      <div className={selectedRow ? 'records-split' : ''}>
        <div>
          {view === 'grid' && (
            <div className="section-block" style={{ marginBottom: 0 }}>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th style={{ width: 136 }}>Identifier</th>
                    <th>Record</th>
                    <th style={{ width: 136 }}>Standing</th>
                    <th style={{ width: 130 }}>Scope / Hash</th>
                    <th style={{ width: 130 }}>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((r) => (
                    <tr
                      key={r.id}
                      className="clickable"
                      style={{
                        background: selectedRow?.id === r.id ? 'var(--bg-selected)' : undefined,
                      }}
                      onClick={() => setSelectedId(r.id)}
                    >
                      <td className="code-id">{r.code}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <EntityEmblem kind={r.emblem} size={20} />
                          <div>
                            <strong style={{ fontSize: 12.5 }}>{r.title}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                              {r.subtitle}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td><EpistemicPill label={r.status} /></td>
                      <td>
                        {r.scope ? (
                          <ScopeBadge scope={r.scope} />
                        ) : r.hash ? (
                          <HashBadge hash={r.hash} />
                        ) : (
                          <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>KERNEL</span>
                        )}
                      </td>
                      <td className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                        {formatShortTime(r.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {view === 'timeline' && (
            <div className="section-block" style={{ marginBottom: 0 }}>
              <div className="section-body">
                <div className="prov-spine" style={{ gap: 14 }}>
                  {filteredRows.map((r) => (
                    <div
                      key={r.id}
                      className="prov-node"
                      style={{ cursor: 'pointer', padding: '6px 10px', borderRadius: 3, background: selectedRow?.id === r.id ? 'var(--bg-selected)' : 'transparent' }}
                      onClick={() => setSelectedId(r.id)}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span className="code-id" style={{ color: 'var(--ep-authority)' }}>{r.code}</span>
                          <strong style={{ fontSize: 12.5 }}>{r.title}</strong>
                        </div>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                          {formatShortTime(r.timestamp)}
                        </span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>
                        {r.subtitle}
                      </div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 5 }}>
                        <EpistemicPill label={r.status} />
                        {r.hash && <HashBadge hash={r.hash} />}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {view === 'gallery' && (
            <div className="oma-card-grid">
              {filteredRows.map((r) => (
                <button
                  key={r.id}
                  className="oma-entity-card"
                  style={{
                    boxShadow:
                      selectedRow?.id === r.id
                        ? '0 0 0 1.5px var(--ep-authority)'
                        : undefined,
                  }}
                  onClick={() => setSelectedId(r.id)}
                >
                  <div className="oma-card-top">
                    <EntityEmblem kind={r.emblem} size={26} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="oma-card-name">{r.code}</div>
                      <div className="oma-card-count">{formatShortTime(r.timestamp)}</div>
                    </div>
                    <EpistemicPill label={r.status} />
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)' }}>
                    {r.title}
                  </div>
                  <div className="oma-card-desc">{r.subtitle}</div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Connected Object View Drawer */}
        {selectedRow && (
          <aside className="section-block" style={{ marginBottom: 0, alignSelf: 'start' }}>
            <div className="section-head">
              <span className="section-head-title">CONNECTED OBJECT RECORD</span>
              <button
                className="btn btn-sm btn-ghost"
                style={{ padding: 3 }}
                onClick={() => setSelectedId(null)}
              >
                <X size={13} />
              </button>
            </div>
            <div className="section-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                <EntityEmblem kind={selectedRow.emblem} size={28} />
                <div>
                  <div className="code-id" style={{ color: 'var(--ep-authority)' }}>{selectedRow.code}</div>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{selectedRow.title}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
                <EpistemicPill label={selectedRow.status} />
                {selectedRow.scope && <ScopeBadge scope={selectedRow.scope} />}
                {selectedRow.hash && <HashBadge hash={selectedRow.hash} />}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                {selectedRow.attributes.map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      paddingBottom: 7,
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <div className="mono" style={{ fontSize: 9, color: 'var(--ink-tertiary)', textTransform: 'uppercase' }}>
                      {k}
                    </div>
                    <div style={{ fontSize: 12, marginTop: 2, wordBreak: 'break-word' }}>{v}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {selectedRow.undertakingId && (
                  <button
                    className="btn btn-authority"
                    onClick={() => onOpenUndertaking(selectedRow.undertakingId!, 'brief')}
                  >
                    Open in 03 · Workbench <ArrowRight size={12} />
                  </button>
                )}
                {selectedRow.claimId && (
                  <button
                    className="btn"
                    onClick={() => onExportVcToVerifier(selectedRow.claimId!)}
                  >
                    <Download size={12} /> Export W3C VC 2.0 Proof
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
