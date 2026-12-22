import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from '@shared/auth.jsx';
import { applyTheme } from '@shared/theme.js';
import { setupServiceWorker } from '@shared/serviceWorker.js';
import '@shared/styles.css';
import App from './App.jsx';

applyTheme();
setupServiceWorker();

// Install app button using beforeinstallprompt event
let deferredPrompt = null;
const installBtn = document.getElementById('installBtn');
const installBadge = document.getElementById('installBadge');

window.addEventListener('beforeinstallprompt', (e) => {
  // Prevent Chrome 67 and earlier from mini-infobar
  e.preventDefault();
  // Stash the event so it can be triggered later
  deferredPrompt = e;
  // Show the install button
  if (installBtn) installBadge.style.display = 'block';
});

window.addEventListener('appinstalled', () => {
  // Clear the deferred prompt
  deferredPrompt = null;
  // Hide the install button
  if (installBtn) installBadge.style.display = 'none';
});

// Hide the install button if already supported on this platform
if (!window.matchMedia('(display-mode: standalone)').matches) {
  if (installBtn) installBadge.style.display = 'block';
} else {
  if (installBtn) installBadge.style.display = 'none';
}

const installApp = () => {
  if (deferredPrompt) {
    // Show the Chrome mini-infobar
    deferredPrompt.prompt();
    // Wait for the user to respond to the prompt
    deferredPrompt.userChoice.then((choiceResult) => {
      if (choiceResult.outcome === 'accepted') {
        console.log('User accepted the install prompt');
      } else {
        console.log('User dismissed the install prompt');
      }
      // Clear the deferred prompt
      deferredPrompt = null;
      if (installBtn) installBadge.style.display = 'none';
    });
  }
};

// Attach install function to button
if (installBtn) {
  installBtn.addEventListener('click', installApp);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);