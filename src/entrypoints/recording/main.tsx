import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import { followSystemTheme } from '@/lib/theme';
import { installErrorLog } from '@/lib/diagnostics';
import { Toaster } from '@/components/ui/sonner';
import { App } from './App';

followSystemTheme();
installErrorLog('recording');
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
    <Toaster />
  </React.StrictMode>,
);
