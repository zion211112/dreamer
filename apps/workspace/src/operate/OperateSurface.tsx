import { useCallback, useEffect, useState } from 'react';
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
import { RecordsSurface } from './Records';
import { TodaySurface } from './Today';

export type OperateModule = 'today' | 'work' | 'community' | 'records';

/**
 * Owns the reads the four surfaces share. Today and the dossier are fetched at
 * the session actor's scope; the surfaces themselves only decide how to show
 * what came back. A governed write refreshes both, because a ledger that does
 * not visibly react to a write is a screenshot.
 */
export function OperateSurface({
  data,
  module,
  onNavigate,
  onRefresh,
  notify,
  focusUndertakingId,
  onFocusConsumed,
}: {
  data: BootstrapPayload;
  module: OperateModule;
  onNavigate: (module: OperateModule) => void;
  onRefresh: () => Promise<void> | void;
  notify: (message: string, tone?: 'ok' | 'error') => void;
  focusUndertakingId?: string | null;
  onFocusConsumed?: () => void;
}) {
  const actor: Actor = data.currentActor;
  const [today, setToday] = useState<TodayPayload | null>(null);
  const [todayLoading, setTodayLoading] = useState(true);
  const [todayError, setTodayError] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dossier, setDossier] = useState<UndertakingDossier | null>(null);
  const [dossierLoading, setDossierLoading] = useState(false);
  const [dossierError, setDossierError] = useState<string | null>(null);

  const [publishing, setPublishing] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [flashTone, setFlashTone] = useState<'ok' | 'error'>('ok');

  const loadToday = useCallback(async () => {
    setTodayLoading(true);
    setTodayError(null);
    try {
      setToday(await api.today());
    } catch (error) {
      setTodayError(error instanceof Error ? error.message : 'Could not read the register.');
    } finally {
      setTodayLoading(false);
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

  useEffect(() => {
    if (selectedId) void loadDossier(selectedId);
  }, [selectedId, loadDossier]);

  // Another surface can ask to open a dossier by id; consume it once.
  useEffect(() => {
    if (!focusUndertakingId) return;
    setSelectedId(focusUndertakingId);
    onFocusConsumed?.();
  }, [focusUndertakingId, onFocusConsumed]);

  function openItem(item: TodayItem) {
    if (item.kind === 'outbox_pending' || item.kind === 'sync_conflict') {
      onNavigate('records');
      return;
    }
    if (item.undertakingId) {
      setSelectedId(item.undertakingId);
      onNavigate('work');
    }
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
      />
    );
  }

  if (module === 'work') {
    return (
      <MyWorkSurface
        data={data}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onClear={() => {
          setSelectedId(null);
          setDossier(null);
        }}
        dossier={dossier}
        dossierLoading={dossierLoading}
        dossierError={dossierError}
        onRetryDossier={() => {
          if (selectedId) void loadDossier(selectedId);
        }}
        actor={actor}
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

  return <RecordsSurface data={data} />;
}
