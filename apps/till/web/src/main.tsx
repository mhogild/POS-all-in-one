import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createFakeTillApi } from './api/fake';
import { SEED_VIEW, reviveTillView } from './api/fixture';
import { Till } from './ui/Till';
import './styles.css';

// U-K4a/b: the in-browser fake only. U-K5b swaps in the HTTP client behind the same TillApi, and this
// seam goes with the fake. Test seam: the browser smoke injects a hand-built view (window.__TILL_FIXTURE__,
// set before load) because the real seed has only whole-kroner prices and so can never show cash rounding.
const injected = (window as { __TILL_FIXTURE__?: unknown }).__TILL_FIXTURE__;
const api = createFakeTillApi(injected === undefined ? SEED_VIEW : reviveTillView(injected));

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <Till api={api} />
  </StrictMode>,
);
