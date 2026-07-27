import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

declare const __BUILD_ID__: string;
// Which build is live, readable from the page without a debugger.
document.documentElement.dataset.build = __BUILD_ID__;
import './index.css';

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Root element #root not found');

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Offline shell — registered only in production builds.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // An unavailable service worker must never break the app.
    });
  });
}
