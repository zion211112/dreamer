import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  Actor,
  BootstrapPayload,
  TodayItem,
  TodayPayload,
  UndertakingDossier,
} from '../../shared/types';
import { api } from '../api';
import { CommunitySurface } from './Community';
import { MyWorkSurface } from './MyWork';
import { NetworkSurface } from './Network';
import type { Strata } from './Undertaking';
import { RecordsSurface, type RecordsLens } from './Records';
import { TodaySurface } from './Today';
import WalletSurface from './Wallet';

export type OperateModule = 'today' | 'work' | 'community' | 'records' | 'network' | 'wallet';

/**
 * Owns the reads the four surfaces share. Today and the dossier are fetched at
 * the session actor's scope; the surfaces themselves only decide how to show
 * what came back. A governed write refreshes both, because a ledger that does
 * not visibly react to a write is a screenshot.
 */
export function OperateSurface({
  data,
  module,
  theme,
  onNavigate,
  onRefresh,
  notify,
  focusUndertakingId,
  onFocusConsumed,
  onDossierChange,
}: {
  data: BootstrapPayload;
  module: OperateModule;
  /** The active theme, so the graph canvas can re-skin with the instrument. */
  theme: 'slate' | 'mineral';
  onNavigate: (module: OperateModule) => void;
  onRefresh: () => Promise<void> | void;
  notify: (message: string, tone?: 'ok' | 'error') => void;
  focusUndertakingId?: string | null;
  onFocusConsumed?: () => void;
  /** The dossier currently open, or null when the reader is back on the list. */
  onDossierChange?: (undertakingId: string | null) => void;
}) {
  const actor: Actor = data.currentActor;
  const [today, setToday] = useState<TodayPayload | null>(null);
  const [todayLoading, setTodayLoading] = useState(true);
  const [todayError, setTodayError] = useState<string | null>(null);
  // Only the newest read may settle the surface. A slower earlier answer is
  // dropped, so a refresh racing a retry can never overwrite newer records.
  const todayRequest = useRef(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focusStrata, setFocusStrata] = useState<Strata | undefined>(undefined);
  // The template picker lives open on My Work until the reader picks one; the
  // Today "Start something new" CTA deep-links here with the picker already up.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [lastCreatedTemplateId, setLastCreatedTemplateId] = useState<string | null>(null);
  const [dossierOrigin, setDossierOrigin] = useState<'today' | 'work' | 'records'>('work');
  const [dossier, setDossier] = useState<UndertakingDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const [recordsLens, setRecordsLens] = useState<RecordsLens | undefined>(undefined);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [flashTone, setFlashTone] = useState<'ok' | 'error'>('ok');

  const loadToday = useCallback(async () => {
    const seq = ++todayRequest.current;
    setTodayLoading(true);
    setTodayError(null);
    try {
      const payload = await api.today();
      if (seq !== todayRequest.current) return;
      setToday(payload);
    } catch (error) {
      if (seq !== todayRequest.current) return;
      setTodayError(error instanceof Error ? error.message : 'Could not read the register.');
    } finally {
      if (seq === todayRequest.current) setTodayLoading(false);
    }
  }, []);

  const loadDossier = useCallback(async (id: string) => {
    setDossierLoading(true);
    setDossierError(null);
    try {
      setDossier(await api.getUndertaking(id, actor.id));
    } catch (error) {
      setDossierError(error instanceof Error ? error.message : 'Could not open the dossier.');
    } finally {
      setDossierLoading(false);
    }
  }, [actor.id]);

  useEffect(() => {
    void loadToday();
  }, [loadToday, data]);

  // Liveness: while Today is on screen, re-read on return and every 30s. The
  // last good payload stays visible during a refresh and survives a failure.
  useEffect(() => {
    if (module !== 'today') return;
    const refresh = () => {
      if (document.visibilityState === 'visible') void loadToday();
    };
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [module, loadToday]);

  // A read still in flight at unmount must not set state afterwards.
  useEffect(() => () => {
    todayRequest.current += 1;
  }, []);

  useEffect(() => {
    if (selectedId) void loadDossier(selectedId);
  }, [selectedId, loadDossier]);

  // The shell mirrors this into the address so a dossier can be linked to.
  useEffect(() => {
    onDossierChange?.(selectedId);
  }, [selectedId, onDossierChange]);

  // Another surface can ask to open a dossier by id; consume it once.
  useEffect(() => {
    if (!focusUndertakingId) return;
    setFocusStrata(undefined);
    setDossierOrigin('work');
    setSelectedId(focusUndertakingId);
    onFocusConsumed?.();
  }, [focusUndertakingId, onFocusConsumed]);

  // The server decides where a row leads, because only the server knows which
  // lens (or which dossier stratum) can actually explain the item. The client
  // follows that instruction instead of re-deriving a route from the item kind.
  function openItem(item: TodayItem) {
    const target = item.target;
    // A stale server (or a cached payload from before routes were explicit)
    // leaves the row unopenable rather than guessing a destination.
    if (!target) return;
    switch (target.surface) {
      case 'work': {
        if (!target.undertakingId) return;
        setFocusStrata(target.stratum ?? undefined);
        setDossierOrigin('today');
        setSelectedId(target.undertakingId);
        onNavigate('work');
        return;
      }
      case 'records': {
        setRecordsLens(target.lens ?? 'ledger');
        onNavigate('records');
        return;
      }
      case 'wallet': {
        setRecordsLens('money');
        onNavigate('records');
        return;
      }
      case 'community':
      case 'assets': {
        onNavigate('community');
        return;
      }
    }
  }

  async function dispatchOutbox(outboxId: string) {
    setDispatchingId(outboxId);
    try {
      await api.executeCommand('connect_dispatch_webhook', { outboxId });
      notify('Dispatched. Delivery is appended to the ledger.', 'ok');
      await onRefresh();
      await loadToday();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The kernel refused the dispatch.', 'error');
    } finally {
      setDispatchingId(null);
    }
  }

  async function declareBaseline(
    undertakingId: string,
    input: { capability: string; asset: string; need: string }
  ) {
    await api.executeCommand('declare_baseline', { undertakingId, ...input });
    notify('Declared. The undertaking moves to Mobilise.', 'ok');
    await onRefresh();
    await loadDossier(undertakingId);
    await loadToday();
  }

  // A person with no external institution starts work of their own from one of
  // the five templates. The new undertaking opens at Declare, so its next
  // action is the holder's own baseline gate.
  async function createPersonal(payload: { templateId: string; title: string; description: string }) {
    const created = await api.createPersonalUndertaking(payload);
    notify('Work opened. It is waiting on your baseline declaration.', 'ok');
    setLastCreatedTemplateId(payload.templateId);
    setPickerOpen(false);
    await onRefresh();
    // Land on the new undertaking so it is seen immediately, on its first step.
    setDossierOrigin('work');
    setFocusStrata('commitments');
    setSelectedId(created.undertaking.id);
  }

  function openPicker() {
    setPickerOpen(true);
    onNavigate('work');
  }

  async function publish(payload: Record<string, unknown>) {
    setPublishing(true);
    setFlash(null);
    try {
      const result = await api.executeCommand('publish_knowledge_record', payload);
      const code = String((result.result as { knowledgeId?: string }).knowledgeId ?? 'knowledge record');
      setFlash(code + ' published. The ledger entry is the proof it happened.');
      setFlashTone('ok');
      await onRefresh();
    } catch (error) {
      setFlash(error instanceof Error ? error.message : 'The kernel refused the write.');
      setFlashTone('error');
      notify(error instanceof Error ? error.message : 'The kernel refused the write.', 'error');
    } finally {
      setPublishing(false);
    }
  }

  if (module === 'today') {
    return (
      <TodaySurface
        today={today}
        loading={todayLoading}
        error={todayError}
        onRetry={() => void loadToday()}
        onOpen={openItem}
        institutionName={data.currentInstitution.name}
        onBrowse={() => onNavigate('work')}
        onStartNew={openPicker}
      />
    );
  }

  if (module === 'work') {
    return (
      <MyWorkSurface
        data={data}
        selectedId={selectedId}
        onSelect={(id) => {
          setFocusStrata(undefined);
          setDossierOrigin('work');
          setSelectedId(id);
        }}
        onClear={() => {
          const returningTo = dossierOrigin;
          setDossierOrigin('work');
          setSelectedId(null);
          setFocusStrata(undefined);
          setDossier(null);
          if (returningTo === 'today') onNavigate('today');
          else if (returningTo === 'records') {
            setRecordsLens('claims');
            onNavigate('records');
          }
        }}
        backLabel={dossierOrigin === 'today' ? 'Today' : dossierOrigin === 'records' ? 'Records' : 'My work'}
        dossier={dossier}
        dossierLoading={dossierLoading}
        dossierError={dossierError}
        onRetryDossier={() => {
          if (selectedId) void loadDossier(selectedId);
        }}
        actor={actor}
        initialStrata={focusStrata}
        onDeclareBaseline={declareBaseline}
        onCreatePersonal={createPersonal}
        pickerOpen={pickerOpen}
        onTogglePicker={(open) => setPickerOpen(open)}
        lastCreatedTemplateId={lastCreatedTemplateId}
      />
    );
  }

  if (module === 'community') {
    return (
      <CommunitySurface
        data={data}
        onPublish={(payload) => void publish(payload)}
        publishing={publishing}
        flash={flash}
        flashTone={flashTone}
      />
    );
  }

  // Network is the relationship and capacity lens. It opens a dossier or the
  // ledger in place of a new screen: the work it points at already has a home.
  if (module === 'network') {
    return (
      <NetworkSurface
        data={data}
        theme={theme}
        notify={notify}
        onOpenUndertaking={(undertakingId) => {
          setFocusStrata(undefined);
          setDossierOrigin('work');
          setSelectedId(undertakingId);
          onNavigate('work');
        }}
        onOpenRecords={() => {
          setRecordsLens('ledger');
          onNavigate('records');
        }}
      />
    );
  }

  // The wallet is a statement of what a person holds and how they earned it.
  // It has no action of its own: nothing is bought, sold, sent or withdrawn.
  if (module === 'wallet') {
    return <WalletSurface data={data} />;
  }

  return (
    <RecordsSurface
      data={data}
      initialLens={recordsLens}
      onLensConsumed={() => setRecordsLens(undefined)}
      onDispatch={(outboxId) => void dispatchOutbox(outboxId)}
      dispatchingId={dispatchingId}
      onOpenClaim={(undertakingId) => {
        setFocusStrata('claims');
        setDossierOrigin('records');
        setSelectedId(undertakingId);
        onNavigate('work');
      }}
    />
  );
}
