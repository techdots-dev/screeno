import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/styles/globals.css';
import { followSystemTheme } from '@/lib/theme';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { App } from './App';

followSystemTheme();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TooltipProvider>
      <App />
    </TooltipProvider>
    <Toaster />
  </React.StrictMode>,
);
