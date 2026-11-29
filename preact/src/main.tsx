import { render } from 'preact';
import { useEffect } from 'preact/hooks';
import { LocationProvider, Router, Route, useLocation } from 'preact-iso';
import { Workspace } from './workspace';
import { LandingPage, SignInPage, SignUpPage } from './auth-pages';
import { AuthProvider, RequireSession } from './session';
import { AppShell } from './shell';
import { BenbenApp } from './benben/app';
import { NotFoundPage } from './shared';
import './styles.css';

function RootRedirect() {
  const location = useLocation();
  useEffect(() => { location.route('/landing', true); }, [location]);
  return <div class="auth-check" role="status">Loading…</div>;
}

function ProtectedApp() {
  return <RequireSession><AppShell><Workspace /></AppShell></RequireSession>;
}

function ProtectedBenbenApp() {
  return <RequireSession><BenbenApp /></RequireSession>;
}

function App() {
  return <AuthProvider><LocationProvider><Router>
    <Route path="/" component={RootRedirect} />
    <Route path="/landing" component={LandingPage} />
    <Route path="/sign-in" component={SignInPage} />
    <Route path="/sign-up" component={SignUpPage} />
    <Route path="/workspace" component={ProtectedApp} />
    <Route path="/workspace/*" component={ProtectedApp} />
    <Route path="/benben-os" component={ProtectedBenbenApp} />
    <Route path="/benben-os/*" component={ProtectedBenbenApp} />
    <Route default component={NotFoundPage} />
  </Router></LocationProvider></AuthProvider>;
}

render(<App />, document.getElementById('app')!);
