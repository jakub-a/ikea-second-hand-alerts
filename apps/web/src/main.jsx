import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

const root = document.getElementById('root');
const showDesignSystem =
  import.meta.env.DEV && new URLSearchParams(window.location.search).get('ds') === '1';

if (showDesignSystem) {
  import('./design-system/DesignSystem.jsx').then(({ default: DesignSystem }) => {
    createRoot(root).render(<DesignSystem />);
  });
} else {
  createRoot(root).render(<App />);
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // Registration failure is non-blocking for core app
    });
  });
}
