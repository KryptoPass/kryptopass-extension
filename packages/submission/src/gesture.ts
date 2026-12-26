/** Something the user did that may send a form. */
export type Gesture = Readonly<{ target: Element; button: Element | null; key: boolean }>;

function activation(event: Event): Gesture | undefined {
  if (!event.isTrusted || !navigator.userActivation.isActive || document.visibilityState !== 'visible') return;
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return;
  if (event instanceof KeyboardEvent) {
    if (event.key === 'Enter' && !event.isComposing && !event.repeat && target instanceof HTMLInputElement) {
      return { target, button: null, key: true };
    }
  } else if (event instanceof SubmitEvent && target instanceof HTMLFormElement) {
    return { target, button: event.submitter, key: false };
  } else if (event instanceof MouseEvent && event.button === 0) {
    const button = target.closest('button, [role="button"], input[type="submit"], input[type="button"]');
    if (button && !button.matches(':disabled, [aria-disabled="true"], [type="reset"]')) {
      return { target: button, button, key: false };
    }
  }
}

export class Gestures {
  static readonly events = ['keydown', 'click', 'submit'] as const;
  private intent: HTMLFormElement | null = null;

  read(event: Event): Gesture | undefined {
    const gesture = activation(event);
    if (!gesture) return;
    const { target } = gesture;
    // requestSubmit() can produce an isTrusted submit even when it came
    // entirely from a script. Require activation of this very form.
    if (event instanceof SubmitEvent) return this.intent === target ? gesture : undefined;
    this.intent = target instanceof HTMLInputElement || target instanceof HTMLButtonElement
      ? target.form : target.closest('form');
    window.setTimeout(() => { this.intent = null; }, 0);
    return gesture;
  }
}
