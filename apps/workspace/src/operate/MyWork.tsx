import { useState } from 'react';
import type {
  Actor,
  BootstrapPayload,
  PersonalWorkTemplate,
  Undertaking,
  UndertakingDossier,
} from '../../shared/types';
import { PERSONAL_WORK_TEMPLATES } from '../../shared/types';
import { ChevronRight, Plus } from '../components/icons';
import { HandoverBriefField, UndertakingDetail, type Strata } from './Undertaking';
import { deriveHandover } from './handover';
import {
  Chip,
  Empty,
  FieldFrame,
  FieldMeter,
  Flash,
  Segmented,
  Surface,
  dueLabel,
  money,
  shortDate,
} from './ui';

type Filter = 'all' | 'attention';

function institutionLabel(data: BootstrapPayload, id: string): string {
  const found = data.institutions.find((institution) => institution.id === id);
  return found ? found.name : id.replace('INST-', '');
}

function conditionFor(data: BootstrapPayload, undertaking: Undertaking) {
  const claims = data.claims.filter((claim) => claim.undertakingId === undertaking.id);
  const commitments = data.commitments.filter((commitment) => commitment.undertakingId === undertaking.id);
  const disputed = claims.filter(
    (claim) =>
      claim.assuranceState === 'contested' ||
      claim.reviewDisposition === 'challenged' ||
      claim.assuranceState === 'rejected'
  ).length;
  const overdue = commitments.filter((commitment) => {
    if (commitment.obligationState === 'fulfilled' || commitment.obligationState === 'discharged') return false;
    return new Date(commitment.dueDate).getTime() < Date.now();
  }).length;
  const due = commitments
    .filter((commitment) => commitment.obligationState !== 'fulfilled' && commitment.obligationState !== 'discharged')
    .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())[0];
  return { claims, commitments, disputed, overdue, due, needsAttention: disputed > 0 || overdue > 0 };
}

export function MyWorkSurface({
  data,
  selectedId,
  onSelect,
  onClear,
  backLabel,
  dossier,
  dossierLoading,
  dossierError,
  onRetryDossier,
  actor,
  initialStrata,
  onDeclareBaseline,
  onCreatePersonal,
  pickerOpen,
  onTogglePicker,
  lastCreatedTemplateId,
}: {
  data: BootstrapPayload;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
  backLabel?: string;
  dossier: UndertakingDossier | null;
  dossierLoading: boolean;
  dossierError: string | null;
  onRetryDossier: () => void;
  actor: Actor;
  initialStrata?: Strata;
  onDeclareBaseline?: (
    undertakingId: string,
    input: { capability: string; asset: string; need: string }
  ) => Promise<void>;
  /** Opens a personal undertaking from one of the five templates. */
  onCreatePersonal?: (payload: {
    templateId: string;
    title: string;
    description: string;
  }) => Promise<void>;
  /** The template picker is open (set by the Today "Start something new" CTA). */
  pickerOpen?: boolean;
  onTogglePicker?: (open: boolean) => void;
  /** The template the reader last opened work from; shown on its Handover. */
  lastCreatedTemplateId?: string | null;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [creating, setCreating] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [flashTone, setFlashTone] = useState<'ok' | 'error'>('ok');
  // Which template the reader is naming work for; null is "Start blank".
  const [activeTemplateId, setActiveTemplateId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  // The picker shows when the reader opens it, when Today deep-links here with
  // it up, or when there is still no work at all, so the empty state is an
  // entry point rather than a dead end.
  const isPickerOpen =
    pickerOpen || activeTemplateId !== null || creating || data.undertakings.length === 0;

  async function submitCreate() {
    if (!onCreatePersonal || creating) return;
    setCreating(true);
    setFlash(null);
    try {
      await onCreatePersonal({
        templateId: activeTemplateId ?? '',
        title: formTitle,
        description: formDescription,
      });
      setFormTitle('');
      setFormDescription('');
      setActiveTemplateId(null);
      onTogglePicker?.(false);
      setFlash('Work opened. It is waiting on your baseline declaration.');
      setFlashTone('ok');
    } catch (error) {
      setFlash(error instanceof Error ? error.message : 'The kernel refused the write.');
      setFlashTone('error');
    } finally {
      setCreating(false);
    }
  }

  function openPickerFor(templateId: string | null) {
    setActiveTemplateId(templateId);
    setFormTitle('');
    setFormDescription('');
    onTogglePicker?.(true);
  }

  if (selectedId) {
    return (
      <UndertakingDetail
        dossier={dossier}
        loading={dossierLoading}
        error={dossierError}
        onBack={onClear}
        backLabel={backLabel}
        onRetry={onRetryDossier}
        actor={actor}
        initialStrata={initialStrata}
        onDeclare={
          onDeclareBaseline && selectedId
            ? (input) => onDeclareBaseline(selectedId, input)
            : undefined
        }
        templateId={lastCreatedTemplateId}
        /* The brief resolves names here: the label set lives on the bootstrap
           read, and the brief only needs readable names. */
        handoverExtra={
          dossier ? (
            <HandoverBriefField
              buildBrief={(recipient) => {
                // The dossier does not carry the label set, so names resolve
                // from the bootstrap read the list already holds.
                const nameOf = (id: string) =>
                  data.institutions.find((institution) => institution.id === id)?.name ??
                  data.actors.find((entry) => entry.id === id)?.name ??
                  id;
                const handover = deriveHandover(dossier, nameOf, lastCreatedTemplateId);
                return [
                  recipient
                    ? 'Handover brief for ' + recipient + ' · ' + dossier.undertaking.code
                    : 'Handover brief · ' + dossier.undertaking.code,
                  '',
                  handover.text,
                ].join('\n');
              }}
            />
          ) : null
        }
      />
    );
  }

  const scoped = data.undertakings.map((undertaking) => ({
    undertaking,
    condition: conditionFor(data, undertaking),
  }));
  const attention = scoped.filter((entry) => entry.condition.needsAttention);
  const visible = filter === 'attention' ? attention : scoped;
  const envelope = data.undertakings.reduce(
    (total, undertaking) => total + (undertaking.budgetRedacted ? 0 : undertaking.budgetEnvelopeKes ?? 0),
    0
  );

  const lead =
    data.undertakings.length +
    (data.undertakings.length === 1 ? ' undertaking is' : ' undertakings are') +
    ' in your scope, holding ' + money(envelope) + ' in authorised envelopes. ' +
    (attention.length > 0
      ? attention.length === 1
        ? 'One of them needs attention before it can close.'
        : attention.length + ' of them need attention before they can close.'
      : data.undertakings.length === 1
        ? 'It is not blocked.'
        : 'None of them are blocked.');

  return (
    <Surface
      eyebrow={<span>{data.currentInstitution.name}</span>}
      title="My work"
      lead={lead}
      aside={
        <>
          <span className="op-aside-line">{attention.length} need attention</span>
          <span className="op-aside-line">{data.sovereigntyStats.activeScopeLabel}</span>
        </>
      }
    >
      <div className="op-toolbar">
        <Segmented
          label="Filter undertakings"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All (' + scoped.length + ')' },
            { value: 'attention', label: 'Needs attention (' + attention.length + ')' },
          ]}
        />
        <span className="op-section-meta">{data.claims.length} claims · {data.commitments.length} commitments</span>
        {onCreatePersonal ? (
          <button
            className="op-btn"
            data-variant="forest"
            type="button"
            onClick={() => openPickerFor(null)}
          >
            <Plus size={12} aria-hidden="true" />
            New
          </button>
        ) : null}
      </div>

      {isPickerOpen ? (
        <NewWorkForm
          open={isPickerOpen}
          selectedTemplate={activeTemplateId ? PERSONAL_WORK_TEMPLATES.find((t) => t.id === activeTemplateId) ?? null : null}
          onSelectTemplate={openPickerFor}
          title={formTitle}
          description={formDescription}
          onTitle={(value) => setFormTitle(value)}
          onDescription={(value) => setFormDescription(value)}
          submitting={creating}
          onSubmit={() => void submitCreate()}
          onCancel={() => {
            setActiveTemplateId(null);
            onTogglePicker?.(false);
          }}
        />
      ) : null}

      {flash ? <Flash message={flash} tone={flashTone} /> : null}

      {visible.length === 0 && data.undertakings.length > 0 ? (
        <Empty
          title={filter === 'attention' ? 'Nothing is blocked.' : 'No undertakings in your scope yet.'}
          hint={
            filter === 'attention'
              ? 'Every claim here has evidence, and every commitment is inside its window.'
              : 'When an institution authorises work you can see, it appears here with its obligations.'
          }
        />
      ) : null}

      {visible.length > 0 ? (
        <div className="op-rows" style={{ marginTop: 8 }}>
          {visible.map(({ undertaking, condition }) => (
            <button
              className="op-und"
              key={undertaking.id}
              type="button"
              aria-current={selectedId === undertaking.id}
              onClick={() => onSelect(undertaking.id)}
            >
              <span>
                <span className="op-und-code">{undertaking.code}</span>
                <span className="op-und-title">{undertaking.title}</span>
                <span className="op-und-sub">
                  {undertaking.currentStage.replace(/_/g, ' ')} · lead {institutionLabel(data, undertaking.leadInstitutionId)}
                </span>
                <span className="op-und-chips">
                  <Chip state={undertaking.obligationState} />
                  <Chip state={undertaking.assuranceState} />
                  {condition.disputed > 0 ? (
                    <Chip
                      label={condition.disputed + (condition.disputed === 1 ? ' claim contested' : ' claims contested')}
                      tone="breach"
                    />
                  ) : null}
                  {condition.overdue > 0 ? (
                    <Chip label={condition.overdue + ' overdue'} tone="breach" />
                  ) : null}
                </span>
              </span>
              <span className="op-und-side">
                <span className="op-und-amount">
                  {money(undertaking.budgetEnvelopeKes, undertaking.budgetRedacted)}
                </span>
                <span className="op-meta">
                  {condition.due ? dueLabel(condition.due.dueDate) : 'No open due date'}
                </span>
                <span className="op-meta">Updated {shortDate(undertaking.updatedAt)}</span>
                <span className="op-row-action">
                  Open dossier
                  <ChevronRight size={11} aria-hidden="true" />
                </span>
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </Surface>
  );
}

/**
 * The entry for a person with no external institution: name the work, in your
 * own words, by picking one of the five templates (or Start blank). The
 * template's acceptance criteria become the bar the new undertaking must clear;
 * its first action is the very next thing the holder does. Nothing here is
 * mocked — submitting is a governed write.
 */
function NewWorkForm({
  open,
  selectedTemplate,
  onSelectTemplate,
  title,
  description,
  onTitle,
  onDescription,
  submitting,
  onSubmit,
  onCancel,
}: {
  open: boolean;
  selectedTemplate: PersonalWorkTemplate | null;
  onSelectTemplate: (templateId: string | null) => void;
  title: string;
  description: string;
  onTitle: (value: string) => void;
  onDescription: (value: string) => void;
  submitting: boolean;
  onSubmit: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  const blank = selectedTemplate === null && !title.trim() && !description.trim();
  return (
    <div className="op-new-work">
      <div className="op-new-work-head">
        <h2 className="op-section-title">Open work in your own name</h2>
        <p className="op-empty-hint">
          Pick how you are setting about it. The template's acceptance criteria become the bar the work must
          clear, and its first action is the very next thing you do.
        </p>
      </div>

      <div className="op-template-grid">
        {PERSONAL_WORK_TEMPLATES.map((template) => (
          <button
            key={template.id}
            type="button"
            className="op-template-card"
            data-selected={selectedTemplate?.id === template.id}
            aria-pressed={selectedTemplate?.id === template.id}
            onClick={() => onSelectTemplate(template.id)}
          >
            <span className="op-template-name">{template.name}</span>
            <span className="op-template-prompt">{template.openingPrompt}</span>
            <span className="op-template-foot">{template.acceptanceCriteria.length} things to clear</span>
          </button>
        ))}
        <button
          type="button"
          className="op-template-card"
          data-selected={blank}
          aria-pressed={blank}
          onClick={() => onSelectTemplate(null)}
        >
          <span className="op-template-name">Start blank</span>
          <span className="op-template-prompt">No template. Name the work, and set its own bar.</span>
          <span className="op-template-foot">You define the criteria</span>
        </button>
      </div>

      <div className="op-new-work-form">
        <FieldFrame
          label="What is this work, in your own words?"
          hint="The title the record will carry. Name the thing, not the ambition."
        >
          <input
            className="op-input"
            type="text"
            value={title}
            placeholder="e.g. Find out why the north gate jams on wet days"
            onChange={(event) => onTitle(event.target.value)}
            autoFocus
            maxLength={120}
          />
        </FieldFrame>
        <FieldFrame
          label={
            selectedTemplate
              ? `${selectedTemplate.name} — what you are setting out to do`
              : 'What are you setting out to do?'
          }
          hint="A sentence or two. This is the purpose a successor reads first."
        >
          <textarea
            className="op-input"
            rows={3}
            value={description}
            placeholder={selectedTemplate ? selectedTemplate.openingPrompt : 'A sentence or two on the shape of the work.'}
            onChange={(event) => onDescription(event.target.value)}
          />
          <FieldMeter value={description} min={10} />
        </FieldFrame>

        {selectedTemplate ? (
          <div className="op-template-preview">
            <span className="op-field-label">This work must clear</span>
            <ul className="op-criteria-list">
              {selectedTemplate.acceptanceCriteria.map((criterion) => (
                <li key={criterion.id}>{criterion.label}</li>
              ))}
            </ul>
            <p className="op-first-action">
              <span className="op-first-action-label">First step</span>
              {selectedTemplate.firstAction}
            </p>
          </div>
        ) : null}

        <div className="op-new-work-actions">
          <span className="op-section-meta">
            {selectedTemplate
              ? 'Opens at Declare · ' + (selectedTemplate.acceptanceCriteria.length + ' criteria') +
                ' · first step: ' + selectedTemplate.firstAction
              : 'Opens at Declare · no template criteria'}
          </span>
          <button className="op-btn" type="button" onClick={onCancel}>
            Back
          </button>
          <button
            className="op-btn"
            data-variant="primary"
            type="button"
            disabled={submitting || title.trim().length < 3 || description.trim().length < 10}
            onClick={onSubmit}
          >
            {submitting ? 'Opening…' : 'Open this work'}
          </button>
        </div>
      </div>
    </div>
  );
}
