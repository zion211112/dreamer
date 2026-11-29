import type { ComponentType } from 'preact';
import { useLocation } from 'preact-iso';
import { StateMessage } from '../shared';
import { BenbenOnboarding } from './onboarding';
import { BenbenOverview } from './overview';
import { BenbenLearners } from './learners';
import { BenbenAttendance } from './attendance';
import { BenbenAssessments } from './assessments';
import { BenbenReports } from './reports';
import { BenbenFees } from './fees';
import { BenbenSetup } from './setup';
import { BenbenStaff } from './staff';
import { BenbenSessionProvider, useBenbenSession } from './session';
import { BenbenShell } from './shell';

const screens: Record<string, string> = {
  '/benben-os': 'Overview',
  '/benben-os/learners': 'Learners',
  '/benben-os/attendance': 'Attendance',
  '/benben-os/assessments': 'Assessments',
  '/benben-os/reports': 'Term reports',
  '/benben-os/fees': 'Fees',
  '/benben-os/setup': 'School setup',
  '/benben-os/staff': 'Staff & access',
};
const screenComponents: Record<string, ComponentType> = {
  '/benben-os': BenbenOverview,
  '/benben-os/learners': BenbenLearners,
  '/benben-os/attendance': BenbenAttendance,
  '/benben-os/assessments': BenbenAssessments,
  '/benben-os/reports': BenbenReports,
  '/benben-os/fees': BenbenFees,
  '/benben-os/setup': BenbenSetup,
  '/benben-os/staff': BenbenStaff,
};

export function BenbenApp() {
  return <BenbenSessionProvider><BenbenRoute /></BenbenSessionProvider>;
}

function BenbenRoute() {
  const location = useLocation();
  const session = useBenbenSession();
  const path = location.path.replace(/\/$/, '') || '/benben-os';
  const screen = screens[path];
  if (session.needsSchool) return <BenbenShell><BenbenOnboarding onCreated={session.refresh} /></BenbenShell>;
  const Page = screenComponents[path];
  return <BenbenShell>{Page ? <Page /> : screen ? <section><header class="bb-page-head"><div><p class="bb-eyebrow">School operations</p><h1>{screen}</h1></div></header><StateMessage title="Section unavailable">Choose a school section from the navigation.</StateMessage></section> : null}</BenbenShell>;
}
