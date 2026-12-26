import type { Group } from '@kryptopass/page-messages';

/** What makes a form the same one another day: its texts and its fields, but
 * neither what they hold nor where the focus is. If the site changes it, it is
 * another form. */
export function shape({ source, heading, submit, actions, fields }: Group): string {
  return JSON.stringify([source, heading, submit, actions, fields.map(
    ({ type, autocomplete, name, id, label, placeholder, maxLength, inputMode, visible }) =>
      [type, autocomplete, name, id, label, placeholder, maxLength, inputMode, visible])]);
}
