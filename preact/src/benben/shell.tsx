import type { ComponentChildren } from 'preact';
import { useLocation } from 'preact-iso';
import { authClient } from '../auth';
import { StateMessage } from '../shared';
import { roleLabel } from './format';
import { useBenbenSession } from './session';

const navigation = [
  { path: '/benben-os', label: 'Overview', exact: true },
  { path: '/benben-os/learners', label: 'Learners', capability: 'learners.read' },
  { path: '/benben-os/attendance', label: 'Attendance', capability: 'attendance.write' },
  { path: '/benben-os/assessments', label: 'Assessments', capability: 'marks.write', alternate: 'marks.confirm' },
  { path: '/benben-os/reports', label: 'Term reports', capability: 'reports.read' },
  { path: '/benben-os/fees', label: 'Fees', capability: 'fees.read' },
  { path: '/benben-os/setup', label: 'School setup', capability: 'classes.write' },
  { path: '/benben-os/staff', label: 'Staff & access', capability: 'staff.manage' },
];

export function BenbenShell({ children }: { children: ComponentChildren }) {
  const { me, loading, error, needsSchool, can, refresh } = useBenbenSession();
  const location = useLocation();
  const pathname = location.path.replace(/\/$/, '') || '/benben-os';
  const active = navigation.some((item) => item.path === pathname || (!item.exact && pathname.startsWith(`${item.path}/`)));

  async function signOut() {
    await authClient.signOut();
    location.route('/sign-in', true);
  }

  return <>
    <a class="bb-skip" href="#bb-main">Skip to content</a>
    <div class="bb-app">
      <aside class="bb-side" aria-label="School console">
        <a class="bb-brand" href="/benben-os" aria-label="Benben-OS home"><span class="bb-brand-mark">benben<span>·</span>os</span><span class="bb-brand-tag">school console</span></a>
        {me && <div class="bb-school"><div class="bb-school-name">{me.school.name}</div><div class="bb-school-meta"><span>{me.school.code}{me.school.county ? ` · ${me.school.county}` : ''}</span><span>{roleLabel(me.member.role)} · {me.member.displayName}</span></div></div>}
        {me && <nav class="bb-nav" aria-label="School sections"><span class="bb-nav-label">School</span>{navigation.filter((item) => !item.capability || can(item.capability) || (item.alternate && can(item.alternate))).map((item, index) => <a key={item.path} href={item.path} aria-current={(pathname === item.path || (!item.exact && pathname.startsWith(`${item.path}/`))) ? 'page' : undefined}><span class="bb-nav-glyph" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><span>{item.label}</span></a>)}</nav>}
        <div class="bb-side-foot">
          {me && <div class="bb-user"><span class="bb-user-name">{me.member.displayName}</span><span class="bb-user-role">{roleLabel(me.member.role)}</span></div>}
          <button type="button" class="bb-btn bb-btn-ghost" onClick={() => void signOut()}>Sign out</button>
        </div>
      </aside>
      <div class="bb-main">
        <header class="bb-topbar"><span>{new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date())} · school operations</span>{me && <div class="bb-topbar-right"><span class="bb-badge">{me.school.code}</span><span class="bb-badge">{roleLabel(me.member.role)}</span></div>}</header>
        <main id="bb-main" class="bb-content" tabIndex={-1}>
          {loading ? <p class="bb-loading" role="status">Opening your school…</p>
            : needsSchool ? children
            : error ? <StateMessage title={error === 'school_selection_required' ? 'School selection required' : 'School console unavailable'} kind="error" retry={() => void refresh()}>{error === 'school_selection_required' ? 'This account belongs to more than one school. School selection is not available yet; contact your administrator.' : error === 'unauthenticated' ? 'Your session expired. Sign in again.' : 'We could not open the console. Try again.'}</StateMessage>
            : me && active ? children
            : <StateMessage title="Page not found">This school section does not exist.</StateMessage>}
        </main>
      </div>
    </div>
  </>;
}
