import { browser } from 'wxt/browser';

export const NEAR = 'near';
const AGAIN_MS = 20_000;

/** Tells the extension that a sign-in may follow, so that the model is ready
 * when the user asks for it. Says nothing about the page. */
export function announceSignIn(): void {
  let last = -Infinity;
  window.addEventListener('focusin', (event) => {
    const field = event.composedPath()[0];
    if (!(field instanceof HTMLInputElement) || performance.now() - last < AGAIN_MS) return;
    const account = field.type === 'password' || field.type === 'email'
      || /\busername\b/.test(field.autocomplete) || field.form?.querySelector('input[type="password"]');
    if (!account) return;
    last = performance.now();
    void browser.runtime.sendMessage(NEAR).catch(() => {});
  }, { capture: true, passive: true });
}
