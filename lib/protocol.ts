/** What a login field holds. `newPassword` marks forms that must be left alone. */
export type Hint = 'username' | 'password' | 'oneTimeCode' | 'newPassword';
export type Values = Partial<Record<Hint, string>>;

/** What the page script returns when it is injected. */
export interface PageState {
  origin: string;
  hints: Hint[];
}

/** Background → page: fill now and follow the login until `until`. */
export interface Start {
  type: 'start';
  until: number;
}

/** Page → background: empty fields that could be filled. */
export interface Offer {
  type: 'offer';
  hints: Hint[];
}
