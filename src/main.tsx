import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { DownloadService } from './services/downloads';
import { initScraperDomainSync } from './services/queries';
import { initStorageBridge } from './services/storage/storage-adapter';
import { initDeviceMetadata } from './services/sync/device-info';
import './styles/global.css';

async function bootstrap() {
  await Promise.allSettled([initStorageBridge(), initDeviceMetadata()]);
  initScraperDomainSync();
  await DownloadService.hydrateFromStorage().catch(() => {});

  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
}

void bootstrap();
