import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { loadMapFiles } from './components/map/mapFiles';

// Start on the map's outline files now, alongside the app and the map code.
loadMapFiles().catch(() => {}); // the map reports a failure itself

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary label="SYSTEM" fullscreen>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
