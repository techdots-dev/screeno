import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import { followSystemTheme } from '@/lib/theme';
import { installErrorLog } from '@/lib/diagnostics';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { App } from './App';

followSystemTheme();
installErrorLog('panel');
// The panel sizes itself to its content, so it never needs a scrollbar.
document.documentElement.style.overflow = 'hidden';
document.body.style.overflow = 'hidden';
document.body.style.margin = '0';
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
    <Toaster />
  </React.StrictMode>,
);
