import { browser } from 'wxt/browser';
import { accountFields, classify } from '@kryptopass/heuristics';
import { readSaveMessage, type SaveMessage } from '@kryptopass/page-messages';
import { PageParser, submittedGroup, visible } from '@kryptopass/page-parser';

function send(message: SaveMessage): Promise<unknown> {
  return browser.runtime.sendMessage(message).catch(() => undefined);
}

function activation(event: Event) {
  if (!event.isTrusted || !navigator.userActivation.isActive || document.visibilityState !== 'visible') return;
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return;
  if (event instanceof KeyboardEvent) {
    if (event.key === 'Enter' && !event.isComposing && !event.repeat && target instanceof HTMLInputElement) {
      return { target, button: null };
    }
  } else if (event instanceof SubmitEvent && target instanceof HTMLFormElement) {
    return { target, button: event.submitter };
  } else if (event instanceof MouseEvent && event.button === 0) {
    const button = target.closest('button, [role="button"], input[type="submit"], input[type="button"]');
    if (button && !button.matches(':disabled, [aria-disabled="true"], [type="reset"]')) {
      return { target: button, button };
    }
  }
}

/** Only after a submission advanced, on the same origin, for a bounded time.
 * A failed login can render its form well after the document loads. */
function watchReturn(attempt: string, until: number): () => void {
  let timer: number;
  function inspect() {
    if (Date.now() >= until) return;
    const parser = new PageParser(document, () => false);
    const { input } = parser.scan(true);
    const login = input.groups.some((group) => {
      const verdict = classify({ groups: [group], incomplete: input.incomplete }, true);
      return verdict.kind === 'match' && verdict.intent === 'login';
    });
    if (login) {
      void send({ v: 1, type: 'returned', attempt });
      return;
    }
    timer = window.setTimeout(inspect, 1500);
  }
  timer = window.setTimeout(inspect, 150);
  return () => window.clearTimeout(timer);
}

export function listenForSubmissions(): void {
  // Only remember which nodes the user edited. In particular, a fill emits
  // untrusted input events and clears any earlier edit, even after its TTL.
  let edited = new WeakSet<HTMLInputElement>();
  let candidate: WeakRef<HTMLInputElement> | undefined;
  let local: { attempt: string; field: WeakRef<HTMLInputElement>; user: WeakRef<HTMLInputElement> } | undefined;
  let intent: HTMLFormElement | null = null;
  let stopWatching: (() => void) | undefined;
  window.addEventListener('input', (event) => {
    const field = event.composedPath()[0];
    if (!(field instanceof HTMLInputElement)) return;
    if (local && event.isTrusted && (local.field.deref() === field || local.user.deref() === field)) {
      void send({ v: 1, type: 'returned', attempt: local.attempt });
      local = undefined;
    }
    if (field.type !== 'password') return;
    if (event.isTrusted) {
      edited.add(field);
      candidate = new WeakRef(field);
    } else {
      edited.delete(field);
    }
  }, true);

  function submit(event: Event) {
    if (!candidate?.deref()?.isConnected) return;
    const action = activation(event);
    if (!action) return;
    // requestSubmit() can produce an isTrusted submit even when it came
    // entirely from a script. Require activation of this very form.
    if (event instanceof SubmitEvent) {
      if (intent !== action.target) return;
    } else {
      const { target } = action;
      intent = target instanceof HTMLInputElement || target instanceof HTMLButtonElement
        ? target.form : target.closest('form');
      window.setTimeout(() => { intent = null; }, 0);
    }
    const block = submittedGroup(action.target, action.button);
    if (!block) return;
    const refs = accountFields(block.group, block.action);
    if (!refs) return;
    const users = refs.usernames.map(block.node);
    const secrets = refs.passwords.map(block.node);
    const [user] = users;
    const [field] = secrets;
    if (!user || !field) return;
    if (event instanceof KeyboardEvent && !block.group.fields.some(({ ref }) => block.node(ref) === action.target)) return;
    const same = (nodes: HTMLInputElement[]) => nodes.every((node) => node.value === nodes[0]!.value);
    if (!secrets.every((node) => edited.has(node) && node.validity.valid) || !user.validity.valid
      || !same(secrets) || !same(users)) return;
    const attempt = crypto.randomUUID();
    const message = readSaveMessage({
      v: 1, type: 'submitted', attempt, username: user.value, password: field.value,
    });
    if (!message) return;
    // Enter, click and submit can all belong to the same action.
    if (local?.field.deref() === field) return;
    local = { attempt, field: new WeakRef(field), user: new WeakRef(user) };
    window.setTimeout(() => {
      if (local?.attempt === attempt) local = undefined;
    }, 15_000);
    stopWatching?.();
    void send(message);
  }
  for (const type of ['keydown', 'click', 'submit']) window.addEventListener(type, submit, true);
  window.addEventListener('pagehide', () => {
    candidate = undefined;
    edited = new WeakSet();
    local = undefined;
    stopWatching?.();
  });

  browser.runtime.onMessage.addListener((raw, sender) => {
    if (sender.id !== browser.runtime.id || sender.tab || raw?.v !== 1 || raw.type !== 'progress'
      || typeof raw.attempt !== 'string') return;
    const attempt = raw.attempt;
    const original = local?.attempt === attempt;
    if (original) {
      const field = local?.field.deref();
      if (field && visible(field)) return;
    }
    void send({ v: 1, type: original ? 'gone' : 'arrived', attempt }).then((until) => {
      if (typeof until !== 'number' || until <= Date.now()) return;
      stopWatching?.();
      stopWatching = watchReturn(attempt, until);
    });
  });
}
