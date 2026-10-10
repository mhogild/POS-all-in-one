import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createFakeTillApi } from './api/fake';
import { SEED_VIEW } from './api/fixture';
import { Till } from './ui/Till';
import './styles.css';

// U-K4a: the in-browser fake only. U-K5b swaps in the HTTP client behind the same TillApi.
const api = createFakeTillApi(SEED_VIEW);

const root = document.getElementById('root');
if (!root) throw new Error('#root missing');
createRoot(root).render(
  <StrictMode>
    <Till api={api} />
  </StrictMode>,
);
