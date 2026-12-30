/** Which fields the user edited. Only the nodes, never what they hold. */
export class Edits {
  private secrets = new WeakSet<HTMLInputElement>();
  private secret?: WeakRef<HTMLInputElement>;
  private text?: WeakRef<HTMLInputElement>;
  /** Users already sent as they are. */
  private taken = new WeakSet<HTMLInputElement>();

  note(field: HTMLInputElement, trusted: boolean): void {
    // A user filled by KryptoPass also counts: the password may be typed.
    if (['text', 'email', 'tel'].includes(field.type)) {
      this.text = new WeakRef(field);
      this.taken.delete(field);
    }
    // A password may be in plain text. Reading the form tells which one it is.
    if (field.type !== 'password' && field.type !== 'text') return;
    // A fill emits untrusted input events and clears any earlier edit, even
    // after its deadline.
    if (trusted) {
      this.secrets.add(field);
      this.secret = new WeakRef(field);
    } else {
      this.secrets.delete(field);
    }
  }

  /** Cheap: whether it is worth reading the page after a gesture. */
  get any(): boolean {
    return Boolean(this.secret?.deref()?.isConnected || this.text?.deref()?.isConnected);
  }

  typedSecret(field: HTMLInputElement): boolean {
    return this.secrets.has(field);
  }

  /** Cheap: whether the form of the event brings a user that nobody typed here, as
   * a sign-up does with the one of the sign-in. */
  brings(event: Event): boolean {
    const target = event.composedPath()[0];
    const form = target instanceof Element ? target.closest('form') : null;
    return form !== null && [...form.querySelectorAll('input')].some((field) => field.value !== '' && !this.taken.has(field)
      && (field.type === 'email' || /\b(username|email)\b/.test(field.autocomplete)));
  }

  /** Once per edit: Enter, click and submit can all belong to one action. */
  takeText(field: HTMLInputElement): boolean {
    if (this.taken.has(field)) return false;
    this.taken.add(field);
    if (this.text?.deref() === field) this.text = undefined;
    return true;
  }

  clear(): void {
    this.secrets = new WeakSet();
    this.secret = undefined;
    this.text = undefined;
    this.taken = new WeakSet();
  }
}
