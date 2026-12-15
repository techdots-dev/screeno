import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import { followSystemTheme } from '@/lib/theme';
import { installErrorLog } from '@/lib/diagnostics';
import { App } from './App';

followSystemTheme();
installErrorLog('permissions');
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
