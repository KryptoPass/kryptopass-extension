import type { Opinion } from '@kryptopass/decision';
import type { Group } from '@kryptopass/page-messages';

/** Name of the connection between the extension and the model. */
export const MODEL = 'model';

export type Question = Readonly<{ id: number; group: Group; path: string }>;
export type Answer =
  | Readonly<{ type: 'opinion'; id: number; opinion: Opinion }>
  | Readonly<{ type: 'failed'; id: number }>
  | Readonly<{ type: 'loaded'; ms: number }>;
