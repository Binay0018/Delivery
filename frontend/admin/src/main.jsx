import React from 'react';
import ReactDOM from 'react-dom/client';
import '@shared/styles.css';
import { applyTheme } from '@shared/theme.js';
import { setupServiceWorker } from '@shared/serviceWorker.js';
import { App } from './App.jsx';

applyTheme();
setupServiceWorker();
ReactDOM.createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);