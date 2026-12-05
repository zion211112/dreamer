import { useEffect, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  ExternalLink,
  Fingerprint,
  Lock,
  Radio,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wifi,
  WifiOff,
  XCircle,
} from './icons';
import type {
  BootstrapPayload,
  VerifiableEvidenceBundle,
  VCVerificationResult,
} from '../../shared/types';
import {
  api,
  browserSha256,
  loadOfflineOutbox,
  saveOfflineOutbox,
  type OfflineFieldItem,
} from '../api';
import { EpistemicPill, HashBadge, formatKes, formatShortTime } from './EpistemicUI';
import { Chip, Empty, Section, Surface } from '../operate/ui';
import { SpecSheet } from './GovernancePanels';
import type { UndertakingStratum } from './UndertakingWorkspace';

/** Connect reads the same column as Operate: one eyebrow, one serif title, one lead. */
function ConnectHead({
  institution,
  title,
  lead,
  aside,
  children,
}: {
  institution: string;
  title: string;
  lead?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Surface wide eyebrow={<span>{institution}</span>} title={title}
      lead={lead}
      aside={aside}
    >
      {children}
    </Surface>
  );
}

interface ConnectProps {
  data: BootstrapPayload;
  connectTab: 'flows' | 'capital' | 'portal' | 'outbox' | 'vc_verifier';
  initialVcBundle: VerifiableEvidenceBundle | null;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onSwitchPersona: (actorId: string) => void;
}

export function ConnectSurface({
  data,
  connectTab,
  initialVcBundle,
  onExecuteCommand,
  onOpenUndertaking,
  onSwitchPersona,
}: ConnectProps) {
  const [vcJson, setVcJson] = useState<string>(
    initialVcBundle ? JSON.stringify(initialVcBundle, null, 2) : ''
  );
  const [vcResult, setVcResult] = useState<VCVerificationResult | null>(null);
  const [vcError, setVcError] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-ifmis');
  const [capCellId, setCapCellId] = useState<string>(data.ppe.cells[0]?.id ?? 'CELL-2026-01');
  const [capFacility, setCapFacility] = useState<'po_financing' | 'equipment_lease' | 'working_capital'>('po_financing');
  const [capLender, setCapLender] = useState('KCB Industrial & Cooperative Finance Desk');
  const [issuingCap, setIssuingCap] = useState(false);
  const [loadedClaimId, setLoadedClaimId] = useState<string | null>(
    initialVcBundle ? null : data.claims[0]?.id ?? null
  );

  useEffect(() => {
    if (initialVcBundle) {
      setVcJson(JSON.stringify(initialVcBundle, null, 2));
      api.verifyVcBundle(initialVcBundle).then(setVcResult).catch(() => {});
    }
  }, [initialVcBundle]);

  const loadClaimBundle = async (claimId: string) => {
    setVcError(null);
    const b = await api.exportVcBundle(claimId, data.currentActor.id);
    setVcJson(JSON.stringify(b, null, 2));
    const check = await api.verifyVcBundle(b);
    setVcResult(check);
  };

  // The verifier is only useful with a bundle in it. It opens on a real claim
  // instead of an empty panel that waits to be explained.
  useEffect(() => {
    if (connectTab !== 'vc_verifier' || vcJson) return;
    const claim =
      data.claims.find((c) => c.assuranceState === 'independently_verified') ?? data.claims[0];
    if (!claim) return;
    setLoadedClaimId(claim.id);
    void loadClaimBundle(claim.id).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectTab]);

  const runVerify = async () => {
    setVcError(null);
    try {
      const parsed = JSON.parse(vcJson);
      const res = await api.verifyVcBundle(parsed);
      setVcResult(res);
    } catch (e: any) {
      setVcError(e.message || 'Invalid JSON bundle');
      setVcResult(null);
    }
  };

  // Tamper and immediate re-check are one action. Clearing the report and
  // asking the reader to press Verify again hides the very failure this
  // demonstration exists to show.
  const tamperBundle = async () => {
    setVcError(null);
    try {
      const parsed = JSON.parse(vcJson);
      parsed.credentialSubject.assertionText =
        (parsed.credentialSubject.assertionText || '') + ' [ALTERED AFTER SIGNING]';
      setVcJson(JSON.stringify(parsed, null, 2));
      const res = await api.verifyVcBundle(parsed);
      setVcResult(res);
    } catch {
      setVcError('Load a valid VC bundle first before simulating tamper.');
    }
  };

  if (connectTab === 'capital') {
    const packets = data.ppe.capitalPackets;
    const totalPo = packets.reduce((s, p) => s + p.confirmedPoKes, 0);
    const totalReq = packets.reduce((s, p) => s + p.requestedAmountKes, 0);
    const underwrittenCount = packets.filter((p) => p.status === 'underwritten').length;

    const handleIssuePacket = async () => {
      if (!capCellId) return;
      setIssuingCap(true);
      try {
        await onExecuteCommand('issue_capital_packet', {
          cellId: capCellId,
          facilityType: capFacility,
          financierName: capLender.trim() || 'KCB Industrial & Cooperative Finance Desk',
        });
      } finally {
        setIssuingCap(false);
      }
    };

    return (
      <div className="canvas-scroll op-canvas">
        <ConnectHead
          institution={data.currentInstitution.name}
          title="Proof-to-capital underwriting rail"
          lead="Verified purchase orders, bills of material and certification become signed packets a bank can underwrite. Settlement follows evidence; nothing here is speculative."
          aside={<Chip tone="verified" label="Non-speculative settlement" />}
        >

        <div className="pp-metric-strip pp-metric-strip--4">
          <div className="pp-kpi">
            <span className="pp-kpi-label">CONFIRMED PO COLLATERAL</span>
            <span className="pp-kpi-val">{formatKes(totalPo)}</span>
            <span className="pp-kpi-sub">
              Across {packets.length} {packets.length === 1 ? 'signed packet' : 'signed packets'}
            </span>
          </div>
          <div className="pp-kpi">
            <span className="pp-kpi-label">CAPITAL REQUESTED / ACTIVE</span>
            <span className="pp-kpi-val">{formatKes(totalReq)}</span>
            <span className="pp-kpi-sub">PO Financing &amp; Equipment Leases</span>
          </div>
          <div className="pp-kpi">
            <span className="pp-kpi-label">APPROVED PACKETS</span>
            <span className="pp-kpi-val">
              {underwrittenCount} of {packets.length}
            </span>
            <span className="pp-kpi-sub">Sealed to Monetary Ledger</span>
          </div>
          <div className="pp-kpi">
            <span className="pp-kpi-label">AVG DOMESTIC VALUE CAPTURE</span>
            <span className="pp-kpi-val">{data.ppe.metrics.domesticValueAddedAvgPct}%</span>
            <span className="pp-kpi-sub">Local industrial retention</span>
          </div>
        </div>

        {/* Live Proof-to-Capital Packet Compiler */}
        <div className="section-block" style={{ marginBottom: 16 }}>
          <div className="section-head">
            <span className="section-head-title">
              <ShieldCheck size={12} /> COMPILE &amp; SIGN NEW PROOF-TO-CAPITAL PACKET
            </span>
            <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
              Ed25519 Institution Key · Monetary Settlement Ledger
            </span>
          </div>
          <div
            className="section-body"
            style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
          >
            <div style={{ flex: '1 1 230px' }}>
              <label className="field-label" style={{ display: 'block', marginBottom: 4 }}>
                PRODUCTION CELL
              </label>
              <select className="input" value={capCellId} onChange={(e) => setCapCellId(e.currentTarget.value)}>
                {data.ppe.cells.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name} ({formatKes(c.confirmedPoValueKes)} PO)
                  </option>
                ))}
              </select>
            </div>
            <div style={{ width: 190 }}>
              <label className="field-label" style={{ display: 'block', marginBottom: 4 }}>
                INSTRUMENT
              </label>
              <select
                className="input"
                value={capFacility}
                onChange={(e) => setCapFacility(e.currentTarget.value as any)}
              >
                <option value="po_financing">Purchase Order Financing</option>
                <option value="equipment_lease">Equipment Lease Facility</option>
                <option value="working_capital">Working Capital Line</option>
              </select>
            </div>
            <div style={{ flex: '1 1 240px' }}>
              <label className="field-label" style={{ display: 'block', marginBottom: 4 }}>
                LENDER / SACCO / DFI DESK
              </label>
              <input
                className="input"
                value={capLender}
                onChange={(e) => setCapLender(e.currentTarget.value)}
              />
            </div>
            <button className="op-btn" data-variant="primary" disabled={issuingCap} onClick={handleIssuePacket}>
              <Fingerprint size={13} />{' '}
              {issuingCap ? 'Signing & Underwriting…' : 'Sign & Underwrite Packet'}
            </button>
          </div>
        </div>

        {/* Ed25519 Signed Underwriting Packets */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {packets.map((pkt) => (
            <div key={pkt.id} className="capital-packet-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>
                    {pkt.code} · {pkt.facilityType.replace(/_/g, ' ').toUpperCase()} · {pkt.cellId}
                  </div>
                  <strong style={{ fontSize: 15, display: 'block', marginTop: 2 }}>{pkt.cellName}</strong>
                  <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)', marginTop: 2 }}>
                    Lender Desk: <strong>{pkt.financierName}</strong> · Created {formatShortTime(pkt.createdAt)}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <EpistemicPill
                    label={pkt.status.replace(/_/g, ' ').toUpperCase()}
                    tone={pkt.status === 'underwritten' ? 'verified' : 'authority'}
                  />
                  {pkt.status !== 'underwritten' && (
                    <button
                      className="op-btn"
                      onClick={() =>
                        onExecuteCommand('issue_capital_packet', {
                          cellId: pkt.cellId,
                          facilityType: pkt.facilityType,
                          financierName: pkt.financierName,
                        })
                      }
                    >
                      <CheckCircle2 size={11} /> Approve Underwriting
                    </button>
                  )}
                </div>
              </div>

              <div className="mono" style={{ display: 'flex', gap: 18, flexWrap: 'wrap', fontSize: 12 }}>
                <span>
                  Facility: <strong style={{ color: 'var(--ink-primary)' }}>{formatKes(pkt.requestedAmountKes)}</strong>
                </span>
                <span>
                  Backed by PO: <strong style={{ color: 'var(--ep-verified)' }}>{formatKes(pkt.confirmedPoKes)}</strong>
                </span>
                <span>
                  Advance Ratio:{' '}
                  <strong>{Math.round((pkt.requestedAmountKes / Math.max(1, pkt.confirmedPoKes)) * 100)}%</strong>
                </span>
                <span>
                  Domestic Value Capture: <strong style={{ color: 'var(--ep-verified)' }}>{pkt.domesticValueAddedPct}%</strong>
                </span>
              </div>

              <div>
                <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginBottom: 6 }}>
                  CRYPTOGRAPHICALLY ATTESTED UNDERWRITING EVIDENCE CHECKLIST
                </div>
                <div className="evidence-check-list">
                  {pkt.evidenceChecklist.map((ev, idx) => (
                    <div key={idx} className="evidence-check-item">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircle2 size={12} style={{ color: 'var(--ep-verified)', flexShrink: 0 }} />
                        <span>{ev.label}</span>
                      </span>
                      <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                        {ev.refCode}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 8,
                  paddingTop: 8,
                  borderTop: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <HashBadge hash={pkt.packetHash} prefix="SHA-256" />
                  <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                    <Lock size={10} style={{ verticalAlign: -1, marginRight: 3 }} />
                    Ed25519: {pkt.signatureB64.slice(0, 22)}…
                  </span>
                </div>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                  CREDENTIALS SEPARATED FROM MONETARY SETTLEMENT
                </span>
              </div>
            </div>
          ))}
        </div>
        </ConnectHead>
      </div>
    );
  }

  if (connectTab === 'flows') {
    const pendingEvents = data.outbox.filter((o) => o.deliveryStatus !== 'delivered');
    const deliveredEvents = data.outbox.filter((o) => o.deliveryStatus === 'delivered');

    const flowNodes = [
      {
        id: 'node-kernel',
        title: 'APT-LABS Kernel',
        kind: 'TRIGGER · PROVENANCE',
        x: 42,
        y: 122,
        status: 'operational',
        endpoint: 'sqlite://aptlabs.db/provenance_log',
        protocol: 'Transactional Outbox · SHA-256 Chain',
        latency: '4 ms',
        description:
          'Emits signed events on commitments, disputes and claims.',
        outboxMatch: data.outbox[0],
      },
      {
        id: 'node-policy',
        title: 'Sovereignty Redactor',
        kind: 'POLICY GATE',
        x: 274,
        y: 122,
        status: 'operational',
        endpoint: 'policy://sovereignty-scope-filter/v2',
        protocol: 'Ed25519 Envelope · 4-Scope Filter',
        latency: '2 ms',
        description:
          'Strips private institutional data before anything leaves.',
        outboxMatch: data.outbox[0],
      },
      {
        id: 'node-ifmis',
        title: 'IFMIS Treasury ERP',
        kind: 'EXTERNAL CONNECTOR',
        x: 536,
        y: 42,
        status: pendingEvents.some((e) => e.targetSystem.toLowerCase().includes('ifmis'))
          ? 'pending'
          : 'delivered',
        endpoint: 'https://ifmis.kirinyaga.go.ke/api/v2/vouchers',
        protocol: 'Pointer Sync · Mutual TLS + Ed25519',
        latency: '142 ms',
        description:
          'Reconciles IFMIS vouchers against verified undertakings.',
        outboxMatch:
          data.outbox.find((o) => o.targetSystem.toLowerCase().includes('ifmis')) ??
          data.outbox[0],
      },
      {
        id: 'node-eaqa',
        title: 'EAQA Verifier Gateway',
        kind: 'W3C VC 2.0 WEBHOOK',
        x: 536,
        y: 138,
        status: pendingEvents.some((e) => e.targetSystem.toLowerCase().includes('eaqa'))
          ? 'pending'
          : 'delivered',
        endpoint: 'https://attest.eaqa.or.ke/vc/v2/ingest',
        protocol: 'W3C Verifiable Credential 2.0 JSON-LD',
        latency: '89 ms',
        description:
          'Sends signed completion dossiers to the quality bureau.',
        outboxMatch:
          data.outbox.find((o) => o.targetSystem.toLowerCase().includes('eaqa')) ??
          data.outbox[1],
      },
      {
        id: 'node-gis',
        title: 'Field Offline GeoSync',
        kind: 'EDGE INGEST',
        x: 536,
        y: 234,
        status: data.sovereigntyStats.openSyncConflicts > 0 ? 'conflict' : 'operational',
        endpoint: 'edge://kirinyaga-field-devices/sync',
        protocol: 'Bi-Temporal CRDT + Conflict Inbox',
        latency: 'Offline-first',
        description:
          'Ingests WebCrypto SHA-256 signed field observations from low-connectivity tablets and flags concurrent edits for adjudication.',
        outboxMatch: data.outbox[data.outbox.length - 1],
      },
    ];

    const flowEdges = [
      { from: 'node-kernel', to: 'node-policy', label: `${data.outbox.length} events` },
      { from: 'node-policy', to: 'node-ifmis', label: 'Voucher pointer' },
      { from: 'node-policy', to: 'node-eaqa', label: 'W3C VC 2.0' },
      { from: 'node-policy', to: 'node-gis', label: 'Field delta', contested: data.sovereigntyStats.openSyncConflicts > 0 },
    ];

    const selectedNode = flowNodes.find((n) => n.id === selectedNodeId) ?? flowNodes[2];

    return (
      <div className="canvas-scroll op-canvas">
        <ConnectHead
          institution={data.currentInstitution.name}
          title="Capability integration pipeline"
          lead="Every boundary crossing is signed and idempotent. A connector states which system owns the record before any byte moves."
          aside={
            <>
              <Chip tone="verified" plain label={`${deliveredEvents.length} delivered`} />
              {pendingEvents.length > 0 && (
                <Chip tone="contested" plain label={`${pendingEvents.length} pending`} />
              )}
            </>
          }
        >

        <div className="op-flows">
          <Section title="Connectors" meta={<span>Ed25519 signed boundary</span>}>
            <div className="op-flow-canvas">
              <svg
                viewBox="0 0 760 328"
                role="img"
                aria-label="The kernel crosses the sovereignty redactor before any external connector receives a signed event"
              >
                <defs>
                  <pattern id="connect-grid" width="18" height="18" patternUnits="userSpaceOnUse">
                    <circle cx="1" cy="1" r="0.65" fill="var(--border-strong)" opacity="0.55" />
                  </pattern>
                </defs>
                <rect width={760} height={328} fill="url(#connect-grid)" />

                {flowEdges.map((e, i) => {
                  const a = flowNodes.find((n) => n.id === e.from)!;
                  const b = flowNodes.find((n) => n.id === e.to)!;
                  const x1 = a.x + 178;
                  const y1 = a.y + 34;
                  const x2 = b.x;
                  const y2 = b.y + 34;
                  const midX = (x1 + x2) / 2;
                  const midY = (y1 + y2) / 2;
                  const color = e.contested ? "var(--ep-breach)" : "var(--ep-verified)";
                  const labelW = e.label.length * 5.1 + 12;
                  return (
                    <g key={i}>
                      <path
                        d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.4}
                        strokeDasharray={e.contested ? "4 3" : undefined}
                      />
                      <circle cx={x1} cy={y1} r={2.5} fill={color} />
                      <circle cx={x2} cy={y2} r={2.5} fill={color} />
                      {/* A label sits on the curve on its own ground, so the line
                          never runs through the words that explain it. */}
                      <rect x={midX - labelW / 2} y={midY - 26} width={labelW} height={12} fill="var(--bg-recessed)" />
                      <text
                        x={midX}
                        y={midY - 17}
                        textAnchor="middle"
                        fontSize="8.5"
                        fontFamily="var(--font-mono)"
                        fill="var(--ink-secondary)"
                      >
                        {e.label}
                      </text>
                    </g>
                  );
                })}

                {flowNodes.map((n) => {
                  const active = selectedNode.id === n.id;
                  const accent =
                    n.status === "conflict"
                      ? "var(--ep-breach)"
                      : n.status === "pending"
                      ? "var(--ep-contested)"
                      : "var(--ep-verified)";
                  return (
                    <g
                      key={n.id}
                      transform={`translate(${n.x}, ${n.y})`}
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect ${n.title}`}
                      aria-pressed={active}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedNodeId(n.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedNodeId(n.id);
                        }
                      }}
                    >
                      <rect
                        width={178}
                        height={68}
                        rx={4}
                        fill="var(--bg-elevated)"
                        stroke={active ? "var(--ep-authority)" : "var(--border-strong)"}
                        strokeWidth={active ? 1.8 : 1}
                      />
                      <rect x={0} y={0} width={3.5} height={68} rx={2} fill={accent} />
                      <text x={13} y={18} fontSize="8" fontFamily="var(--font-mono)" fill="var(--ink-tertiary)" letterSpacing="0.07em">
                        {n.kind}
                      </text>
                      <text x={13} y={37} fontSize="11.5" fontWeight="600" fontFamily="var(--font-sans)" fill="var(--ink-primary)">
                        {n.title}
                      </text>
                      <text x={13} y={55} fontSize="9" fontFamily="var(--font-mono)" fill={accent}>
                        ● {n.status.toUpperCase()} · {n.latency}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <p className="op-note op-flow-note">
              A node is a contract, not an endpoint: selecting one states who owns the record, the
              protocol that signs the crossing, and the last event that travelled it.
            </p>
          </Section>

          <Section
            title="Node inspector"
            meta={
              <Chip
                label={selectedNode.status}
                tone={
                  selectedNode.status === "conflict"
                    ? "breach"
                    : selectedNode.status === "pending"
                    ? "contested"
                    : "verified"
                }
              />
            }
          >
            <div className="op-flow-inspector">
              <span className="op-flow-kind">{selectedNode.kind}</span>
              <h3 className="op-flow-title">{selectedNode.title}</h3>
              <p className="op-note">{selectedNode.description}</p>
              <dl className="op-spec">
                <div className="op-spec-row">
                  <dt>Endpoint</dt>
                  <dd className="op-flow-endpoint">{selectedNode.endpoint}</dd>
                </div>
                <div className="op-spec-row">
                  <dt>Protocol &amp; trust</dt>
                  <dd>{selectedNode.protocol}</dd>
                </div>
                {selectedNode.outboxMatch && (
                  <div className="op-spec-row">
                    <dt>Latest event</dt>
                    <dd>
                      <span className="op-mono">{selectedNode.outboxMatch.eventType}</span>
                      <div className="op-cell-sub">
                        <HashBadge hash={selectedNode.outboxMatch.payloadHash} />
                      </div>
                    </dd>
                  </div>
                )}
              </dl>
              {selectedNode.outboxMatch && selectedNode.outboxMatch.deliveryStatus !== "delivered" && (
                <button
                  className="op-btn"
                  data-variant="primary"
                  style={{ width: "100%", marginTop: 16 }}
                  onClick={() =>
                    onExecuteCommand("connect_dispatch_webhook", {
                      outboxId: selectedNode.outboxMatch!.id,
                    })
                  }
                >
                  <Send size={12} /> Dispatch signed webhook
                </button>
              )}
            </div>
          </Section>
        </div>

        <Section
          title="Recent crossings"
          meta={`${deliveredEvents.length} delivered · ${pendingEvents.length} pending`}
        >
          <div className="op-ledger-wrap">
            <table className="op-ledger op-ledger--stack">
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Target</th>
                  <th scope="col">Payload</th>
                  <th scope="col">Delivery</th>
                </tr>
              </thead>
              <tbody>
                {data.outbox.slice(0, 4).map((ev) => (
                  <tr key={ev.id}>
                    <td data-label="Event">
                      <span className="op-mono" title={ev.eventType}>{ev.eventType}</span>
                      <div className="op-quiet op-cell-sub">{ev.idempotencyKey}</div>
                    </td>
                    <td data-label="Target">
                      <span className="op-quiet">{ev.targetSystem}</span>
                      <div className="op-mono op-cell-sub">{ev.aggregateId}</div>
                    </td>
                    <td data-label="Payload"><HashBadge hash={ev.payloadHash} /></td>
                    <td data-label="Delivery">
                      <Chip
                        label={ev.deliveryStatus.replace(/_/g, " ")}
                        tone={
                          ev.deliveryStatus === "delivered"
                            ? "verified"
                            : ev.deliveryStatus === "dead_letter"
                            ? "breach"
                            : "contested"
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
        </ConnectHead>
      </div>
    );
  }

  if (connectTab === 'portal') {
    const isExternal =
      data.currentInstitution.kind === 'contractor' || data.currentInstitution.kind === 'verifier';

    return (
      <div className="canvas-scroll op-canvas">
        <ConnectHead
          institution={data.currentInstitution.name}
          title="Scoped external partner portal"
          lead="Contractors, suppliers and verifiers join the same undertaking without seeing a record they were not granted. Redaction happens at the API boundary, not in the view."
          aside={
            !isExternal ? (
              <button className="op-btn" onClick={() => onSwitchPersona('ACT-KIPROP')}>
                <ExternalLink size={12} /> Preview as external contractor
              </button>
            ) : undefined
          }
        >

        <div className={`notice ${isExternal ? 'verified' : 'authority'}`} style={{ display: 'block' }}>
          <div>
            <strong>Active Sovereignty Boundary ({data.currentInstitution.code}):</strong>{' '}
            {data.sovereigntyStats.activeScopeLabel}.{' '}
            {data.sovereigntyStats.redactedPrivateCount > 0 ? (
              <>
                <strong>{data.sovereigntyStats.redactedPrivateCount}</strong> host institutional-private records (including internal budget ceilings &amp; confidential memos) are physically stripped at the API boundary.
              </>
            ) : (
              'Switch to a partner persona to see redaction.'
            )}
          </div>
          <div
            className="mono"
            style={{
              marginTop: 6,
              fontSize: 10,
              letterSpacing: '0.02em',
              color: 'var(--ink-tertiary)',
              overflowWrap: 'anywhere',
            }}
          >
            <Lock size={10} style={{ verticalAlign: -1, marginRight: 4 }} />
            {data.currentInstitution.publicKeyFingerprint}
          </div>
        </div>

        <Section
          title="Scoped obligations"
          meta={`${data.commitments.length} partner deliverables`}
        >
          {data.commitments.length === 0 ? (
            <Empty
              title="No obligations in scope."
              hint="Commitments bound to this partner appear here once the programme is let."
            />
          ) : (
            <div
              className="op-ledger-wrap"
              role="region"
              aria-label="Partner obligations, scrollable"
              tabIndex={0}
            >
              <table className="op-ledger op-ledger--stack">
                <caption className="sr-only">Commitments this partner may see, with due date, value and standing</caption>
                <colgroup>
                  <col style={{ width: 118 }} />
                  <col />
                  <col style={{ width: 132 }} />
                  <col style={{ width: 122 }} />
                  <col style={{ width: 188 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Commitment</th>
                    <th scope="col">Undertaking &amp; scope</th>
                    <th scope="col">Due / value</th>
                    <th scope="col">Standing</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.commitments.map((c) => (
                    <tr key={c.id}>
                      <td data-label="Commitment">
                        <span className="op-mono">{c.code}</span>
                      </td>
                      <td data-label="Scope">
                        <div style={{ fontWeight: 600 }}>{c.title}</div>
                        <div className="op-quiet">{c.deliverableSummary}</div>
                        <div className="op-cell-sub">{c.undertakingId}</div>
                      </td>
                      <td data-label="Due">
                        <span className="op-mono">{c.dueDate}</span>
                        <div className="op-cell-sub">{formatKes(c.amountKes)}</div>
                      </td>
                      <td data-label="Standing">
                        <EpistemicPill label={c.obligationState} />
                      </td>
                      <td data-label="Action">
                        <button
                          className="op-btn"
                          data-variant="quiet"
                          onClick={() => onOpenUndertaking(c.undertakingId, 'assurance')}
                        >
                          Submit / inspect evidence
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
        </ConnectHead>
      </div>
    );
  }

  if (connectTab === 'outbox') {
    return (
      <div className="canvas-scroll op-canvas">
        <ConnectHead
          institution={data.currentInstitution.name}
          title="Idempotent event outbox"
          lead="APT-LABS hands events to the systems that own them — IFMIS, partner webhooks — through a durable outbox. Delivery is retried, never duplicated, and the specialist ledger stays authoritative."
          aside={<span className="op-aside-line">{data.outbox.length} events</span>}
        >

        <Section
          title="Dispatch queue"
          meta={`${data.outbox.length} events · retried, never duplicated`}
        >
          {data.outbox.length === 0 ? (
            <Empty
              title="Nothing queued."
              hint="Outbound integration events appear here before they leave the institution."
            />
          ) : (
            <div
              className="op-ledger-wrap"
              role="region"
              aria-label="Outbox events, scrollable"
              tabIndex={0}
            >
              <table className="op-ledger op-ledger--stack">
                <caption className="sr-only">Outbox events, their payload hash and delivery state</caption>
                <colgroup>
                  <col />
                  <col style={{ width: 156 }} />
                  <col style={{ width: 178 }} />
                  <col style={{ width: 122 }} />
                  <col style={{ width: 104 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Event</th>
                    <th scope="col">Target</th>
                    <th scope="col">Payload</th>
                    <th scope="col">Delivery</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.outbox.map((ev) => (
                    <tr key={ev.id}>
                      <td data-label="Event">
                        <span className="op-mono" title={ev.eventType}>{ev.eventType}</span>
                        <div className="op-quiet op-cell-sub" title={ev.idempotencyKey}>
                          {ev.idempotencyKey}
                        </div>
                      </td>
                      <td data-label="Target">
                        <span className="op-quiet">{ev.targetSystem}</span>
                        <div className="op-mono op-cell-sub">{ev.aggregateId}</div>
                      </td>
                      <td data-label="Payload">
                        <HashBadge hash={ev.payloadHash} />
                        <details className="op-payload">
                          <summary>payload</summary>
                          <pre>{JSON.stringify(ev.payload, null, 2)}</pre>
                        </details>
                      </td>
                      <td data-label="Delivery">
                        <Chip
                          label={ev.deliveryStatus.replace(/_/g, ' ')}
                          tone={ev.deliveryStatus === 'delivered' ? 'verified' : ev.deliveryStatus === 'dead_letter' ? 'breach' : 'contested'}
                        />
                        {ev.deliveredAt && (
                          <div className="op-mono op-cell-sub">{formatShortTime(ev.deliveredAt)}</div>
                        )}
                      </td>
                      <td data-label="Action">
                        {ev.deliveryStatus !== 'delivered' ? (
                          <button
                            className="op-inline-action"
                            type="button"
                            disabled={!data.currentActor.permissions.includes('connect_dispatch')}
                            onClick={() => onExecuteCommand('connect_dispatch_webhook', { outboxId: ev.id })}
                          >
                            Dispatch
                          </button>
                        ) : (
                          <span className="op-mono op-cell-sub">Idempotent</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>
        </ConnectHead>
      </div>
    );
  }

  // W3C Verifiable Credential 2.0 Interactive Tamper-Detection Verifier
  return (
    <div className="canvas-scroll op-canvas">
      <ConnectHead
        institution={data.currentInstitution.name}
        title="Independent cryptographic evidence verifier"
        lead="Test SHA-256 payload integrity and the issuing institution's Ed25519 signature without a blockchain. Cryptographic validity and factual truth are reported separately, because one never proves the other."
      >

      <div className="op-claim-index" role="group" aria-label="Load a claim bundle">
        {data.claims.map((cl) => (
          <button
            key={cl.id}
            type="button"
            className="op-claim-pick"
            data-selected={cl.id === loadedClaimId}
            aria-pressed={cl.id === loadedClaimId}
            onClick={() => {
              setLoadedClaimId(cl.id);
              void loadClaimBundle(cl.id);
            }}
          >
            <span className="op-claim-code">
              <Fingerprint size={10} /> {cl.code}
            </span>
            <span className="op-claim-state">{cl.assuranceState.replace(/_/g, ' ')}</span>
          </button>
        ))}
      </div>

      <div className="split-grid">
        <Section
          title="Signed bundle"
          meta="W3C VC 2.0"
          action={
            <div className="op-section-tail">
              <button className="op-btn" data-variant="quiet" type="button" disabled={!vcJson} onClick={tamperBundle}>
                <ShieldAlert size={11} /> Simulate tamper
              </button>
              <button className="op-btn" type="button" disabled={!vcJson} onClick={runVerify}>
                <ShieldCheck size={11} /> Verify signature
              </button>
            </div>
          }
        >
          <textarea
            className="textarea mono"
            aria-label="Verifiable credential bundle"
            style={{ minHeight: 320, fontSize: 11 }}
            value={vcJson}
            onChange={(e) => setVcJson(e.currentTarget.value)}
            placeholder="Choose a claim above to export its signed W3C Verifiable Credential 2.0 bundle, or paste a bundle here."
          />
          {vcError && <p className="op-note op-note--breach">{vcError}</p>}
        </Section>

        <Section
          title="Verification report"
          meta={vcResult ? 'hash · issuer key · standing' : 'awaiting a bundle'}
        >
          {vcResult ? (
            <>
              <div
                className={`notice ${
                  vcResult.cryptographicIntegrity &&
                  vcResult.issuerAuthenticity &&
                  vcResult.factualVerificationStanding === 'independently_verified'
                    ? 'verified'
                    : !vcResult.cryptographicIntegrity
                    ? 'breach'
                    : 'contested'
                }`}
                style={{ marginTop: 0 }}
              >
                <div style={{ fontWeight: 600 }}>{vcResult.summary}</div>
              </div>

              <SpecSheet
                rows={[
                  {
                    label: '1 · Payload integrity',
                    value: (
                      <>
                        <Chip
                          tone={vcResult.cryptographicIntegrity ? 'verified' : 'breach'}
                          label={vcResult.cryptographicIntegrity ? 'SHA-256 matches' : 'SHA-256 mismatch'}
                        />
                        <span className="op-spec-detail">
                          {vcResult.cryptographicIntegrity
                            ? `Recomputed digest equals the declared hash (${vcResult.computedPayloadHash.slice(0, 16)}…).`
                            : `Computed ${vcResult.computedPayloadHash.slice(0, 12)}… does not match the declared ${vcResult.declaredPayloadHash.slice(0, 12)}…`}
                        </span>
                      </>
                    ),
                  },
                  {
                    label: '2 · Issuer key',
                    value: (
                      <>
                        <Chip
                          tone={vcResult.issuerAuthenticity ? 'verified' : 'breach'}
                          label={vcResult.issuerAuthenticity ? 'Key registered' : 'Key unverified'}
                        />
                        <span className="op-spec-detail">
                          {vcResult.issuerMatchedInstitution
                            ? `Ed25519 key matches the registered key for ${vcResult.issuerMatchedInstitution}.`
                            : 'No registered institution key verifies this signature.'}
                        </span>
                      </>
                    ),
                  },
                  {
                    label: '3 · Factual standing',
                    value: (
                      <>
                        <Chip
                          tone={vcResult.factualVerificationStanding === 'independently_verified' ? 'verified' : 'contested'}
                          label={vcResult.factualVerificationStanding.replace(/_/g, ' ')}
                        />
                        <span className="op-spec-detail">
                          Cryptography establishes who signed and that the bytes are unchanged; it does not
                          establish that the underlying fact happened.
                        </span>
                      </>
                    ),
                  },
                ]}
              />

              {vcResult.warnings.length > 0 && (
                <>
                  <p className="op-note">Warnings</p>
                  <ul className="op-list">
                    {vcResult.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </>
              )}
            </>
          ) : (
            <Empty
              title={vcJson ? 'Bundle loaded, not yet verified.' : 'No bundle loaded.'}
              hint={
                vcJson
                  ? 'Run the signature check to recompute the payload hash and resolve the issuer key.'
                  : 'Choose a claim to export its signed bundle, or paste one into the panel beside this report.'
              }
              action={
                vcJson ? (
                  <button className="op-btn" type="button" onClick={runVerify}>
                    Run verification
                  </button>
                ) : undefined
              }
            />
          )}
        </Section>
      </div>
      </ConnectHead>
    </div>
  );
}

/* ---------- DEDICATED OFFLINE-FIRST FIELD MODE SURFACE ---------- */

export function FieldModeSurface({
  data,
  onExecuteCommand,
  onExitFieldMode,
}: {
  data: BootstrapPayload;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onExitFieldMode: () => void;
}) {
  const [isOffline, setIsOffline] = useState(false);
  const [outbox, setOutbox] = useState<OfflineFieldItem[]>(() =>
    loadOfflineOutbox(data.currentActor.id)
  );
  const [undertakingId, setUndertakingId] = useState(data.undertakings[0]?.id ?? 'UND-2026-0422');
  const [workTitle, setWorkTitle] = useState('Site Progress & Material Delivery Check');
  const [activityType, setActivityType] = useState('field_log');
  const [summary, setSummary] = useState('');
  const [coords, setCoords] = useState('-0.5421, 37.1942');
  const [photoCaption, setPhotoCaption] = useState('Galvanised steel pipe & solar frame inspection photo');
  const [simulateConflict, setSimulateConflict] = useState(false);

  const openServerConflicts = data.activities.filter(
    (a) => a.syncConflict && !a.syncConflict.resolved
  );
  // The demo mandate governs workflows; it does not seal field evidence. Do not
  // present an editable form whose one action is disabled and unexplained.
  const canCapture = data.currentActor.permissions.includes('log_field_activity');

  const handleCapture = async () => {
    const observedAt = new Date().toISOString();
    const digest = await browserSha256(`${undertakingId}:${workTitle}:${summary}:${photoCaption}:${observedAt}`);
    const item: OfflineFieldItem = {
      localId: `LOCAL-${Date.now().toString(36).toUpperCase()}`,
      undertakingId,
      workPackageTitle: workTitle,
      activityType,
      summary: summary || 'Captured field verification observation from site.',
      locationCoords: coords,
      observedAt,
      deviceId: `FIELD-HANDHELD-${data.currentActor.monogram}`,
      artifactFilename: `field_${Date.now()}.jpg`,
      artifactCaption: photoCaption,
      artifactSha256: digest,
      simulateConflict,
    };

    if (isOffline) {
      const next = [item, ...outbox];
      setOutbox(next);
      saveOfflineOutbox(data.currentActor.id, next);
      setSummary('');
    } else {
      await onExecuteCommand('log_field_activity', item as unknown as Record<string, unknown>);
      setSummary('');
    }
  };

  const handleSyncAll = async () => {
    if (outbox.length === 0 || isOffline) return;
    await onExecuteCommand('sync_field_batch', { items: outbox });
    setOutbox([]);
    saveOfflineOutbox(data.currentActor.id, []);
  };

  return (
    <div style={{ height: '100vh', overflowY: 'auto', background: 'var(--bg-canvas)' }}>
      {/* Dedicated High-Contrast Field Header */}
      <div className={'field-head' + (isOffline ? ' is-offline' : '')}>
        <div className="field-head-id">
          {isOffline ? <WifiOff size={18} /> : <Wifi size={18} />}
          <div className="field-head-copy">
            <div className="mono field-head-title">
              APT-LABS FIELD SURFACE · {isOffline ? 'OFFLINE LOCAL STORAGE MODE' : 'CONNECTED TO KERNEL'}
            </div>
            {/* A phone in the field gets the narrowest header: the actor and the
                seal, not the sentence about hashing repeated three times. */}
            <div className="field-head-sub">
              <span className="field-head-who">
                {data.currentActor.name} ({data.currentInstitution.code})
              </span>
              <span className="field-head-hash">· Device Hashing Active (WebCrypto SHA-256)</span>
            </div>
          </div>
        </div>
        <div className="field-head-actions">
          {canCapture && (
            <button className="btn field-head-ghost" onClick={() => setIsOffline((v) => !v)}>
              {isOffline ? <Wifi size={13} /> : <CloudOff size={13} />}
              {isOffline ? 'Go Online' : 'Simulate Offline'}
            </button>
          )}
          <button className="btn field-head-solid" onClick={onExitFieldMode}>
            Exit Field Mode
          </button>
        </div>
      </div>

      <div className="field-shell">
        {/* Local Offline Queue */}
        {outbox.length > 0 && (
          <div className="notice contested">
            <div>
              <strong>{outbox.length} Captured Record(s) Held in Device Local Outbox</strong>
              <div style={{ fontSize: 12, marginTop: 2 }}>
                Device-captured timestamps (<code>observed_at</code>) and WebCrypto SHA-256 hashes are sealed locally. Synchronise when connectivity returns.
              </div>
            </div>
            <button
              className="btn btn-authority field-touch-btn"
              disabled={isOffline}
              onClick={handleSyncAll}
            >
              <RefreshCw size={14} /> Sync {outbox.length} Now
            </button>
          </div>
        )}

        {/* Structured Field Capture Form */}
        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">FIELD ACTIVITY &amp; EVIDENCE CAPTURE</span>
            <EpistemicPill
              label={canCapture ? (isOffline ? 'local_outbox' : 'live_sync') : 'view_only'}
              tone={canCapture ? (isOffline ? 'contested' : 'verified') : 'neutral'}
            />
          </div>
          <div className="section-body">
            {!canCapture && (
              <p className="field-mandate" id="field-mandate">
                <strong>View only under this mandate.</strong> This session signs as{' '}
                {data.currentActor.role}. Field evidence is sealed by the roles who hold{' '}
                <code>log_field_activity</code> — the Lead Facilities Coordinator and school
                custodians — and arrives in Records with its device hash. The form below shows what
                they submit.
              </p>
            )}
            <fieldset
              className="field-form-set"
              disabled={!canCapture}
              aria-describedby={canCapture ? undefined : 'field-mandate'}
            >
            <div className="field-group">
              <label className="field-label">Assigned Undertaking</label>
              <select className="select" value={undertakingId} onChange={(e) => setUndertakingId(e.currentTarget.value)}>
                {data.undertakings.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="split-grid">
              <div className="field-group">
                <label className="field-label">Activity Kind</label>
                <select className="select" value={activityType} onChange={(e) => setActivityType(e.currentTarget.value)}>
                  <option value="field_log">Field Progress Log</option>
                  <option value="inspection">Site Inspection Checklist</option>
                  <option value="defect">Defect / Incident Report</option>
                  <option value="variation">Variation Request</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">GPS Coordinates</label>
                <input className="input mono" value={coords} onChange={(e) => setCoords(e.currentTarget.value)} />
              </div>
            </div>
            <div className="field-group">
              <label className="field-label">Work Package / Task Title</label>
              <input className="input" value={workTitle} onChange={(e) => setWorkTitle(e.currentTarget.value)} />
            </div>
            <div className="field-group">
              <label className="field-label">Field Observation / Materials Consumed</label>
              <textarea
                className="textarea"
                value={summary}
                onChange={(e) => setSummary(e.currentTarget.value)}
                placeholder="Record exact work performed, materials received, or defect measurements…"
              />
            </div>
            <div className="field-group">
              <label className="field-label">Photo / Document Evidence Caption (Hashed SHA-256 on Device)</label>
              <input className="input" value={photoCaption} onChange={(e) => setPhotoCaption(e.currentTarget.value)} />
            </div>
            {canCapture && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, fontSize: 12, color: 'var(--ink-secondary)' }}>
                <input
                  type="checkbox"
                  checked={simulateConflict}
                  onChange={(e) => setSimulateConflict(e.currentTarget.checked)}
                />
                Simulate concurrent Coordinator desk edit (triggers explicit Conflict Resolution Queue on sync)
              </label>
            )}
            </fieldset>
            {canCapture && (
              <button
                className="btn btn-authority field-touch-btn"
                style={{ width: '100%' }}
                onClick={handleCapture}
              >
                {isOffline
                  ? 'Seal & Save to Offline Device Outbox (SHA-256)'
                  : 'Capture, Hash & Sync Field Record'}
              </button>
            )}
          </div>
        </div>

        {/* Device Outbox Preview */}
        {outbox.length > 0 && (
          <div className="section-block">
            <div className="section-head">
              <span className="section-head-title">QUEUED ON DEVICE ({outbox.length})</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {outbox.map((item) => (
                <div key={item.localId} style={{ padding: 12, borderBottom: '1px solid var(--border-subtle)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="code-id">{item.localId} → {item.undertakingId}</span>
                    <span className="mono" style={{ fontSize: 10.5 }}>OBS {formatShortTime(item.observedAt)}</span>
                  </div>
                  <div style={{ fontWeight: 600 }}>{item.workPackageTitle}</div>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{item.summary}</div>
                  {item.artifactSha256 && <div style={{ marginTop: 5 }}><HashBadge hash={item.artifactSha256} prefix="DEVICE-SHA256" /></div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Open Sync Conflict Resolution Queue */}
        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">
              <AlertTriangle size={12} /> CONFLICT RESOLUTION INBOX ({openServerConflicts.length})
            </span>
          </div>
          {openServerConflicts.length > 0 ? (
            <div className="section-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {openServerConflicts.map((act) => (
                <div key={act.id} style={{ border: '1px solid var(--ep-breach-border)', background: 'var(--ep-breach-bg)', padding: 12 }}>
                  <div className="mono" style={{ fontWeight: 600, fontSize: 11, color: 'var(--ep-breach)', marginBottom: 6 }}>
                    {act.syncConflict!.conflictId} · {act.undertakingId} · {act.code}
                  </div>
                  <div style={{ fontSize: 12, marginBottom: 4 }}>
                    <strong>Server Desk:</strong> {act.syncConflict!.serverValue}
                  </div>
                  <div style={{ fontSize: 12, marginBottom: 10 }}>
                    <strong>Field Capture ({formatShortTime(act.syncConflict!.deviceObservedAt)}):</strong> {act.syncConflict!.fieldValue}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      className="btn btn-sm btn-authority"
                      disabled={!data.currentActor.permissions.includes('resolve_sync_conflict')}
                      onClick={() => onExecuteCommand('resolve_sync_conflict', { activityId: act.id, choice: 'adopt_field' })}
                    >
                      Adopt Field Record
                    </button>
                    <button
                      className="btn btn-sm"
                      disabled={!data.currentActor.permissions.includes('resolve_sync_conflict')}
                      onClick={() => onExecuteCommand('resolve_sync_conflict', { activityId: act.id, choice: 'retain_server' })}
                    >
                      Retain Server Record
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="section-body" style={{ color: 'var(--ink-tertiary)', textAlign: 'center' }}>
              Zero unresolved bi-temporal sync conflicts across visible undertakings.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
