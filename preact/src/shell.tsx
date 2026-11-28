import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { Archive, Compass, Hammer, House, LayoutGrid, LogOut, Moon, Plug, Search, Settings, SquareKanban, Sun, Table2, User, Users } from 'lucide-preact';
import { signOut, useAuth } from './session';
import { resolvedTheme, theme } from './settings';

const destinations = [
  { href: '/workspace', label: 'My desk', icon: House, shortcut: 'H' },
  { href: '/workspace/commons', label: 'Commons', icon: Compass, shortcut: 'C' },
  { href: '/workspace/workbench', label: 'Workbench', icon: Hammer, shortcut: 'W' },
  { href: '/workspace/network', label: 'Network', icon: Users, shortcut: 'N' },
  { href: '/workspace/records', label: 'Records', icon: Archive, shortcut: 'R' },
];

const environments = [
  { id: 'operate', label: 'Operate', href: '/workspace', icon: SquareKanban },
  { id: 'studio', label: 'Studio', href: '/workspace/studio', icon: Table2 },
  { id: 'connect', label: 'Connect', href: '/workspace/connect', icon: Plug },
] as const;

const studioLenses = [
  { label: 'Definitions', detail: 'Types and relationships' },
  { label: 'Workflows', detail: 'Lifecycle and transitions' },
  { label: 'Authority', detail: 'Roles and permissions' },
  { label: 'Evidence standards', detail: 'Standing and maturity' },
  { label: 'Connectors', detail: 'External interfaces' },
];

const connectCapabilities = [
  { label: 'Partner portals', detail: 'Shared work with partners' },
  { label: 'Outbox and webhooks', detail: 'Controlled event delivery' },
  { label: 'Evidence bundles', detail: 'Portable verifiable records' },
];

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

export function AppShell({ children }: { children: ComponentChildren }) {
  const location = useLocation();
  const { session } = useAuth();
  const accountMenu = useRef<HTMLDetailsElement>(null);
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
    const closeAccountMenu = (event: PointerEvent) => {
      if (!accountMenu.current?.contains(event.target as Node)) accountMenu.current?.removeAttribute('open');
    };
    document.addEventListener('pointerdown', closeAccountMenu);
    return () => document.removeEventListener('pointerdown', closeAccountMenu);
  }, []);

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
    ...environments.map((item) => ({ label: item.label, description: `Open ${item.label}`, href: item.href })),
    ...destinations.map((item) => ({ label: item.label, description: `Open ${item.label}`, href: item.href })),
  ].filter((item) => `${item.label} ${item.description}`.toLowerCase().includes(paletteQuery.trim().toLowerCase()));

  const navigate = (href: string) => {
    setPaletteOpen(false);
    location.route(href);
  };

  return <div class="app-shell">
    <a class="skip-link" href="#workspace-main">Skip to main content</a>
    <header class="topbar">
      <div class="topbar-identity">
        <a class="brand-rail" href="/workspace" aria-label="APT-LABS home"><span class="brand-mark" aria-hidden="true">A</span><span>APT-LABS</span></a>
        <div class="top-context"><span class="context-label">{environment}</span><span>{environment === 'operate' ? current.label : environment === 'studio' ? 'Object explorer' : 'Partner exchange'}</span></div>
      </div>
      <label class="search-control"><span class="sr-only">Commons search</span><Search class="search-icon" aria-hidden="true" /><span class="search-scope" aria-hidden="true">Commons</span><span class="search-divider" aria-hidden="true" /><input type="search" aria-label="Search open work in Commons" placeholder="Search open work" onKeyDown={(event) => { if (event.key === 'Enter') location.route(`/workspace/commons?q=${encodeURIComponent((event.currentTarget as HTMLInputElement).value)}`); }} /><span class="search-hint" aria-hidden="true">↵</span></label>
      <div class="top-tools">
        <button class="theme-toggle" type="button" aria-label={`Switch to ${resolvedTheme.value === 'dark' ? 'light' : 'dark'} theme`} aria-pressed={resolvedTheme.value === 'dark'} onClick={() => { theme.value = resolvedTheme.value === 'dark' ? 'light' : 'dark'; }}><span class="icon-slot" aria-hidden="true">{resolvedTheme.value === 'dark' ? <Sun class="icon icon-14" /> : <Moon class="icon icon-14" />}</span><span>{resolvedTheme.value === 'dark' ? 'Light' : 'Dark'}</span></button>
        <details class="account-menu" ref={accountMenu} onKeyDown={(event) => { if (event.key === 'Escape') { accountMenu.current?.removeAttribute('open'); (event.currentTarget.querySelector('summary') as HTMLElement | null)?.focus(); } }}>
          <summary aria-label={`Account: ${session?.user.name ?? 'Account'}`}><span class="account-mark" aria-hidden="true">{session?.user.name.trim().charAt(0).toUpperCase() ?? 'A'}</span><span class="account-menu-name">{session?.user.name}</span></summary>
          <div class="account-popover"><div class="account-popover-person"><strong>{session?.user.name}</strong><small>{session?.user.email}</small></div><nav aria-label="Account"><a href="/workspace/profile" onClick={() => accountMenu.current?.removeAttribute('open')}><User class="icon" aria-hidden="true" />Profile</a><a href="/workspace/settings" onClick={() => accountMenu.current?.removeAttribute('open')}><Settings class="icon" aria-hidden="true" />Personal settings</a><a href="/workspace/settings#workspace-memberships" onClick={() => accountMenu.current?.removeAttribute('open')}><Users class="icon" aria-hidden="true" />Memberships</a></nav><button type="button" onClick={async () => { accountMenu.current?.removeAttribute('open'); await signOut(); location.route('/sign-in', true); }}><LogOut class="icon" aria-hidden="true" />Sign out</button></div>
        </details>
      </div>
    </header>
    <div class="shell-body">
      <nav class="environment-spine" aria-label="Operating environments">
        {environments.map((item) => <button key={item.id} class="environment-link" type="button" aria-pressed={environment === item.id} onClick={() => navigate(item.href)}><item.icon class="icon" aria-hidden="true" /><span>{item.label}</span></button>)}
      </nav>
      {environment === 'operate' ? <nav class="secondary-rail" aria-label="Workspace destinations">
        <span class="rail-caption">Operate</span>
        {destinations.map((item) => {
          const active = item.href === '/workspace' ? path === item.href : path === item.href || path.startsWith(`${item.href}/`);
          return <a key={item.href} class="rail-link" href={item.href} aria-current={active ? 'page' : undefined} title={`G then ${item.shortcut.toLowerCase()}`}><item.icon class="icon" aria-hidden="true" /><span>{item.label}</span><kbd>G {item.shortcut}</kbd></a>;
        })}
      </nav> : environment === 'studio' ? <nav class="secondary-rail" aria-label="Studio lenses">
        <span class="rail-caption">Studio</span>
        <a class="rail-link" href="/workspace/studio" aria-current="page"><LayoutGrid class="icon" aria-hidden="true" /><span>Object explorer</span></a>
        <div class="rail-divider" />
        {studioLenses.map((item) => <div key={item.label} class="planned-link"><span>{item.label}</span><small>{item.detail}</small></div>)}
      </nav> : <nav class="secondary-rail" aria-label="Connect capabilities">
        <span class="rail-caption">Connect</span>
        {connectCapabilities.map((item) => <div key={item.label} class="planned-link planned-detail"><span>{item.label}</span><small>{item.detail}</small><em>Planned</em></div>)}
      </nav>}
      <main class="main-content" id="workspace-main" tabIndex={-1}>{children}</main>
      <footer class="statusbar"><span>{environment === 'operate' ? current.label : environment === 'studio' ? 'Studio · Object explorer' : 'Connect · Verifier'}</span><span>Authorized records only</span><button type="button" class="palette-trigger" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K">⌘/Ctrl K</button></footer>
    </div>
    {paletteOpen && <div class="palette-backdrop" onClick={() => setPaletteOpen(false)}>
      <section class="command-palette" role="dialog" aria-modal="true" aria-labelledby="palette-title" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => { if (event.key === 'Tab') { const focusable = event.currentTarget.querySelectorAll<HTMLElement>('input,button:not(:disabled)'); const first = focusable[0], last = focusable[focusable.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } } }}>
        <div class="palette-heading"><div><p class="eyebrow">Navigate</p><h2 id="palette-title">Go to</h2></div><kbd>Esc</kbd></div>
        <label class="palette-search"><span class="sr-only">Filter destinations</span><input ref={paletteInput} type="search" value={paletteQuery} placeholder="Search environments and destinations" onInput={(event) => { setPaletteQuery((event.currentTarget as HTMLInputElement).value); setPaletteIndex(0); }} onKeyDown={(event) => { if (!commandItems.length) return; if (event.key === 'ArrowDown') { event.preventDefault(); setPaletteIndex((i) => (i + 1) % commandItems.length); } else if (event.key === 'ArrowUp') { event.preventDefault(); setPaletteIndex((i) => (i - 1 + commandItems.length) % commandItems.length); } else if (event.key === 'Enter') { event.preventDefault(); const selected = commandItems[Math.min(paletteIndex, commandItems.length - 1)]; if (selected) navigate(selected.href); } }} /></label>
        <div class="palette-results" role="listbox" aria-label="Destinations">{commandItems.length ? commandItems.map((item, index) => <button key={item.href + item.label} class={`palette-item${index === Math.min(paletteIndex, commandItems.length - 1) ? ' is-active' : ''}`} type="button" role="option" aria-selected={index === Math.min(paletteIndex, commandItems.length - 1)} onMouseEnter={() => setPaletteIndex(index)} onClick={() => navigate(item.href)}><span><strong>{item.label}</strong><small>{item.description}</small></span><span aria-hidden="true">↵</span></button>) : <p class="palette-empty">No matching destination.</p>}</div>
        <div class="palette-foot"><span>Environments and destinations</span><span><kbd>G</kbd> + letter</span></div>
      </section>
    </div>}
  </div>;
}
