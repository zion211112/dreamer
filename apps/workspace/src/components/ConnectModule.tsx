import { useState } from 'react';
import { Globe, Building2, CheckCircle2, Scale } from './icons';
import { Section } from '../operate/ui';

export type ConnectTab = 'government' | 'smis' | 'external';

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
  return (
    <Section title="Government data">
      <div className="connect-host">
        <div className="connect-host-status">
          <CheckCircle2 size={18} strokeWidth={1.6} />
          <span>No integrations wired yet</span>
        </div>
        <p className="connect-host-note">
          The factory is ready to source records from free national platforms — county offices,
          public registers, health and education data. Each integration is a small connector that
          reads public data and returns it to the workspace. Nothing here is fake: an integration
          that is not wired shows this state, not invented data.
        </p>
        <ul className="connect-host-list">
          <li><strong>Needs</strong> — a district principal posts a need into the workspace.</li>
          <li><strong>Records</strong> — national registers and public data, sourced free.</li>
          <li><strong>Sync</strong> — records flow into the workspace, with provenance.</li>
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
