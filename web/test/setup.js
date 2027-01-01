// The tests run in jsdom, a browser without a screen. These are the parts that it does not have.
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

// "Yes" to every question, so also to "reduce motion": the animations then show their last picture at once.
window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
SVGElement.prototype.getTotalLength = () => 100;
SVGElement.prototype.getPointAtLength = () => ({ x: 0, y: 0 });
HTMLDialogElement.prototype.showModal ??= function showModal() {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function close() {
  this.open = false;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  history.replaceState(null, '', '/');
});
afterEach(cleanup);
