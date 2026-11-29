import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { CosmicErrorBoundary } from './components/CosmicErrorBoundary.tsx';
import './index.css';
import { installCrashAndAnalyticsHandlers } from './services/telemetryService.ts';

installCrashAndAnalyticsHandlers();

createRoot(document.getElementById('root')!).render(
  <CosmicErrorBoundary>
    <App />
  </CosmicErrorBoundary>,
);
