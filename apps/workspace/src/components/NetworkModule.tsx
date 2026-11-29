import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  Check,
  List,
  Network,
  Search,
  UserCheck,
  UserPlus,
  Users,
  Wrench,
} from 'lucide-react';
import type {
  Actor,
  BootstrapPayload,
  Institution,
  Resource,
} from '../../shared/types';
import { api } from '../api';
import { EpistemicPill, MonogramAvatar, formatKes } from './EpistemicUI';
import { EMBLEM_SPECS, EntityEmblem, type EmblemKind } from './OntologyGlyphs';
import type { UndertakingStratum } from './UndertakingWorkspace';

type NetworkView = 'work' | 'capabilities' | 'directory' | 'graph' | 'profile';
type DirectoryFacet = 'all' | 'institutions' | 'actors' | 'resources';

interface SelectedEntityRef {
  kind: 'institution' | 'actor' | 'resource';
  id: string;
}

interface GraphNode {
  id: string;
  entityKind: 'institution' | 'actor' | 'resource' | 'undertaking';
  emblem: EmblemKind;
  label: string;
  sublabel: string;
  x: number;
  y: number;
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  relation: string;
  narrative: string;
  layer: 'custody' | 'authority' | 'commitment' | 'collision';
  contested?: boolean;
}

interface Props {
  data: BootstrapPayload;
  onOpenUndertaking: (undertakingId: string, stratum?: UndertakingStratum) => void;
  onSwitchPersona: (actorId: string) => void;
  onExecuteCommand?: (command: string, payload: Record<string, unknown>) => Promise<any>;
  onOpenStudioPacks?: () => void;
  onOpenIntelligencePpe?: () => void;
}

export function NetworkModule({
  data,
  onOpenUndertaking,
  onSwitchPersona,
  onExecuteCommand,
  onOpenStudioPacks,
  onOpenIntelligencePpe,
}: Props) {
  // Defensive: guard against missing arrays
  const resources = data.resources ?? [];
  const institutions = data.institutions ?? [];
  const actors = data.actors ?? [];
  const undertakings = data.undertakings ?? [];
  const encumbrances = data.encumbrances ?? [];

  const [view, setView] = useState<NetworkView>('work');
  const [workFilter, setWorkFilter] = useState<'All' | 'Builders' | 'Sociology' | 'Industrial'>('All');
  const [busyWorkId, setBusyWorkId] = useState<string | null>(null);
  const [facet, setFacet] = useState<DirectoryFacet>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<SelectedEntityRef>({
    kind: 'resource',
    id: resources[0]?.id ?? 'RES-EQ-007',
  });

  // Graph interactive filters (Bloom + Kumu style)
  const [activeLayers, setActiveLayers] = useState<Record<string, boolean>>({
    custody: true,
    authority: true,
    commitment: true,
    collision: true,
  });
  const [focusedGraphNodeId, setFocusedGraphNodeId] = useState<string | null>('RES-EQ-007');

  // Live Operational Readiness query
  const [capabilityFilter, setCapabilityFilter] = useState('heavy_lift');
  const [startDate, setStartDate] = useState('2026-12-01');
  const [endDate, setEndDate] = useState('2026-12-10');
  const [readinessRes, setReadinessRes] = useState<any>(null);

  const instMap = useMemo(() => new Map(data.institutions.map((i) => [i.id, i])), [data.institutions]);
  const actorMap = useMemo(() => new Map(data.actors.map((a) => [a.id, a])), [data.actors]);
  const resMap = useMemo(() => new Map(data.resources.map((r) => [r.id, r])), [data.resources]);

  const openProfile = (kind: SelectedEntityRef['kind'], id: string) => {
    setSelected({ kind, id });
    setView('profile');
  };

  // Build unified multi-layer Systems Graph (Institutions, Actors, Resources, Undertakings)
  const { graphNodes, graphEdges } = useMemo(() => {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];

    // Column 0: Institutions
    data.institutions.slice(0, 5).forEach((inst, i) => {
      nodes.push({
        id: inst.id,
        entityKind: 'institution',
        emblem: 'institution',
        label: inst.code,
        sublabel: inst.name.slice(0, 22),
        x: 92,
        y: 62 + i * 86,
      });
    });

    // Column 1: Key Human Actors
    data.actors
      .filter((a) => a.actorType !== 'ai_agent')
      .slice(0, 6)
      .forEach((act, i) => {
        nodes.push({
          id: act.id,
          entityKind: 'actor',
          emblem: 'actor',
          label: act.name,
          sublabel: act.role.slice(0, 22),
          x: 332,
          y: 44 + i * 74,
        });
        edges.push({
          id: `e-emp-${act.id}`,
          from: act.institutionId,
          to: act.id,
          relation: 'AUTHORISES',
          narrative: `${instMap.get(act.institutionId)?.name ?? act.institutionId} vests ${act.role} authority in ${act.name}.`,
          layer: 'authority',
        });
      });

    // Column 2: Undertakings
    data.undertakings.forEach((u, i) => {
      nodes.push({
        id: u.id,
        entityKind: 'undertaking',
        emblem: 'undertaking',
        label: u.code,
        sublabel: u.currentStage.replace(/_/g, ' '),
        x: 604,
        y: 68 + i * 96,
      });
      edges.push({
        id: `e-lead-${u.id}`,
        from: u.accountableActorId,
        to: u.id,
        relation: 'ACCOUNTABLE',
        narrative: `${actorMap.get(u.accountableActorId)?.name ?? u.accountableActorId} is constitutionally accountable for ${u.code} (${u.title}).`,
        layer: 'authority',
      });
    });

    // Column 3: Resources
    data.resources.slice(0, 5).forEach((r, i) => {
      nodes.push({
        id: r.id,
        entityKind: 'resource',
        emblem: 'resource',
        label: r.code,
        sublabel: r.name.slice(0, 22),
        x: 856,
        y: 62 + i * 86,
      });
      if (r.custodianInstitutionId) {
        edges.push({
          id: `e-cust-${r.id}`,
          from: r.custodianInstitutionId,
          to: r.id,
          relation: 'CUSTODIAN',
          narrative: `${instMap.get(r.custodianInstitutionId)?.name ?? r.custodianInstitutionId} holds active physical custody of ${r.name} (legally owned by ${instMap.get(r.ownerInstitutionId)?.code ?? r.ownerInstitutionId}).`,
          layer: 'custody',
        });
      }
    });

    // Encumbrances (including live collisions!)
    for (const enc of encumbrances) {
      const isConflict = enc.status === 'conflict';
      edges.push({
        id: `e-enc-${enc.id}`,
        from: enc.undertakingId,
        to: enc.resourceId,
        relation: isConflict ? 'COLLISION' : 'ENCUMBERS',
        narrative: `${enc.undertakingId} encumbers ${resMap.get(enc.resourceId)?.name ?? enc.resourceId} (${enc.startDate} → ${enc.endDate})${isConflict ? ' — OVERLAPPING COLLISION BLOCKING COMMITMENTS!' : ''}.`,
        layer: isConflict ? 'collision' : 'custody',
        contested: isConflict,
      });
    }

    // Commitments
    for (const com of data.commitments) {
      edges.push({
        id: `e-com-${com.id}`,
        from: com.promisorActorId,
        to: com.undertakingId,
        relation: com.obligationState.toUpperCase(),
        narrative: `${actorMap.get(com.promisorActorId)?.name ?? com.promisorActorId} (${instMap.get(com.promisorInstitutionId)?.code ?? ''}) holds ${com.obligationState} commitment ${com.code}: ${com.title}.`,
        layer: 'commitment',
      });
    }

    const nodeIds = new Set(nodes.map((n) => n.id));
    return {
      graphNodes: nodes,
      graphEdges: edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to)),
    };
  }, [actorMap, data, instMap, resMap]);

  const visibleEdges = useMemo(
    () => graphEdges.filter((e) => activeLayers[e.layer]),
    [activeLayers, graphEdges]
  );

  const focusedNode = graphNodes.find((n) => n.id === focusedGraphNodeId) ?? graphNodes[0];
  const focusedNeighborhood = useMemo(() => {
    if (!focusedNode) return new Set<string>();
    const s = new Set<string>([focusedNode.id]);
    for (const e of visibleEdges) {
      if (e.from === focusedNode.id) s.add(e.to);
      if (e.to === focusedNode.id) s.add(e.from);
    }
    return s;
  }, [focusedNode, visibleEdges]);

  const focusedNarratives = useMemo(() => {
    if (!focusedNode) return [];
    return visibleEdges.filter((e) => e.from === focusedNode.id || e.to === focusedNode.id);
  }, [focusedNode, visibleEdges]);

  const qLower = query.trim().toLowerCase();
  const matchingInstitutions = data.institutions.filter(
    (i) => !qLower || `${i.code} ${i.name} ${i.jurisdiction}`.toLowerCase().includes(qLower)
  );
  const matchingActors = data.actors.filter(
    (a) => !qLower || `${a.name} ${a.role} ${a.institutionName ?? ''}`.toLowerCase().includes(qLower)
  );
  const matchingResources = data.resources.filter(
    (r) =>
      !qLower ||
      `${r.code} ${r.name} ${r.capabilityTags.join(' ')} ${r.location}`.toLowerCase().includes(qLower)
  );

  const runReadiness = async () => {
    const res = await api.queryNetworkReadiness({
      capability: capabilityFilter || undefined,
      startDate,
      endDate,
    });
    setReadinessRes(res);
  };

  // Profile resolution
  const profileInst: Institution | undefined =
    selected.kind === 'institution' ? instMap.get(selected.id) : undefined;
  const profileActor: Actor | undefined =
    selected.kind === 'actor' ? actorMap.get(selected.id) : undefined;
  const profileResource: Resource | undefined =
    selected.kind === 'resource' ? resMap.get(selected.id) : undefined;

  return (
    <div className="canvas-scroll">
      <div className="oma-page-head">
        <div>
          <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ink-tertiary)', marginBottom: 4 }}>
            02 · NETWORK · DIRECTORY, SYSTEMS GRAPH &amp; DEEP ENTITY PROFILES
          </div>
          <h1 className="constitutional-title">People, Institutions &amp; Custody Network</h1>
        </div>

        <div className="view-switch" role="tablist">
          <button
            className={`view-switch-btn ${view === 'work' ? 'active' : ''}`}
            onClick={() => setView('work')}
          >
            <Briefcase size={12} /> Work &amp; Teams
          </button>
          <button
            className={`view-switch-btn ${view === 'capabilities' ? 'active' : ''}`}
            onClick={() => setView('capabilities')}
          >
            <Wrench size={12} /> Capability Graph
          </button>
          <button
            className={`view-switch-btn ${view === 'directory' ? 'active' : ''}`}
            onClick={() => setView('directory')}
          >
            <List size={12} /> Directory
          </button>
          <button
            className={`view-switch-btn ${view === 'graph' ? 'active' : ''}`}
            onClick={() => setView('graph')}
          >
            <Network size={12} /> Graph
          </button>
          <button
            className={`view-switch-btn ${view === 'profile' ? 'active' : ''}`}
            onClick={() => setView('profile')}
          >
            <UserCheck size={12} /> Profile
          </button>
        </div>
      </div>

      {/* ====================================================================
          PAID WORK & COLLABORATORS
          ==================================================================== */}
      {view === 'work' && (() => {
        const filteredWork = data.human.opportunities.filter(
          (w) => workFilter === 'All' || w.community === workFilter
        );
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(['All', 'Builders', 'Sociology', 'Industrial'] as const).map((cat) => (
                  <button
                    key={cat}
                    className={`persona-pill-btn ${workFilter === cat ? 'active' : ''}`}
                    style={{
                      border:
                        workFilter === cat
                          ? '1px solid var(--gold-border)'
                          : '1px solid var(--border-subtle)',
                    }}
                    onClick={() => setWorkFilter(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <span style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                Escrow and payouts verify automatically.
              </span>
            </div>

            {/* Open Paid Work Cards */}
            <div className="sublime-two-grid">
              {filteredWork.map((w) => (
                <div key={w.id} className="sublime-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span className={`sublime-chip ${w.community === 'Sociology' ? 'sublime-chip-sage' : 'sublime-chip-gold'}`}>
                      {w.community} · {w.commitmentType}
                    </span>
                    <span className="mono sublime-gold-text" style={{ fontSize: 15, fontWeight: 500 }}>
                      {formatKes(w.rewardKes)}
                    </span>
                  </div>
                  <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: 21, fontWeight: 400, margin: 0, lineHeight: 1.25 }}>
                    {w.title}
                  </h3>
                  <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>
                    {w.description}
                  </p>
                  <div
                    style={{
                      marginTop: 'auto',
                      paddingTop: 12,
                      borderTop: '1px solid var(--border-subtle)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <span style={{ fontSize: 12, color: 'var(--ink-tertiary)' }}>
                      {w.assetName ? `For ${w.assetName}` : 'Network-wide'}
                    </span>
                    {w.status === 'open' ? (
                      <button
                        className="btn-sublime-sage"
                        disabled={!onExecuteCommand || busyWorkId === w.id}
                        onClick={async () => {
                          if (!onExecuteCommand) return;
                          setBusyWorkId(w.id);
                          try {
                            await onExecuteCommand('claim_work_opportunity', { workId: w.id });
                          } finally {
                            setBusyWorkId(null);
                          }
                        }}
                      >
                        <Check size={13} /> {busyWorkId === w.id ? 'Claiming…' : 'Claim Paid Work'}
                      </button>
                    ) : (
                      <span className="sublime-chip sublime-chip-sage">
                        Claimed by {w.claimedByName}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Active Project Teams Seeking Collaborators */}
            <div>
              <div className="sublime-eyebrow" style={{ marginBottom: 12 }}>
                PEOPLE &amp; TEAMS YOU CAN COLLABORATE WITH RIGHT NOW
              </div>
              <div className="sublime-two-grid">
                {data.human.assets.map((asset) => {
                  const joined = asset.collaborators.some((c) => c.actorId === data.currentActor.id);
                  return (
                    <div key={asset.id} className="sublime-card" style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: 16 }}>{asset.name}</strong>
                        <span className="mono" style={{ fontSize: 11, color: 'var(--gold)' }}>
                          Led by {asset.ownerName}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{asset.tagline}</div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {asset.openRoles.map((r) => (
                          <span key={r} className="sublime-chip">{r}</span>
                        ))}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                        <span style={{ fontSize: 12, color: 'var(--ink-tertiary)' }}>
                          {asset.collaborators.map((c) => c.name).join(' · ')}
                        </span>
                        {joined ? (
                          <span className="sublime-chip sublime-chip-sage">On team</span>
                        ) : (
                          <button
                            className="btn-sublime-ghost"
                            disabled={!onExecuteCommand}
                            onClick={() =>
                              onExecuteCommand?.('join_asset_collaborator', { assetId: asset.id })
                            }
                          >
                            <UserPlus size={12} /> Join Team
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          VIEW 1B: CAPABILITY TOPOLOGY & INDUSTRIAL REACHABILITY / GAPS
          ==================================================================== */}
      {view === 'capabilities' && (() => {
        const allSubsystems = data.ppe.signals.flatMap((sig) =>
          sig.subsystems.map((sub) => ({
            ...sub,
            signalCode: sig.code,
            signalTitle: sig.title,
            region: sig.region,
          }))
        );
        const ready = allSubsystems.filter((s) => s.sourcingMode === 'local_ready');
        const develop = allSubsystems.filter((s) => s.sourcingMode === 'local_develop');
        const importBridge = allSubsystems.filter((s) => s.sourcingMode === 'import_phase_1');
        const trainingGaps = data.ppe.signals.flatMap((sig) =>
          sig.jobsBlueprint
            .filter((j) => j.availability === 'training_required')
            .map((j) => ({ ...j, signalCode: sig.code, signalTitle: sig.title }))
        );

        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="pp-metric-strip" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginBottom: 0 }}>
              <div className="pp-kpi">
                <span className="pp-kpi-label">LOCAL READY SUBSYSTEMS</span>
                <span className="pp-kpi-val">{ready.length}</span>
                <span className="pp-kpi-sub">Immediately deployable locally</span>
              </div>
              <div className="pp-kpi">
                <span className="pp-kpi-label">LOCAL DEVELOP TARGETS</span>
                <span className="pp-kpi-val">{develop.length}</span>
                <span className="pp-kpi-sub">Upgradeable via Studio training</span>
              </div>
              <div className="pp-kpi">
                <span className="pp-kpi-label">PHASE-1 IMPORT BRIDGES</span>
                <span className="pp-kpi-val">{importBridge.length}</span>
                <span className="pp-kpi-sub">Tier-2 Multiplier opportunities</span>
              </div>
              <div className="pp-kpi">
                <span className="pp-kpi-label">CAPABILITY SCORE</span>
                <span className="pp-kpi-val">{data.ppe.metrics.capabilityAccumulationScore}/100</span>
                <span className="pp-kpi-sub">{trainingGaps.length} active skill upgrades</span>
              </div>
            </div>

            <div className="section-block" style={{ marginBottom: 0 }}>
              <div className="section-head">
                <span className="section-head-title">
                  REGIONAL CAPABILITY GRAPH · REACHABLE PRODUCTION TOPOLOGY
                </span>
                <div style={{ display: 'flex', gap: 8 }}>
                  {onOpenStudioPacks && (
                    <button className="btn btn-sm" onClick={onOpenStudioPacks}>
                      Close Skill Gaps in Studio
                    </button>
                  )}
                  {onOpenIntelligencePpe && (
                    <button className="btn btn-sm btn-verified" onClick={onOpenIntelligencePpe}>
                      Compose Cell in PPE <ArrowRight size={11} />
                    </button>
                  )}
                </div>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th style={{ width: 105 }}>Signal</th>
                    <th>Subsystem Capability</th>
                    <th>Regional Provider / Bridge</th>
                    <th style={{ width: 145 }}>Readiness Mode</th>
                    <th style={{ width: 110, textAlign: 'right' }}>Local Capture</th>
                  </tr>
                </thead>
                <tbody>
                  {allSubsystems.map((sub, i) => (
                    <tr key={`${sub.id}-${i}`}>
                      <td className="code-id">{sub.signalCode}</td>
                      <td>
                        <strong>{sub.name}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-tertiary)' }}>{sub.capabilityNotes}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{sub.providerInstitution}</td>
                      <td>
                        <span className={`sourcing-pill ${sub.sourcingMode}`}>
                          {sub.sourcingMode.replace(/_/g, ' ').toUpperCase()}
                        </span>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', color: 'var(--ep-verified)' }}>
                        {sub.localValueCapturePct}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* ====================================================================
          VIEW 1: SEARCHABLE DIRECTORY + OPERATIONAL READINESS QUERY
          ==================================================================== */}
      {view === 'directory' && (
        <>
          <div className="module-toolbar">
            <div className="channel-strip">
              {(
                [
                  ['all', `All (${data.institutions.length + data.actors.length + data.resources.length})`],
                  ['institutions', `Institutions (${data.institutions.length})`],
                  ['actors', `People & AI (${data.actors.length})`],
                  ['resources', `Resources & Fleet (${data.resources.length})`],
                ] as Array<[DirectoryFacet, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  className={`channel-pill ${facet === id ? 'active' : ''}`}
                  onClick={() => setFacet(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Search size={13} style={{ color: 'var(--ink-tertiary)' }} />
              <input
                className="input"
                style={{ width: 240, padding: '5px 9px', fontSize: 12 }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search people, crews, assets, capabilities…"
              />
            </div>
          </div>

          {/* Live Operational Readiness Query Strip */}
          <div className="section-block">
            <div className="section-head">
              <span className="section-head-title">
                OPERATIONAL READINESS &amp; ENCUMBRANCE COLLISION QUERY
              </span>
              <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                Live SQLite window overlap evaluation
              </span>
            </div>
            <div className="section-body">
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div className="field-group" style={{ marginBottom: 0, minWidth: 170 }}>
                  <label className="field-label">Capability Tag</label>
                  <select
                    className="select"
                    value={capabilityFilter}
                    onChange={(e) => setCapabilityFilter(e.target.value)}
                  >
                    <option value="">Any capability</option>
                    <option value="heavy_lift">heavy_lift</option>
                    <option value="structural_inspection">structural_inspection</option>
                    <option value="borehole_repair">borehole_repair</option>
                    <option value="grain_moisture_qa">grain_moisture_qa</option>
                  </select>
                </div>
                <div className="field-group" style={{ marginBottom: 0 }}>
                  <label className="field-label">Window Start</label>
                  <input
                    className="input mono"
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </div>
                <div className="field-group" style={{ marginBottom: 0 }}>
                  <label className="field-label">Window End</label>
                  <input
                    className="input mono"
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </div>
                <button className="btn btn-authority" onClick={runReadiness}>
                  Query Readiness
                </button>
              </div>

              {readinessRes && (
                <div style={{ marginTop: 12, borderTop: '1px solid var(--border-hairline)', paddingTop: 10 }}>
                  <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-secondary)', marginBottom: 8 }}>
                    MATCHING ASSETS ({readinessRes.resources.length}) FOR {startDate} → {endDate}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {readinessRes.resources.map((r: any) => (
                      <div
                        key={r.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '8px 10px',
                          background: r.hasCollision ? 'var(--ep-breach-bg)' : 'var(--bg-recessed)',
                          border: `1px solid ${r.hasCollision ? 'var(--ep-breach-border)' : 'var(--border-subtle)'}`,
                          borderRadius: 3,
                        }}
                      >
                        <div>
                          <span className="code-id">{r.code}</span> <strong>{r.name}</strong>
                          <div className="mono" style={{ fontSize: 10, color: 'var(--ink-secondary)' }}>
                            {r.overlappingEncumbrances.length} booking(s) in window
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <EpistemicPill
                            label={r.hasCollision ? 'COLLISION DETECTED' : r.available ? 'READY' : 'BOOKED'}
                            tone={r.hasCollision ? 'breach' : r.available ? 'verified' : 'contested'}
                          />
                          <button className="btn btn-sm" onClick={() => openProfile('resource', r.id)}>
                            Profile
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Institutions Ledger */}
          {(facet === 'all' || facet === 'institutions') && (
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Building2 size={12} /> SOVEREIGN INSTITUTIONS ({matchingInstitutions.length})
                </span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th style={{ width: 120 }}>Code</th>
                    <th>Institution &amp; Jurisdiction</th>
                    <th style={{ width: 130 }}>Role</th>
                    <th style={{ width: 190 }}>Ed25519 Fingerprint</th>
                    <th style={{ width: 90 }} />
                  </tr>
                </thead>
                <tbody>
                  {matchingInstitutions.map((inst) => (
                    <tr
                      key={inst.id}
                      className="clickable"
                      onClick={() => openProfile('institution', inst.id)}
                    >
                      <td className="code-id">{inst.code}</td>
                      <td>
                        <strong>{inst.name}</strong>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                          {inst.jurisdiction}
                        </div>
                      </td>
                      <td>
                        <EpistemicPill
                          label={inst.accentRole}
                          tone={
                            inst.accentRole === 'federated'
                              ? 'federated'
                              : inst.accentRole === 'verifier'
                              ? 'verified'
                              : 'authority'
                          }
                        />
                      </td>
                      <td className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                        {inst.publicKeyFingerprint}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-sm">Profile</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* People & Actors Ledger */}
          {(facet === 'all' || facet === 'actors') && (
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Users size={12} /> PEOPLE, CREWS &amp; SCOPED AI ACTORS ({matchingActors.length})
                </span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Actor</th>
                    <th>Institution</th>
                    <th>Authority Permissions</th>
                    <th style={{ width: 170, textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {matchingActors.map((act) => (
                    <tr
                      key={act.id}
                      className="clickable"
                      onClick={() => openProfile('actor', act.id)}
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <MonogramAvatar monogram={act.monogram} />
                          <div>
                            <strong>{act.name}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{act.role}</div>
                          </div>
                        </div>
                      </td>
                      <td style={{ fontSize: 12 }}>
                        {instMap.get(act.institutionId)?.name ?? act.institutionId}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                          {act.permissions.slice(0, 4).map((p) => (
                            <span
                              key={p}
                              className="mono"
                              style={{
                                fontSize: 9.5,
                                padding: '1px 5px',
                                background: 'var(--bg-recessed)',
                                border: '1px solid var(--border-subtle)',
                                borderRadius: 2,
                              }}
                            >
                              {p}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 5 }}>
                          <button className="btn btn-sm" onClick={() => openProfile('actor', act.id)}>
                            Profile
                          </button>
                          {act.actorType !== 'ai_agent' && act.id !== data.currentActor.id && (
                            <button
                              className="btn btn-sm btn-authority"
                              onClick={() => onSwitchPersona(act.id)}
                            >
                              Act As
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Resources & Custody Ledger */}
          {(facet === 'all' || facet === 'resources') && (
            <div className="section-block">
              <div className="section-head">
                <span className="section-head-title">
                  <Wrench size={12} /> PHYSICAL RESOURCES &amp; CUSTODY ({matchingResources.length})
                </span>
              </div>
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>Asset Code</th>
                    <th>Resource &amp; Capabilities</th>
                    <th>Legal Owner → Active Custodian</th>
                    <th style={{ width: 110 }}>Condition</th>
                    <th style={{ width: 90 }} />
                  </tr>
                </thead>
                <tbody>
                  {matchingResources.map((r) => {
                    const hasCollision = encumbrances.some(
                      (e) => e.resourceId === r.id && e.status === 'conflict'
                    );
                    return (
                      <tr
                        key={r.id}
                        className="clickable"
                        onClick={() => openProfile('resource', r.id)}
                      >
                        <td className="code-id">{r.code}</td>
                        <td>
                          <strong>{r.name}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            {r.location}
                          </div>
                          <div style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap' }}>
                            {r.capabilityTags.map((c) => (
                              <span
                                key={c}
                                className="mono"
                                style={{
                                  fontSize: 9.5,
                                  padding: '1px 5px',
                                  background: 'var(--bg-recessed)',
                                  borderRadius: 2,
                                }}
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td style={{ fontSize: 12 }}>
                          <div>{instMap.get(r.ownerInstitutionId)?.code ?? r.ownerInstitutionId}</div>
                          <div style={{ fontSize: 11, color: 'var(--ink-secondary)' }}>
                            Custodian: {instMap.get(r.custodianInstitutionId)?.code ?? r.custodianInstitutionId}
                          </div>
                        </td>
                        <td>
                          <EpistemicPill
                            label={hasCollision ? 'collision' : r.conditionState}
                            tone={hasCollision ? 'breach' : undefined}
                          />
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="btn btn-sm">Profile</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* ====================================================================
          VIEW 2: INTERACTIVE SYSTEMS GRAPH (Neo4j Bloom + Kumu Narrative)
          ==================================================================== */}
      {view === 'graph' && (
        <div className="network-graph-layout">
          <div className="section-block" style={{ marginBottom: 0, overflow: 'hidden' }}>
            <div className="section-head">
              <span className="section-head-title">
                INTERACTIVE RELATIONSHIP GRAPH · CLICK ANY NODE TO ISOLATE 1-HOP NEIGHBORHOOD
              </span>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(['authority', 'custody', 'commitment', 'collision'] as const).map((layer) => (
                  <button
                    key={layer}
                    className={`channel-pill ${activeLayers[layer] ? 'active' : ''}`}
                    style={{ padding: '2px 8px', fontSize: 10.5 }}
                    onClick={() =>
                      setActiveLayers((prev) => ({ ...prev, [layer]: !prev[layer] }))
                    }
                  >
                    {layer.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto', background: 'var(--bg-recessed)' }}>
              <svg width={960} height={510} viewBox="0 0 960 510" style={{ display: 'block' }}>
                <defs>
                  <pattern id="net-dots" width="20" height="20" patternUnits="userSpaceOnUse">
                    <circle cx="1" cy="1" r="0.65" fill="var(--border-strong)" opacity="0.5" />
                  </pattern>
                </defs>
                <rect width={960} height={510} fill="url(#net-dots)" />

                {/* Column labels */}
                {[
                  ['INSTITUTIONS', 92],
                  ['ACTORS & AUTHORITY', 332],
                  ['UNDERTAKINGS', 604],
                  ['RESOURCES & CUSTODY', 856],
                ].map(([label, cx]) => (
                  <text
                    key={String(label)}
                    x={Number(cx)}
                    y={20}
                    textAnchor="middle"
                    fill="var(--ink-tertiary)"
                    fontSize="9"
                    fontFamily="var(--font-mono)"
                    letterSpacing="0.1em"
                  >
                    {label}
                  </text>
                ))}

                {/* Edges */}
                {visibleEdges.map((e) => {
                  const a = graphNodes.find((n) => n.id === e.from);
                  const b = graphNodes.find((n) => n.id === e.to);
                  if (!a || !b) return null;
                  const isHighlighted =
                    !focusedNode || e.from === focusedNode.id || e.to === focusedNode.id;
                  const midX = (a.x + b.x) / 2;
                  const stroke = e.contested
                    ? 'var(--ep-breach)'
                    : e.layer === 'custody'
                    ? 'var(--ep-federated)'
                    : e.layer === 'commitment'
                    ? 'var(--ep-verified)'
                    : 'var(--ep-authority)';

                  return (
                    <g key={e.id} opacity={isHighlighted ? 0.92 : 0.16}>
                      <path
                        d={`M ${a.x} ${a.y} C ${midX} ${a.y}, ${midX} ${b.y}, ${b.x} ${b.y}`}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={isHighlighted ? 1.55 : 1}
                        strokeDasharray={e.contested ? '4 3' : undefined}
                      />
                      {isHighlighted && (
                        <text
                          x={midX}
                          y={(a.y + b.y) / 2 - 4}
                          textAnchor="middle"
                          fontSize="8"
                          fontFamily="var(--font-mono)"
                          fill={stroke}
                          fontWeight="600"
                        >
                          {e.relation}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Nodes */}
                {graphNodes.map((n) => {
                  const spec = EMBLEM_SPECS[n.emblem];
                  const isSelected = focusedNode?.id === n.id;
                  const isInHood = focusedNeighborhood.has(n.id);
                  const w = 152;
                  const h = 44;
                  return (
                    <g
                      key={n.id}
                      transform={`translate(${n.x - w / 2}, ${n.y - h / 2})`}
                      style={{ cursor: 'pointer' }}
                      opacity={isInHood ? 1 : 0.25}
                      onClick={() => setFocusedGraphNodeId(n.id)}
                    >
                      <rect
                        width={w}
                        height={h}
                        rx={3}
                        fill="var(--bg-elevated)"
                        stroke={isSelected ? 'var(--ep-authority)' : 'var(--border-strong)'}
                        strokeWidth={isSelected ? 1.8 : 1}
                      />
                      <rect x={6} y={9} width={22} height={22} rx={2.5} fill={spec.bg} />
                      <circle cx={17} cy={20} r={3.5} fill={spec.fg} opacity={0.9} />
                      <text
                        x={35}
                        y={19}
                        fill="var(--ink-primary)"
                        fontSize="10.5"
                        fontWeight="600"
                        fontFamily="var(--font-sans)"
                      >
                        {n.label.length > 17 ? `${n.label.slice(0, 16)}…` : n.label}
                      </text>
                      <text
                        x={35}
                        y={33}
                        fill="var(--ink-tertiary)"
                        fontSize="8.8"
                        fontFamily="var(--font-mono)"
                      >
                        {n.sublabel.length > 18 ? `${n.sublabel.slice(0, 17)}…` : n.sublabel}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Kumu-style Relationship Narrative Inspector */}
          {focusedNode && (
            <div className="section-block" style={{ marginBottom: 0 }}>
              <div className="section-head">
                <span className="section-head-title">RELATIONSHIP NARRATIVE</span>
                <EntityEmblem kind={focusedNode.emblem} size={22} />
              </div>
              <div className="section-body">
                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                  {focusedNode.entityKind.toUpperCase()} · {focusedNode.id}
                </div>
                <h3 className="serif" style={{ margin: '4px 0 12px', fontSize: 19, fontWeight: 400 }}>
                  {focusedNode.label}
                </h3>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginBottom: 14 }}>
                  {focusedNarratives.map((e) => (
                    <div
                      key={e.id}
                      style={{
                        padding: '8px 10px',
                        borderLeft: `2px solid ${e.contested ? 'var(--ep-breach)' : 'var(--ep-authority)'}`,
                        background: e.contested ? 'var(--ep-breach-bg)' : 'var(--bg-recessed)',
                        fontSize: 12,
                        lineHeight: 1.45,
                      }}
                    >
                      <div className="mono" style={{ fontSize: 9.5, fontWeight: 600, marginBottom: 2 }}>
                        {e.relation}
                      </div>
                      {e.narrative}
                    </div>
                  ))}
                </div>

                {focusedNode.entityKind === 'undertaking' ? (
                  <button
                    className="btn btn-authority"
                    style={{ width: '100%' }}
                    onClick={() => onOpenUndertaking(focusedNode.id, 'brief')}
                  >
                    Open {focusedNode.label} in Workbench <ArrowRight size={12} />
                  </button>
                ) : (
                  <button
                    className="btn btn-authority"
                    style={{ width: '100%' }}
                    onClick={() => openProfile(focusedNode.entityKind as any, focusedNode.id)}
                  >
                    Open Full Entity Profile <ArrowRight size={12} />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          VIEW 3: DEEP UNIFIED ENTITY PROFILE
          ==================================================================== */}
      {view === 'profile' && (
        <div className="section-block">
          <div className="section-head">
            <span className="section-head-title">
              ENTITY PROFILE
            </span>
            <button className="btn btn-sm" onClick={() => setView('directory')}>
              ← Back to Directory
            </button>
          </div>
          <div className="section-body">
            {profileResource && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                  <EntityEmblem kind="resource" size={38} />
                  <div>
                    <div className="code-id" style={{ color: 'var(--ep-authority)' }}>
                      {profileResource.code}
                    </div>
                    <h2 className="constitutional-title" style={{ fontSize: 22 }}>
                      {profileResource.name}
                    </h2>
                  </div>
                </div>

                <div className="kv-grid">
                  <div className="kv-cell">
                    <div className="kv-label">Legal Owner</div>
                    <div className="kv-val">
                      {instMap.get(profileResource.ownerInstitutionId)?.name}
                    </div>
                  </div>
                  <div className="kv-cell">
                    <div className="kv-label">Active Custodian</div>
                    <div className="kv-val">
                      {instMap.get(profileResource.custodianInstitutionId)?.name ?? profileResource.custodianInstitutionId}
                    </div>
                  </div>
                  <div className="kv-cell">
                    <div className="kv-label">Location</div>
                    <div className="kv-val">{profileResource.location}</div>
                  </div>
                  <div className="kv-cell">
                    <div className="kv-label">Condition</div>
                    <div className="kv-val">
                      <EpistemicPill label={profileResource.conditionState} />
                    </div>
                  </div>
                </div>

                <div className="field-label" style={{ marginBottom: 8 }}>
                  Active Encumbrances &amp; Undertakings
                </div>
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Undertaking</th>
                      <th>Window</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {encumbrances
                      .filter((e) => e.resourceId === profileResource.id)
                      .map((e) => (
                        <tr key={e.id}>
                          <td className="code-id">{e.undertakingId}</td>
                          <td className="mono">{e.startDate} → {e.endDate}</td>
                          <td>
                            <EpistemicPill
                              label={e.status}
                              tone={e.status === 'conflict' ? 'breach' : 'authority'}
                            />
                          </td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-sm"
                              onClick={() => onOpenUndertaking(e.undertakingId, 'resources')}
                            >
                              Open in Workbench <ArrowRight size={11} />
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </>
            )}

            {profileActor && (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <MonogramAvatar monogram={profileActor.monogram} />
                    <div>
                      <div className="code-id">{profileActor.id}</div>
                      <h2 className="constitutional-title" style={{ fontSize: 22 }}>
                        {profileActor.name}
                      </h2>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>
                        {profileActor.role} · {instMap.get(profileActor.institutionId)?.name}
                      </div>
                    </div>
                  </div>
                  {profileActor.actorType !== 'ai_agent' && profileActor.id !== data.currentActor.id && (
                    <button
                      className="btn btn-authority"
                      onClick={() => onSwitchPersona(profileActor.id)}
                    >
                      Switch Active Sovereignty to {profileActor.name}
                    </button>
                  )}
                </div>

                <div className="field-label" style={{ marginBottom: 8 }}>
                  Commitments &amp; Claims Involving {profileActor.name}
                </div>
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Record</th>
                      <th>Type</th>
                      <th>Standing</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {data.commitments
                      .filter((c) => c.promisorActorId === profileActor.id)
                      .map((c) => (
                        <tr key={c.id}>
                          <td>
                            <span className="code-id">{c.code}</span> {c.title}
                            <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                              {formatKes(c.amountKes)}
                            </div>
                          </td>
                          <td className="mono">COMMITMENT</td>
                          <td><EpistemicPill label={c.obligationState} /></td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-sm"
                              onClick={() => onOpenUndertaking(c.undertakingId, 'commitments')}
                            >
                              Workbench
                            </button>
                          </td>
                        </tr>
                      ))}
                    {data.claims
                      .filter((c) => c.submittedBy === profileActor.id || c.reviewerId === profileActor.id)
                      .map((c) => (
                        <tr key={c.id}>
                          <td>
                            <span className="code-id">{c.code}</span> {c.title}
                          </td>
                          <td className="mono">
                            {c.submittedBy === profileActor.id ? 'CLAIM SUBMITTER' : 'INDEPENDENT VERIFIER'}
                          </td>
                          <td><EpistemicPill label={c.assuranceState} /></td>
                          <td style={{ textAlign: 'right' }}>
                            <button
                              className="btn btn-sm"
                              onClick={() => onOpenUndertaking(c.undertakingId, 'assurance')}
                            >
                              Workbench
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </>
            )}

            {profileInst && (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
                  <EntityEmblem kind="institution" size={38} />
                  <div>
                    <div className="code-id">{profileInst.code}</div>
                    <h2 className="constitutional-title" style={{ fontSize: 22 }}>
                      {profileInst.name}
                    </h2>
                    <div className="mono" style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                      {profileInst.jurisdiction} · Key: {profileInst.publicKeyFingerprint}
                    </div>
                  </div>
                </div>

                <div className="field-label" style={{ marginBottom: 8 }}>
                  Institutional Personnel &amp; Participating Undertakings
                </div>
                <div className="split-grid">
                  <div>
                    {data.actors
                      .filter((a) => a.institutionId === profileInst.id)
                      .map((a) => (
                        <div
                          key={a.id}
                          style={{
                            padding: '8px 10px',
                            borderBottom: '1px solid var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <div>
                            <strong>{a.name}</strong>
                            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{a.role}</div>
                          </div>
                          <button className="btn btn-sm" onClick={() => openProfile('actor', a.id)}>
                            Profile
                          </button>
                        </div>
                      ))}
                  </div>
                  <div>
                    {data.undertakings
                      .filter(
                        (u) =>
                          u.leadInstitutionId === profileInst.id ||
                          u.participatingInstitutionIds.includes(profileInst.id)
                      )
                      .map((u) => (
                        <div
                          key={u.id}
                          style={{
                            padding: '8px 10px',
                            borderBottom: '1px solid var(--border-subtle)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                          }}
                        >
                          <div>
                            <span className="code-id">{u.code}</span>
                            <div style={{ fontSize: 12 }}>{u.title}</div>
                          </div>
                          <button
                            className="btn btn-sm"
                            onClick={() => onOpenUndertaking(u.id, 'brief')}
                          >
                            Workbench
                          </button>
                        </div>
                      ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
