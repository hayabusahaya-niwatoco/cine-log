import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import { App } from './App';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);

if (
  import.meta.env.PROD &&
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator
) {
  window.addEventListener('load', () => {
    const baseUrl = import.meta.env.BASE_URL || '/cine-log/';
    const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    navigator.serviceWorker
      .register(`${normalizedBase}sw.js`, { scope: normalizedBase })
      .catch(() => {
        // Ignore Service Worker registration failures in unsupported/private contexts
      });
  });
}
