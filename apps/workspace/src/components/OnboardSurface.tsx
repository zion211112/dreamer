import { useCallback, useEffect, useState } from 'react';
import { pilot, type PilotOrganisationDetail } from '../api';
import { Shield, Users, Wrench, ArrowRight } from './icons';

/**
 * ONBOARD — the operational entry into the real, session-backed domain.
 *
 * Everything here writes through /api/pilot and is bound to the signed-in
 * person: the server derives identity from the session cookie, so there is no
 * actor parameter to spoof. Records survive a reload because they live in the
 * local SQLite database, not in component state.
 *
 * The chain is deliberately the same chain an institution walks in the field:
 *   01 institution → 02 tools → 03 work → 04 crew/commitments → 05 evidence
 */

type Tone = 'ok' | 'error';

interface Props {
  onToast: (message: string, tone?: Tone) => void;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>{hint}</span>}
    </label>
  );
}

function Section({
  index,
  title,
  subtitle,
  done,
  action,
  children,
}: {
  index: string;
  title: string;
  subtitle: string;
  done?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="sublime-card" style={{ padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div className="sublime-eyebrow">
            {done ? <span style={{ color: 'var(--ep-verified)' }}>✓ </span> : null}
            {index} · {title}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)', marginTop: 3 }}>{subtitle}</div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const ORG_KINDS = [
  'cooperative',
  'enterprise',
  'public_body',
  'university',
  'school',
  'association',
  'informal_group',
];

const ASSET_TYPES = ['machine', 'tool', 'vehicle', 'space', 'instrument', 'kit', 'software'];

const ASSIGNABLE_ROLES = ['org_admin', 'undertaking_lead', 'contributor', 'reviewer', 'observer'];

const EVIDENCE_KINDS = [
  'document',
  'photo',
  'measurement',
  'inspection',
  'delivery_note',
  'test_result',
  'approval',
  'other',
];

const errText = (e: unknown): string => (e instanceof Error ? e.message : 'Request failed');

export function OnboardSurface({ onToast }: Props) {
  const [orgs, setOrgs] = useState<Array<{ id: string; code: string; name: string; kind: string; myRole: string }>>([]);
  const [orgId, setOrgId] = useState<string>('');
  const [detail, setDetail] = useState<PilotOrganisationDetail | null>(null);
  const [undertakings, setUndertakings] = useState<any[]>([]);
  const [undId, setUndId] = useState<string>('');
  const [dossier, setDossier] = useState<any>(null);
  const [busy, setBusy] = useState<string>('');
  const [inviteLink, setInviteLink] = useState<string>('');

  // Institution
  const [orgName, setOrgName] = useState('');
  const [orgKind, setOrgKind] = useState('cooperative');
  const [orgJurisdiction, setOrgJurisdiction] = useState('');
  // Tools
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState('machine');
  const [assetLocation, setAssetLocation] = useState('');
  const [assetUse, setAssetUse] = useState('');
  // Work
  const [undTitle, setUndTitle] = useState('');
  const [undDomain, setUndDomain] = useState('fabrication');
  const [undOutcome, setUndOutcome] = useState('');
  const [undAcceptance, setUndAcceptance] = useState('');
  const [undLocation, setUndLocation] = useState('');
  const [undStart, setUndStart] = useState('');
  const [undEnd, setUndEnd] = useState('');
  // Crew
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('contributor');
  const [comTitle, setComTitle] = useState('');
  const [comQty, setComQty] = useState('1');
  const [comUnit, setComUnit] = useState('unit');
  const [comDue, setComDue] = useState('');
  const [comCriteria, setComCriteria] = useState('');
  const [workTitle, setWorkTitle] = useState('');
  const [workCommitmentId, setWorkCommitmentId] = useState('');
  // Evidence
  const [evKind, setEvKind] = useState('photo');
  const [evDescription, setEvDescription] = useState('');
  const [evContent, setEvContent] = useState('');
  const [evCommitmentId, setEvCommitmentId] = useState('');

  const load = useCallback(
    async (preferredOrgId?: string) => {
      const list = await pilot.organisations();
      setOrgs(list);
      const nextOrgId = preferredOrgId || orgId || list[0]?.id || '';
      setOrgId(nextOrgId);
      if (nextOrgId) setDetail(await pilot.organisation(nextOrgId));
      const unds = await pilot.undertakings();
      setUndertakings(unds);
      const nextUndId = undId || unds[0]?.id || '';
      setUndId(nextUndId);
      if (nextUndId) setDossier(await pilot.undertaking(nextUndId));
    },
    [orgId, undId]
  );

  useEffect(() => {
    load().catch((e) => onToast(errText(e), 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectOrg = async (nextId: string) => {
    setOrgId(nextId);
    setInviteLink('');
    try {
      setDetail(await pilot.organisation(nextId));
    } catch (e) {
      onToast(errText(e), 'error');
    }
  };

  const selectUndertaking = async (nextId: string) => {
    setUndId(nextId);
    try {
      setDossier(await pilot.undertaking(nextId));
    } catch (e) {
      onToast(errText(e), 'error');
    }
  };

  const reload = async (preferredOrgId = orgId, preferredUndId = undId) => {
    const list = await pilot.organisations();
    setOrgs(list);
    if (preferredOrgId) setDetail(await pilot.organisation(preferredOrgId));
    const unds = await pilot.undertakings();
    setUndertakings(unds);
    if (preferredUndId) setDossier(await pilot.undertaking(preferredUndId));
  };

  const run = async (key: string, action: () => Promise<void>, success: string) => {
    setBusy(key);
    try {
      await action();
      onToast(success);
    } catch (e) {
      onToast(errText(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const createOrganisation = () =>
    run(
      'org',
      async () => {
        const org = await pilot.createOrganisation({
          name: orgName.trim(),
          kind: orgKind,
          jurisdiction: orgJurisdiction.trim(),
        });
        setOrgName('');
        setOrgJurisdiction('');
        await reload(org.organisation.id, '');
        setDetail(org);
      },
      'Institution registered. You are its first administrator.'
    );

  const registerAsset = () =>
    run(
      'asset',
      async () => {
        const updated = await pilot.createAsset(orgId, {
          name: assetName.trim(),
          assetType,
          location: assetLocation.trim(),
          permittedUse: assetUse.trim(),
        });
        setAssetName('');
        setAssetLocation('');
        setAssetUse('');
        setDetail(updated);
      },
      'Tool registered and available to this institution.'
    );

  const reserveAsset = (assetId: string, assetLabel: string) =>
    run(
      `reserve-${assetId}`,
      async () => {
        const updated = await pilot.allocateAsset(orgId, assetId, {
          undertakingId: undId,
          fromDate: undStart || new Date().toISOString().slice(0, 10),
          toDate: undEnd || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        });
        setDetail(updated);
        setDossier(await pilot.undertaking(undId));
        onToast(`${assetLabel} reserved for the selected undertaking.`);
      },
      'Tool reserved.'
    );

  const createUndertaking = () =>
    run(
      'und',
      async () => {
        const created = await pilot.createUndertaking({
          leadOrganisationId: orgId,
          title: undTitle.trim(),
          domain: undDomain.trim().toLowerCase(),
          description: undOutcome.trim(),
          expectedOutcome: undOutcome.trim(),
          acceptanceConditions: undAcceptance.trim(),
          location: undLocation.trim(),
          plannedStart: undStart || undefined,
          plannedEnd: undEnd || undefined,
        });
        setUndTitle('');
        setUndOutcome('');
        setUndAcceptance('');
        await reload(orgId, created.id);
      },
      'Work opened in DRAFT. Invite a counterpart to reach READY.'
    );

  const advance = (to: string) =>
    run(
      `und-${to}`,
      async () => {
        await pilot.transitionUndertaking(undId, {
          to,
          reason: to === 'blocked' ? 'Awaiting counterpart confirmation.' : undefined,
          actionRequired: to === 'blocked' ? 'Confirm the delivery window.' : undefined,
          impact: to === 'blocked' ? 'Field crew cannot mobilize.' : undefined,
          ownerPersonId: to === 'blocked' ? dossier?.participants?.[0]?.personId : undefined,
        });
        setDossier(await pilot.undertaking(undId));
        setUndertakings(await pilot.undertakings());
      },
      `Undertaking moved to ${to.toUpperCase()}.`
    );

  const inviteMember = () =>
    run(
      'invite',
      async () => {
        const created = await pilot.invite(orgId, {
          email: inviteEmail.trim(),
          role: inviteRole,
          note: 'Join this institution in the workspace.',
          undertakingId: undId || undefined,
        });
        setInviteLink(`${window.location.origin}${created.invitePath}`);
        setInviteEmail('');
      },
      'Invitation issued. Copy the link to the person you are onboarding.'
    );

  const proposeCommitment = () =>
    run(
      'commitment',
      async () => {
        await pilot.createCommitment(undId, {
          title: comTitle.trim(),
          quantity: comQty ? Number(comQty) : undefined,
          unit: comUnit,
          dueDate: comDue || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          committingOrganisationId: orgId,
          acceptanceCriteria: comCriteria.trim(),
          deliverable: comCriteria.trim(),
        });
        setComTitle('');
        setComCriteria('');
        setDossier(await pilot.undertaking(undId));
      },
      'Commitment proposed. The counterpart (or lead) accepts it.'
    );

  const moveCommitment = (id: string, to: string) =>
    run(
      `com-${id}-${to}`,
      async () => {
        setDossier(await pilot.transitionCommitment(id, to));
      },
      `Commitment moved to ${to}.`
    );

  const addWorkItem = () =>
    run(
      'work',
      async () => {
        await pilot.createWorkItem(undId, {
          title: workTitle.trim(),
          commitmentId: workCommitmentId || undefined,
          dueDate: comDue || undefined,
          acceptanceCriteria: comCriteria || undefined,
        });
        setWorkTitle('');
        setDossier(await pilot.undertaking(undId));
      },
      'Work item created and assigned to you.'
    );

  const moveWorkItem = (id: string, to: string) =>
    run(
      `wrk-${id}-${to}`,
      async () => {
        setDossier(await pilot.transitionWorkItem(id, { to }));
      },
      `Work item moved to ${to}.`
    );

  const submitEvidence = () =>
    run(
      'evidence',
      async () => {
        await pilot.submitEvidence(undId, {
          commitmentId: evCommitmentId || undefined,
          kind: evKind,
          description: evDescription.trim(),
          content: evContent.trim(),
        });
        setEvDescription('');
        setEvContent('');
        setDossier(await pilot.undertaking(undId));
      },
      'Evidence submitted. A different person must verify it.'
    );

  const reviewEvidence = (id: string, decision: 'verified' | 'rejected') =>
    run(
      `review-${id}`,
      async () => {
        setDossier(await pilot.reviewEvidence(id, {
          decision,
          notes: decision === 'verified' ? 'Inspected against the acceptance criteria.' : 'Does not meet the acceptance criteria.',
        }));
      },
      `Evidence ${decision}.`
    );

  /**
   * One action for a workshop that has nothing yet: institution, three tools,
   * an undertaking in FORMING, two accepted commitments and two work items.
   */
  const openFabricationCell = () =>
    run(
      'starter',
      async () => {
        const org = await pilot.createOrganisation({
          name: 'Kutus Fabrication Cell (DEMO)',
          kind: 'cooperative',
          jurisdiction: 'Kirinyaga County, Kenya',
        });
        const newOrgId = org.organisation.id;
        for (const tool of [
          { name: 'MIG welder 250A', assetType: 'machine', location: 'Bay 2', permittedUse: 'Steel frame welding' },
          { name: 'Plasma cutter', assetType: 'machine', location: 'Bay 2', permittedUse: 'Sheet steel cutting' },
          { name: 'Inspection bench + calipers', assetType: 'instrument', location: 'Bay 1', permittedUse: 'Dimensional inspection' },
        ]) {
          await pilot.createAsset(newOrgId, tool);
        }
        const start = new Date();
        const end = new Date(Date.now() + 21 * 86400000);
        const iso = (d: Date) => d.toISOString().slice(0, 10);
        const und = await pilot.createUndertaking({
          leadOrganisationId: newOrgId,
          title: 'Build 40 school desk frames',
          domain: 'fabrication',
          description: 'Cut, weld, finish and deliver 40 desk frames to a local school.',
          expectedOutcome: '40 accepted frames delivered and signed for by the school.',
          acceptanceConditions: 'Weld penetration inspected; powder coat uniform; dimensions within 2mm.',
          location: 'Kutus, Kirinyaga County',
          plannedStart: iso(start),
          plannedEnd: iso(end),
        });
        const commitment = await pilot.createCommitment(und.id, {
          title: 'Fabricate 40 desk frames',
          quantity: 40,
          unit: 'frame',
          dueDate: iso(end),
          committingOrganisationId: newOrgId,
          acceptanceCriteria: 'All 40 frames pass the inspection bench and are signed for on delivery.',
          deliverable: '40 finished frames',
        });
        await pilot.transitionCommitment(commitment.id, 'accepted');
        await pilot.createWorkItem(und.id, {
          title: 'Cut and weld frame batch 1 (10 frames)',
          commitmentId: commitment.id,
          dueDate: iso(new Date(Date.now() + 7 * 86400000)),
          acceptanceCriteria: 'Square within 2mm; welds inspected.',
        });
        await pilot.createWorkItem(und.id, {
          title: 'Powder coat and cure batch 1',
          commitmentId: commitment.id,
          dueDate: iso(new Date(Date.now() + 10 * 86400000)),
          acceptanceCriteria: 'Uniform finish, no runs.',
        });
        await pilot.transitionUndertaking(und.id, { to: 'forming' });
        await reload(newOrgId, und.id);
      },
      'Fabrication cell opened: institution, tools, work and crew are live.'
    );

  const stage = !orgId ? 1 : !detail?.assets.length ? 2 : !undertakings.length ? 3 : 4;
  const assets = detail?.assets ?? [];
  const allocations = detail?.allocations ?? [];
  const participants = dossier?.participants ?? [];
  const commitments = dossier?.commitments ?? [];
  const workItems = dossier?.workItems ?? [];
  const evidence = dossier?.evidence ?? [];
  const transitions = dossier?.availableTransitions ?? [];

  return (
    <div style={{ overflowY: 'auto', height: '100%', padding: '18px 26px 60px' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 1040 }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <div className="sublime-eyebrow">Onboard · live records</div>
            <h1 style={{ fontSize: 26, margin: '4px 0 2px', letterSpacing: '-0.02em' }}>
              Take a real cell from nothing to work in progress
            </h1>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)', maxWidth: 640 }}>
              Register an institution, its tools, its work and its crew. Every write is bound to your
              session and survives a reload — no client-supplied identity is trusted.
            </p>
          </div>
          <div className="mono" style={{ fontSize: 10, color: 'var(--ink-tertiary)', textAlign: 'right', alignSelf: 'center' }}>
            STEP {String(stage).padStart(2, '0')} / 05
            <div style={{ marginTop: 4 }}>{orgs.length} institution(s) · {undertakings.length} work record(s)</div>
          </div>
        </header>

        {!orgId && (
          <Section
            index="00"
            title="Fast path"
            subtitle="No institution yet. Create the whole cell — institution, three tools, work and crew — in one action."
            action={
              <button className="btn btn-primary" onClick={openFabricationCell} disabled={busy === 'starter'}>
                {busy === 'starter' ? 'Opening cell…' : 'Open a fabrication cell'}
              </button>
            }
          >
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-secondary)' }}>
              This writes real rows: an organisation, three registered tools, an undertaking in FORMING,
              an accepted commitment and two assigned work items. Invite a second organisation to unlock READY.
            </p>
          </Section>
        )}

        {/* 01 INSTITUTION */}
        <Section
          index="01"
          title="Institution"
          subtitle="The legal or informal body that owns tools, commits work and signs for delivery."
          done={Boolean(orgId)}
        >
          {orgs.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {orgs.map((org) => (
                <button
                  key={org.id}
                  className={`persona-pill-btn ${org.id === orgId ? 'active' : ''}`}
                  onClick={() => selectOrg(org.id)}
                  title={`${org.code} · ${org.kind}`}
                >
                  {org.name}
                </button>
              ))}
            </div>
          )}
          {detail && (
            <div className="kv-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
              <div className="kv-cell">
                <div className="kv-label">Registry code</div>
                <div className="kv-val mono">{detail.organisation.code}</div>
              </div>
              <div className="kv-cell">
                <div className="kv-label">Kind</div>
                <div className="kv-val">{detail.organisation.kind.replace(/_/g, ' ')}</div>
              </div>
              <div className="kv-cell">
                <div className="kv-label">Jurisdiction</div>
                <div className="kv-val">{detail.organisation.jurisdiction || '—'}</div>
              </div>
              <div className="kv-cell">
                <div className="kv-label">Your role</div>
                <div className="kv-val">{detail.myRole.replace(/_/g, ' ')}</div>
              </div>
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <Field label="Institution name">
              <input className="input" value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="e.g. Kutus Fabrication Cell" />
            </Field>
            <Field label="Kind">
              <select className="select" value={orgKind} onChange={(e) => setOrgKind(e.target.value)}>
                {ORG_KINDS.map((k) => (
                  <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </Field>
            <Field label="Jurisdiction">
              <input className="input" value={orgJurisdiction} onChange={(e) => setOrgJurisdiction(e.target.value)} placeholder="County, country" />
            </Field>
          </div>
          <div>
            <button className="btn btn-primary" onClick={createOrganisation} disabled={!orgName.trim() || busy === 'org'}>
              {busy === 'org' ? 'Registering…' : 'Register institution'}
            </button>
          </div>
        </Section>

        {/* 02 TOOLS */}
        <Section
          index="02"
          title="Tools & assets"
          subtitle="Registered tools post to the institution's register immediately and can be reserved onto work."
          done={assets.length > 0}
        >
          {assets.length > 0 ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-tertiary)', fontSize: 10.5 }}>
                  <th style={{ padding: '6px 8px' }}>Code</th>
                  <th style={{ padding: '6px 8px' }}>Tool</th>
                  <th style={{ padding: '6px 8px' }}>Location</th>
                  <th style={{ padding: '6px 8px' }}>State</th>
                  <th style={{ padding: '6px 8px' }} />
                </tr>
              </thead>
              <tbody>
                {assets.map((asset) => {
                  const allocation = allocations.find((a) => a.assetId === asset.id);
                  return (
                    <tr key={asset.id} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                      <td className="mono" style={{ padding: '7px 8px', fontSize: 10.5 }}>{asset.code}</td>
                      <td style={{ padding: '7px 8px' }}>
                        {asset.name}
                        {asset.permittedUse && (
                          <div style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>{asset.permittedUse}</div>
                        )}
                      </td>
                      <td style={{ padding: '7px 8px', color: 'var(--ink-secondary)' }}>{asset.location || '—'}</td>
                      <td style={{ padding: '7px 8px' }}>
                        {allocation ? (
                          <span className="mono" style={{ fontSize: 10, color: 'var(--ep-federated)' }}>
                            reserved · {allocation.undertakingCode}
                          </span>
                        ) : (
                          <span className="mono" style={{ fontSize: 10, color: 'var(--ep-verified)' }}>available</span>
                        )}
                      </td>
                      <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                        {!allocation && undId && (
                          <button
                            className="btn btn-sm btn-ghost"
                            onClick={() => reserveAsset(asset.id, asset.name)}
                            disabled={busy === `reserve-${asset.id}`}
                            title="Reserve this tool for the selected undertaking"
                          >
                            Reserve <ArrowRight size={11} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--ink-tertiary)' }}>
              No tools registered yet. A cell without recorded tools cannot be matched to work.
            </p>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <Field label="Tool name">
              <input className="input" value={assetName} onChange={(e) => setAssetName(e.target.value)} placeholder="e.g. MIG welder 250A" />
            </Field>
            <Field label="Type">
              <select className="select" value={assetType} onChange={(e) => setAssetType(e.target.value)}>
                {ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </Field>
            <Field label="Location">
              <input className="input" value={assetLocation} onChange={(e) => setAssetLocation(e.target.value)} placeholder="Bay / site" />
            </Field>
            <Field label="Permitted use">
              <input className="input" value={assetUse} onChange={(e) => setAssetUse(e.target.value)} placeholder="What it may be used for" />
            </Field>
          </div>
          <div>
            <button
              className="btn btn-primary"
              onClick={registerAsset}
              disabled={!orgId || !assetName.trim() || busy === 'asset'}
            >
              {busy === 'asset' ? 'Registering…' : 'Register tool'}
            </button>
          </div>
        </Section>

        {/* 03 WORK */}
        <Section
          index="03"
          title="Work"
          subtitle="An undertaking is the unit of work: lifecycle gates are enforced by the server, not the screen."
          done={undertakings.length > 0}
        >
          {undertakings.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {undertakings.map((u) => (
                <button
                  key={u.id}
                  className={`persona-pill-btn ${u.id === undId ? 'active' : ''}`}
                  onClick={() => selectUndertaking(u.id)}
                  title={`${u.code} · ${String(u.lifecycle).toUpperCase()}`}
                >
                  {u.title}
                </button>
              ))}
            </div>
          )}
          {dossier && (
            <>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="mono" style={{ fontSize: 10, padding: '2px 7px', border: '1px solid var(--border-subtle)' }}>
                  {dossier.code} · {String(dossier.lifecycle).toUpperCase()}
                </span>
                <span className="mono" style={{ fontSize: 10, padding: '2px 7px', border: '1px solid var(--border-subtle)' }}>
                  {dossier.participants.length} org(s)
                </span>
                <span className="mono" style={{ fontSize: 10, padding: '2px 7px', border: '1px solid var(--border-subtle)' }}>
                  {dossier.metrics.commitmentFulfilmentPct}% commitments
                </span>
                <span className="mono" style={{ fontSize: 10, padding: '2px 7px', border: '1px solid var(--border-subtle)' }}>
                  {dossier.metrics.evidenceVerified} verified evidence
                </span>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {transitions.map((t: any) => (
                  <button
                    key={t.to}
                    className="btn btn-sm"
                    disabled={!t.allowed || busy === `und-${t.to}`}
                    title={t.allowed ? `Move to ${t.to}` : t.problems.join(' ')}
                    onClick={() => advance(t.to)}
                  >
                    → {t.to}
                  </button>
                ))}
              </div>
              {transitions.some((t: any) => !t.allowed) && (
                <div style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
                  {transitions
                    .filter((t: any) => !t.allowed)
                    .slice(0, 2)
                    .map((t: any) => (
                      <div key={t.to}>Blocked → {t.to}: {t.problems.join(' ')}</div>
                    ))}
                </div>
              )}
            </>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <Field label="Work title">
              <input className="input" value={undTitle} onChange={(e) => setUndTitle(e.target.value)} placeholder="e.g. Build 40 school desk frames" />
            </Field>
            <Field label="Domain">
              <input className="input" value={undDomain} onChange={(e) => setUndDomain(e.target.value)} placeholder="fabrication" />
            </Field>
            <Field label="Location">
              <input className="input" value={undLocation} onChange={(e) => setUndLocation(e.target.value)} placeholder="Site" />
            </Field>
            <Field label="Planned start">
              <input className="input" type="date" value={undStart} onChange={(e) => setUndStart(e.target.value)} />
            </Field>
            <Field label="Planned end">
              <input className="input" type="date" value={undEnd} onChange={(e) => setUndEnd(e.target.value)} />
            </Field>
          </div>
          <Field label="Expected outcome">
            <input className="input" value={undOutcome} onChange={(e) => setUndOutcome(e.target.value)} placeholder="What acceptance looks like" />
          </Field>
          <Field label="Acceptance conditions">
            <input className="input" value={undAcceptance} onChange={(e) => setUndAcceptance(e.target.value)} placeholder="Measurable conditions for sign-off" />
          </Field>
          <div>
            <button
              className="btn btn-primary"
              onClick={createUndertaking}
              disabled={!orgId || !undTitle.trim() || !undOutcome.trim() || busy === 'und'}
            >
              {busy === 'und' ? 'Opening…' : 'Open work'}
            </button>
          </div>
        </Section>

        {/* 04 CREW */}
        <Section
          index="04"
          title="Crew & commitments"
          subtitle="Invite people, then record what each side will deliver. A commitment is accepted by the receiving side."
          done={commitments.length > 0}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <Field label="Invite by email">
              <input className="input" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="person@example.org" />
            </Field>
            <Field label="Role">
              <select className="select" value={inviteRole} onChange={(e) => setInviteRole(e.target.value)}>
                {ASSIGNABLE_ROLES.map((r) => (
                  <option key={r} value={r}>{r.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </Field>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button className="btn" onClick={inviteMember} disabled={!orgId || !inviteEmail.trim() || busy === 'invite'}>
              <Users size={12} /> {busy === 'invite' ? 'Issuing…' : 'Issue invitation'}
            </button>
            {inviteLink && (
              <>
                <input className="input mono" style={{ flex: 1, minWidth: 220, fontSize: 10.5 }} readOnly value={inviteLink} onFocus={(e) => e.currentTarget.select()} />
                <button className="btn btn-sm btn-ghost" onClick={() => navigator.clipboard?.writeText(inviteLink)}>Copy</button>
              </>
            )}
          </div>
          {inviteLink && (
            <div style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
              Email delivery is not configured. The person signs in with their own account and accepts this link.
            </div>
          )}

          {participants.length > 0 && (
            <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>
              Participants: {participants.map((p: any) => `${p.organisationName} (${p.role})`).join(' · ')}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
            <Field label="Commitment">
              <input className="input" value={comTitle} onChange={(e) => setComTitle(e.target.value)} placeholder="What you will deliver" />
            </Field>
            <Field label="Quantity">
              <input className="input" type="number" min={0} value={comQty} onChange={(e) => setComQty(e.target.value)} />
            </Field>
            <Field label="Unit">
              <input className="input" value={comUnit} onChange={(e) => setComUnit(e.target.value)} placeholder="frame / kg / day" />
            </Field>
            <Field label="Due">
              <input className="input" type="date" value={comDue} onChange={(e) => setComDue(e.target.value)} />
            </Field>
          </div>
          <Field label="Acceptance criteria">
            <input className="input" value={comCriteria} onChange={(e) => setComCriteria(e.target.value)} placeholder="How the receiving side will judge it" />
          </Field>
          <div>
            <button
              className="btn btn-primary"
              onClick={proposeCommitment}
              disabled={!undId || !comTitle.trim() || busy === 'commitment'}
            >
              {busy === 'commitment' ? 'Proposing…' : 'Propose commitment'}
            </button>
          </div>

          {commitments.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-tertiary)', fontSize: 10.5 }}>
                  <th style={{ padding: '6px 8px' }}>Code</th>
                  <th style={{ padding: '6px 8px' }}>Commitment</th>
                  <th style={{ padding: '6px 8px' }}>State</th>
                  <th style={{ padding: '6px 8px' }} />
                </tr>
              </thead>
              <tbody>
                {commitments.map((c: any) => (
                  <tr key={c.id} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                    <td className="mono" style={{ padding: '7px 8px', fontSize: 10.5 }}>{c.code}</td>
                    <td style={{ padding: '7px 8px' }}>
                      {c.title}
                      <div style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                        {c.quantity ? `${c.quantity} ${c.unit} · ` : ''}due {c.dueDate} · {c.verifiedEvidenceCount} verified evidence
                      </div>
                    </td>
                    <td style={{ padding: '7px 8px' }} className="mono">
                      <span style={{ fontSize: 10 }}>{c.status}</span>
                    </td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {c.status === 'proposed' && (
                        <>
                          <button className="btn btn-sm btn-ghost" onClick={() => moveCommitment(c.id, 'accepted')}>Accept</button>
                          <button className="btn btn-sm btn-ghost" onClick={() => moveCommitment(c.id, 'withdrawn')}>Withdraw</button>
                        </>
                      )}
                      {c.status === 'accepted' && (
                        <button className="btn btn-sm btn-ghost" onClick={() => moveCommitment(c.id, 'in_progress')}>Start</button>
                      )}
                      {c.status === 'in_progress' && (
                        <button className="btn btn-sm btn-ghost" onClick={() => moveCommitment(c.id, 'fulfilled')} title="Needs verified evidence">
                          Fulfil
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <Field label="Work item">
              <input className="input" value={workTitle} onChange={(e) => setWorkTitle(e.target.value)} placeholder="A step someone can finish" />
            </Field>
            <Field label="Against commitment">
              <select className="select" value={workCommitmentId} onChange={(e) => setWorkCommitmentId(e.target.value)}>
                <option value="">— none —</option>
                {commitments.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.title}</option>
                ))}
              </select>
            </Field>
          </div>
          <div>
            <button className="btn" onClick={addWorkItem} disabled={!undId || !workTitle.trim() || busy === 'work'}>
              <Wrench size={12} /> {busy === 'work' ? 'Creating…' : 'Add work item'}
            </button>
          </div>

          {workItems.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-tertiary)', fontSize: 10.5 }}>
                  <th style={{ padding: '6px 8px' }}>Code</th>
                  <th style={{ padding: '6px 8px' }}>Work</th>
                  <th style={{ padding: '6px 8px' }}>State</th>
                  <th style={{ padding: '6px 8px' }} />
                </tr>
              </thead>
              <tbody>
                {workItems.map((w: any) => (
                  <tr key={w.id} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                    <td className="mono" style={{ padding: '7px 8px', fontSize: 10.5 }}>{w.code}</td>
                    <td style={{ padding: '7px 8px' }}>
                      {w.title}
                      <div style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>
                        {w.assigneeName ? `assigned to ${w.assigneeName}` : 'unassigned'} · {w.dueDate || 'no due date'}
                      </div>
                    </td>
                    <td className="mono" style={{ padding: '7px 8px', fontSize: 10 }}>{w.status}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {w.status === 'todo' && (
                        <button className="btn btn-sm btn-ghost" onClick={() => moveWorkItem(w.id, 'in_progress')}>Start</button>
                      )}
                      {w.status === 'in_progress' && (
                        <button className="btn btn-sm btn-ghost" onClick={() => moveWorkItem(w.id, 'submitted')}>Submit</button>
                      )}
                      {w.status === 'submitted' && (
                        <button className="btn btn-sm btn-ghost" onClick={() => moveWorkItem(w.id, 'accepted')} title="The assignee cannot accept their own work">
                          Accept
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        {/* 05 EVIDENCE */}
        <Section
          index="05"
          title="Evidence & verification"
          subtitle="Evidence is hash-sealed, versioned and reviewed by someone other than its submitter."
          done={evidence.length > 0}
        >
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <Field label="Evidence type">
              <select className="select" value={evKind} onChange={(e) => setEvKind(e.target.value)}>
                {EVIDENCE_KINDS.map((k) => (
                  <option key={k} value={k}>{k.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </Field>
            <Field label="Against commitment">
              <select className="select" value={evCommitmentId} onChange={(e) => setEvCommitmentId(e.target.value)}>
                <option value="">— none —</option>
                {commitments.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.title}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="What was observed">
            <input className="input" value={evDescription} onChange={(e) => setEvDescription(e.target.value)} placeholder="e.g. Batch 1 welds inspected; 10/10 square within 2mm" />
          </Field>
          <Field label="Reference / detail">
            <textarea className="textarea" rows={2} value={evContent} onChange={(e) => setEvContent(e.target.value)} placeholder="Certificate number, file reference, measurement sheet" />
          </Field>
          <div>
            <button
              className="btn btn-primary"
              onClick={submitEvidence}
              disabled={!undId || !evDescription.trim() || (!evCommitmentId && commitments.length === 0) || busy === 'evidence'}
            >
              <Shield size={12} /> {busy === 'evidence' ? 'Submitting…' : 'Submit evidence'}
            </button>
          </div>

          {evidence.length > 0 && (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--ink-tertiary)', fontSize: 10.5 }}>
                  <th style={{ padding: '6px 8px' }}>Code</th>
                  <th style={{ padding: '6px 8px' }}>Evidence</th>
                  <th style={{ padding: '6px 8px' }}>State</th>
                  <th style={{ padding: '6px 8px' }} />
                </tr>
              </thead>
              <tbody>
                {evidence.map((e: any) => (
                  <tr key={e.id} style={{ borderTop: '1px solid var(--border-hairline)' }}>
                    <td className="mono" style={{ padding: '7px 8px', fontSize: 10.5 }}>{e.code} v{e.version}</td>
                    <td style={{ padding: '7px 8px' }}>
                      {e.description}
                      <div className="mono" style={{ fontSize: 9.5, color: 'var(--ink-tertiary)' }}>
                        {String(e.sha256).slice(0, 16)}… · {e.submittedByName}
                      </div>
                    </td>
                    <td className="mono" style={{ padding: '7px 8px', fontSize: 10 }}>{e.state}</td>
                    <td style={{ padding: '7px 8px', textAlign: 'right' }}>
                      {e.canReview ? (
                        <>
                          <button className="btn btn-sm btn-ghost" onClick={() => reviewEvidence(e.id, 'verified')}>Verify</button>
                          <button className="btn btn-sm btn-ghost" onClick={() => reviewEvidence(e.id, 'rejected')}>Reject</button>
                        </>
                      ) : (
                        <span style={{ fontSize: 10.5, color: 'var(--ink-tertiary)' }}>no review authority</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div style={{ fontSize: 11, color: 'var(--ink-tertiary)' }}>
            Separation of duties is enforced server-side: the submitter cannot verify their own evidence.
            Sign in as another reviewer account to complete the loop.
          </div>
        </Section>
      </div>
    </div>
  );
}
