import { browser } from 'wxt/browser';
import { readSaveMessage, type SaveMessage } from '@kryptopass/page-messages';
import { Attempt, Edits, Gestures, readSending, watchReturn } from '@kryptopass/submission';
import { isFresh, markFresh } from './fresh';

/** How long the same form can be sent again without being another attempt. */
const ATTEMPT_MS = 15_000;

function send(message: SaveMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message).catch(() => undefined);
}

export function listenForSubmissions(): void {
  const edits = new Edits();
  const gestures = new Gestures();
  let attempt: Attempt | undefined;
  let stopWatching: (() => void) | undefined;

  window.addEventListener('input', (event) => {
    const field = event.composedPath()[0];
    if (!(field instanceof HTMLInputElement)) return;
    // What the user types is theirs, also where KryptoPass wrote.
    if (event.isTrusted) markFresh(field, false);
    // KryptoPass writes another when the page refuses the last one.
    const own = event.isTrusted || isFresh(field);
    if (attempt && own && attempt.corrects(field)) {
      void send({ v: 1, type: 'returned', attempt: attempt.id });
      attempt = undefined;
    }
    edits.note(field, own);
  }, true);

  function submit(event: Event) {
    const gesture = (edits.any || edits.brings(event)) && gestures.read(event);
    const sending = gesture && readSending(gesture, edits, isFresh);
    if (!sending) return;
    if (sending.kind === 'user') {
      const message = readSaveMessage({ v: 1, type: 'named', username: sending.username });
      if (message) void send(message);
      return;
    }
    const { password, user, username, sure, fresh } = sending;
    // Enter, click and submit can all belong to the same action.
    if (attempt?.sent(password)) return;
    const next = new Attempt(password, user);
    const message = readSaveMessage({
      v: 1, type: 'submitted', attempt: next.id, username, sure, password: password.value, fresh,
    });
    if (!message) return;
    attempt = next;
    window.setTimeout(() => {
      if (attempt === next) attempt = undefined;
    }, ATTEMPT_MS);
    stopWatching?.();
    void send(message);
  }
  for (const type of Gestures.events) window.addEventListener(type, submit, true);
  window.addEventListener('pagehide', () => {
    edits.clear();
    attempt = undefined;
    stopWatching?.();
  });

  browser.runtime.onMessage.addListener((raw, sender) => {
    if (sender.id !== browser.runtime.id || sender.tab || raw?.v !== 1 || raw.type !== 'progress'
      || typeof raw.attempt !== 'string') return;
    const id: string = raw.attempt;
    const own = attempt?.id === id;
    if (own && attempt?.pending) return;
    void send({ v: 1, type: own ? 'gone' : 'arrived', attempt: id }).then((until) => {
      if (typeof until !== 'number' || until <= Date.now()) return;
      stopWatching?.();
      stopWatching = watchReturn(until, raw.fresh === true, () => void send({ v: 1, type: 'returned', attempt: id }));
    });
  });
}
