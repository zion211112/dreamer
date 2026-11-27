import { computed, effect, signal } from '@preact/signals';

export type Theme = 'light' | 'dark' | 'system';

const THEMES: readonly Theme[] = ['light', 'dark', 'system'];
const darkQuery = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function stored<T extends string>(key: string, fallback: T, values: readonly T[]): T {
  try {
    const value = window.localStorage.getItem(key);
    return value !== null && (values as readonly string[]).includes(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

/** UI preferences only; authentication stays server-side. */
export const theme = signal<Theme>(stored('apt-theme', 'dark', THEMES));
export const reducedMotion = signal(stored('apt-reduced-motion', 'off', ['on', 'off']) === 'on');

export function resolveTheme(value: Theme, systemDark: boolean): 'light' | 'dark' {
  return value === 'system' ? (systemDark ? 'dark' : 'light') : value;
}

const systemDark = signal(darkQuery?.matches ?? false);
darkQuery?.addEventListener('change', (event) => { systemDark.value = event.matches; });

export const resolvedTheme = computed(() => resolveTheme(theme.value, systemDark.value));

if (typeof document !== 'undefined') {
  const apply = () => {
    document.documentElement.dataset['theme'] = resolvedTheme.value;
    document.documentElement.dataset['motion'] = reducedMotion.value ? 'off' : 'on';
  };
  effect(apply);
  effect(() => { try { window.localStorage.setItem('apt-theme', theme.value); } catch { /* Preference is session-only without storage. */ } });
  effect(() => { try { window.localStorage.setItem('apt-reduced-motion', reducedMotion.value ? 'on' : 'off'); } catch { /* Preference is session-only without storage. */ } });
}
