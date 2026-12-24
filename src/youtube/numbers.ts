/** Numerals as spoken words. A plus stands before the stressed vowel, one-syllable words need none. */
export type Case = 'nom' | 'gen' | 'dat' | 'acc' | 'ins' | 'prep';
export type Gender = 'm' | 'f' | 'n';
export const CASES: readonly Case[] = ['nom', 'gen', 'dat', 'acc', 'ins', 'prep'];
const words = (text: string) => text.split(' ');
const ONE: Record<Gender, string[]> = { m: words('од+ин одног+о одном+у од+ин одн+им одн+ом'), f: words('одн+а одн+ой одн+ой одн+у одн+ой одн+ой'), n: words('одн+о одног+о одном+у одн+о одн+им одн+ом') };
const FEW: Record<number, string[]> = { 2: words('два двух двум два двум+я двух'), 3: words('три трёх трём три трем+я трёх'), 4: words('чет+ыре четырёх четырём чет+ыре четырьм+я четырёх') };
/** From five on: the plain form, the one for whom or of whom, and the one with whom. */
const MANY: Record<number, string[]> = {
  5: words('пять пят+и пять+ю'), 6: words('шесть шест+и шесть+ю'), 7: words('семь сем+и семь+ю'), 8: words('в+осемь восьм+и восемь+ю'), 9: words('д+евять девят+и девять+ю'), 10: words('д+есять десят+и десять+ю'),
  ...Object.fromEntries(words('одинн+адцат двен+адцат трин+адцат чет+ырнадцат пятн+адцат шестн+адцат семн+адцат восемн+адцат девятн+адцат').map((s, i) => [11 + i, [`${s}ь`, `${s}и`, `${s}ью`]])),
  20: words('дв+адцать двадцат+и двадцать+ю'), 30: words('тр+идцать тридцат+и тридцать+ю'), 40: words('с+орок сорок+а сорок+а'),
  50: words('пятьдес+ят пят+идесяти пять+юдесятью'), 60: words('шестьдес+ят шест+идесяти шесть+юдесятью'), 70: words('с+емьдесят сем+идесяти семь+юдесятью'), 80: words('в+осемьдесят восьм+идесяти восемь+юдесятью'), 90: words('девян+осто девян+оста девян+оста'),
};
const HUNDREDS = words('сто дв+ести тр+иста чет+ыреста пятьс+от шестьс+от семьс+от восемьс+от девятьс+от');
const PLURAL_HUNDRED: Partial<Record<Case, string>> = { gen: 'с+от', dat: 'ст+ам', ins: 'ст+ами', prep: 'ст+ах' };
const plain = (word: string) => word.replaceAll('+', ''), at = (which: Case) => CASES.indexOf(which);

/** один килл, два килла, пять киллов. */
export const plural = (n: number, one: string, few: string, many: string): string => {
  const ten = Math.abs(n) % 10, hundred = Math.abs(n) % 100;
  return ten === 1 && hundred !== 11 ? one : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? few : many;
};
function small(n: number, which: Case, gender: Gender): string {
  if (n === 1) return ONE[gender][at(which)];
  if (n === 2 && gender === 'f' && (which === 'nom' || which === 'acc')) return 'две';
  if (FEW[n]) return FEW[n][at(which)];
  return MANY[n][which === 'nom' || which === 'acc' ? 0 : which === 'ins' ? 2 : 1];
}
function below(n: number, which: Case, gender: Gender): string[] {
  const out: string[] = [], hundreds = Math.floor(n / 100), rest = n % 100;
  if (hundreds) out.push(which === 'nom' || which === 'acc' ? HUNDREDS[hundreds - 1] : hundreds === 1 ? 'ста' : plain(small(hundreds, which, 'm')) + PLURAL_HUNDRED[which]!);
  if (rest > 20 && rest % 10) out.push(small(rest - rest % 10, which, gender), small(rest % 10, which, gender)); else if (rest) out.push(small(rest, which, gender));
  return out;
}
const SCALES: [number, string[], string[]][] = [
  [1e9, words('милли+ард милли+арда милли+арду милли+ард милли+ардом милли+арде'), words('милли+арды милли+ардов милли+ардам милли+арды милли+ардами милли+ардах')],
  [1e6, words('милли+он милли+она милли+ону милли+он милли+оном милли+оне'), words('милли+оны милли+онов милли+онам милли+оны милли+онами милли+онах')],
  [1e3, words('т+ысяча т+ысячи т+ысяче т+ысячу т+ысячей т+ысяче'), words('т+ысячи т+ысяч т+ысячам т+ысячи т+ысячами т+ысячах')],
];
/** «дв+адцать одн+а», «пят+и», «двум+я». Up to a billion. */
export function cardinal(n: number, which: Case = 'nom', gender: Gender = 'm', animate = false): string {
  if (n < 0) return `м+инус ${cardinal(-n, which, gender, animate)}`;
  if (n === 0) return words('ноль нол+я нол+ю ноль нолём нол+е')[at(which)];
  const out: string[] = [];
  let rest = n;
  for (const [size, one, many] of SCALES) {
    const count = Math.floor(rest / size);
    if (!count) continue;
    rest %= size;
    if (count > 1 || out.length) out.push(...below(count, which, size === 1000 ? 'f' : 'm'));
    out.push(which === 'nom' || which === 'acc' ? plural(count, one[at(which)], one[1], many[1]) : plural(count, one[at(which)], many[at(which)], many[at(which)]));
  }
  if (rest) {
    // Living beings: «за двух», but «за дв+адцать два».
    const last = rest % 100 > 20 ? rest % 10 : rest % 100, living = animate && which === 'acc' && gender !== 'n' && (last === 1 && gender === 'm' || last > 1 && last < 5 && n < 5);
    out.push(...below(rest, which, gender));
    if (living) out[out.length - 1] = last === 1 ? ONE.m[1] : FEW[last][1];
  }
  return out.join(' ');
}

const ORDINALS = words('п+ерв втор тр+ет четвёрт п+ят шест седьм восьм дев+ят дес+ят одинн+адцат двен+адцат трин+адцат чет+ырнадцат пятн+адцат шестн+адцат семн+адцат восемн+адцат девятн+адцат');
const TENS = words('двадц+ат тридц+ат сороков пятидес+ят шестидес+ят семидес+ят восьмидес+ят девян+ост');
const HARD: Record<Gender | 'pl', string[]> = { m: words('ый ого ому ый ым ом'), f: words('ая ой ой ую ой ой'), n: words('ое ого ому ое ым ом'), pl: words('ые ых ым ые ыми ых') };
const LAST: Record<Gender | 'pl', string[]> = { m: words('ий ьего ьему ий ьим ьем'), f: words('ья ьей ьей ью ьей ьей'), n: words('ье ьего ьему ье ьим ьем'), pl: words('ьи ьих ьим ьи ьими ьих') };
/** «п+ятый», «дв+адцать втор+ой», «тр+етьего». */
export function ordinal(n: number, which: Case = 'nom', gender: Gender | 'pl' = 'm', animate = false): string {
  const rest = n % 100, head = n - (rest > 20 && rest % 10 ? rest % 10 : rest || n % 1000 || n);
  const own = n - head, stem = own < 20 ? ORDINALS[own - 1] : own < 100 ? TENS[own / 10 - 2] : own === 100 ? 'с+от' : own < 1000 ? `${plain(small(own / 100, 'gen', 'm'))}с+от` : `${own === 1000 ? '' : plain(below(own / 1000, 'gen', 'm').join(''))}т+ысячн`;
  const i = which === 'acc' && (gender === 'm' || gender === 'pl') ? animate ? 1 : 0 : at(which), end = (stem === 'тр+ет' ? LAST : HARD)[gender][i];
  // Where the stem has no stress the ending carries it: втор+ой, шест+ого.
  return `${head ? `${cardinal(head)} ` : ''}${stem}${/[+ё]/.test(stem) ? end : `+${end === 'ый' ? 'ой' : end}`}`;
}
