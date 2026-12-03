import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Order matters: Tailwind layer first, then tokens (they must win the cascade),
// then the component styles that consume them.
import './styles/app.css';
import './styles/tokens.css';
import './styles/primitives.css';
import './styles/workspace.css';
import { App } from './App';

// One workspace. The entry gate signs in against the server-issued session;
// there is no separate surface.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
