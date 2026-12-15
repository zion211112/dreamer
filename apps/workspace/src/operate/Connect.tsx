import { Catalog } from './connect/Catalog';
import { Connections } from './connect/Connections';
import { Data } from './connect/Data';
import { Events } from './connect/Events';
import { Keys } from './connect/Keys';
import { Protocol } from './connect/Protocol';
import { Registry } from './connect/Registry';
import { Tools } from './connect/Tools';

/**
 * Connect — the shell over the surfaces, one per file.
 *
 * The navigator is the surface switch, so the shell paints no second set of
 * tabs and no editorial copy: it names the view, counts it, and hands the panel
 * to the file that owns the reads.
 */

export type ConnectTab =
  | 'registry'
  | 'catalog'
  | 'connections'
  | 'tools'
  | 'data'
  | 'events'
  | 'keys'
  | 'protocol';

const VIEW: Record<ConnectTab, { num: string; name: string }> = {
  registry: { num: '01', name: 'Integrations' },
  catalog: { num: '02', name: 'Catalog' },
  connections: { num: '03', name: 'Connections' },
  tools: { num: '04', name: 'Tools' },
  data: { num: '05', name: 'Data' },
  events: { num: '06', name: 'Events' },
  keys: { num: '07', name: 'API keys' },
  protocol: { num: '08', name: 'Protocol' },
};

export interface ConnectSurfaceProps {
  tab: ConnectTab;
}

export function ConnectSurface({ tab }: ConnectSurfaceProps) {
  const view = VIEW[tab];
  return (
    <div className="cx-page" id="cx-page" role="region" aria-labelledby="cx-title" tabIndex={0}>
      <div className="cx-sheet">
        <header className="cx-masthead">
          <div className="cx-mast-top">
            <p className="cx-mast-here">APT-LABS · CONNECT</p>
            <p className="cx-mast-num" aria-hidden="true">
              {view.num} / 08
            </p>
          </div>
          <h1 className="cx-mast-title" id="cx-title">
            {view.name}
          </h1>
        </header>

        <div id="cx-panel">
          {tab === 'registry' && <Registry />}
          {tab === 'catalog' && <Catalog />}
          {tab === 'connections' && <Connections />}
          {tab === 'tools' && <Tools />}
          {tab === 'data' && <Data />}
          {tab === 'events' && <Events />}
          {tab === 'keys' && <Keys />}
          {tab === 'protocol' && <Protocol />}
        </div>

        <footer className="cx-foot">
          <p>APT-LABS · Connect</p>
          <p>every write runs through the kernel</p>
        </footer>
      </div>
    </div>
  );
}
