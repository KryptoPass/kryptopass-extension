import type { Role } from '@kryptopass/heuristics';

/** Invented accounts for the prototype. KryptoPass will own all of this. */
export interface Account {
  id: string;
  label: string;
  values: Partial<Record<Role, string>>;
}

const account = (label: string): Account => ({
  id: label,
  label,
  values: { username: label, password: `inventada-${label}`, oneTimeCode: '123456' },
});

const ACCOUNTS: Record<string, Account[]> = {
  'http://una.localhost:8722': [account('alex@example.org')],
  'http://varias.localhost:8722': [
    account('alex@example.org'),
    account('trabajo@example.org'),
    account('pruebas@example.org'),
    account('admin@example.org'),
  ],
};

export const accountsFor = (origin: string): Account[] => ACCOUNTS[origin] ?? [];
