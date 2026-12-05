import type { ReactNode } from 'react';
import { Chip } from '../operate/ui';

/* ==========================================================================
   Governance definitions are the substance of Studio and Connect. They arrive
   as typed config, so they are read as specification sheets, rule boards and
   tier ladders - never as a JSON pasteboard. The one live object (the AI tier
   policy) shows exactly which freedoms an agent holds, which is the decision a
   reader is actually making.
   ========================================================================== */

export interface SpecRow {
  label: string;
  value: ReactNode;
  mono?: boolean;
}

export function SpecSheet({ rows }: { rows: SpecRow[] }) {
  return (
    <dl className="op-spec">
      {rows.map((row) => (
        <div className="op-spec-row" key={row.label}>
          <dt>{row.label}</dt>
          <dd className={row.mono ? 'mono' : undefined}>{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface SodRule {
  id: string;
  rule: string;
  enforcement: string;
  scope: string;
}

export function RuleBoard({ rules }: { rules: SodRule[] }) {
  return (
    <ol className="op-rules">
      {rules.map((rule) => {
        const hard = rule.enforcement === 'HARD_BLOCK';
        return (
          <li className="op-rule" key={rule.id}>
            <span className="op-rule-id">{rule.id}</span>
            <span className="op-rule-scope">{rule.scope}</span>
            <code className="op-rule-expr">{rule.rule}</code>
            <Chip
              tone={hard ? 'breach' : 'neutral'}
              label={hard ? 'Hard block' : rule.enforcement.replace(/_/g, ' ')}
              plain
            />
          </li>
        );
      })}
    </ol>
  );
}

export interface AiTier {
  allowed?: boolean;
  audit?: string;
  enforcement?: string;
  examples?: string;
}

export type AiTiers = Record<string, AiTier>;

const TIER_ORDER = ['interpret', 'recommend', 'controlled_command', 'restricted'] as const;

const TIER_COPY: Record<string, { name: string; note: string }> = {
  interpret: { name: 'Interpret', note: 'Reads the record' },
  recommend: { name: 'Recommend', note: 'Proposes, never decides' },
  controlled_command: { name: 'Controlled command', note: 'Drafts, a human confirms' },
  restricted: { name: 'Restricted', note: 'Refused by the kernel' },
};

export function TierLadder({
  agentId,
  tiers,
  canPromote,
}: {
  agentId: string;
  tiers: AiTiers;
  canPromote: boolean;
}) {
  return (
    <div>
      <ol className="op-tiers">
        {TIER_ORDER.map((key, index) => {
          const tier = tiers[key] ?? {};
          const allowed = tier.allowed !== false;
          const copy = TIER_COPY[key];
          return (
            <li className="op-tier" data-allowed={allowed} key={key}>
              <span className="op-tier-step">{String(index + 1).padStart(2, '0')}</span>
              <span className="op-tier-name">{copy.name}</span>
              <span className="op-tier-note">{copy.note}</span>
              <span className="op-tier-state">
                {allowed ? (tier.audit === 'logged_with_human_review' ? 'Human review' : 'Logged') : 'Blocked'}
              </span>
              <p className="op-tier-examples">{tier.examples}</p>
            </li>
          );
        })}
      </ol>
      <p className="op-note">
        Agent <span className="mono">{agentId}</span> may not promote its own output to verified
        standing — {canPromote ? 'the promotion flag is set and needs review.' : 'promotion is disabled in the policy.'}
      </p>
    </div>
  );
}

export interface SchemaField {
  key: string;
  type?: string;
  unit?: string;
  required?: boolean;
  values?: string[];
}

export function FieldList({ fields }: { fields?: Array<SchemaField | string> }) {
  const normalized = (fields ?? []).map((field) =>
    typeof field === 'string' ? ({ key: field } as SchemaField) : field
  );
  return (
    <ul className="op-schema">
      {normalized.map((field) => (
        <li className="op-schema-field" key={field.key}>
          <span className="op-schema-key mono">{field.key}</span>
          <span className="op-schema-type">
            {field.type ?? 'string'}
            {field.unit ? ` · ${field.unit}` : ''}
            {field.required ? ' · required' : ''}
          </span>
          {field.values?.length ? (
            <span className="op-schema-values">
              {field.values.map((value) => (
                <Chip key={`${field.key}-${value}`} tone="neutral" label={value.replace(/_/g, ' ')} plain />
              ))}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}