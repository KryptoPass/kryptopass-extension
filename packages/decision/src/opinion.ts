/** What a form may be for, and a field in it. */
export type Purpose = 'login' | 'signup' | 'passwordChange' | 'recovery' | 'oneTimeCode' | 'payment'
  | 'address' | 'newsletter' | 'contact' | 'search' | 'other';
export type FieldRole = 'username' | 'email' | 'currentPassword' | 'newPassword' | 'oneTimeCode' | 'tel'
  | 'name' | 'givenName' | 'familyName' | 'organization' | 'street' | 'address2' | 'city' | 'region'
  | 'postalCode' | 'country' | 'cardName' | 'cardNumber' | 'cardExpiry' | 'cardMonth' | 'cardYear'
  | 'cardCode' | 'birthday' | 'search' | 'captcha' | 'other';

export type Guess<T> = Readonly<{ is: T; confidence: number }>;
/** What any model has to answer about a form. Here nobody knows which one it is. */
export type Opinion = Readonly<{
  /** Most likely first. */
  purposes: readonly Guess<Purpose>[];
  /** `newPassword`: how likely it is to ask for one, whatever comes first. */
  fields: readonly (Guess<FieldRole> & { ref: number; newPassword: number })[];
}>;
