import { browser } from 'wxt/browser';

// The forms for which the user already chose an account when it was not clear
// that they were a sign-in. In memory, until the browser closes: KryptoPass
// asks again after a lock in any case, so losing them only costs one question.
const KEY = 'answers';
const KEPT = 200;
let writing: Promise<unknown> = Promise.resolve();

async function read(): Promise<string[]> {
  const raw: unknown = (await browser.storage.session.get(KEY))[KEY];
  return Array.isArray(raw) ? raw.filter((item) => typeof item === 'string') : [];
}

/** Neither the site nor the texts of the page are kept. */
async function digest(origin: string, form: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([origin, form])));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function answered(origin: string, form: string): Promise<boolean> {
  return (await read()).includes(await digest(origin, form));
}

export function remember(origin: string, form: string): Promise<void> {
  const next = writing.then(async () => {
    const key = await digest(origin, form);
    const others = (await read()).filter((item) => item !== key);
    await browser.storage.session.set({ [KEY]: [...others, key].slice(-KEPT) });
  });
  writing = next.catch(() => {});
  return next;
}
