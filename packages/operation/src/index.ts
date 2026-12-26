/** What a person does with an account. */
export type Operation = 'signIn' | 'create' | 'update';

/** What any operation is made of. */
export type Piece =
  /** Who they are. */
  | 'identity'
  /** That it is them. */
  | 'proof'
  /** What will prove it from now on. */
  | 'newProof'
  /** Their name, address, telephone or card. */
  | 'profile';

/** What a page may ask for in each one. Which of them, and in what order, is
 * for the page to say. */
export const pieces: Readonly<Record<Operation, readonly Piece[]>> = {
  signIn: ['identity', 'proof'],
  create: ['identity', 'newProof', 'profile', 'proof'],
  update: ['proof', 'newProof', 'identity', 'profile'],
};

/** Each value that KryptoPass can give, and the piece that it is. */
const values = {
  username: 'identity',
  password: 'proof',
  oneTimeCode: 'proof',
} as const satisfies Record<string, Piece>;
export type Value = keyof typeof values;

/** The values that an operation may need. */
export function valuesOf(operation: Operation): readonly Value[] {
  return (Object.keys(values) as Value[]).filter((value) => pieces[operation].includes(values[value]));
}
