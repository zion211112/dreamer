/**
 * The agent deck: a workspace assistant that answers from real reads and can
 * navigate, but acts only through an explicit allow-list of tools.
 *
 * Three rules are structural, not stylistic:
 *
 *  - The model never receives a database handle, a query, or a free-form
 *    command name. It picks one of AGENT_TOOLS by name; the server validates
 *    the arguments and the authority.
 *  - The tool does NOT run as the signed-in person. It runs as the agent, under
 *    a delegation that person made explicitly, and every call passes the gate in
 *    `agentIdentity.ts`. Signing in is not consent to be acted for.
 *  - The provider key lives in this process and never reaches the client.
 *    A browser holding it would let anyone spend the deployment's quota.
 *
 * A writing tool is consequential by construction: it changes a record other
 * people rely on, so a named human confirms that exact call first. There is no
 * configuration that lets the model write on its own say-so.
 */
import type { KernelStore } from './db/kernel/store.js';
import {
  AGENT_TOOLS,
  AgentRefusal,
  agentTool,
  resolveAgentAuthority,
  runAgentTool,
  type AgentToolId,
} from './agentIdentity.js';

export type AgentErrorCode =
  | 'AGENT_NOT_CONFIGURED'
  | 'AGENT_PROVIDER_REJECTED'
  | 'AGENT_TOOL_REFUSED'
  | 'AGENT_NO_MESSAGE'
  | 'AGENT_REVOKED';

export class AgentError extends Error {
  constructor(
    readonly code: AgentErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'AgentError';
  }
}

export interface AgentConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/** Reads the deployment config. Returns null rather than throwing at boot. */
export function agentConfigFromEnv(env: NodeJS.ProcessEnv): AgentConfig | null {
  const apiKey = env.APT_AGENT_API_KEY?.trim();
  const baseUrl = env.APT_AGENT_BASE_URL?.trim();
  if (!apiKey || !baseUrl) return null;
  return {
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model: env.APT_AGENT_MODEL?.trim() || 'gpt-4o-mini',
  };
}

export interface AgentIdentity {
  personId: string;
  actorId: string;
  displayName: string;
}

export interface AgentTurn {
  role: 'user' | 'assistant';
  text: string;
}

const WORKSPACE_AREAS = ['today', 'work', 'network', 'community', 'records'] as const;
type WorkspaceArea = (typeof WORKSPACE_AREAS)[number];

const TOOL_NAMES = AGENT_TOOLS.map((tool) => tool.id);
type ToolName = AgentToolId;

const TOOL_SCHEMAS = [
  {
    type: 'function',
    function: {
      name: 'go_to_workspace_area',
      description: 'Move the person to one workspace area. Use only when they asked to go somewhere.',
      parameters: {
        type: 'object',
        properties: { area: { type: 'string', enum: [...WORKSPACE_AREAS] } },
        required: ['area'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_my_desk',
      description: 'The undertakings this organisation has on its desk, newest first.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_my_records',
      description: 'The knowledge records this organisation can read, newest first.',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'log_activity_note',
      description:
        'Propose a field activity note for an undertaking. This changes a record other people rely on, so the person must confirm it before it is written. Propose it; do not claim it was recorded until a tool result says so.',
      parameters: {
        type: 'object',
        properties: {
          undertakingId: { type: 'string', description: 'The undertaking the note belongs to.' },
          summary: { type: 'string', description: 'What was observed, in plain prose.' },
          activityType: { type: 'string', description: 'A short kind, e.g. note, inspection, measurement.' },
        },
        required: ['undertakingId', 'summary'],
      },
    },
  },
];

export interface AgentReply {
  text: string;
  /** Navigation the client should perform. The server decides; the client obeys. */
  navigateTo: WorkspaceArea | null;
  /** Which tools actually ran, so the UI can say plainly what it touched. */
  toolsUsed: string[];
  /** Tools the gate refused. Shown as a refusal, never silently dropped. */
  refusals: string[];
  model: string;
}

interface ProviderToolCall {
  id: string;
  type?: string;
  function?: { name?: string; arguments?: string };
}

interface ProviderMessage {
  role: string;
  content: string | null;
  tool_calls?: ProviderToolCall[];
  tool_call_id?: string;
}

/**
 * One tool call, through the single gate.
 *
 * The earlier version of this function queried the kernel directly with the
 * signed-in person's actor id, so the model's choice was the only check between
 * a prompt and a person's full authority. Here the agent is resolved as its own
 * actor, the delegation is checked, the tool is checked, and a consequential
 * call is refused unless a human already confirmed that exact call.
 */
async function runTool(
  db: KernelStore,
  subject: AgentSubject,
  name: ToolName,
  args: Record<string, unknown>,
): Promise<{ result: unknown; navigateTo: WorkspaceArea | null; refusal?: string }> {
  if (!agentTool(name)) {
    return { result: { error: 'tool not available' }, navigateTo: null };
  }
  try {
    const authority = await resolveAgentAuthority(db, {
      agentId: subject.agentId,
      personId: subject.personId,
      organisationId: subject.organisationId,
      toolId: name,
    });
    if (name === 'go_to_workspace_area') {
      const area = String(args.area ?? '');
      if (!(WORKSPACE_AREAS as readonly string[]).includes(area)) {
        return { result: { error: 'that is not a workspace area' }, navigateTo: null };
      }
      return { result: { movedTo: area }, navigateTo: area as WorkspaceArea };
    }
    const ran = await runAgentTool(db, authority, { ...args, model: subject.model });
    return { result: ran.result, navigateTo: null };
  } catch (err) {
    if (err instanceof AgentRefusal) {
      // A refusal is the answer. The model is told plainly so it can say what
      // the person has to do, rather than pretending the action happened.
      return { result: { refused: err.code, reason: err.message }, navigateTo: null, refusal: err.code };
    }
    const message = err instanceof Error ? err.message : 'the tool failed';
    return { result: { error: message }, navigateTo: null };
  }
}

/**
 * Who the turn is for. The person is the principal; the agent is the actor.
 * Neither is inferred from the other.
 */
export interface AgentSubject {
  agentId: string;
  personId: string;
  organisationId: string;
  model?: string;
}

const SYSTEM_PROMPT = [
  'You are the workspace assistant inside APT-LABS, a records system used by real organisations.',
  'Answer only from what the tools return. If a tool returns nothing, say so plainly.',
  'Never invent a number, a name, a date or a record id. Never claim an action was taken unless a tool took it.',
  'You act as an agent, not as the person you are speaking to: you hold only the tools they delegated to you.',
  'If a tool is refused, say plainly which permission is missing and that the person must do it themselves.',
  'You cannot spend money, change membership or record a decision: say it needs the person to do it in the workspace.',
  'Answer in two or three sentences of plain prose. No markdown, no long lists.',
].join(' ');

/**
 * One turn. The provider is called once with the tool list; if it asks for
 * tools, they run and a single follow-up call writes the answer. Depth is
 * capped at ONE round on purpose: an unbounded loop is an unbounded bill.
 */
export async function runAgentTurn(
  db: KernelStore,
  config: AgentConfig,
  subject: AgentSubject,
  history: AgentTurn[],
  message: string,
): Promise<AgentReply> {
  const text = String(message ?? '').trim();
  if (!text) throw new AgentError('AGENT_NO_MESSAGE', 400, 'Ask something first.');

  const messages: ProviderMessage[] = [
    { role: 'system', content: SYSTEM_PROMPT },
    ...history.slice(-8).map((turn) => ({ role: turn.role, content: turn.text })),
    { role: 'user', content: text },
  ];

  const callProvider = async (payload: ProviderMessage[]) => {
    const response = await fetch(config.baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + config.apiKey },
      body: JSON.stringify({
        model: config.model,
        messages: payload,
        tools: TOOL_SCHEMAS,
        tool_choice: 'auto',
        temperature: 0.2,
        max_tokens: 600,
      }),
    });
    if (!response.ok) {
      // The provider body can echo the key back, so it is never forwarded.
      throw new AgentError(
        'AGENT_PROVIDER_REJECTED',
        502,
        'The model provider refused the request (' + response.status + ').',
      );
    }
    const body = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null; tool_calls?: ProviderToolCall[] } }>;
    };
    const choice = body.choices?.[0]?.message;
    return { content: choice?.content ?? '', toolCalls: choice?.tool_calls ?? [] };
  };

  const toolsUsed: string[] = [];
  const refusals: string[] = [];
  let navigateTo: WorkspaceArea | null = null;

  const first = await callProvider(messages);
  if (first.toolCalls.length > 0) {
    messages.push({ role: 'assistant', content: first.content, tool_calls: first.toolCalls });
    for (const call of first.toolCalls) {
      const name = String(call.function?.name ?? '');
      if (!(TOOL_NAMES as readonly string[]).includes(name)) {
        messages.push({ role: 'tool', tool_call_id: call.id, content: '{"error":"tool not available"}' });
        continue;
      }
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments ?? '{}') as Record<string, unknown>;
      } catch {
        messages.push({ role: 'tool', tool_call_id: call.id, content: '{"error":"arguments were not JSON"}' });
        continue;
      }
      const ran = await runTool(db, { ...subject, model: config.model }, name as ToolName, args);
      // A refused call is not a used tool. Saying otherwise would let the
      // transcript imply the agent did something it was not allowed to do.
      if (ran.refusal) refusals.push(ran.refusal);
      else toolsUsed.push(name);
      if (ran.navigateTo) navigateTo = ran.navigateTo;
      messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(ran.result) });
    }
  }

  const answer = first.toolCalls.length > 0 ? await callProvider(messages) : first;
  return {
    text: answer.content.trim() || 'I read the record but could not put it into words. It is still in the panel.',
    navigateTo,
    toolsUsed,
    refusals,
    model: config.model,
  };
}
