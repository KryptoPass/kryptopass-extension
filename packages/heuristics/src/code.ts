import { limits } from '@kryptopass/page-messages';
import { abstain, type Evidence } from './evidence.ts';
import type { Verdict } from './verdict.ts';
import { code, notCode, otpLabel, words } from './words.ts';

/** A code with a field for each digit. */
export function splitCode({ group, manual, visible: cells }: Evidence): Verdict {
  const { id } = group;
  const heading = words(group.heading);
  const explicit = cells.some((s) => s.explicit && s.strongCode);
  const [first, ...rest] = cells;
  if (!first || cells.length < 4 || cells.length > limits.codeCells || cells.length !== group.fields.length
    || notCode.test(heading)
    || !(explicit || code.test(heading) || otpLabel.test(heading) || cells.some((s) => s.role === 'oneTimeCode'))
    || !cells.every(({ field, role, label, explicit: declared }) =>
      field.maxLength === 1 && (field.type === 'text' || field.type === 'tel')
      && (role === null || role === 'oneTimeCode') && !notCode.test(label)
      && (declared || field.autocomplete.every((token) => token === 'off'))
      && (explicit || field.inputMode === 'numeric' || field.type === 'tel'))) {
    return abstain(id, 'ambiguousField');
  }
  if (cells.some(({ field }) => !field.editable)) return abstain(id, 'ineligibleField');
  if (!manual && cells.some(({ field }) => !field.empty)) return abstain(id, 'filledFields');
  return {
    kind: 'match', intent: 'verification', group: id, reasons: [explicit ? 'autocomplete' : 'fieldLayout'],
    targets: [{ role: 'oneTimeCode', refs: [first.field.ref, ...rest.map((s) => s.field.ref)] }],
  };
}
