import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { startWorker } from './push.js';
import { go, PHONE } from './router.js';
import './style.css';

if (PHONE) document.documentElement.classList.add('in-demo');
startWorker();
// Someone tapped an alert while the website was already open.
navigator.serviceWorker?.addEventListener('message', ({ data }) => {
  if (data?.open) go(data.open);
});
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
