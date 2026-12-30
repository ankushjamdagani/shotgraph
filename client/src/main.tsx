import React from 'react';
import ReactDOM from 'react-dom/client';
import { initMonitoring } from './monitoring';
import App from './App.js';
import { watchMediaSound } from './services/soleSound';
import { sessionToken } from './services/api';
import { CameraMoveDialog } from './components/writing/CameraMoveDialog';
import { MissingSetsDialog } from './components/writing/MissingSetsDialog';
import { Toaster } from './components/ui/toaster';
import { TooltipProvider } from './components/ui';
import './index.css';

initMonitoring();
watchMediaSound(document);

const render = () => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TooltipProvider delayDuration={400}><App /></TooltipProvider>
    <CameraMoveDialog />
    <MissingSetsDialog />
    <Toaster />
  </React.StrictMode>
);
// Open the session before the first render: it sets the cookie that media tags need. A server that is down
// still gets the app (it shows the connection state and retries).
void sessionToken().catch(() => undefined).finally(render);
