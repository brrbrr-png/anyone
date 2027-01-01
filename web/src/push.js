// Phone alerts, also when the website is closed. The browser gives us an address, and the server sends alerts to it.
import { PHONE } from './router.js';

const supported = !PHONE && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const isApple = /iPhone|iPad/.test(navigator.userAgent);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

export function startWorker() {
  if (!PHONE && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const current = async () => (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
const keyBytes = (key) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// 'on', 'off', 'install' (an iPhone needs the app on its home screen first), 'blocked', or 'no'.
export async function alertState() {
  if (!PHONE && isApple && !installed) return 'install';
  if (!supported) return 'no';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

export async function turnOn(send) {
  if ((await Notification.requestPermission()) !== 'granted') return alertState();
  const { key } = await send('GET', '/push/key');
  if (!key) throw new Error('This server cannot send alerts yet.');
  const worker = await navigator.serviceWorker.ready;
  // A phone that has an address for an old key must ask for a new one.
  await (await current())?.unsubscribe();
  await send(
    'POST',
    '/push',
    (await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) })).toJSON(),
  );
  return 'on';
}

export async function turnOff(send) {
  const phone = supported && (await current());
  if (!phone) return;
  await send('DELETE', '/push', { endpoint: phone.endpoint }).catch(() => {});
  await phone.unsubscribe();
}
