import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';

// U-K5b: the till talks to the real checkout service through its local server (127.0.0.1, same origin).
// The in-browser fake and the window.__TILL_FIXTURE__ test seam are gone from the production path
// (D-429); the fake survives only as a jsdom test double, never bundled from here.
// U-A7c: every /api/ call needs a bearer from the PIN sign-in (App); the token is held in memory only.

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
