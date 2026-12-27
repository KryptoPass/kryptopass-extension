/** Lengths written in words: the ones that sites use. */
const numbers: Readonly<Record<string, readonly string[]>> = {
  4: ['four', 'cuatro', 'quatro', 'quatre', 'vier', 'quattro'],
  5: ['five', 'cinco', 'cinq', 'fünf', 'cinque'],
  6: ['six', 'seis', 'sechs', 'sei'],
  7: ['seven', 'siete', 'sete', 'sept', 'sieben', 'sette'],
  8: ['eight', 'ocho', 'oito', 'huit', 'acht', 'otto'],
  9: ['nine', 'nueve', 'nove', 'neuf', 'neun'],
  10: ['ten', 'diez', 'dez', 'dix', 'zehn', 'dieci'],
  12: ['twelve', 'doce', 'doze', 'douze', 'zwölf', 'dodici'],
  14: ['fourteen', 'catorce', 'quatorze', 'vierzehn', 'quattordici'],
  15: ['fifteen', 'quince', 'quinze', 'fünfzehn', 'quindici'],
  16: ['sixteen', 'dieciséis', 'dezesseis', 'seize', 'sechzehn', 'sedici'],
  20: ['twenty', 'veinte', 'vinte', 'vingt', 'zwanzig', 'venti'],
};
const known = new Map(Object.entries(numbers).flatMap(([value, names]) => names.map((name) => [name, Number(value)])));

export function numberOf(quote: string): number | undefined {
  return /^\d{1,5}$/.test(quote) ? Number(quote) : known.get(quote.toLowerCase());
}

/** What a site forbids by its name. The rest, like "your name" or "common
 * passwords", never comes out of a generator. */
export const forbids = {
  symbols: /special|symbol|símbolo|especia|spécia|speciale|sonderzeichen|記号|特殊|符号|특수|спец/iu,
  accents: /accent|acento|tilde|umlaut|diacrit|diakrit|unicode|emoji|non-(latin|ascii)|кирилл|русск/iu,
} as const;
