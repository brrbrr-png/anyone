// Small notes that this phone keeps. Some browsers block storage in private windows. Then the app still works,
// but it forgets them when the page is closed.
import { PHONE } from './router.js';

const safely = (action) => {
  try {
    return action();
  } catch {
    return null;
  }
};

const note = (store, key) => ({
  read: () => safely(() => store().getItem(key)),
  save: (value) => {
    safely(() => (value ? store().setItem(key, value) : store().removeItem(key)));
  },
});

// The demo: { phones: [{ name, role, token }], admin, … }. It lasts as long as the tab.
const demoNote = note(() => sessionStorage, 'anyone.demo');
export const demo = {
  read: () => safely(() => JSON.parse(demoNote.read())),
  save: (value) => demoNote.save(value && JSON.stringify(value)),
};

// A phone in the demo is already signed in, and never changes who is signed in outside the demo.
const demoToken = () => {
  const saved = demo.read();
  return (PHONE === '9' ? saved?.admin : saved?.phones[PHONE])?.token ?? null;
};
export const savedToken = PHONE ? { read: demoToken, save() {} } : note(() => localStorage, 'anyone.token');

// Opening the email app can make a phone reload our page, so we remember who is waiting for a code.
export const waitingEmail = note(() => sessionStorage, 'anyone.email');
// Someone who already had an account just signed in, so the first page greets them until they close the tab.
export const greeting = note(() => sessionStorage, `anyone.greeting.${PHONE ?? ''}`);
// The last yes that we celebrated, so the big picture comes only once.
export const celebrated = note(() => sessionStorage, `anyone.celebrated.${PHONE ?? ''}`);
