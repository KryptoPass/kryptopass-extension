import { accountFields, usernameStep } from '@kryptopass/heuristics';
import { submittedGroup } from '@kryptopass/page-parser';
import type { Edits } from './edits';
import type { Gesture } from './gesture';

export type Sending =
  /** A step that only asks for the user. */
  | Readonly<{ kind: 'user'; username: string }>
  /** `sure`: the user comes from a field and not from a text of the page. */
  | Readonly<{
      kind: 'account'; password: HTMLInputElement; user: HTMLInputElement | null;
      username: string | null; sure: boolean;
    }>;

const same = (nodes: readonly HTMLInputElement[]) => nodes.every((node) => node.value === nodes[0]!.value);

/** What a gesture sends. Synchronous: the site may replace the form at once. */
export function readSending({ target, button, key }: Gesture, edits: Edits): Sending | undefined {
  const block = submittedGroup(target, button);
  if (!block || (key && !block.group.fields.some(({ ref }) => block.node(ref) === target))) return;
  const step = usernameStep(block.group, block.pressed);
  if (step !== undefined) {
    const field = block.node(step);
    const username = field.value.trim();
    return username && field.validity.valid && edits.takeText(field) ? { kind: 'user', username } : undefined;
  }
  const refs = accountFields(block.group, block.action);
  if (!refs) return;
  const users = refs.usernames.map(block.node);
  const secrets = refs.passwords.map(block.node);
  const [user = null] = users;
  const [password] = secrets;
  if (!password || !same(secrets) || !secrets.every((node) => edits.typedSecret(node) && node.validity.valid)) return;
  if (user) {
    if (!user.validity.valid || !same(users)) return;
    return { kind: 'account', password, user, username: user.value, sure: true };
  }
  const shown = block.shown(secrets);
  if (shown === false) return;
  return { kind: 'account', password, user, username: shown?.name ?? null, sure: shown?.sure ?? false };
}
