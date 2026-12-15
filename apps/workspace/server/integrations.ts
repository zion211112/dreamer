/**
 * Integrations — the sources the workspace can read from, and the one it
 * actually reads today.
 *
 * The catalogue is honest by construction: `connected` means a working read
 * path in this process, not a logo. Everything else states exactly how it is
 * reached and what it costs, so the next connector is a day of work, not a
 * research project.
 */

export type IntegrationStatus = 'connected' | 'unconnected';

/**
 * Which way data or money crosses the boundary. An outbound-only source is a
 * delivery target; a duplex one both hands us facts and accepts instructions
 * (Daraja moves money in and out).
 */
export type IntegrationDirection = 'in' | 'out' | 'duplex';

/**
 * Health is a claim about this process, not about the publisher. `ok` means a
 * working path exists in this kernel; `unknown` means the connector is listed
 * and not wired, so nobody has tested it; `unreachable` means a wired path was
 * tried and did not answer. A publisher being online is never evidence.
 */
export type IntegrationHealth = 'ok' | 'unknown' | 'unreachable';

/** The class a source belongs to, so the catalogue can be read by door. */
export type IntegrationGroup = 'government' | 'school' | 'external' | 'payments';

export interface IntegrationSource {
  id: string;
  name: string;
  publisher: string;
  url: string;
  access: 'api' | 'download' | 'sandbox';
  status: IntegrationStatus;
  direction: IntegrationDirection;
  health: IntegrationHealth;
  group: IntegrationGroup;
  note: string;
  licence: string;
}

const UN_SDG_BASE = 'https://unstats.un.org/SDGAPI/v1/sdg';
const KENYA_AREA_CODE = 404;

const INDICATORS: Array<{ id: string; title: string }> = [
  { id: '1.1.1', title: 'Population below the international poverty line' },
  { id: '2.1.1', title: 'Prevalence of undernourishment' },
  { id: '4.1.1', title: 'Children achieving minimum proficiency in reading' },
  { id: '8.5.2', title: 'Unemployment rate' },
  { id: '9.c.1', title: 'Population covered by a mobile network' },
];

export interface SdgObservation {
  indicatorId: string;
  indicator: string;
  year: string;
  value: number;
  unit: string;
}

export interface SdgResult {
  status: 'connected' | 'unreachable';
  source: string;
  sourceUrl: string;
  fetchedAt: string;
  area: string;
  observations: SdgObservation[];
  error: string | null;
}

export const INTEGRATION_CATALOG: IntegrationSource[] = [
  {
    id: 'un-sdg',
    name: 'United Nations SDG API',
    publisher: 'UN Statistics Division',
    url: 'https://unstats.un.org/SDGAPI/v1/sdg/Indicator/List',
    access: 'api',
    status: 'connected',
    direction: 'in',
    health: 'ok',
    group: 'government',
    note: 'SDG indicator observations for Kenya (area 404), latest year per indicator.',
    licence: 'UN open data — attribute UNSD',
  },
  {
    id: 'world-bank',
    name: 'World Bank Indicators',
    publisher: 'World Bank',
    url: 'https://api.worldbank.org/v2/country/KEN/indicator/SP.POP.TOTL?format=json',
    access: 'api',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'Country time series for Kenya, no key required.',
    licence: 'Mostly CC BY 4.0',
  },
  {
    id: 'knbs-repository',
    name: 'KNBS Statistical Repository',
    publisher: 'Kenya National Bureau of Statistics',
    url: 'https://repository.knbs.or.ke/server/oai/request?verb=Identify',
    access: 'api',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'DSpace REST + OAI-PMH publication metadata and downloads.',
    licence: 'Not declared per record',
  },
  {
    id: 'ppip-ocds',
    name: 'PPIP procurement (OCDS)',
    publisher: 'Public Procurement Regulatory Authority',
    url: 'https://data.open-contracting.org/en/publication/147',
    access: 'download',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'Tenders and award notices, JSONL/CSV/Excel, daily from 2018.',
    licence: 'None declared — reuse not established',
  },
  {
    id: 'hdx-kenya',
    name: 'HDX Kenya',
    publisher: 'OCHA Centre for Humanitarian Data',
    url: 'https://data.humdata.org/api/3/action/package_search?q=Kenya',
    access: 'api',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'CKAN dataset search and file downloads.',
    licence: 'Per dataset',
  },
  {
    id: 'osm',
    name: 'OpenStreetMap (Overpass)',
    publisher: 'OpenStreetMap Foundation',
    url: 'https://overpass-api.de/api/interpreter',
    access: 'api',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'external',
    note: 'Roads, schools and facilities by polygon. 1 req/s on Nominatim.',
    licence: 'ODbL — attribution + share-alike',
  },
  {
    id: 'open-county',
    name: 'Open County',
    publisher: 'Open Institute',
    url: 'https://opencounty.org/api/?county=kirinyaga&catgroup=api_budget&category=expenditure',
    access: 'api',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'County budget revenue and expenditure.',
    licence: 'Not stated',
  },
  {
    id: 'kenya-gazette',
    name: 'Kenya Gazette',
    publisher: 'Kenya Law / Government Printer',
    url: 'https://new.kenyalaw.org/gazettes/ke',
    access: 'download',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'Full-text searchable notices; PDF only, no feed.',
    licence: 'Document-specific',
  },
  {
    id: 'treasury-pdmo',
    name: 'Treasury / PDMO bulletins',
    publisher: 'National Treasury',
    url: 'https://pdmo.treasury.go.ke/publications',
    access: 'download',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'Debt bulletins as PDF/XLSX. No public API.',
    licence: 'Attribution requested',
  },
  {
    id: 'cob',
    name: 'Controller of Budget',
    publisher: 'Office of the Controller of Budget',
    url: 'https://cob.go.ke/publications/county-reports',
    access: 'download',
    status: 'unconnected',
    direction: 'in',
    health: 'unknown',
    group: 'government',
    note: 'County budget implementation reports, PDF.',
    licence: 'Not stated',
  },
  {
    id: 'daraja',
    name: 'Safaricom Daraja (M-PESA)',
    publisher: 'Safaricom',
    url: 'https://developer.safaricom.co.ke/',
    access: 'sandbox',
    status: 'unconnected',
    direction: 'duplex',
    health: 'unknown',
    group: 'payments',
    note: 'Payments, not data. Sandbox free; production needs a live shortcode.',
    licence: 'Commercial terms',
  },
];

function pickLatest(rows: any[]): any | null {
  let best: any = null;
  let bestYear = -Infinity;
  for (const row of rows) {
    const value = Number(row?.value);
    if (!Number.isFinite(value)) continue;
    const year = Number(row?.timePeriodStart ?? row?.year ?? row?.timePeriod ?? 0);
    if (year > bestYear) {
      best = row;
      bestYear = year;
    }
  }
  return best;
}

/**
 * Read Kenya's latest SDG observations. Each request carries its own timeout:
 * a source that hangs must fail visibly, never hold the page open.
 */
export async function fetchKenyaSdg(): Promise<SdgResult> {
  const fetchedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const results = await Promise.all(
      INDICATORS.map(async (indicator) => {
        const url = `${UN_SDG_BASE}/Indicator/Data?indicator=${encodeURIComponent(indicator.id)}&areaCode=${KENYA_AREA_CODE}&pageSize=200`;
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { accept: 'application/json' },
        });
        if (!res.ok) throw new Error(`${indicator.id}: HTTP ${res.status}`);
        const body = (await res.json()) as { data?: any[] };
        const latest = pickLatest(Array.isArray(body.data) ? body.data : []);
        if (!latest) return null;
        return {
          indicatorId: indicator.id,
          indicator: indicator.title,
          year: String(latest.timePeriodStart ?? latest.year ?? latest.timePeriod ?? ''),
          value: Number(latest.value),
          unit: String(latest.dimensions?.Units ?? latest.unit ?? ''),
        } satisfies SdgObservation;
      })
    );

    const observations = results.filter((row): row is SdgObservation => row !== null);
    return {
      status: observations.length > 0 ? 'connected' : 'unreachable',
      source: 'UN Statistics Division — SDG API',
      sourceUrl: `${UN_SDG_BASE}/Indicator/List`,
      fetchedAt,
      area: 'Kenya (404)',
      observations,
      error: observations.length > 0 ? null : 'The SDG API answered, but returned no observations for Kenya.',
    };
  } catch (err) {
    // A DNS or TLS failure on this host is a real state, not a bug to hide.
    const aborted = err instanceof Error && (err.name === 'AbortError' || /abort/i.test(err.message));
    return {
      status: 'unreachable',
      source: 'UN Statistics Division — SDG API',
      sourceUrl: `${UN_SDG_BASE}/Indicator/List`,
      fetchedAt,
      area: 'Kenya (404)',
      observations: [],
      error: aborted
        ? 'no answer within 9 seconds — DNS or network egress is blocked on this host'
        : err instanceof Error
          ? err.message
          : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
