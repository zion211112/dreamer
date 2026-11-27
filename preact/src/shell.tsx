import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { signOut, useAuth } from './session';

type Theme = 'light' | 'dark';

const destinations = [
  { href: '/workspace', label: 'My desk', icon: 'M3 10 12 3l9 7v11h-6v-6H9v6H3z', shortcut: 'H' },
  { href: '/workspace/commons', label: 'Commons', icon: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5', shortcut: 'C' },
  { href: '/workspace/workbench', label: 'Workbench', icon: 'M3 7h18v14H3zM7 7V4h10v3M3 12h18M10 12v2h4v-2', shortcut: 'W' },
  { href: '/workspace/network', label: 'Network', icon: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m14-4a4 4 0 0 1 3 4M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8m8-1a4 4 0 0 0-2-7', shortcut: 'N' },
  { href: '/workspace/records', label: 'Records', icon: 'M7 3h8l5 5v13H7zM15 3v6h5M10 13h7M10 17h7', shortcut: 'R' },
];

const environments = [
  { id: 'operate', label: 'Operate', href: '/workspace', icon: 'M4 12h6V4H4zm10 8h6v-8h-6zm0-16v4h6V4zM4 20h6v-4H4z' },
  { id: 'studio', label: 'Studio', href: '/workspace/studio', icon: 'M4 5h16M4 12h16M4 19h16M8 3v4m8 3v4m-5 3v4' },
  { id: 'connect', label: 'Connect', href: '/workspace/connect', icon: 'M14 3h7v7m0-7-9 9M10 7H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5' },
] as const;

const studioLenses = [
  { label: 'Definitions', detail: 'Types and relationships' },
  { label: 'Workflows', detail: 'Lifecycle and transitions' },
  { label: 'Authority', detail: 'Roles and permissions' },
  { label: 'Evidence standards', detail: 'Standing and maturity' },
  { label: 'Connectors', detail: 'External interfaces' },
];

const connectCapabilities = [
  { label: 'Partner portals', detail: 'Shared work with partner organisations' },
  { label: 'Outbox and webhooks', detail: 'Controlled event delivery' },
  { label: 'Evidence bundles', detail: 'Portable, verifiable records' },
  { label: 'Verifier', detail: 'Check a bundle without granting access' },
];

function readTheme(): Theme {
  try {
    return window.localStorage.getItem('apt-theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function AppShell({ children }: { children: ComponentChildren }) {
  const location = useLocation();
  const { session, refresh } = useAuth();
  const [theme, setTheme] = useState<Theme>(readTheme);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const paletteInput = useRef<HTMLInputElement>(null);
  const shortcutPending = useRef(false);
  const path = location.path;
  const environment = path.startsWith('/workspace/studio') || path.startsWith('/workspace/reference')
    ? 'studio'
    : path.startsWith('/workspace/connect') ? 'connect' : 'operate';
  const current = useMemo(() => destinations.find((item) => item.href === path || (item.href !== '/workspace' && path.startsWith(`${item.href}/`))) ?? destinations[0], [path]);

  useEffect(() => {
    document.documentElement.dataset['theme'] = theme;
    try { window.localStorage.setItem('apt-theme', theme); } catch { /* Theme still works without persistence. */ }
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((open) => !open);
        setPaletteQuery('');
        setPaletteIndex(0);
        return;
      }
      if (event.key === 'Escape') {
        shortcutPending.current = false;
        setPaletteOpen((open) => (open ? false : open));
        return;
      }
      if (isEditable(event.target) || event.altKey || event.metaKey || event.ctrlKey) return;
      if (shortcutPending.current) {
        shortcutPending.current = false;
        const key = event.key.toLowerCase();
        const destination = destinations.find((item) => item.shortcut.toLowerCase() === key);
        const environmentTarget = key === 's' ? '/workspace/studio' : key === 'x' ? '/workspace/connect' : null;
        if (destination) location.route(destination.href);
        else if (environmentTarget) location.route(environmentTarget);
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'g' && !shortcutPending.current) {
        shortcutPending.current = true;
        window.setTimeout(() => { shortcutPending.current = false; }, 1200);
      } else {
        shortcutPending.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [location]);

  useEffect(() => {
    if (!paletteOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestAnimationFrame(() => paletteInput.current?.focus());
    return () => previousFocus?.focus();
  }, [paletteOpen]);

  const commandItems = [
    ...environments.map((item) => ({ label: item.label, description: `Open the ${item.label} environment`, href: item.href })),
    ...destinations.map((item) => ({ label: item.label, description: `Open ${item.label}`, href: item.href })),
  ].filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(paletteQuery.trim().toLowerCase()));

  const navigate = (href: string) => {
    setPaletteOpen(false);
    location.route(href);
  };

  return <div class="app-shell">
    <a class="skip-link" href="#workspace-main">Skip to main content</a>
    <header class="topbar">
      <a class="brand" href="/workspace" aria-label="APT-LABS home"><span class="brand-mark" aria-hidden="true">A</span><span>APT-LABS</span></a>
      <div class="top-context"><span class="context-label">{environment.toUpperCase()}</span><span>{environment === 'operate' ? current.label : environment === 'studio' ? 'Object explorer' : 'Partner exchange'}</span></div>
      <div class="top-tools">
        <label class="search-control"><span class="sr-only">Search open work in Commons</span><input type="search" placeholder="Search open work" onKeyDown={(event) => { if (event.key === 'Enter') location.route(`/workspace/commons?q=${encodeURIComponent((event.currentTarget as HTMLInputElement).value)}`); }} /><span class="search-hint" aria-hidden="true">↵</span></label>
        <button class="theme-toggle" type="button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} aria-pressed={theme === 'dark'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={theme === 'dark' ? 'M20.5 15.5A8.5 8.5 0 0 1 8.5 3.5a8.7 8.7 0 1 0 12 12z' : 'M12 3v2m0 14v2M3 12h2m14 0h2m-3.6-6.4-1.4 1.4m-8 8-1.4 1.4m12.8 0-1.4-1.4m-8-8L7.6 5.6M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z'} /></svg><span>{theme === 'dark' ? 'Light' : 'Dark'}</span></button>
        <span class="account-name">{session?.user.name}</span>
        <button class="sign-out" type="button" onClick={async () => { await signOut(); await refresh(); location.route('/sign-in', true); }}>Sign out</button>
      </div>
    </header>
    <div class="shell-body">
      <nav class="environment-spine" aria-label="Operating environments">
        {environments.map((item) => <button key={item.id} class="environment-link" type="button" aria-pressed={environment === item.id} onClick={() => navigate(item.href)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon} /></svg><span>{item.label}</span></button>)}
      </nav>
      {environment === 'operate' ? <nav class="secondary-rail" aria-label="Workspace destinations">
        <span class="rail-caption">Operate</span>
        {destinations.map((item) => {
          const active = item.href === '/workspace' ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);
          return <a key={item.href} class="rail-link" href={item.href} aria-current={active ? 'page' : undefined} title={`G then ${item.shortcut.toLowerCase()}`}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={item.icon} /></svg><span>{item.label}</span><kbd>G {item.shortcut}</kbd></a>;
        })}
        <div class="rail-account"><span class="account-mark" aria-hidden="true">{session?.user.name.trim().charAt(0).toUpperCase() ?? 'A'}</span><span class="account-copy"><strong>{session?.user.name}</strong><small>Signed in</small></span></div>
      </nav> : environment === 'studio' ? <nav class="secondary-rail" aria-label="Studio lenses">
        <span class="rail-caption">Studio</span>
        <a class="rail-link" href="/workspace/studio" aria-current="page"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h16v16H4zM8 8h8M8 12h8M8 16h5" /></svg><span>Object explorer</span></a>
        <div class="rail-divider" />
        {studioLenses.map((item) => <div key={item.label} class="planned-link"><span>{item.label}</span><small>Planned</small></div>)}
      </nav> : <nav class="secondary-rail" aria-label="Connect capabilities">
        <span class="rail-caption">Connect</span>
        {connectCapabilities.map((item) => <div key={item.label} class="planned-link planned-detail"><span>{item.label}</span><small>{item.detail}</small><em>Planned</em></div>)}
      </nav>}
      <main class="main-content" id="workspace-main" tabIndex={-1}>{children}</main>
      <footer class="statusbar"><span>{environment === 'operate' ? current.label : environment === 'studio' ? 'Studio · Object explorer' : 'Connect · Preview'}</span><span>Only records your session may access</span><button type="button" class="palette-trigger" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K">⌘/Ctrl K</button></footer>
    </div>
    {paletteOpen && <div class="palette-backdrop" onClick={() => setPaletteOpen(false)}>
      <section class="command-palette" role="dialog" aria-modal="true" aria-labelledby="palette-title" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Tab') { const focusable = event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)'); const first = focusable[0], last = focusable[focusable.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } } }}>
        <div class="palette-heading"><div><p class="eyebrow">Navigate</p><h2 id="palette-title">Go to</h2></div><kbd>Esc</kbd></div>
        <label class="palette-search"><span class="sr-only">Filter destinations</span><input ref={paletteInput} type="search" value={paletteQuery} placeholder="Search environments and destinations" onInput={(event) => { setPaletteQuery((event.currentTarget as HTMLInputElement).value); setPaletteIndex(0); }} onKeyDown={(event) => { if (!commandItems.length) return; if (event.key === 'ArrowDown') { event.preventDefault(); setPaletteIndex((i) => (i + 1) % commandItems.length); } else if (event.key === 'ArrowUp') { event.preventDefault(); setPaletteIndex((i) => (i - 1 + commandItems.length) % commandItems.length); } else if (event.key === 'Enter') { event.preventDefault(); const selected = commandItems[Math.min(paletteIndex, commandItems.length - 1)]; if (selected) navigate(selected.href); } }} /></label>
        <div class="palette-results" role="listbox" aria-label="Destinations">{commandItems.length ? commandItems.map((item, index) => <button key={item.href + item.label} class={`palette-item${index === Math.min(paletteIndex, commandItems.length - 1) ? ' is-active' : ''}`} type="button" role="option" aria-selected={index === Math.min(paletteIndex, commandItems.length - 1)} onMouseEnter={() => setPaletteIndex(index)} onClick={() => navigate(item.href)}><span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">↵</span></button>) : <p class="palette-empty">No matching destination.</p>}</div>
        <div class="palette-foot"><span>Environments and destinations</span><span><kbd>G</kbd> then a letter for a quick jump</span></div>
      </section>
    </div>}
  </div>;
}
