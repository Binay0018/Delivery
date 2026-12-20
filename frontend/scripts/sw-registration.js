#!/usr/bin/env node
// Service worker registration script
// This script is run during the build process to generate the SW file
// or can be registered manually from main.jsx

// The actual service worker will be registered from main.jsx
// using: if ('serviceWorker' in navigator) {
//   navigator.serviceWorker.register('/sw.js');
// }

console.log('Service worker registration script loaded');