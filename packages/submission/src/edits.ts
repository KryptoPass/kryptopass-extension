/** Which fields the user edited. Only the nodes, never what they hold. */
export class Edits {
  private secrets = new WeakSet<HTMLInputElement>();
  private secret?: WeakRef<HTMLInputElement>;
  private text?: WeakRef<HTMLInputElement>;

  note(field: HTMLInputElement, trusted: boolean): void {
    // A user filled by KryptoPass also counts: the password may be typed.
    if (['text', 'email', 'tel'].includes(field.type)) this.text = new WeakRef(field);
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

  /** Once per edit: Enter, click and submit can all belong to one action. */
  takeText(field: HTMLInputElement): boolean {
    if (this.text?.deref() !== field) return false;
    this.text = undefined;
    return true;
  }

  clear(): void {
    this.secrets = new WeakSet();
    this.secret = undefined;
    this.text = undefined;
  }
}
