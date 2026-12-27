import type { Opinion } from '@kryptopass/decision';
import type { Group } from '@kryptopass/page-messages';
import type { Mark } from '@kryptopass/password-rules';

/** Name of the connection between the extension and the model. */
export const MODEL = 'model';

/** What a form is for, or which words around a password state its rules. */
export type Asked =
  | Readonly<{ group: Group; path: string }>
  | Readonly<{ title: string; texts: readonly string[] }>;
export type Question = Asked & Readonly<{ id: number }>;
export type Answer =
  | Readonly<{ type: 'opinion'; id: number; opinion: Opinion }>
  | Readonly<{ type: 'marks'; id: number; marks: readonly Mark[] }>
  | Readonly<{ type: 'failed'; id: number }>
  | Readonly<{ type: 'loaded'; ms: number }>;
