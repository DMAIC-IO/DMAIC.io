import { startApp } from './start-app.js';

startApp().catch((err) => {
  console.error('Qprovement failed to initialize:', err);
  // Don't leave the fullscreen loading overlay covering a broken app.
  document.getElementById('app-loading')?.remove();
});
