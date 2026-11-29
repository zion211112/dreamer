import { createContext } from 'preact';
import { useContext, useEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { BenbenApiError, benbenApi } from './api';
import type { Me } from './types';

interface BenbenSessionState {
  me: Me | null;
  loading: boolean;
  error: string | null;
  needsSchool: boolean;
  can: (capability: string) => boolean;
  refresh: () => Promise<void>;
  createSchool: (payload: unknown) => Promise<void>;
}
const Context = createContext<BenbenSessionState>({ me: null, loading: true, error: null, needsSchool: false, can: () => false, refresh: async () => {}, createSchool: async () => {} });

export function BenbenSessionProvider({ children }: { children: ComponentChildren }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsSchool, setNeedsSchool] = useState(false);
  const refresh = async () => {
    setLoading(true);
    setError(null);
    setNeedsSchool(false);
    try { setMe(await benbenApi.get<Me>('/me')); }
    catch (cause) {
      setMe(null);
      const code = cause instanceof BenbenApiError ? cause.code : 'network_error';
      setNeedsSchool(code === 'no_school_membership');
      setError(code);
    } finally { setLoading(false); }
  };
  const createSchool = async (payload: unknown) => {
    await benbenApi.send('POST', '/schools', payload);
    await refresh();
  };
  useEffect(() => { void refresh(); }, []);
  const value = useMemo(() => ({ me, loading, error, needsSchool, can: (capability: string) => me?.capabilities.includes(capability) ?? false, refresh, createSchool }), [me, loading, error, needsSchool]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useBenbenSession() { return useContext(Context); }
