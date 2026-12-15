/**
 * The adapter architecture: how a connection is made, and what each method can
 * and cannot do.
 *
 * No method is mandatory. A connection names one method, and the kernel checks
 * that the method is wired before it will activate the connection. An unwired
 * method is a refusal with a reason, never a silent success.
 */

import { INTEGRATION_CATALOG } from './integrations.js';

export type AdapterMethod =
  | 'oauth'
  | 'rest'
  | 'openapi'
  | 'webhook'
  | 'mcp'
  | 'file'
  | 'gateway'
  | 'enterprise'
  | 'device';

export interface AdapterSpec {
  method: AdapterMethod;
  label: string;
  /** true when a call can actually run in this process today. */
  wired: boolean;
  /** Authentication the method accepts. */
  auth: string[];
  reads: boolean;
  writes: boolean;
  /** What a working call needs, in one line. */
  contract: string;
  limits: string[];
}

export const ADAPTERS: AdapterSpec[] = [
  {
    method: 'oauth',
    label: 'OAuth / delegated account',
    wired: false,
    auth: ['authorization code + PKCE', 'client credentials'],
    reads: true,
    writes: true,
    contract: 'Token exchange, refresh window, and a scope list the account holder granted.',
    limits: ['No provider client is registered in this prototype.', 'A granted scope is not an employer-wide grant.'],
  },
  {
    method: 'rest',
    label: 'REST / JSON API',
    wired: true,
    auth: ['bearer key', 'api key header', 'none for open data'],
    reads: true,
    writes: false,
    contract: 'A base URL, a path per resource, and a rate limit stated by the publisher.',
    limits: ['One open source is wired: UN SDG for Kenya.'],
  },
  {
    method: 'openapi',
    label: 'OpenAPI contract',
    wired: false,
    auth: ['bearer key', 'oauth'],
    reads: true,
    writes: true,
    contract: 'A published spec document the connector is generated from and checked against.',
    limits: ['No spec validation step yet (TARGET).'],
  },
  {
    method: 'webhook',
    label: 'Webhook in / out',
    wired: true,
    auth: ['HMAC-SHA256 shared secret', 'mTLS (TARGET)'],
    reads: false,
    writes: true,
    contract: 'Out: signed delivery, retries, dead letter. In: signature check and replay guard.',
    limits: ['Outbound signing is implemented; inbound verification is not wired to a route yet.'],
  },
  {
    method: 'mcp',
    label: 'MCP client / server',
    wired: false,
    auth: ['bearer key', 'oauth'],
    reads: true,
    writes: true,
    contract: 'A tool list the server publishes, filtered by the caller authority before it reaches a model.',
    limits: ['Tool discovery is modelled in the gateway; no MCP transport is connected.'],
  },
  {
    method: 'file',
    label: 'File ingestion (CSV, Excel, JSON, XML, documents)',
    wired: true,
    auth: ['none: signed drop folder', 'vault credential for a remote share'],
    reads: true,
    writes: false,
    contract: 'A named layout, a stable external key per row, and a schema version.',
    limits: ['Only CSV is parsed here. Excel, XML and documents are TARGET.'],
  },
  {
    method: 'gateway',
    label: 'Private-network gateway',
    wired: false,
    auth: ['mTLS', 'allow-listed peer + HMAC'],
    reads: true,
    writes: true,
    contract: 'An approved peer, a tunnel, and a scope list per institution.',
    limits: ['No tunnel exists in this prototype; the contract is defined, not built.'],
  },
  {
    method: 'enterprise',
    label: 'Approved enterprise connector',
    wired: false,
    auth: ['vendor credential in vault', 'SSO assertion'],
    reads: true,
    writes: true,
    contract: 'A vendor agreement, an object mapping, and a change log we can follow.',
    limits: ['Nothing approved yet.'],
  },
  {
    method: 'device',
    label: 'Device / industrial interface',
    wired: false,
    auth: ['device certificate', 'operator token'],
    reads: true,
    writes: true,
    contract: 'A device identity, a measurement schema, and a sampling interval.',
    limits: ['No device is attached; Modbus and OPC-UA are TARGET.'],
  },
];

export function adapterFor(method: AdapterMethod): AdapterSpec | null {
  return ADAPTERS.find((spec) => spec.method === method) ?? null;
}

export function isMethodWired(method: AdapterMethod): boolean {
  return adapterFor(method)?.wired === true;
}

/* ---------- the catalog ---------- */

/**
 * Evidence is a fact about this build, not about the publisher.
 *   prototype  a call runs in this process today
 *   documented a published interface exists and we have not called it
 *   requested  nobody has agreed to the arrangement yet
 */
export type CatalogEvidence = 'prototype' | 'documented' | 'requested';

/** Whose identity may own the connection. Machine owners need an operator. */
export type OwnerKind = 'personal' | 'institutional' | 'machine';

/** What a tool does when it runs. Consequential tools need a human, always. */
export type ToolClass = 'read' | 'draft' | 'write' | 'consequential';

export interface CatalogTool {
  /** Stable name an agent may call: <catalog>.<action>.<verb>. */
  id: string;
  label: string;
  class: ToolClass;
  /** Scopes the connection must hold before this tool is discoverable. */
  scopes: string[];
  confirmation: 'none' | 'human';
  wired: boolean;
  note: string;
}

export interface CatalogEntry {
  id: string;
  provider: string;
  methods: AdapterMethod[];
  capabilities: string[];
  auth: string[];
  data: string[];
  reads: boolean;
  writes: boolean;
  permissions: string[];
  ownerKinds: OwnerKind[];
  evidence: CatalogEvidence;
  status: 'wired' | 'not wired' | 'awaiting arrangement';
  endpoint: string;
  limitations: string[];
  tools: CatalogTool[];
}

/** Per-source capability and data lines, kept next to the source they describe. */
const SOURCE_DETAIL: Record<string, { capabilities: string[]; data: string[]; limitations: string[] }> = {
  'un-sdg': {
    capabilities: ['read indicator observations'],
    data: ['SDG indicator value', 'unit', 'year', 'area code'],
    limitations: ['Kenya only (area 404).', 'Five indicators are read, not the full list.'],
  },
  'world-bank': {
    capabilities: ['read country time series'],
    data: ['indicator value', 'year', 'country'],
    limitations: ['Not called in this build.'],
  },
  'knbs-repository': {
    capabilities: ['read publication metadata', 'download files'],
    data: ['record metadata', 'bitstream files'],
    limitations: ['DSpace REST and OAI-PMH are two shapes, not one.'],
 },
  'ppip-ocds': {
    capabilities: ['download tender and award notices'],
    data: ['OCDS release JSON', 'CSV', 'Excel'],
    limitations: ['No reuse licence declared.'],
  },
  'hdx-kenya': {
    capabilities: ['search datasets', 'download files'],
    data: ['CKAN package metadata', 'resource files'],
    limitations: ['Licence is per dataset.'],
  },
  osm: {
    capabilities: ['read map features by polygon'],
    data: ['roads', 'schools', 'facilities'],
    limitations: ['One request per second on Nominatim.', 'ODbL share-alike applies to what we store.'],
  },
  'open-county': {
    capabilities: ['read county budget lines'],
    data: ['revenue', 'expenditure'],
    limitations: ['Licence not stated.'],
  },
  'kenya-gazette': {
    capabilities: ['read notices', 'download PDF'],
    data: ['notice text', 'PDF'],
    limitations: ['PDF only, no feed. Parsing is TARGET.'],
  },
  'treasury-pdmo': {
    capabilities: ['download bulletins'],
    data: ['PDF', 'XLSX'],
    limitations: ['No public API.'],
  },
  cob: {
    capabilities: ['download county reports'],
    data: ['PDF'],
    limitations: ['No public API.'],
  },
  daraja: {
    capabilities: ['initiate payment', 'read payment status'],
    data: ['transaction status', 'balance'],
    limitations: ['Moves money: every call is consequential and needs a human.'],
  },
};

const OPEN_EGRESS = ['outbound HTTPS egress'];

export function catalogEntries(): CatalogEntry[] {
  const published: CatalogEntry[] = INTEGRATION_CATALOG.map((source) => {
    const detail = SOURCE_DETAIL[source.id] ?? { capabilities: ['read data'], data: ['records'], limitations: [] };
    const wired = source.status === 'connected';
    const methods: AdapterMethod[] =
      source.access === 'api' ? ['rest'] : source.access === 'download' ? ['file'] : ['oauth', 'rest'];
    const tools: CatalogTool[] = [
      {
        id: `${source.id}.records.read`,
        label: `Read ${source.name} records`,
        class: source.id === 'daraja' ? 'consequential' : 'read',
        scopes: [`read:${source.id}`],
        confirmation: source.id === 'daraja' ? 'human' : 'none',
        wired,
        note: wired ? 'A call runs in this process.' : 'Not called in this build.',
      },
    ];
    return {
      id: source.id,
      provider: source.publisher,
      methods,
      capabilities: detail.capabilities,
      auth: methods.includes('oauth') ? ['partner credentials in vault'] : source.access === 'api' ? ['none or bearer key'] : ['signed drop folder'],
      data: detail.data,
      reads: source.direction !== 'out',
      writes: source.direction !== 'in',
      permissions: source.access === 'download' ? ['file storage'] : OPEN_EGRESS,
      ownerKinds: ['institutional', 'personal'],
      evidence: wired ? 'prototype' : 'documented',
      status: wired ? 'wired' : 'not wired',
      endpoint: source.url,
      limitations: detail.limitations,
      tools,
    };
  });

  return [...published, ...REQUESTED_ENTRIES];
}

/**
 * Entries with no agreement yet. They are listed so a request has a place to
 * land, and marked `requested` so nothing reads as connected by mistake.
 */
const REQUESTED_ENTRIES: CatalogEntry[] = [
  {
    id: 'ktda',
    provider: 'Kenya Tea Development Agency',
    methods: ['file', 'gateway'],
    capabilities: ['read production batches', 'read laboratory measurements', 'open a linked investigation'],
    auth: ['signed institutional arrangement', 'vault credential for the drop share'],
    data: ['batch reference', 'factory', 'week', 'green leaf kg', 'made tea kg', 'moisture %', 'infusion grade', 'lab lot'],
    reads: true,
    writes: false,
    permissions: ['named KTDA data agreement', 'file storage', 'an approved peer for the gateway option'],
    ownerKinds: ['institutional'],
    evidence: 'requested',
    status: 'awaiting arrangement',
    endpoint: 'no public API is claimed',
    limitations: [
      'KTDA is not stated to expose a public integration API.',
      'The contract assumes a signed arrangement and file-based or gateway delivery.',
      'Grower records need a separate lawful basis; they are not in the sample layout.',
    ],
    tools: [
      { id: 'ktda.batches.read', label: 'Read permitted KTDA batches', class: 'read', scopes: ['read:ktda:batches'], confirmation: 'none', wired: true, note: 'Parses the signed drop file.' },
      { id: 'ktda.laboratory.read', label: 'Read permitted KTDA lab lots', class: 'read', scopes: ['read:ktda:laboratory'], confirmation: 'none', wired: true, note: 'Same file, quality columns.' },
      { id: 'ktda.investigation.draft', label: 'Draft an investigation from a batch', class: 'draft', scopes: ['read:ktda:batches'], confirmation: 'none', wired: true, note: 'Returns a draft; writes nothing.' },
      { id: 'ktda.investigation.open', label: 'Open an investigation in My Work', class: 'consequential', scopes: ['write:intention'], confirmation: 'human', wired: true, note: 'Creates a kernel record. Needs approval.' },
    ],
  },
  {
    id: 'school-mis',
    provider: 'School management system (unapproved)',
    methods: ['rest', 'file'],
    capabilities: ['read enrolment', 'read attendance'],
    auth: ['vendor credential in vault', 'signed data agreement'],
    data: ['learner reference', 'enrolment', 'attendance'],
    reads: true,
    writes: false,
    permissions: ['signed agreement with the school or the county', 'a lawful basis for learner data'],
    ownerKinds: ['institutional'],
    evidence: 'requested',
    status: 'awaiting arrangement',
    endpoint: 'named per school',
    limitations: ['Learner data is personal data: consent and minimisation apply before any read.'],
    tools: [],
  },
  {
    id: 'enterprise-erp',
    provider: 'Enterprise resource planning system (unapproved)',
    methods: ['enterprise', 'gateway'],
    capabilities: ['read stock', 'read invoices', 'write goods movements'],
    auth: ['vendor credential in vault', 'SSO assertion'],
    data: ['item reference', 'stock level', 'invoice', 'goods movement'],
    reads: true,
    writes: true,
    permissions: ['vendor agreement', 'an approved peer or tenant', 'object mapping signed by the owner'],
    ownerKinds: ['institutional', 'machine'],
    evidence: 'requested',
    status: 'awaiting arrangement',
    endpoint: 'named per institution',
    limitations: ['A write into someone else ledger is consequential and needs a human every time.'],
    tools: [],
  },
  {
    id: 'mcp-tools',
    provider: 'MCP tool server (unapproved)',
    methods: ['mcp'],
    capabilities: ['discover tools', 'call tools'],
    auth: ['bearer key', 'oauth'],
    data: ['tool list', 'tool results'],
    reads: true,
    writes: true,
    permissions: ['an approved server', 'a scope list per tool'],
    ownerKinds: ['institutional', 'machine'],
    evidence: 'requested',
    status: 'awaiting arrangement',
    endpoint: 'named per server',
    limitations: ['A tool list from a server is a proposal, never authority: the gateway filters it.'],
    tools: [],
  },
  {
    id: 'device-gateway',
    provider: 'Industrial device gateway (unattached)',
    methods: ['device'],
    capabilities: ['read measurements'],
    auth: ['device certificate', 'operator token'],
    data: ['measurement', 'unit', 'sampled at'],
    reads: true,
    writes: false,
    permissions: ['a device identity', 'site approval'],
    ownerKinds: ['institutional', 'machine'],
    evidence: 'requested',
    status: 'awaiting arrangement',
    endpoint: 'on-site',
    limitations: ['Modbus and OPC-UA are TARGET; no device is attached.'],
    tools: [],
  },
];