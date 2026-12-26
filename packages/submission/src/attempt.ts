import { visible } from '@kryptopass/page-parser';

const purpose = (node: HTMLInputElement) => JSON.stringify([node.name, node.id, node.autocomplete]);

/** A field that was sent. React may keep its node and turn it into the field of
 * the next step. "Show password" also changes its type, but not what it asks. */
class Sent {
  private readonly ref: WeakRef<HTMLInputElement>;
  private readonly purpose: string;
  constructor(node: HTMLInputElement) {
    this.ref = new WeakRef(node);
    this.purpose = purpose(node);
  }
  is(node: HTMLInputElement): boolean {
    return this.ref.deref() === node;
  }
  asks(node = this.ref.deref()): node is HTMLInputElement {
    return node !== undefined && this.is(node) && (node.type === 'password' || purpose(node) === this.purpose);
  }
  get shown(): boolean {
    const node = this.ref.deref();
    return this.asks(node) && visible(node);
  }
}

/** The account sent from this document, while its form may still be there. */
export class Attempt {
  readonly id = crypto.randomUUID();
  private readonly password: Sent;
  private readonly user: Sent | null;
  constructor(password: HTMLInputElement, user: HTMLInputElement | null) {
    this.password = new Sent(password);
    this.user = user && new Sent(user);
  }
  /** The same action, seen again through another event. */
  sent(password: HTMLInputElement): boolean {
    return this.password.is(password);
  }
  /** Typing in its fields means that the site did not accept them. */
  corrects(field: HTMLInputElement): boolean {
    return this.password.asks(field) || Boolean(this.user?.asks(field));
  }
  get pending(): boolean {
    return this.password.shown;
  }
}
