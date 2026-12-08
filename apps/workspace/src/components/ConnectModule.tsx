import { useEffect, useState } from 'react';
import { Globe, Building2, CheckCircle2, Scale } from './icons';
import { Section } from '../operate/ui';

export type ConnectTab = 'government' | 'smis' | 'external';

interface CatalogSource {
  id: string;
  name: string;
  publisher: string;
  url: string;
  access: 'api' | 'download' | 'sandbox';
  status: 'connected' | 'unconnected';
  note: string;
  licence: string;
}

interface SdgObservation {
  indicatorId: string;
  indicator: string;
  year: string;
  value: number;
  unit: string;
}

interface SdgPayload {
  status: 'connected' | 'unreachable';
  source: string;
  sourceUrl: string;
  fetchedAt: string;
  area: string;
  observations: SdgObservation[];
  error: string | null;
}

/**
 * Connect — the host for integrations.
 *
 * It is one module, not five: it hosts the three integration classes the
 * factory needs — free government data, proprietary school systems, and other
 * institutional software. Each host is honest about what exists and what does
 * not: an integration that is not wired shows an empty state, never a fake.
 */
export function ConnectSurface({
  tab,
  onTab,
}: {
  tab: ConnectTab;
  onTab: (tab: ConnectTab) => void;
}) {
  return (
    <div className="connect-surface">
      <header className="connect-head">
        <p className="connect-eyebrow">Connect</p>
        <h1 className="connect-title">Integrations</h1>
        <p className="connect-lead">
          One host for the platforms the factory connects to. Nothing is wired
          that is not real.
        </p>
      </header>

      <nav className="connect-tabs" aria-label="Integration classes">
        {(
          [
            ['government', 'Government data', Scale],
            ['smis', 'School systems', Building2],
            ['external', 'External platforms', Globe],
          ] as [ConnectTab, string, typeof Scale][]
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            className={`connect-tab ${tab === id ? 'active' : ''}`}
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => onTab(id)}
          >
            <Icon size={15} strokeWidth={1.6} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {tab === 'government' && <GovernmentHost />}
      {tab === 'smis' && <SmisHost />}
      {tab === 'external' && <ExternalHost />}
    </div>
  );
}

function GovernmentHost() {
  const [sources, setSources] = useState<CatalogSource[]>([]);
  const [sdg, setSdg] = useState<SdgPayload | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch('/api/integrations/catalog')
      .then((res) => res.json())
      .then((body) => {
        if (live) setSources(Array.isArray(body.sources) ? body.sources : []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    fetch('/api/integrations/sdg/kenya')
      .then((res) => res.json())
      .then((body: SdgPayload) => {
        if (live) setSdg(body);
      })
      .catch(() => {
        // The request itself failed (server down, session gone). Say so — a
        // connector that never answers must not leave the panel reading forever.
        if (live) {
          setSdg({
            status: 'unreachable',
            source: 'UN Statistics Division — SDG API',
            sourceUrl: 'https://unstats.un.org/SDGAPI/v1/sdg/Indicator/List',
            fetchedAt: new Date().toISOString(),
            area: 'Kenya (404)',
            observations: [],
            error: 'the workspace could not complete the request',
          });
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const others = sources.filter((source) => source.status !== 'connected');

  return (
    <Section title="Government data">
      <div className="connect-host">
        <div className="connect-host-status">
          <CheckCircle2 size={18} strokeWidth={1.6} />
          <span>
            {sdg === null
              ? 'Reading the United Nations SDG API…'
              : sdg.status === 'connected'
                ? 'United Nations SDG API — connected'
                : 'United Nations SDG API — configured, not reachable from this host'}
          </span>
        </div>

        {sdg && sdg.status === 'connected' ? (
          <>
            <p className="connect-host-note">
              {sdg.area} · latest observation per indicator · fetched{' '}
              {new Date(sdg.fetchedAt).toLocaleString()}. Source: {sdg.source}.
            </p>
            <table className="connect-data">
              <thead>
                <tr>
                  <th>Indicator</th>
                  <th>Year</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {sdg.observations.map((row) => (
                  <tr key={row.indicatorId}>
                    <td>
                      <span className="connect-data-id">{row.indicatorId}</span> {row.indicator}
                    </td>
                    <td>{row.year}</td>
                    <td>
                      {row.value.toLocaleString()}
                      {row.unit ? ` ${row.unit}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        ) : null}

        {sdg && sdg.status !== 'connected' ? (
          <p className="connect-host-note">
            The connector is wired and calls {sdg.sourceUrl}. This host could not
            complete the call — {sdg.error ?? 'no response'}. Nothing is shown in
            its place: an integration that cannot answer reports that, it does not
            invent numbers.
          </p>
        ) : null}

        <p className="connect-host-note">
          The rest are listed, not wired. Each line is a real free source, how it is
          reached, and what its licence allows — so the next connector is a day of
          work rather than a research project.
        </p>

        {failed ? (
          <p className="connect-host-note">The catalogue could not be read from the workspace.</p>
        ) : null}

        <ul className="connect-host-list connect-sources">
          {others.map((source) => (
            <li key={source.id}>
              <strong>{source.name}</strong>
              <span className="connect-source-meta">
                {source.publisher} · {source.access === 'download' ? 'download only' : source.access}
                {source.status === 'unconnected' ? ' · not connected' : ''}
              </span>
              <span className="connect-source-note">{source.note}</span>
              <span className="connect-source-note">Licence: {source.licence}</span>
              <a className="connect-source-link" href={source.url} target="_blank" rel="noreferrer">
                {source.url}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

function SmisHost() {
  return (
    <Section title="School systems">
      <div className="connect-host">
        <div className="connect-host-status">
          <CheckCircle2 size={18} strokeWidth={1.6} />
          <span>No systems connected yet</span>
        </div>
        <p className="connect-host-note">
          Schools run their own software — records, attendance, finance. The factory does not
          replace it: it connects to it. An SMIS that is not connected shows this state.
        </p>
        <ul className="connect-host-list">
          <li><strong>Records</strong> — attendance, enrollment, finance, sourced from the school's own system.</li>
          <li><strong>Needs</strong> — a school posts a need into the workspace without leaving its system.</li>
          <li><strong>Evidence</strong> — work done in the school is recorded and verified.</li>
        </ul>
      </div>
    </Section>
  );
}

function ExternalHost() {
  return (
    <Section title="External platforms">
      <div className="connect-host">
        <div className="connect-host-status">
          <CheckCircle2 size={18} strokeWidth={1.6} />
          <span>No platforms connected yet</span>
        </div>
        <p className="connect-host-note">
          Any institution — cooperative, employer, agency — with its own software can connect.
          The factory is the shared layer that connects them.
        </p>
        <ul className="connect-host-list">
          <li><strong>Institutions</strong> — cooperative, employer, agency, each with their own system.</li>
          <li><strong>Work</strong> — undertakings span institutions without replacing them.</li>
          <li><strong>Proof</strong> — evidence flows between platforms with provenance.</li>
        </ul>
      </div>
    </Section>
  );
}
