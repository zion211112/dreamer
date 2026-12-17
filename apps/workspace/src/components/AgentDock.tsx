import { useCallback, useEffect, useRef, useState } from 'react';
import type { BootstrapPayload } from '../../shared/types';
import type { OperateModule } from '../operate/OperateSurface';
import { api } from '../api';
import { ArrowRight, Cpu, X } from './icons';

interface AgentMsg {
  id: number;
  from: 'user' | 'agent';
  text: string;
}

/**
 * The assistant deck: a working thread that grounds replies in the live
 * session. With a configured model provider it asks the model; until there is
 * one it answers from the payload it already holds and says so — it never
 * pretends to have asked a model. Navigation is the shell's to perform; the
 * deck only asks for it.
 */
export function AgentDock({
  data,
  moduleTitle,
  onNavigate,
  onClose,
}: {
  data: BootstrapPayload | null;
  /** The shell's title for the module the reader is in, for grounded replies. */
  moduleTitle: string;
  onNavigate: (module: OperateModule) => void;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<AgentMsg[]>([
    {
      id: 1,
      from: 'agent',
      text: 'Ask about your work, records, or people — or tell me what to do next.',
    },
  ]);
  const [draft, setDraft] = useState('');
  const msgSeq = useRef(1);
  // The thread is the only place a reply can be read; it opens itself when the
  // deck answers, and the reader closes it like any other panel.
  const [threadOpen, setThreadOpen] = useState(false);

  // Whether a model provider is configured for this deployment. The deck is
  // mounted only inside a signed-in workspace, so asking on mount is the
  // session-scoped question it always was.
  const [online, setOnline] = useState<boolean | null>(null);
  const [thinking, setThinking] = useState(false);

  useEffect(() => {
    api
      .agentConfig()
      .then((config) => setOnline(config.configured))
      .catch(() => setOnline(false));
  }, []);

  const replyFromAgent = useCallback(
    (input: string, ctx: { actor: string; module: string; openWork: number; records: number; openOpps: number }) => {
      const t = input.toLowerCase();
      const nav = (m: OperateModule, steer = '') => {
        onNavigate(m);
        return steer;
      };
      if (/\b(work|undertak|task|open|queue|desk|today)\b/.test(t)) {
        return nav(
          'work',
          `You have ${ctx.openWork} open item${ctx.openWork === 1 ? '' : 's'} on your desk right now. I've switched to My work — press J/K to step through them, or tell me which one to open.`
        );
      }
      if (/\b(record|note|knowledge|learn|entry|capture)\b/.test(t)) {
        return nav(
          'records',
          `Records holds ${ctx.records} captured item${ctx.records === 1 ? '' : 's'} for you. I've opened Records — you can add a new record there.`
        );
      }
      if (/\b(network|graph|capacity|connect|relationship|who knows|supplier|facility|workshop)\b/.test(t)) {
        return nav(
          'network',
          'Network is the relationship and capacity lens. I have opened it on Explore — pick an entity to read its standing, its connections and what you may do next. A capability match there means possibly relevant, nothing stronger.'
        );
      }
      if (/\b(people|team|member|who|partner|community|opportunity|idea)\b/.test(t)) {
        return nav(
          'community',
          `Community surfaces ${ctx.openOpps} open opportunit${ctx.openOpps === 1 ? 'y' : 'ies'} across your organisations. I've opened it — switch between People, Opportunities and Knowledge with the tabs.`
        );
      }
      if (/\b(what|who|status|where|how)\b/.test(t)) {
        return `As ${ctx.actor}, you're in ${ctx.module}. ${ctx.openWork} open item${ctx.openWork === 1 ? '' : 's'} on your desk and ${ctx.records} record${ctx.records === 1 ? '' : 's'} in Records. Tell me where to focus and I'll move there.`;
      }
      return `Got it. I can steer you across Today, My work, Community and Records, or open a specific item. Say "my open work" to see your desk, "add a record" to capture something, or "who's in the network" for people.`;
    },
    [onNavigate]
  );

  const sendMessage = useCallback(async () => {
    const text = draft.trim();
    if (!text || thinking) return;
    const seq = () => {
      msgSeq.current += 1;
      return msgSeq.current;
    };
    const userMsg: AgentMsg = { id: seq(), from: 'user', text };
    setMessages((m) => [...m, userMsg].slice(-24));
    setDraft('');

    const ctx = {
      actor: data?.currentActor?.name ?? 'you',
      module: moduleTitle,
      openWork: data?.undertakings?.length ?? 0,
      records: data?.knowledge?.length ?? 0,
      openOpps: data?.human?.opportunities?.filter((o) => o.status === 'open').length ?? 0,
    };

    if (!online) {
      const reply = replyFromAgent(text, ctx);
      setMessages((m) => [...m, { id: seq(), from: 'agent' as const, text: reply }].slice(-24));
      setThreadOpen(true);
      return;
    }

    setThinking(true);
    try {
      const history = messages
        .filter((m) => m.id !== 1)
        .slice(-8)
        .map((m) => ({ role: m.from === 'user' ? ('user' as const) : ('assistant' as const), text: m.text }));
      const reply = await api.agentAsk(text, history);
      if (reply.navigateTo) onNavigate(reply.navigateTo as OperateModule);
      const touched = reply.toolsUsed.length ? `  ·  read ${reply.toolsUsed.join(', ')}` : '';
      setMessages((m) =>
        [...m, { id: seq(), from: 'agent' as const, text: reply.text + touched }].slice(-24)
      );
      setThreadOpen(true);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'the provider did not answer';
      setMessages((m) =>
        [...m, { id: seq(), from: 'agent' as const, text: `I could not reach the model. ${reason}` }].slice(-24)
      );
      setThreadOpen(true);
    } finally {
      setThinking(false);
    }
  }, [draft, thinking, online, messages, data, moduleTitle, replyFromAgent, onNavigate]);

  return (
    <div className="agent-rail" role="region" aria-label="Assistant" aria-busy={thinking}>
      {threadOpen ? (
        <div className="agent-thread" role="log" aria-label="Assistant replies">
          <div className="agent-thread-head">
            <span className="agent-thread-title">
              {online === null ? 'Checking the provider…' : online ? 'Assistant' : 'Assistant · offline guidance'}
            </span>
            <button
              type="button"
              className="agent-thread-close"
              onClick={() => setThreadOpen(false)}
              aria-label="Close replies"
              title="Close"
            >
              <X size={11} />
            </button>
          </div>
          <ol className="agent-thread-list">
            {messages.slice(-8).map((m) => (
              <li key={m.id} className={m.from === 'agent' ? 'agent-thread-agent' : 'agent-thread-user'}>
                {m.text}
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      <div className="agent-rail-row">
        <Cpu size={13} strokeWidth={1.6} className="agent-rail-icon" />
        <div className="agent-rail-composer">
          <input
            className="agent-rail-input"
            aria-label="Message assistant"
            placeholder="Ask about work, records, people…"
            title="Ask about your work, records, or people"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void sendMessage();
              }
            }}
          />
          <button
            className="agent-rail-send"
            aria-label="Send"
            title="Send"
            onClick={() => void sendMessage()}
            disabled={!draft.trim()}
          >
            <ArrowRight size={13} strokeWidth={2} />
          </button>
        </div>
        <button className="agent-rail-close" onClick={onClose} aria-label="Close Assistant" title="Close">
          <X size={12} />
        </button>
      </div>
    </div>
  );
}