import { useEffect, useState } from 'react';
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
import type { UndertakingStratum } from './UndertakingWorkspace';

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

  const tamperBundle = () => {
    try {
      const parsed = JSON.parse(vcJson);
      parsed.credentialSubject.assertionText =
        (parsed.credentialSubject.assertionText || '') + ' [ALTERED AFTER SIGNING]';
      setVcJson(JSON.stringify(parsed, null, 2));
      setVcResult(null);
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
      <div className="canvas-scroll">
        <div className="oma-page-head">
          <div>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ep-verified)', marginBottom: 4 }}>
              CONNECT · PROOF-TO-CAPITAL RAIL · VERIFIED EVIDENCE → REAL-ECONOMY FINANCING
            </div>
            <h1 className="constitutional-title">Proof-to-Capital Underwriting Rail</h1>
            <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 4 }}>
              Verified purchase orders, BOMs and certification become signed packets banks can underwrite.
              No speculative tokens.
            </div>
          </div>
          <EpistemicPill label="NON-SPECULATIVE SETTLEMENT" tone="verified" />
        </div>

        <div className="pp-metric-strip" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          <div className="pp-kpi">
            <span className="pp-kpi-label">CONFIRMED PO COLLATERAL</span>
            <span className="pp-kpi-val">{formatKes(totalPo)}</span>
            <span className="pp-kpi-sub">Across {packets.length} signed packets</span>
          </div>
          <div className="pp-kpi">
            <span className="pp-kpi-label">CAPITAL REQUESTED / ACTIVE</span>
            <span className="pp-kpi-val">{formatKes(totalReq)}</span>
            <span className="pp-kpi-sub">PO Financing &amp; Equipment Leases</span>
          </div>
          <div className="pp-kpi">
            <span className="pp-kpi-label">UNDERWRITTEN PACKETS</span>
            <span className="pp-kpi-val">
              {underwrittenCount} / {packets.length}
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
            <button className="btn btn-verified" disabled={issuingCap} onClick={handleIssuePacket}>
              <Fingerprint size={13} />{' '}
              {issuingCap ? 'Signing & Underwriting...' : 'Sign & Underwrite Packet'}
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
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <EpistemicPill
                    label={pkt.status.replace(/_/g, ' ').toUpperCase()}
                    tone={pkt.status === 'underwritten' ? 'verified' : 'authority'}
                  />
                  {pkt.status !== 'underwritten' && (
                    <button
                      className="btn btn-sm btn-verified"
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
      <div className="canvas-scroll">
        <div className="oma-page-head">
          <div>
            <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ep-federated)', marginBottom: 4 }}>
              CONNECT · INTEROPERABILITY &amp; NODE-BASED CAPABILITY FLOWS
            </div>
            <h1 className="constitutional-title">Capability Integration Pipeline</h1>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <EpistemicPill label={`${deliveredEvents.length} delivered`} tone="verified" />
            {pendingEvents.length > 0 && (
              <EpistemicPill label={`${pendingEvents.length} pending`} tone="contested" />
            )}
          </div>
        </div>

        <div className="network-graph-layout">
          <div className="section-block" style={{ marginBottom: 0, overflow: 'hidden' }}>
            <div className="section-head">
              <span className="section-head-title">
                CONNECTORS
              </span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                Ed25519 Signed Boundary
              </span>
            </div>

            <div style={{ overflowX: 'auto', background: 'var(--bg-recessed)' }}>
              <svg width={760} height={328} viewBox="0 0 760 328" style={{ display: 'block' }}>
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
                  const color = e.contested ? 'var(--ep-breach)' : 'var(--ep-verified)';
                  return (
                    <g key={i}>
                      <path
                        d={`M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`}
                        fill="none"
                        stroke={color}
                        strokeWidth={1.6}
                        strokeDasharray={e.contested ? '4 3' : undefined}
                      />
                      <circle cx={x1} cy={y1} r={3} fill={color} />
                      <circle cx={x2} cy={y2} r={3} fill={color} />
                      <text
                        x={midX}
                        y={(y1 + y2) / 2 - 5}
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
                    n.status === 'conflict'
                      ? 'var(--ep-breach)'
                      : n.status === 'pending'
                      ? 'var(--ep-contested)'
                      : 'var(--ep-verified)';
                  return (
                    <g
                      key={n.id}
                      transform={`translate(${n.x}, ${n.y})`}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelectedNodeId(n.id)}
                    >
                      <rect
                        width={178}
                        height={68}
                        rx={4}
                        fill="var(--bg-elevated)"
                        stroke={active ? 'var(--ep-authority)' : 'var(--border-strong)'}
                        strokeWidth={active ? 1.8 : 1}
                      />
                      <rect x={0} y={0} width={3.5} height={68} rx={2} fill={accent} />
                      <text
                        x={13}
                        y={18}
                        fontSize="8"
                        fontFamily="var(--font-mono)"
                        fill="var(--ink-tertiary)"
                        letterSpacing="0.07em"
                      >
                        {n.kind}
                      </text>
                      <text
                        x={13}
                        y={37}
                        fontSize="11.5"
                        fontWeight="600"
                        fontFamily="var(--font-sans)"
                        fill="var(--ink-primary)"
                      >
                        {n.title}
                      </text>
                      <text
                        x={13}
                        y={55}
                        fontSize="9"
                        fontFamily="var(--font-mono)"
                        fill={accent}
                      >
                        ● {n.status.toUpperCase()} · {n.latency}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Selected Node Execution & Contract Inspector */}
          <div className="section-block" style={{ marginBottom: 0 }}>
            <div className="section-head">
              <span className="section-head-title">NODE EXECUTION INSPECTOR</span>
              <EpistemicPill label={selectedNode.status} />
            </div>
            <div className="section-body">
              <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                {selectedNode.kind}
              </div>
              <h3 className="serif" style={{ margin: '3px 0 8px', fontSize: 19, fontWeight: 400 }}>
                {selectedNode.title}
              </h3>
              <p style={{ margin: '0 0 12px', fontSize: 12, color: 'var(--ink-secondary)', lineHeight: 1.5 }}>
                {selectedNode.description}
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
                <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                  <div className="field-label">Endpoint</div>
                  <div className="mono" style={{ fontSize: 10.5, wordBreak: 'break-all' }}>
                    {selectedNode.endpoint}
                  </div>
                </div>
                <div style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 6 }}>
                  <div className="field-label">Protocol &amp; Trust</div>
                  <div className="mono" style={{ fontSize: 10.5 }}>{selectedNode.protocol}</div>
                </div>
                {selectedNode.outboxMatch && (
                  <div>
                    <div className="field-label">Latest Outbox Event</div>
                    <div style={{ fontSize: 11.5, marginTop: 2 }}>
                      <span className="code-id">{selectedNode.outboxMatch.eventType}</span>
                    </div>
                    <div style={{ marginTop: 4 }}>
                      <HashBadge hash={selectedNode.outboxMatch.payloadHash} />
                    </div>
                  </div>
                )}
              </div>

              {selectedNode.outboxMatch &&
                selectedNode.outboxMatch.deliveryStatus !== 'delivered' && (
                  <button
                    className="btn btn-authority"
                    style={{ width: '100%' }}
                    onClick={() =>
                      onExecuteCommand('connect_dispatch_webhook', {
                        outboxId: selectedNode.outboxMatch!.id,
                      })
                    }
                  >
                    <Send size={12} /> Dispatch Signed Webhook Now
                  </button>
                )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (connectTab === 'portal') {
    const isExternal =
      data.currentInstitution.kind === 'contractor' || data.currentInstitution.kind === 'verifier';

    return (
      <div className="canvas-scroll">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-end',
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-hairline)',
            marginBottom: 16,
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div>
            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ep-federated)', marginBottom: 4 }}>
              ENVIRONMENT 03 · CONNECT — SOVEREIGN PARTNER CORRIDOR
            </div>
            <h1 className="constitutional-title">Scoped External Partner Portal</h1>
            <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
              Contractors, suppliers and verifiers join without seeing private records.
            </p>
          </div>
          {!isExternal && (
            <button className="btn btn-authority" onClick={() => onSwitchPersona('ACT-KIPROP')}>
              <ExternalLink size={12} /> Preview as External Contractor (Rift Valley)
            </button>
          )}
        </div>

        <div className={`notice ${isExternal ? 'verified' : 'authority'}`}>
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
          <span className="ep-pill federated">
            <Lock size={10} /> {data.currentInstitution.publicKeyFingerprint}
          </span>
        </div>

        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">SCOPED OBLIGATIONS &amp; PARTNER DELIVERABLES ({data.commitments.length})</span>
          </div>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Commitment</th>
                <th>Undertaking &amp; Scope</th>
                <th>Due / Value</th>
                <th>Standing</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {data.commitments.map((c) => (
                <tr key={c.id}>
                  <td className="code-id">{c.code}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{c.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{c.deliverableSummary}</div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', marginTop: 3 }}>
                      Undertaking: {c.undertakingId}
                    </div>
                  </td>
                  <td className="mono" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                    <div>{c.dueDate}</div>
                    <div>{formatKes(c.amountKes)}</div>
                  </td>
                  <td>
                    <EpistemicPill label={c.obligationState} />
                  </td>
                  <td>
                    <button
                      className="btn btn-sm"
                      onClick={() => onOpenUndertaking(c.undertakingId, 'assurance')}
                    >
                      Submit / Inspect Evidence
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (connectTab === 'outbox') {
    return (
      <div className="canvas-scroll">
        <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
          <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            OUTBOX &amp; BRIDGES
          </div>
          <h1 className="constitutional-title">Idempotent Event Outbox &amp; ERP Reconciliation Log</h1>
          <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
            APT-LABS connects to authoritative ERPs (Kenya IFMIS) and partner webhooks via a durable, idempotent transactional outbox—never replacing specialist financial systems.
          </p>
        </div>

        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">
              <Radio size={12} /> TRANSACTIONAL OUTBOX EVENTS ({data.outbox.length})
            </span>
          </div>
          <table className="ledger-table">
            <thead>
              <tr>
                <th>Event / Idempotency Key</th>
                <th>Target System</th>
                <th>Payload &amp; Hash</th>
                <th>Status</th>
                <th>Dispatch</th>
              </tr>
            </thead>
            <tbody>
              {data.outbox.map((ev) => (
                <tr key={ev.id}>
                  <td>
                    <div className="mono" style={{ fontWeight: 600, fontSize: 11 }}>{ev.eventType}</div>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                      {ev.id} · {ev.idempotencyKey}
                    </div>
                  </td>
                  <td style={{ fontSize: 12 }}>
                    <strong>{ev.targetSystem}</strong>
                    <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                      Agg: {ev.aggregateId}
                    </div>
                  </td>
                  <td>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-secondary)', maxWidth: 290, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {JSON.stringify(ev.payload)}
                    </div>
                    <div style={{ marginTop: 4 }}>
                      <HashBadge hash={ev.payloadHash} />
                    </div>
                  </td>
                  <td>
                    <EpistemicPill
                      label={ev.deliveryStatus}
                      tone={ev.deliveryStatus === 'delivered' ? 'verified' : 'contested'}
                    />
                    {ev.deliveredAt && (
                      <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)', marginTop: 3 }}>
                        {formatShortTime(ev.deliveredAt)}
                      </div>
                    )}
                  </td>
                  <td>
                    {ev.deliveryStatus !== 'delivered' ? (
                      <button
                        className="btn btn-sm btn-authority"
                        disabled={!data.currentActor.permissions.includes('connect_dispatch')}
                        onClick={() => onExecuteCommand('connect_dispatch_webhook', { outboxId: ev.id })}
                      >
                        <Send size={11} /> Dispatch Now
                      </button>
                    ) : (
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--ep-verified)' }}>IDEMPOTENT OK</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // W3C Verifiable Credential 2.0 Interactive Tamper-Detection Verifier
  return (
    <div className="canvas-scroll">
      <div style={{ paddingBottom: 14, borderBottom: '1px solid var(--border-hairline)', marginBottom: 16 }}>
        <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)', marginBottom: 4 }}>
          PORTABLE TRUST
        </div>
        <h1 className="constitutional-title">Independent Cryptographic Evidence Verifier</h1>
        <p style={{ margin: '5px 0 0', fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Independently test SHA-256 payload integrity and Ed25519 institutional signatures—without blockchain lock-in—while explicitly separating cryptographic validity from factual adjudication.
        </p>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {data.claims.map((cl) => (
          <button key={cl.id} className="btn btn-sm" onClick={() => loadClaimBundle(cl.id)}>
            <Fingerprint size={11} /> Load {cl.code} ({cl.assuranceState})
          </button>
        ))}
      </div>

      <div className="split-grid">
        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">W3C VC 2.0 / JSON-LD EVIDENCE PAYLOAD</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn btn-sm btn-breach" disabled={!vcJson} onClick={tamperBundle}>
                <ShieldAlert size={11} /> Simulate Tamper
              </button>
              <button className="btn btn-sm btn-authority" disabled={!vcJson} onClick={runVerify}>
                <ShieldCheck size={11} /> Verify Signature
              </button>
            </div>
          </div>
          <div className="section-body">
            <textarea
              className="textarea mono"
              style={{ minHeight: 340, fontSize: 11 }}
              value={vcJson}
              onChange={(e) => setVcJson(e.currentTarget.value)}
              placeholder="Click a Claim button above to export its real Ed25519-signed W3C Verifiable Credential 2.0 bundle, or paste any JSON-LD bundle here..."
            />
          </div>
        </div>

        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">THREE-DIMENSION TRUST VERIFICATION REPORT</span>
          </div>
          <div className="section-body">
            {vcError && (
              <div className="notice breach">
                <span>{vcError}</span>
              </div>
            )}

            {vcResult ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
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
                  style={{ marginBottom: 0 }}
                >
                  <div style={{ fontWeight: 600 }}>{vcResult.summary}</div>
                </div>

                {[
                  {
                    label: '1. Cryptographic Payload Integrity (SHA-256 + Ed25519)',
                    ok: vcResult.cryptographicIntegrity,
                    detail: vcResult.cryptographicIntegrity
                      ? `Exact SHA-256 match (${vcResult.computedPayloadHash.slice(0, 16)}...)`
                      : `MISMATCH! Computed ${vcResult.computedPayloadHash.slice(0, 12)} ≠ Declared ${vcResult.declaredPayloadHash.slice(0, 12)}`,
                  },
                  {
                    label: '2. Issuer Key Authenticity (Network Key Registry)',
                    ok: vcResult.issuerAuthenticity,
                    detail: vcResult.issuerMatchedInstitution
                      ? `Matched registered Ed25519 key for ${vcResult.issuerMatchedInstitution}`
                      : 'Issuer key failed verification against registered institutions',
                  },
                  {
                    label: '3. Independent Factual Verification Standing',
                    ok: vcResult.factualVerificationStanding === 'independently_verified',
                    detail: `Standing: ${vcResult.factualVerificationStanding.toUpperCase()} (cryptography alone never establishes physical truth)`,
                  },
                ].map((row) => (
                  <div
                    key={row.label}
                    style={{
                      padding: 10,
                      border: `1px solid ${row.ok ? 'var(--ep-verified-border)' : 'var(--ep-breach-border)'}`,
                      background: row.ok ? 'var(--ep-verified-bg)' : 'var(--ep-breach-bg)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 600, fontSize: 12 }}>
                      <span>{row.label}</span>
                      <span className="mono" style={{ fontSize: 10.5 }}>
                        {row.ok ? <><CheckCircle2 size={12} style={{ verticalAlign: -2 }} /> PASS</> : <><XCircle size={12} style={{ verticalAlign: -2 }} /> FAIL / UNVERIFIED</>}
                      </span>
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, marginTop: 4, opacity: 0.9 }}>{row.detail}</div>
                  </div>
                ))}

                {vcResult.warnings.length > 0 && (
                  <div style={{ padding: 10, background: 'var(--bg-recessed)', border: '1px solid var(--border-hairline)', fontSize: 11.5 }}>
                    <div className="field-label" style={{ marginBottom: 4 }}>Governance Warnings</div>
                    {vcResult.warnings.map((w, i) => (
                      <div key={i} style={{ marginTop: 2 }}>· {w}</div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ color: 'var(--ink-tertiary)', padding: '32px 12px', textAlign: 'center' }}>
                Select a claim above to load its signed W3C VC 2.0 bundle and test real Ed25519 signature + tamper detection.
              </div>
            )}
          </div>
        </div>
      </div>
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
                placeholder="Record exact work performed, materials received, or defect measurements..."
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
