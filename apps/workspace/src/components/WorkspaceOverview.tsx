import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  FlaskConical,
  GripVertical,
  LayoutGrid,
  Lock,
  PlusCircle,
  Search,
  Star,
  Trash2,
  X,
} from './icons';
import type { BootstrapPayload } from '../../shared/types';
import { EpistemicPill, FourAxisPips, formatKes, formatShortTime } from './EpistemicUI';
import {
  DomainMosaic,
  EntityEmblem,
  MiniConstellationGraph,
  type EmblemKind,
  type MiniGraphEdge,
  type MiniGraphNode,
} from './OntologyGlyphs';
import type { UndertakingStratum } from './UndertakingWorkspace';

export interface DomainConstellationDef {
  id: string;
  name: string;
  description: string;
  mosaic: EmblemKind[];
  targetSurface: 'operate' | 'studio' | 'connect';
  targetTab: string;
  members: Array<{
    id: string;
    name: string;
    kind: EmblemKind;
    count: number;
    dependencies: number;
    description: string;
    experimental?: boolean;
    onOpen: () => void;
  }>;
  graphNodes: MiniGraphNode[];
  graphEdges: MiniGraphEdge[];
}

export type OverviewSectionKind =
  | 'object_types'
  | 'favorite_object_types'
  | 'favorite_groups'
  | 'constellations'
  | 'live_undertakings'
  | 'triage_queue'
  | 'domain_group';

export interface OverviewSectionConfig {
  id: string;
  kind: OverviewSectionKind;
  title: string;
  domainId?: string;
}

interface SavedLayout {
  itemsPerSection: number;
  sections: OverviewSectionConfig[];
}

/** First sentence of a spec or evidence line, minus parenthesised detail, capped at 18 words. */
function leadSentence(text: string, maxWords = 18): string {
  let plain = text;
  while (/\([^()]*\)/.test(plain)) plain = plain.replace(/\s*\([^()]*\)/g, '');
  const first = (plain.split(/(?<=[.!?])\s+/)[0] ?? '').trim();
  const words = first.split(/\s+/);
  return words.length > maxWords ? `${words.slice(0, maxWords).join(' ')}…` : first;
}

interface Favorites {
  objectTypes: string[];
  groups: string[];
}

const FAVORITES_KEY = 'aptlabs_overview_favorites_v1';
const DEFAULT_FAVORITES: Favorites = {
  objectTypes: ['obj-undertaking', 'obj-commitment', 'obj-claim'],
  groups: ['dom-facilities', 'dom-assurance', 'dom-federation'],
};

function loadFavorites(): Favorites {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return DEFAULT_FAVORITES;
    const parsed = JSON.parse(raw);
    return {
      objectTypes: Array.isArray(parsed.objectTypes) ? parsed.objectTypes : [],
      groups: Array.isArray(parsed.groups) ? parsed.groups : [],
    };
  } catch {
    return DEFAULT_FAVORITES;
  }
}

const STORAGE_KEY = 'aptlabs_overview_layout_v1';

const DEFAULT_LAYOUT: SavedLayout = {
  itemsPerSection: 6,
  sections: [
    { id: 'sec-objects', kind: 'object_types', title: 'Recently viewed object types' },
    { id: 'sec-fav-objects', kind: 'favorite_object_types', title: 'Favorite object types' },
    { id: 'sec-fav-groups', kind: 'favorite_groups', title: 'Favorite groups' },
  ],
};

function loadLayout(): SavedLayout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as SavedLayout;
    if (!Array.isArray(parsed.sections) || parsed.sections.length === 0) return DEFAULT_LAYOUT;
    return parsed;
  } catch {
    return DEFAULT_LAYOUT;
  }
}

interface Props {
  data: BootstrapPayload;
  onOpenUndertaking: (id: string, stratum?: UndertakingStratum) => void;
  onNavigate: (surface: 'operate' | 'studio' | 'connect', tab: string) => void;
  onExecuteCommand: (command: string, payload: Record<string, unknown>) => Promise<any>;
}

export function WorkspaceOverview({
  data,
  onOpenUndertaking,
  onNavigate,
  onExecuteCommand,
}: Props) {
  const [layout, setLayout] = useState<SavedLayout>(loadLayout);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [favorites, setFavorites] = useState<Favorites>(loadFavorites);

  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      /* storage unavailable: favorites stay in memory */
    }
  }, [favorites]);

  const toggleFavorite = (key: keyof Favorites, id: string) =>
    setFavorites((prev) => ({
      ...prev,
      [key]: prev[key].includes(id) ? prev[key].filter((x) => x !== id) : [...prev[key], id],
    }));

  const resourceMap = useMemo(
    () => new Map(data.resources.map((r) => [r.id, r])),
    [data.resources]
  );

  const openCollisions = data.encumbrances.filter((e) => e.status === 'conflict');
  const openSyncConflicts = data.activities.filter((a) => a.syncConflict && !a.syncConflict.resolved);
  const contestedClaims = data.claims.filter(
    (c) => c.assuranceState === 'contested' || c.claimType === 'contradictory_account'
  );
  const openIntentions = data.intentions.filter((i) => !i.undertakingId);
  const totalExceptions =
    openCollisions.length + openSyncConflicts.length + contestedClaims.length;

  // Build live ontological object types directly from the live SQLite kernel
  const allObjectTypes = useMemo(
    () => [
      {
        id: 'obj-undertaking',
        name: 'Undertaking',
        kind: 'undertaking' as EmblemKind,
        count: data.undertakings.length,
        dependencies: data.provenance.length + data.commitments.length + data.claims.length,
        groupName: 'Facilities',
        groupMosaic: ['undertaking', 'commitment', 'resource', 'claim'] as EmblemKind[],
        description: 'Scoped work with owners, dates and approvals.',
        onOpen: () => onNavigate('operate', 'undertakings'),
      },
      {
        id: 'obj-claim',
        name: 'Claim & Evidence',
        kind: 'claim' as EmblemKind,
        count: data.claims.length,
        dependencies: data.claims.reduce((s, c) => s + c.evidenceArtifacts.length, 0),
        groupName: 'Assurance',
        groupMosaic: ['claim', 'credential', 'decision', 'exception'] as EmblemKind[],
        description: 'Claims with dated evidence and tamper-evident records.',
        onOpen: () => onNavigate('operate', 'assurance'),
      },
      {
        id: 'obj-resource',
        name: 'Resource & Custody',
        kind: 'resource' as EmblemKind,
        count: data.resources.length,
        dependencies: data.encumbrances.length,
        groupName: 'Custody & Fleet',
        groupMosaic: ['resource', 'activity', 'undertaking', 'exception'] as EmblemKind[],
        description: 'Physical assets, who owns them, and who holds them now.',
        onOpen: () => onNavigate('operate', 'network'),
      },
      {
        id: 'obj-workflow',
        name: 'Workflow State Machine',
        kind: 'workflow' as EmblemKind,
        count: data.workflows.length,
        dependencies: data.workflows.reduce((s, w) => s + w.stages.length, 0),
        groupName: 'Studio Runtime',
        groupMosaic: ['workflow', 'decision', 'claim', 'undertaking'] as EmblemKind[],
        description: 'Versioned workflows with approval steps and conflict checks.',
        experimental: data.workflows.some((w) => w.status === 'draft'),
        onOpen: () => onNavigate('studio', 'workflows'),
      },
      {
        id: 'obj-intention',
        name: 'Intention & Intake',
        kind: 'intention' as EmblemKind,
        count: data.intentions.length,
        dependencies: openIntentions.length,
        groupName: 'Facilities',
        groupMosaic: ['intention', 'decision', 'undertaking', 'knowledge'] as EmblemKind[],
        description: 'Institutional needs waiting for approval and a mandate.',
        onOpen: () => onNavigate('operate', 'explore'),
      },
      {
        id: 'obj-institution',
        name: 'Sovereign Institution',
        kind: 'institution' as EmblemKind,
        count: data.institutions.length,
        dependencies: data.actors.length,
        groupName: 'Federation',
        groupMosaic: ['institution', 'actor', 'credential', 'commitment'] as EmblemKind[],
        description: 'Institutions that set who sees private, shared and public records.',
        onOpen: () => onNavigate('connect', 'portal'),
      },
      {
        id: 'obj-decision',
        name: 'Provenance & Decisions',
        kind: 'decision' as EmblemKind,
        count: data.provenance.length,
        dependencies: data.undertakings.length,
        groupName: 'Assurance',
        groupMosaic: ['decision', 'undertaking', 'claim', 'actor'] as EmblemKind[],
        description: 'Mandates, disputes and reserved approvals, each on record.',
        onOpen: () => onOpenUndertaking(data.undertakings[0]?.id ?? 'UND-2026-0418', 'mandate'),
      },
      {
        id: 'obj-commitment',
        name: 'Binding Commitment',
        kind: 'commitment' as EmblemKind,
        count: data.commitments.length,
        dependencies: data.undertakings.length,
        groupName: 'Facilities',
        groupMosaic: ['commitment', 'undertaking', 'value', 'institution'] as EmblemKind[],
        description: 'Agreements between parties, with offers checked before signing.',
        onOpen: () => onOpenUndertaking('UND-2026-0425', 'commitments'),
      },
      {
        id: 'obj-knowledge',
        name: 'Institutional Knowledge',
        kind: 'knowledge' as EmblemKind,
        count: data.knowledge.length,
        dependencies: data.undertakings.length,
        groupName: 'Institutional Memory',
        groupMosaic: ['knowledge', 'undertaking', 'claim', 'intention'] as EmblemKind[],
        description: 'Lessons from past work and the checks that prevent repeats.',
        onOpen: () => onNavigate('operate', 'explore'),
      },
    ],
    [data, openIntentions.length, onNavigate, onOpenUndertaking]
  );

  // Domain Constellations (with embedded live mini-graphs + cardinality edges!)
  const constellations: DomainConstellationDef[] = useMemo(
    () => [
      {
        id: 'dom-facilities',
        name: 'Facilities',
        description: 'School maintenance, equipment custody and dispatch.',
        mosaic: ['undertaking', 'commitment', 'resource', 'activity'],
        targetSurface: 'operate',
        targetTab: 'undertakings',
        members: [
          {
            id: 'm-und',
            name: 'Undertaking',
            kind: 'undertaking',
            count: data.undertakings.length,
            dependencies: data.commitments.length + data.activities.length,
            description: 'Active school repair dossiers',
            onOpen: () => onNavigate('operate', 'undertakings'),
          },
          {
            id: 'm-int',
            name: 'Intention',
            kind: 'intention',
            count: data.intentions.length,
            dependencies: openIntentions.length,
            description: 'Incoming maintenance needs',
            onOpen: () => onNavigate('operate', 'explore'),
          },
          {
            id: 'm-com',
            name: 'Commitment',
            kind: 'commitment',
            count: data.commitments.length,
            dependencies: data.undertakings.length,
            description: 'Bound contractor engagements',
            onOpen: () => onOpenUndertaking('UND-2026-0425', 'commitments'),
          },
          {
            id: 'm-res',
            name: 'Resource',
            kind: 'resource',
            count: data.resources.length,
            dependencies: data.encumbrances.length,
            description: 'Fleet cranes, classrooms & custodians',
            onOpen: () => onNavigate('operate', 'network'),
          },
          {
            id: 'm-act',
            name: 'Field Activity',
            kind: 'activity',
            count: data.activities.length,
            dependencies: openSyncConflicts.length,
            description: 'Bi-temporal works & offline sync logs',
            onOpen: () => onOpenUndertaking('UND-2026-0422', 'work'),
          },
        ],
        graphNodes: [
          { id: 'int', label: 'Intention', kind: 'intention', x: 56, y: 40 },
          { id: 'und', label: 'Undertaking', kind: 'undertaking', x: 170, y: 74 },
          { id: 'res', label: 'Resource', kind: 'resource', x: 64, y: 118 },
          { id: 'com', label: 'Commitment', kind: 'commitment', x: 282, y: 42 },
          { id: 'act', label: 'Activity', kind: 'activity', x: 284, y: 112 },
        ],
        graphEdges: [
          { from: 'int', to: 'und', cardinality: `→ ${data.undertakings.length}` },
          { from: 'res', to: 'und', cardinality: `↔ ${data.encumbrances.length}`, contested: openCollisions.length > 0 },
          { from: 'und', to: 'com', cardinality: `↔ ${data.commitments.length}` },
          { from: 'und', to: 'act', cardinality: `↔ ${data.activities.length}`, contested: openSyncConflicts.length > 0 },
        ],
      },
      {
        id: 'dom-assurance',
        name: 'Assurance',
        description: 'Disputed completions, reviewed by a second person and signed.',
        mosaic: ['claim', 'decision', 'credential', 'exception'],
        targetSurface: 'operate',
        targetTab: 'assurance',
        members: [
          {
            id: 'a-clm',
            name: 'Claim & Evidence',
            kind: 'claim',
            count: data.claims.length,
            dependencies: data.claims.reduce((s, c) => s + c.evidenceArtifacts.length, 0),
            description: 'Coexisting contractor & custodian claims',
            onOpen: () => onNavigate('operate', 'assurance'),
          },
          {
            id: 'a-dec',
            name: 'Provenance & Decisions',
            kind: 'decision',
            count: data.provenance.length,
            dependencies: data.undertakings.length,
            description: 'Authorised mandate & dispute resolutions',
            onOpen: () => onOpenUndertaking('UND-2026-0418', 'mandate'),
          },
          {
            id: 'a-vc',
            name: 'W3C VC 2.0 Bundle',
            kind: 'credential',
            count: data.claims.length,
            dependencies: data.institutions.length,
            description: 'Portable cryptographic proofs',
            onOpen: () => onNavigate('connect', 'vc_verifier'),
          },
          {
            id: 'a-exc',
            name: 'Contested Exception',
            kind: 'exception',
            count: contestedClaims.length + openCollisions.length,
            dependencies: openSyncConflicts.length,
            description: 'Active disputes & SoD blocks',
            onOpen: () => onOpenUndertaking('UND-2026-0418', 'assurance'),
          },
        ],
        graphNodes: [
          { id: 'clm', label: 'Completion Claim', kind: 'claim', x: 74, y: 42 },
          { id: 'con', label: 'Contradiction', kind: 'exception', x: 72, y: 114 },
          { id: 'dec', label: 'Adjudication', kind: 'decision', x: 204, y: 78 },
          { id: 'vc', label: 'W3C VC 2.0', kind: 'credential', x: 294, y: 122 },
        ],
        graphEdges: [
          { from: 'clm', to: 'dec', cardinality: `↔ ${data.claims.length}` },
          { from: 'con', to: 'dec', cardinality: `⚡ ${contestedClaims.length}`, contested: contestedClaims.length > 0 },
          { from: 'dec', to: 'vc', cardinality: '→ 1' },
        ],
      },
      {
        id: 'dom-federation',
        name: 'Federation',
        description: 'Boundaries between institutions and the records they share.',
        mosaic: ['institution', 'actor', 'value', 'credential'],
        targetSurface: 'connect',
        targetTab: 'portal',
        members: [
          {
            id: 'f-inst',
            name: 'Sovereign Institution',
            kind: 'institution',
            count: data.institutions.length,
            dependencies: data.actors.length,
            description: 'Independent authorities with Ed25519 keys',
            onOpen: () => onNavigate('connect', 'portal'),
          },
          {
            id: 'f-act',
            name: 'Named Actor',
            kind: 'actor',
            count: data.actors.length,
            dependencies: data.institutions.length,
            description: 'Human personas & scoped ACT-AI-GRAPH',
            onOpen: () => onNavigate('connect', 'portal'),
          },
          {
            id: 'f-out',
            name: 'Outbox Event',
            kind: 'credential',
            count: data.outbox.length,
            dependencies: data.institutions.length,
            description: 'Signed cross-system webhook dispatches',
            onOpen: () => onNavigate('connect', 'outbox'),
          },
          {
            id: 'f-val',
            name: 'Non-Reductive Value',
            kind: 'value',
            count: 8,
            dependencies: data.undertakings.length,
            description: 'Inputs, IFMIS pointers & community outcomes',
            onOpen: () => onOpenUndertaking('UND-2026-0418', 'value'),
          },
        ],
        graphNodes: [
          { id: 'inst', label: 'Institution', kind: 'institution', x: 64, y: 42 },
          { id: 'act', label: 'Actor / SoD', kind: 'actor', x: 66, y: 114 },
          { id: 'out', label: 'Outbox Event', kind: 'credential', x: 196, y: 46 },
          { id: 'val', label: 'Value Ledger', kind: 'value', x: 266, y: 112 },
        ],
        graphEdges: [
          { from: 'inst', to: 'out', cardinality: `↔ ${data.outbox.length}` },
          { from: 'act', to: 'inst', cardinality: `↔ ${data.actors.length}` },
          { from: 'inst', to: 'val', cardinality: '→ 5D' },
          { from: 'out', to: 'val', cardinality: '↔ 1' },
        ],
      },
      {
        id: 'dom-studio',
        name: 'Studio Runtime',
        description: 'Live workflow definitions, domain packs and their guardrails.',
        mosaic: ['workflow', 'decision', 'knowledge', 'undertaking'],
        targetSurface: 'studio',
        targetTab: 'workflows',
        members: [
          {
            id: 's-wf',
            name: 'Workflow Definition',
            kind: 'workflow',
            count: data.workflows.length,
            dependencies: data.undertakings.length,
            description: 'Semver state machines governing Operate',
            experimental: data.workflows.some((w) => w.status === 'draft'),
            onOpen: () => onNavigate('studio', 'workflows'),
          },
          {
            id: 's-ext',
            name: 'Studio Extension',
            kind: 'decision',
            count: data.studioExtensions.length,
            dependencies: 3,
            description: 'Ontology schemas, SoD policies & AI tiers',
            onOpen: () => onNavigate('studio', 'ontology'),
          },
          {
            id: 's-knw',
            name: 'Reusable Memory',
            kind: 'knowledge',
            count: data.knowledge.length,
            dependencies: data.undertakings.length,
            description: 'Compounded lessons & preventive rules',
            onOpen: () => onNavigate('operate', 'explore'),
          },
        ],
        graphNodes: [
          { id: 'wf', label: 'Workflow v2.2', kind: 'workflow', x: 74, y: 54 },
          { id: 'ext', label: 'SoD Policy', kind: 'decision', x: 74, y: 114 },
          { id: 'und', label: 'Operate Kernel', kind: 'undertaking', x: 256, y: 82 },
        ],
        graphEdges: [
          { from: 'wf', to: 'und', cardinality: `→ ${data.workflows.length}` },
          { from: 'ext', to: 'und', cardinality: `↔ ${data.studioExtensions.length}` },
        ],
      },
      {
        id: 'dom-mwea',
        name: 'Mwea Cooperative',
        description: 'Cooperative harvest intake, grading and custody.',
        mosaic: ['intention', 'resource', 'claim', 'value'],
        targetSurface: 'studio',
        targetTab: 'packs',
        members: [
          {
            id: 'mw-int',
            name: 'Harvest Intake Need',
            kind: 'intention',
            count: data.intentions.filter((i) => i.domainPackId === 'pack/agri-coop').length,
            dependencies: 1,
            description: 'Section 4 Basmati paddy lot intake',
            onOpen: () => onNavigate('operate', 'explore'),
          },
          {
            id: 'mw-wf',
            name: 'wf/agri-coop@1.0',
            kind: 'workflow',
            count: 1,
            dependencies: 4,
            description: 'Intake → Grade → Escrow → Settlement',
            onOpen: () => onNavigate('studio', 'packs'),
          },
        ],
        graphNodes: [
          { id: 'lot', label: 'Paddy Lot', kind: 'intention', x: 66, y: 78 },
          { id: 'qa', label: 'Moisture QA', kind: 'claim', x: 186, y: 44 },
          { id: 'pay', label: 'Co-op Escrow', kind: 'value', x: 274, y: 108 },
        ],
        graphEdges: [
          { from: 'lot', to: 'qa', cardinality: '→ 1' },
          { from: 'qa', to: 'pay', cardinality: '↔ 1' },
        ],
      },
    ],
    [
      contestedClaims.length,
      data,
      onNavigate,
      onOpenUndertaking,
      openCollisions.length,
      openIntentions.length,
      openSyncConflicts.length,
    ]
  );

  const handleSaveLayout = (next: SavedLayout) => {
    setLayout(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setCustomizeOpen(false);
  };

  return (
    <div className="canvas-scroll">
      {/* Subtle Top Horizon Summary — lean, architectural, non-marketing */}
      <div className="oma-page-head">
        <div>
          <div className="mono" style={{ fontSize: 10, letterSpacing: '0.1em', color: 'var(--ep-verified)', marginBottom: 4 }}>
            {data.currentInstitution.name.toUpperCase()}
          </div>
          <h1 className="constitutional-title">Overview</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {data.sovereigntyStats.redactedPrivateCount > 0 && (
            <span className="ep-pill federated">
              <Lock size={9.5} /> {data.sovereigntyStats.redactedPrivateCount} private records hidden
            </span>
          )}
          <button className="btn btn-sm btn-verified" onClick={() => onNavigate('operate', 'intelligence')}>
            Open intelligence <ArrowRight size={12} />
          </button>
          <button className="btn btn-sm" onClick={() => setCustomizeOpen(true)}>
            <LayoutGrid size={12} /> Customize homepage
          </button>
        </div>
      </div>

      {/* Strategic Productive Power Metrics (NOT vanity SaaS metrics) */}
      <div className="pp-metric-strip">
        <div className="pp-kpi">
          <span className="pp-kpi-label">Active cells</span>
          <span className="pp-kpi-val">{data.ppe.metrics.activeProductionCells}</span>
          <span className="pp-kpi-sub">{data.ppe.signals.length} open signals</span>
        </div>
        <div className="pp-kpi">
          <span className="pp-kpi-label">Local value added</span>
          <span className="pp-kpi-val">{data.ppe.metrics.domesticValueAddedAvgPct}%</span>
          <span className="pp-kpi-sub">Average across cells</span>
        </div>
        <div className="pp-kpi">
          <span className="pp-kpi-label">Imports replaced a year</span>
          <span className="pp-kpi-val">{formatKes(data.ppe.metrics.importSubstitutionAnnualKes)}</span>
          <span className="pp-kpi-sub">Demand kept local</span>
        </div>
        <div className="pp-kpi">
          <span className="pp-kpi-label">Net new jobs</span>
          <span className="pp-kpi-val">{data.ppe.metrics.netNewProductiveJobs}</span>
          <span className="pp-kpi-sub">{data.ppe.metrics.activeApprenticeships} apprenticeships</span>
        </div>
        <div className="pp-kpi">
          <span className="pp-kpi-label">Capability score</span>
          <span className="pp-kpi-val">{data.ppe.metrics.capabilityAccumulationScore}/100</span>
          <span className="pp-kpi-sub">
            {data.ppe.metrics.multiplierChainsActive} multiplier chain{data.ppe.metrics.multiplierChainsActive === 1 ? '' : 's'}
          </span>
        </div>
        <div className="pp-kpi">
          <span className="pp-kpi-label">Financeable orders</span>
          <span className="pp-kpi-val">{formatKes(data.ppe.metrics.proofToCapitalEligibleKes)}</span>
          <span className="pp-kpi-sub">{data.ppe.capitalPackets.length} signed packet{data.ppe.capitalPackets.length === 1 ? '' : 's'}</span>
        </div>
      </div>

      {/* Live Production Cell & PPE Signal Launch Strip */}
      <section className="oma-section" style={{ marginBottom: 18 }}>
        <div className="oma-section-bar">
          <div className="oma-section-title-group">
            <h2 className="oma-section-title">Active cells and signals</h2>
            <span className="oma-count-chip">{data.ppe.cells.length + data.ppe.signals.filter((s) => !s.formedCellId).length}</span>
          </div>
          <div className="oma-section-actions">
            <button className="oma-link-btn" onClick={() => onNavigate('operate', 'workbench')}>
              Open workbench <ArrowRight size={12} />
            </button>
            <button className="oma-link-btn" onClick={() => onNavigate('connect', 'capital')}>
              Open capital <ArrowRight size={12} />
            </button>
          </div>
        </div>
        <div className="oma-card-grid oma-card-grid-cells">
          {data.ppe.cells.map((cell) => (
            <button
              key={cell.id}
              className="oma-entity-card"
              onClick={() => onNavigate('operate', 'workbench')}
              style={{ borderColor: 'rgba(126, 166, 134, 0.35)' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>
                  {cell.code}
                </span>
                <EpistemicPill label={`${cell.domesticValueAddedPct}% local value`} tone="verified" dot={false} />
              </div>
              <div className="oma-card-name" style={{ marginTop: 4 }}>{cell.name}</div>
              <div className="oma-card-deps">
                {cell.jobsCreated} jobs · {formatKes(cell.confirmedPoValueKes)} confirmed
              </div>
              <div className="oma-card-desc">{leadSentence(cell.productSpec)}</div>
            </button>
          ))}
          {data.ppe.signals
            .filter((s) => !s.formedCellId)
            .slice(0, 2)
            .map((sig) => (
              <button
                key={sig.id}
                className="oma-entity-card"
                onClick={() => onNavigate('operate', 'intelligence')}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                  <span className="mono" style={{ fontSize: 10, color: 'var(--ep-contested)' }}>
                    {sig.code}
                  </span>
                  <EpistemicPill label={`${sig.domesticValueCapturePct}% local value`} tone="contested" dot={false} />
                </div>
                <div className="oma-card-name" style={{ marginTop: 4 }}>{sig.title}</div>
                <div className="oma-card-deps">
                  {formatKes(sig.annualSpendKes)}/yr imported · {sig.localCapabilityMatchPct}% local match
                </div>
                <div className="oma-card-desc">{leadSentence(sig.problemEvidence)}</div>
              </button>
            ))}
        </div>
      </section>

      {/* Modular User-Customizable Sections */}
      {layout.sections.map((sec) => {
        if (sec.kind === 'object_types' || sec.kind === 'favorite_object_types') {
          const pool =
            sec.kind === 'favorite_object_types'
              ? allObjectTypes.filter((o) => favorites.objectTypes.includes(o.id))
              : allObjectTypes.filter((o) => !favorites.objectTypes.includes(o.id));
          const items = pool.slice(0, layout.itemsPerSection);
          return (
            <section key={sec.id} className="oma-section">
              <div className="oma-section-bar">
                <div className="oma-section-title-group">
                  <h2 className="oma-section-title">{sec.title}</h2>
                  <span className="oma-count-chip">{pool.length}</span>
                </div>
                <div className="oma-section-actions">
                  <button className="oma-link-btn" onClick={() => setCustomizeOpen(true)}>
                    <LayoutGrid size={12} /> Customize section
                  </button>
                  <button className="oma-link-btn" onClick={() => onNavigate('studio', 'ontology')}>
                    See all object types <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              <div className="oma-card-grid">
                {items.length === 0 && (
                  <div className="oma-empty">
                    {sec.kind === 'favorite_object_types'
                      ? 'No favorite object types yet. Star an object type to pin it here.'
                      : 'Every object type is pinned under favorites.'}
                  </div>
                )}
                {items.map((obj) => (
                  <div key={obj.id} className="oma-entity-wrap">
                    <button
                      className={`oma-star ${favorites.objectTypes.includes(obj.id) ? 'on' : ''}`}
                      aria-pressed={favorites.objectTypes.includes(obj.id)}
                      aria-label={`${favorites.objectTypes.includes(obj.id) ? 'Unstar' : 'Star'} ${obj.name}`}
                      onClick={() => toggleFavorite('objectTypes', obj.id)}
                    >
                      <Star size={12} fill={favorites.objectTypes.includes(obj.id) ? 'currentColor' : 'none'} />
                    </button>
                  <button className="oma-entity-card" onClick={obj.onOpen}>
                    <div className="oma-card-top">
                      <EntityEmblem kind={obj.kind} size={28} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="oma-card-name">{obj.name}</div>
                        <div className="oma-card-count">
                          {obj.count} {obj.count === 1 ? 'object' : 'objects'}
                        </div>
                      </div>
                      {obj.experimental && (
                        <span
                          className="oma-draft-mark"
                          title="Contains unpublished draft definition in Studio"
                        >
                          <FlaskConical size={12} /> Draft
                        </span>
                      )}
                    </div>

                    <div className="oma-card-deps">
                      <span>{obj.dependencies} dependencies</span>
                    </div>

                    <div className="oma-card-group-row">
                      <DomainMosaic kinds={obj.groupMosaic} size={14} />
                      <span>{obj.groupName}</span>
                    </div>

                    <div className="oma-card-desc">{obj.description}</div>
                  </button>
                  </div>
                ))}
              </div>
            </section>
          );
        }

        if (sec.kind === 'triage_queue') {
          return (
            <section key={sec.id} className="oma-section">
              <div className="oma-section-bar">
                <div className="oma-section-title-group">
                  <h2 className="oma-section-title">{sec.title}</h2>
                  <span className={`oma-count-chip ${totalExceptions > 0 ? 'alert' : ''}`}>
                    {totalExceptions}
                  </span>
                </div>
                <div className="oma-section-actions">
                  <button className="oma-link-btn" onClick={() => setCustomizeOpen(true)}>
                    <LayoutGrid size={12} /> Customize section
                  </button>
                  <button className="oma-link-btn" onClick={() => onNavigate('operate', 'assurance')}>
                    Assurance docket <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              <div className="section-block" style={{ marginBottom: 0 }}>
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th style={{ width: 118 }}>Exception</th>
                      <th>Operational Record</th>
                      <th style={{ width: 120 }}>Undertaking</th>
                      <th style={{ width: 170, textAlign: 'right' }}>Governed Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {openCollisions.map((e) => (
                      <tr key={e.id}>
                        <td><EpistemicPill label="Collision" tone="breach" /></td>
                        <td>
                          <strong>{resourceMap.get(e.resourceId)?.name ?? e.resourceId}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            Double-booked window <span className="mono">{e.startDate} → {e.endDate}</span> blocking commitment binding
                          </div>
                        </td>
                        <td className="code-id">{e.undertakingId}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => onOpenUndertaking(e.undertakingId, 'resources')}
                          >
                            De-conflict
                          </button>
                        </td>
                      </tr>
                    ))}

                    {openSyncConflicts.map((a) => (
                      <tr key={a.id}>
                        <td><EpistemicPill label="Sync Conflict" tone="breach" /></td>
                        <td>
                          <strong>{a.workPackageTitle}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            Offline field observation diverges from coordinator record ({formatShortTime(a.observedAt)})
                          </div>
                        </td>
                        <td className="code-id">{a.undertakingId}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => onOpenUndertaking(a.undertakingId, 'work')}
                          >
                            Adjudicate
                          </button>
                        </td>
                      </tr>
                    ))}

                    {contestedClaims.map((c) => (
                      <tr key={c.id}>
                        <td><EpistemicPill label="Contested" tone="contested" /></td>
                        <td>
                          <strong>{c.code} · {c.title}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            {c.assertionText.slice(0, 118)}…
                          </div>
                        </td>
                        <td className="code-id">{c.undertakingId}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-sm btn-authority"
                            onClick={() => onOpenUndertaking(c.undertakingId, 'assurance')}
                          >
                            Review Claim
                          </button>
                        </td>
                      </tr>
                    ))}

                    {openIntentions.slice(0, 1).map((i) => (
                      <tr key={i.id}>
                        <td><EpistemicPill label="Awaiting Mandate" tone="authority" /></td>
                        <td>
                          <strong>{i.code} · {i.title}</strong>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
                            Ready for Director authorisation into an active Undertaking
                          </div>
                        </td>
                        <td className="mono" style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>PRE-MANDATE</td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            className="btn btn-sm"
                            onClick={() => onNavigate('operate', 'explore')}
                          >
                            Authorise
                          </button>
                        </td>
                      </tr>
                    ))}

                    {totalExceptions === 0 && openIntentions.length === 0 && (
                      <tr>
                        <td colSpan={4} style={{ textAlign: 'center', color: 'var(--ink-tertiary)', padding: 18 }}>
                          All exceptions and governance items are currently resolved.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          );
        }

        if (sec.kind === 'live_undertakings') {
          const slice = data.undertakings.slice(0, layout.itemsPerSection);
          return (
            <section key={sec.id} className="oma-section">
              <div className="oma-section-bar">
                <div className="oma-section-title-group">
                  <h2 className="oma-section-title">{sec.title}</h2>
                  <span className="oma-count-chip">{data.undertakings.length}</span>
                </div>
                <div className="oma-section-actions">
                  <button className="oma-link-btn" onClick={() => setCustomizeOpen(true)}>
                    <LayoutGrid size={12} /> Customize section
                  </button>
                  <button className="oma-link-btn" onClick={() => onNavigate('operate', 'undertakings')}>
                    See all undertakings <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              <div className="oma-card-grid">
                {slice.map((u) => (
                  <button
                    key={u.id}
                    className="oma-entity-card"
                    onClick={() => onOpenUndertaking(u.id, 'brief')}
                  >
                    <div className="oma-card-top">
                      <EntityEmblem kind="undertaking" size={26} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="oma-card-name">{u.code}</div>
                        <div className="oma-card-count">wf@{u.workflowVersion} · {u.currentStage.replace(/_/g, ' ')}</div>
                      </div>
                      <FourAxisPips
                        lifecycle={u.lifecycleState}
                        obligation={u.obligationState}
                        execution={u.executionState}
                        assurance={u.assuranceState}
                      />
                    </div>
                    <div style={{ fontSize: 12.5, fontWeight: 500, color: 'var(--ink-primary)', lineHeight: 1.35 }}>
                      {u.title}
                    </div>
                    <div className="oma-card-desc">{u.mandateText}</div>
                  </button>
                ))}
              </div>
            </section>
          );
        }

        if (sec.kind === 'domain_group' && sec.domainId) {
          const dom = constellations.find((d) => d.id === sec.domainId);
          if (!dom) return null;
          return (
            <section key={sec.id} className="oma-section">
              <div className="oma-section-bar">
                <div className="oma-section-title-group">
                  <DomainMosaic kinds={dom.mosaic} size={16} />
                  <h2 className="oma-section-title">{sec.title}</h2>
                  <span className="oma-count-chip">{dom.members.length}</span>
                </div>
                <div className="oma-section-actions">
                  <button className="oma-link-btn" onClick={() => setCustomizeOpen(true)}>
                    <LayoutGrid size={12} /> Customize section
                  </button>
                  <button
                    className="oma-link-btn"
                    onClick={() => onNavigate(dom.targetSurface, dom.targetTab)}
                  >
                    Open domain <ArrowRight size={12} />
                  </button>
                </div>
              </div>

              <div className="oma-card-grid">
                {dom.members.slice(0, layout.itemsPerSection).map((m) => (
                  <button key={m.id} className="oma-entity-card" onClick={m.onOpen}>
                    <div className="oma-card-top">
                      <EntityEmblem kind={m.kind} size={26} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="oma-card-name">{m.name}</div>
                        <div className="oma-card-count">
                          {m.count} {m.count === 1 ? 'object' : 'objects'}
                        </div>
                      </div>
                    </div>
                    <div className="oma-card-deps">{m.dependencies} links</div>
                    <div className="oma-card-group-row">
                      <DomainMosaic kinds={dom.mosaic} size={14} />
                      <span>{dom.name}</span>
                    </div>
                    <div className="oma-card-desc">{m.description}</div>
                  </button>
                ))}
              </div>
            </section>
          );
        }

        // Default: Embedded Mini-Graph Domain Constellations
        const groupPool =
          sec.kind === 'favorite_groups'
            ? constellations.filter((d) => favorites.groups.includes(d.id))
            : constellations;
        return (
          <section key={sec.id} className="oma-section">
            <div className="oma-section-bar">
              <div className="oma-section-title-group">
                <h2 className="oma-section-title">{sec.title}</h2>
                <span className="oma-count-chip">{groupPool.length}</span>
              </div>
              <div className="oma-section-actions">
                <button className="oma-link-btn" onClick={() => setCustomizeOpen(true)}>
                  <LayoutGrid size={12} /> Customize section
                </button>
                <button className="oma-link-btn" onClick={() => onNavigate('studio', 'packs')}>
                  See all groups <ArrowRight size={12} />
                </button>
              </div>
            </div>

            <div className="oma-card-grid">
              {groupPool.length === 0 && (
                <div className="oma-empty">No favorite groups yet. Star a group to pin it here.</div>
              )}
              {groupPool.slice(0, layout.itemsPerSection).map((dom) => (
                <div key={dom.id} className="oma-constellation-card">
                  <button
                    className={`oma-star ${favorites.groups.includes(dom.id) ? 'on' : ''}`}
                    aria-pressed={favorites.groups.includes(dom.id)}
                    aria-label={`${favorites.groups.includes(dom.id) ? 'Unstar' : 'Star'} ${dom.name}`}
                    onClick={() => toggleFavorite('groups', dom.id)}
                  >
                    <Star size={12} fill={favorites.groups.includes(dom.id) ? 'currentColor' : 'none'} />
                  </button>
                  <MiniConstellationGraph
                    nodes={dom.graphNodes}
                    edges={dom.graphEdges}
                    onClickCanvas={() => onNavigate(dom.targetSurface, dom.targetTab)}
                  />
                  <button
                    className="oma-constellation-foot"
                    onClick={() => onNavigate(dom.targetSurface, dom.targetTab)}
                  >
                    <span className="oma-constellation-name">
                      <DomainMosaic kinds={dom.mosaic} size={16} />
                      <span>{dom.name}</span>
                    </span>
                    <span className="oma-count-chip">{dom.members.length}</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        );
      })}

      {/* 4-LAYER PORTAL-STACKED CUSTOMIZE WORKSPACE MODAL */}
      {customizeOpen && (
        <CustomizeWorkspaceModal
          initialLayout={layout}
          constellations={constellations}
          onCancel={() => setCustomizeOpen(false)}
          onApply={handleSaveLayout}
        />
      )}
    </div>
  );
}

/* ==========================================================================
   4-LAYER STACKED CUSTOMIZE MODAL
   Layer 1: Scrim
   Layer 2: Customize Workspace Modal (Items/Section + Drag-Reorder List)
   Layer 3: Anchored "Add section" Popover with Caret
   Layer 4: Cascading Split-Pane "Choose domain..." Master-Detail Picker
   Escape peels strictly ONE layer at a time.
   ========================================================================== */

function CustomizeWorkspaceModal({
  initialLayout,
  constellations,
  onCancel,
  onApply,
}: {
  initialLayout: SavedLayout;
  constellations: DomainConstellationDef[];
  onCancel: () => void;
  onApply: (layout: SavedLayout) => void;
}) {
  const [itemsPerSection, setItemsPerSection] = useState<number>(initialLayout.itemsPerSection);
  const [sections, setSections] = useState<OverviewSectionConfig[]>(initialLayout.sections);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [cascadeOpen, setCascadeOpen] = useState(false);
  const [domainQuery, setDomainQuery] = useState('');
  const [selectedDomainId, setSelectedDomainId] = useState<string>(constellations[0]?.id ?? '');
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const dirty =
    itemsPerSection !== initialLayout.itemsPerSection ||
    JSON.stringify(sections) !== JSON.stringify(initialLayout.sections);

  const filteredDomains = useMemo(() => {
    const q = domainQuery.trim().toLowerCase();
    if (!q) return constellations;
    return constellations.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.members.some((m) => m.name.toLowerCase().includes(q))
    );
  }, [constellations, domainQuery]);

  const activeDomain =
    filteredDomains.find((d) => d.id === selectedDomainId) ?? filteredDomains[0] ?? constellations[0];

  // Layered Escape Dismissal: Layer 4 -> Layer 3 -> Layer 2
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (cascadeOpen) {
        setCascadeOpen(false);
      } else if (addMenuOpen) {
        setAddMenuOpen(false);
      } else {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [addMenuOpen, cascadeOpen, onCancel]);

  useEffect(() => {
    if (cascadeOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
  }, [cascadeOpen]);

  const addStandardSection = (kind: OverviewSectionKind, title: string) => {
    if (sections.some((s) => s.kind === kind)) {
      setAddMenuOpen(false);
      return;
    }
    setSections((prev) => [...prev, { id: `sec-${kind}-${Date.now()}`, kind, title }]);
    setAddMenuOpen(false);
    setCascadeOpen(false);
  };

  const addSelectedDomainSection = () => {
    if (!activeDomain) return;
    setSections((prev) => [
      ...prev,
      {
        id: `sec-dom-${activeDomain.id}-${Date.now()}`,
        kind: 'domain_group',
        title: `${activeDomain.name} objects`,
        domainId: activeDomain.id,
      },
    ]);
    setCascadeOpen(false);
    setAddMenuOpen(false);
  };

  const handleDrop = (targetIdx: number) => {
    if (dragIdx === null || dragIdx === targetIdx) return;
    setSections((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(targetIdx, 0, moved);
      return next;
    });
    setDragIdx(null);
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (cascadeOpen) setCascadeOpen(false);
          else if (addMenuOpen) setAddMenuOpen(false);
          else onCancel();
        }
      }}
    >
      {/* LAYER 2: Customize Workspace Modal */}
      <div className="oma-modal" role="dialog" aria-modal="true" aria-label="Customize homepage">
        <div className="oma-modal-head">
          <h3 className="oma-modal-title">Customize homepage</h3>
          <button className="btn btn-sm btn-ghost" onClick={onCancel} aria-label="Close">
            <X size={14} />
          </button>
        </div>

        <div className="oma-modal-body">
          <p className="oma-modal-desc">
            Personalize your homepage by selecting and arranging sections to create a tailored ontology experience. The ontology will start up with object types from your selected sections, ensuring the entities most relevant to you are readily available.
          </p>

          <div className="oma-modal-controls">
            <label className="oma-items-select">
              <span>Items per section</span>
              <select
                className="select"
                style={{ width: 66, padding: '4px 8px' }}
                value={itemsPerSection}
                onChange={(e) => setItemsPerSection(Number(e.currentTarget.value))}
              >
                <option value={3}>3</option>
                <option value={6}>6</option>
                <option value={9}>9</option>
              </select>
            </label>

            <div style={{ position: 'relative' }}>
              <button
                className="btn btn-sm"
                onClick={() => {
                  setAddMenuOpen((v) => !v);
                  if (addMenuOpen) setCascadeOpen(false);
                }}
              >
                Add section
              </button>

              {/* LAYER 3: Anchored "Add section" Popover Menu with Upward Caret */}
              {addMenuOpen && (
                <div className="oma-popover-menu" role="menu">
                  <div className="oma-popover-caret" />

                  <button
                    className={`oma-pop-item ${cascadeOpen ? 'active' : ''}`}
                    onMouseEnter={() => setCascadeOpen(true)}
                    onClick={() => setCascadeOpen(true)}
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Group</span>
                    </span>
                    <ChevronRight size={13} />
                  </button>

                  <button
                    className="oma-pop-item"
                    disabled={sections.some((s) => s.kind === 'favorite_object_types')}
                    onMouseEnter={() => setCascadeOpen(false)}
                    onClick={() => addStandardSection('favorite_object_types', 'Favorite object types')}
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Favorite object types</span>
                    </span>
                  </button>

                  <button
                    className="oma-pop-item"
                    disabled={sections.some((s) => s.kind === 'favorite_groups')}
                    onMouseEnter={() => setCascadeOpen(false)}
                    onClick={() => addStandardSection('favorite_groups', 'Favorite groups')}
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Favorite groups</span>
                    </span>
                  </button>

                  <button
                    className="oma-pop-item"
                    disabled={sections.some((s) => s.kind === 'object_types')}
                    onMouseEnter={() => setCascadeOpen(false)}
                    onClick={() => addStandardSection('object_types', 'Recently viewed object types')}
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Recently viewed object types</span>
                    </span>
                  </button>

                  <div className="oma-pop-divider" role="separator" />

                  <button
                    className="oma-pop-item"
                    disabled={sections.some((s) => s.kind === 'live_undertakings')}
                    onMouseEnter={() => setCascadeOpen(false)}
                    onClick={() => addStandardSection('live_undertakings', 'Active undertakings')}
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Active undertakings</span>
                    </span>
                  </button>

                  <button
                    className="oma-pop-item"
                    disabled={sections.some((s) => s.kind === 'triage_queue')}
                    onMouseEnter={() => setCascadeOpen(false)}
                    onClick={() =>
                      addStandardSection('triage_queue', 'Operational exceptions & governance queue')
                    }
                  >
                    <span className="oma-pop-left">
                      <PlusCircle size={13} />
                      <span>Governance exception queue</span>
                    </span>
                  </button>

                  {/* LAYER 4: Cascading Split-Pane Master-Detail Domain Picker */}
                  {cascadeOpen && (
                    <div className="oma-cascade-picker" role="dialog" aria-label="Choose group">
                      <div className="oma-cascade-search">
                        <Search size={13} style={{ color: 'var(--ink-tertiary)', flexShrink: 0 }} />
                        <input
                          ref={searchInputRef}
                          className="oma-cascade-input"
                          value={domainQuery}
                          onChange={(e) => setDomainQuery(e.currentTarget.value)}
                          placeholder="Choose group…"
                        />
                      </div>

                      <div className="oma-cascade-split">
                        {/* Left Master List */}
                        <div className="oma-cascade-master">
                          {filteredDomains.map((d) => (
                            <button
                              key={d.id}
                              className={`oma-master-row ${activeDomain?.id === d.id ? 'active' : ''}`}
                              onClick={() => setSelectedDomainId(d.id)}
                              onMouseEnter={() => setSelectedDomainId(d.id)}
                            >
                              <DomainMosaic kinds={d.mosaic} size={15} />
                              <span className="oma-master-name">{d.name}</span>
                              <span className="oma-count-chip">{d.members.length}</span>
                            </button>
                          ))}
                          {filteredDomains.length === 0 && (
                            <div style={{ padding: 14, fontSize: 11.5, color: 'var(--ink-tertiary)' }}>
                              No matching group
                            </div>
                          )}
                        </div>

                        {/* Right Live Detail Preview + Anchored Add CTA */}
                        <div className="oma-cascade-detail">
                          {activeDomain && (
                            <>
                              <div className="oma-detail-head">
                                <DomainMosaic kinds={activeDomain.mosaic} size={24} />
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontWeight: 600, fontSize: 12.5 }}>{activeDomain.name}</div>
                                  <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                                    {activeDomain.members.length} object types
                                  </div>
                                </div>
                              </div>

                              <div className="oma-detail-list">
                                {activeDomain.members.map((m) => (
                                  <div key={m.id} className="oma-detail-item">
                                    <EntityEmblem kind={m.kind} size={20} />
                                    <span className="oma-detail-item-name">{m.name}</span>
                                    <span className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)' }}>
                                      {m.count}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              <div className="oma-detail-foot">
                                <button
                                  className="btn btn-authority"
                                  style={{ width: '100%' }}
                                  onClick={addSelectedDomainSection}
                                >
                                  Add
                                </button>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Drag-Reorderable Section Stack */}
          <div className="oma-section-stack">
            {sections.map((sec, idx) => (
              <div
                key={sec.id}
                className={`oma-drag-row ${dragIdx === idx ? 'dragging' : ''}`}
                draggable
                onDragStart={() => setDragIdx(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => handleDrop(idx)}
                onDragEnd={() => setDragIdx(null)}
              >
                <span className="oma-drag-grip" title="Drag to reorder">
                  <GripVertical size={13} />
                </span>
                <span className="oma-drag-label">{sec.title}</span>
                {sections.length > 1 && (
                  <button
                    className="oma-row-remove"
                    title="Remove section"
                    onClick={() => setSections((prev) => prev.filter((s) => s.id !== sec.id))}
                  >
                    <Trash2 size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="oma-modal-foot">
          <button className="btn btn-sm" onClick={onCancel}>
            Cancel
          </button>
          <button
            className="btn btn-sm btn-authority"
            disabled={!dirty}
            onClick={() => onApply({ itemsPerSection, sections })}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
