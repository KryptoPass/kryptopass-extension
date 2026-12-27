// Fields with a new password from KryptoPass. The page's agent writes them and
// the content script sees them sent: two scripts, but one isolated world, which
// the page cannot reach.
const scope = globalThis as typeof globalThis & { kryptopassFresh?: WeakSet<HTMLInputElement> };
const fields = scope.kryptopassFresh ??= new WeakSet();

export function markFresh(field: HTMLInputElement, fresh: boolean): void {
  if (fresh) fields.add(field);
  else fields.delete(field);
}

export const isFresh = (field: HTMLInputElement) => fields.has(field);
