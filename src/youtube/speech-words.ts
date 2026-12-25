import { cardinal, CASES, ordinal, plural, type Case, type Gender } from './numbers';
import { tidy, unify } from './speech-text';

/**
 * Whatever a person types into a phrase becomes Russian words: figures, Latin letters, short forms.
 * The common cases of tiny_voca_ru.frontend.normalize; dates, telephone numbers and roman numerals are left out.
 */
const L = 'а-яёА-ЯЁ', U = 'А-ЯЁ', V = 'аеёиоуыэюяАЕЁИОУЫЭЮЯ';
const plain = (word: string) => word.replaceAll('+', '').toLowerCase();

/** Twelve forms: one (nom gen dat acc ins prep), many (the same), and the form after 2 to 4 where it differs. */
const NOUNS: readonly [Gender, boolean, string[]][] = ([
  ['m', 'м+етр м+етра м+етру м+етр м+етром м+етре м+етры м+етров м+етрам м+етры м+етрами м+етрах'],
  ['m', 'килом+етр килом+етра килом+етру килом+етр килом+етром килом+етре килом+етры килом+етров килом+етрам килом+етры килом+етрами килом+етрах'],
  ['m', 'проц+ент проц+ента проц+енту проц+ент проц+ентом проц+енте проц+енты проц+ентов проц+ентам проц+енты проц+ентами проц+ентах'],
  ['f', 'сек+унда сек+унды сек+унде сек+унду сек+ундой сек+унде сек+унды сек+унд сек+ундам сек+унды сек+ундами сек+ундах'],
  ['f', 'мин+ута мин+уты мин+уте мин+уту мин+утой мин+уте мин+уты мин+ут мин+утам мин+уты мин+утами мин+утах'],
  ['m', 'ч+ас ч+аса ч+асу ч+ас ч+асом ч+асе час+ы час+ов час+ам час+ы час+ами час+ах час+а'],
  ['m', 'д+ень дн+я дн+ю д+ень днём дн+е дн+и дн+ей дн+ям дн+и дн+ями дн+ях'],
  ['m', 'р+аз р+аза р+азу р+аз р+азом р+азе раз+ы р+аз раз+ам раз+ы раз+ами раз+ах'],
  ['m', 'челов+ек челов+ека челов+еку челов+ека челов+еком челов+еке л+юди челов+ек челов+екам люд+ей людьм+и л+юдях', 'alive'],
  ['n', 'м+есто м+еста м+есту м+есто м+естом м+есте мест+а м+ест мест+ам мест+а мест+ами мест+ах'],
  ['m', 'р+убль рубл+я рубл+ю р+убль рублём рубл+е рубл+и рубл+ей рубл+ям рубл+и рубл+ями рубл+ях'],
  ['m', 'д+оллар д+оллара д+оллару д+оллар д+олларом д+олларе д+оллары д+олларов д+олларам д+оллары д+олларами д+олларах'],
  ['m', 'г+од г+ода г+оду г+од г+одом год+у г+оды л+ет год+ам г+оды год+ами год+ах'],
  ['m', 'эт+аж этаж+а этаж+у эт+аж этаж+ом этаж+е этаж+и этаж+ей этаж+ам этаж+и этаж+ами этаж+ах'],
  ['m', '+уровень +уровня +уровню +уровень +уровнем +уровне +уровни +уровней +уровням +уровни +уровнями +уровнях'],
] as const).map(([gender, forms, alive]) => [gender, !!alive, forms.split(' ')]);
const UNITS: Record<string, number> = { м: 0, км: 1, '%': 2, сек: 3, с: 3, мин: 4, ч: 5, чел: 8, руб: 10, р: 10, '₽': 10, $: 11 };
const AFTER: readonly [Case[], string][] = [
  [['gen'], 'без до из от у около после для кроме против среди вместо мимо возле свыше более менее больше меньше порядка выше ниже раньше позже'], [['acc', 'prep'], 'в во на'], [['acc', 'ins'], 'за под'], [['acc'], 'про через сквозь'], [['prep'], 'о об при'], [['dat'], 'к ко'], [['gen', 'ins'], 'с со'], [['ins'], 'между над перед'], [['dat', 'acc', 'prep'], 'по'],
];
const casesAfter = (before: string): Case[] => { const word = plain(/([\p{L}+-]+)\s+(?:м\+?инус\s+)?$/u.exec(before)?.[1] ?? ''); return AFTER.find(([, all]) => all.split(' ').includes(word))?.[0] ?? ['nom']; };
const formOf = ([, alive, forms]: typeof NOUNS[number], n: number, which: Case): string => {
  const i = CASES.indexOf(which);
  if (which !== 'nom' && which !== 'acc') return plural(n, forms[i], forms[6 + i], forms[6 + i]);
  return n && n % 1000 === 0 ? forms[7] : plural(n, forms[i], alive && which === 'acc' && n < 5 ? forms[7] : forms[12] ?? forms[1], forms[7]);
};
const counting = (cases: readonly Case[], n: number, by: boolean): Case => by ? n % 10 === 1 && n % 100 !== 11 ? 'dat' : 'acc' : cases[0];

const ENDINGS: readonly [string, [Case, Gender | 'pl'][]][] = [
  ['й ый ой ий', [['nom', 'm'], ['acc', 'm'], ['gen', 'f'], ['dat', 'f'], ['ins', 'f'], ['prep', 'f']]], ['я ая ья', [['nom', 'f']]], ['ю ую ью', [['acc', 'f']]], ['е ое ье', [['nom', 'n'], ['acc', 'n']]],
  ['го ого его ьего', [['gen', 'm']]], ['му ому ему ьему', [['dat', 'm']]], ['м', [['ins', 'm'], ['prep', 'm']]], ['ом ем ьем', [['prep', 'm']]], ['ым им ьим', [['ins', 'm']]], ['х ых их', [['gen', 'pl'], ['prep', 'pl']]], ['ми ыми ими', [['ins', 'pl']]],
];
/** They end like nouns, but say nothing about the number before them. */
const OTHERS = new Set('тогда когда всегда иногда никогда сюда туда куда сразу снова сначала потом рядом кругом дома вчера сегодня завтра если даже тоже также после вообще лучше дальше раньше позже почему потому нельзя слева справа сбоку сверху снизу сзади спереди впереди позади внутри снаружи издалека пока едва хотя слегка сперва почти чтобы пешком бегом верхом ползком целиком меня тебя себя'.split(' '));
/** «Топ 1 беру», «1 сижу»: verbs end like «пулю», so where no preposition promises a thing, only these are things. */
const THING = /(?:[бкптц]у|ию)$|^(?:игру|дыру|кобуру|камеру|машину|стену|зону|мину|арену|базу|крысу|трассу|голову|победу|команду|награду|засаду|звезду|пулю|неделю|землю|броню|деревню|обойму|крышу|кучу|удачу|задачу|ногу|дорогу|книгу)$/;
/** «У 1 были гранаты» is no «без 1 пули». */
const DID = /^(?!(?:пу|це|неде|зем|кап|пет|моде|ро|дуэ|мыс|бо|ми)ли$).+ли$/;
/** One thing as it is, though the word ends like «патроном» or «пулей». */
const WHOLE = /^(?:шлем|при[её]м|подъ[её]м|об[ъь][её]м|про[её]м|гром|разгром|погром|альбом|диплом|перелом|симптом|трофей|герой|музей|злодей)$/;
/** «Убил 1 врага»: men have another form than things, and it looks like «1 катка». */
const MEN = new Set('врага игрока бота противника соперника напарника тиммейта читера снайпера кемпера солдата бойца босса друга'.split(' '));
function figures(text: string): string {
  const units = Object.keys(UNITS).filter(u => u !== 'с').map(u => u === '$' ? '\\$' : u).join('|');
  const pattern = new RegExp(`(?<![\\d,])(\\d+)(?:,(\\d{1,2})(?!\\d))?(?:-([а-яё]+))?(?:\\s?(${units})(?:\\.(?=\\s*[а-яё\\d,]))?(?![${L}])|\\s(с)(?=\\s*(?:[,.?!;:—…]|$)))?(?:\\s+([${L}+]+))?`, 'g');
  const ahead = new RegExp(`^(?:-| — )\\d+(?:\\s?(${units})(?![${L}])|\\s+([${L}+]+))`);
  return text.replace(pattern, (whole: string, value: string, part: string | undefined, ending: string | undefined, unit: string | undefined, bare: string | undefined, word: string | undefined, place: number) => {
    const n = Number(value), /** Both numbers of «из 2-3 минут» stand after the same word and before the same noun. */ before = text.slice(0, place).replace(/\d+(?:-| — )$/, ''), range = word || unit || bare || ending || part ? null : ahead.exec(text.slice(place + whole.length)), cases = casesAfter(before), by = /(?:^|\s)по\s+$/i.test(before), rest = (said: string) => word ? `${said} ${word}` : said;
    if (value.length > 12 || value.length > 1 && value[0] === '0') return rest([...value].map(d => cardinal(Number(d))).join(' ') + (part ? ` ${[...part].map(d => cardinal(Number(d))).join(' ')}` : ''));
    if (part) { // 2,5 минуты: «две целых пять десятых минуты»
      const which = counting(cases, n, by), share = (count: number, stem: (c: Case, g: Gender | 'pl') => string) => count % 10 === 1 && count % 100 !== 11 ? stem(which, 'f') : stem(which === 'nom' || which === 'acc' ? 'gen' : which, 'pl');
      const said = [cardinal(n, which, 'f'), share(n, (c, g) => `ц+ел${g === 'f' ? { nom: 'ая', acc: 'ую' }[c as string] ?? 'ой' : { dat: 'ым', ins: 'ыми' }[c as string] ?? 'ых'}`), cardinal(Number(part), which, 'f'), share(Number(part), (c, g) => ordinal(10 ** part.length, c, g))];
      return rest(said.join(' ') + (unit || bare ? ` ${NOUNS[UNITS[unit ?? bare!]][2][1]}` : ''));
    }
    if (ending) {
      const key = word ? plain(word) : '', known = NOUNS.find(([, , forms]) => forms.some(f => plain(f) === key));
      // «из 2-х», «5-ти минут»: how many, not which one.
      if (/^(?:р?[её]|у)?х$/.test(ending) && n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) || /^[тм]и$/.test(ending) && n > 4 && n < 31) return rest(cardinal(n, 'gen'));
      if (/^[ыои]?й$/.test(ending) && n && n < 1e4 && (known ? known[0] === 'f' : key.length > 3 && (cases[0] === 'nom' ? /(?:ы|[кг]и|ии)$/ : /[еиы]$/).test(key) && !OTHERS.has(key))) return rest(ordinal(n, 'gen', 'f'));
      const readings = ENDINGS.find(([all]) => all.split(' ').includes(ending))?.[1], fits = readings && (cases.flatMap(c => readings.filter(r => r[0] === c))[0] ?? readings[0]);
      return rest(fits && n < 1e4 && n ? ordinal(n, ...fits) : `${cardinal(n, 'gen').replaceAll(' ', '').replaceAll('+', '')}${ending}`);
    }
    if (range) { // «2-3 минуты»: the first number is read as if the noun stood next to it, and without the noun.
      const [, measure, next] = range, key = plain(next ?? ''), noun = measure ? NOUNS[UNITS[measure]] : NOUNS.find(([, , forms]) => forms.some(f => plain(f) === key)), few = n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14);
      return cardinal(n, /[аяыи]ми$/.test(key) ? 'ins' : counting(cases, n, by), noun?.[0] ?? (few && /[ыи]$/.test(key) ? 'f' : 'm'), noun?.[1]);
    }
    const noun = unit || bare ? NOUNS[UNITS[unit ?? bare!]] : word ? NOUNS.find(([, , forms]) => forms.some(f => plain(f) === plain(word))) : undefined;
    if (noun === NOUNS[12] && word && n >= 1000 && n < 3000 && !/^(?:лет|года)$/.test(plain(word)) || noun === NOUNS[12] && word && n >= 1900 && n < 2100) {
      const which = [...cases.filter(c => c !== 'acc'), ...CASES].find(c => plain(noun[2][CASES.indexOf(c)]) === plain(word));
      if (which) return `${ordinal(n, which)} ${noun[2][CASES.indexOf(which)]}`;
    }
    if (unit || bare) { const which = counting(cases, n, by); return rest(`${cardinal(n, which, noun![0], noun![1])} ${formOf(noun!, n, which)}`); }
    if (noun) {
      const counted = (c: Case) => plain(formOf(noun, n, c)) === plain(word!), alone = (c: Case) => plain(noun[2][CASES.indexOf(c)]) === plain(word!);
      // «с 2 этажа» is no «с два этажа»: after a preposition the noun has its case, or else it stands alone.
      const which = [counting(cases, n, by), ...cases].find(counted) ?? (cases[0] !== 'nom' && cases.some(alone) ? undefined : CASES.find(counted));
      if (which) return `${cardinal(n, which, noun[0], noun[1])} ${formOf(noun, n, which)}`;
      // «на 6 этаже», «с 5 раза»: the noun stands alone, so the number is its place.
      const place = [...cases, ...CASES].find(alone);
      return place && n && n < 1e4 ? `${ordinal(n, place, noun[0], noun[1])} ${noun[2][CASES.indexOf(place)]}` : `${cardinal(n, cases[0], noun[0])} ${word}`;
    }
    // An unknown noun says by its ending how to count: два килла, две цели, двумя выстрелами.
    const last = n % 10, few = last > 1 && last < 5 && (n % 100 < 12 || n % 100 > 14), one = last === 1 && n % 100 !== 11, key = word && word.length > 3 ? plain(word) : '';
    const oblique = one ? null : /[аяыи]ми$/.test(key) ? 'ins' : /[ая]м$/.test(key) ? 'dat' : /[ая]х$/.test(key) ? 'prep' : few && /[оеё]в$/.test(key) ? 'gen' : null;
    // «с 1 патроном», «1 катка», «за 1 катку»: a single one agrees with its noun. Without a preposition the next word may be a verb.
    const free = cases[0] === 'nom', single: [Case, Gender] | null = !one || !key || OTHERS.has(key) || WHOLE.test(key) ? null : MEN.has(key) ? ['gen', 'm'] : MEN.has(key.replace(/у$/, 'а')) ? ['dat', 'm'] : /ом$/.test(key) && (free || cases.includes('ins')) ? ['ins', 'm'] : /[оеё]м$/.test(key) && cases.includes('prep') ? ['prep', 'm']
      : /[оеё]й$/.test(key) && cases.includes('ins') ? ['ins', 'f'] : /[ыи]$/.test(key) && cases.includes('gen') && !DID.test(key) ? ['gen', 'f'] : /[ая]$/.test(key) && free ? ['nom', 'f'] : /[^оа][ую]$/.test(key) && (free ? THING.test(key) : cases.includes('acc') && !cases.includes('dat')) ? ['acc', 'f'] : null;
    if (single) return rest(cardinal(n, ...single));
    return rest(cardinal(n, oblique ?? counting(cases, n, by), few && /[ыи]$/.test(key) ? 'f' : one && /о$/.test(key) ? 'n' : 'm'));
  });
}

const CYRILLIC = 'бэ вэ гэ дэ жэ зэ ка эль эм эн пэ эр эс тэ эф ха цэ че шэ щэ'.split(' '), LETTERS: Record<string, string> = { ...Object.fromEntries([...'бвгджзклмнпрстфхцчшщ'].map((c, i) => [c, CYRILLIC[i]])), й: 'и краткое', ъ: 'твёрдый знак', ь: 'мягкий знак' };
const LATIN_LETTERS = 'эй би си ди и эф джи эйч ай джей кей эль эм эн оу пи кью ар эс ти ю ви дабл_ю икс уай зед'.split(' ').map(w => w.replace('_', ' '));
/** The names of this game and of the places where a video lives come first, the rest is the voice's own list. */
const LATIN_WORDS = new Map('pubg=пабг pubgm=пабг mobile=моб+айл metro=метр+о royale=ро+яль kill=килл kills=киллс wh=волх+ак wallhack=волх+ак aim=+аим aimbot=аимб+от esp=и_эс_пи hp=хэп+э akm=ака+эм ak=ак+а fps=фэпэ+эс tiktok=тикт+ок shorts=ш+ортс ok=окей okay=окей email=имейл iphone=айфон ipad=айпад google=гугл youtube=ютуб github=гитх+аб apple=эппл windows=виндоус android=андроид telegram=телеграм whatsapp=вотсап online=онлайн offline=офлайн instagram=инстаграм hello=хэллоу world=ворлд start=старт the=зе and=энд app=апп web=веб com=ком'.split(' ').map(p => p.split('=') as [string, string]).map(([k, v]) => [k, v.replaceAll('_', ' ')]));
const LATIN_RULES: readonly [string, string][] = 'ssion=шн tion=шн ture=чер eigh=ей igh=ай sch=ш tch=ч sh=ш ch=ч zh=ж kh=х ph=ф th=т ck=к qu=кв oo=у ee=и ea=и ew=ю ou=ау ow=оу ai=ей ay=ей ey=ей oy=ой au=о aw=о wh=в gh=г ya=я yu=ю yo=ё ye=е a=а b=б c=к d=д e=е f=ф g=г h=х i=и j=дж k=к l=л m=м n=н o=о p=п q=к r=р s=с t=т u=у v=в w=в x=кс y=и z=з'.split(' ').map(p => p.split('=') as [string, string]);
function latin(word: string): string {
  const key = word.toLowerCase(), known = LATIN_WORDS.get(key);
  if (known) return known;
  if (word === word.toUpperCase() && word.length <= 5) return [...key].map(c => LATIN_LETTERS[c.charCodeAt(0) - 97]).join(' ');
  let out = '';
  for (let i = 0; i < key.length;) {
    if (i === key.length - 1 && key[i] === 'e' && (key.length > 4 && !/[aeiouy]/.test(key[i - 1]) || /^.dge$/.test(key))) break;
    if (key[i] === key[i + 1] && /[bdfglmnprst]/.test(key[i])) { i++; continue; }
    if (key[i] === 'c' && /[eiy]/.test(key[i + 1] ?? '')) { out += 'с'; i++; continue; }
    if (key[i] === 'e' && !i && !/^e[eawy]/.test(key)) { out += 'э'; i++; continue; }
    if (/^dg[eiy]/.test(key.slice(i))) { out += 'дж'; i += 2; continue; }
    const rule = LATIN_RULES.find(([from]) => key.startsWith(from, i));
    out += rule?.[1] ?? ''; i += rule?.[0].length ?? 1;
  }
  return out;
}
/** Short words that are written large as often as short forms are. */
const SHORT = new Set('да не ни но на за по из от до без над под при про для или если нет ну он она оно они мы ты вы кто что как где там тут вот всё все моё мой моя мои твой твоя его её их им нас вас вам нам мне меня тебе это эта этот эти уже ещё раз два три пять шесть семь кто дно зло сто хм тсс чит читы лут бой бои бог боги топ стоп враг враги бан бей жми иди беги стой ура ага эй ах ох эх так тот та те то был была день час год мир дом игра'.split(' '));
/** Short forms with a vowel that are spelled in a loud phrase too. */
const SPELLED = new Set('ак акм акс авм авп амр умп сша пво нло'.split(' '));
function capitals(text: string): string {
  const speakable = (t: string) => { if (SHORT.has(t.toLowerCase())) return true; if (SPELLED.has(t.toLowerCase())) return false; const vowels = [...t].filter(c => V.includes(c)).length; return t.length >= 5 ? vowels / t.length >= .25 : t.length === 4 && vowels > 0 && !new RegExp(`[^${V}]{3}`).test(t); };
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}_+])([${U}]{2,})([а-яё]+)?(?![\\p{L}\\p{N}_+])`, 'gu'), (_: string, token: string, end: string | undefined, place: number) => {
    const before = new RegExp(`(?<![\\p{L}\\p{N}_+])([${U}]+)\\s+$`, 'u').exec(text.slice(0, place))?.[1], after = new RegExp(`^\\s+([${U}]+)(?![\\p{L}\\p{N}_+])`, 'u').exec(text.slice(place + token.length + (end?.length ?? 0)))?.[1];
    // БЕРИ НОЖ is loud, ПВО is spelled, and so is ВЗЯЛ СВД: nobody can read it as a word.
    if (speakable(token) || !end && !SPELLED.has(token.toLowerCase()) && [...token].some(c => V.includes(c)) && [before, after].some(t => t && speakable(t))) return token.toLowerCase() + (end ?? '');
    return [...token.toLowerCase()].map(c => LETTERS[c] ?? c).join(' ') + (end ? ` ${end}` : '');
  });
}

const TWINS = new Map([...'ABCEHKMOPTXaceopxy'].map((c, i) => [c, 'АВСЕНКМОРТХасеорху'[i]]));
/** Any typed text as clean Russian words. Stress marks that are there stay. */
export function readable(text: string): string {
  let t = unify(text).replace(new RegExp(`[${L}A-Za-z0-9+]+`, 'g'), word => /\d/.test(word) || !new RegExp(`[${L}]`).test(word) || /^[A-Z]{2,}/.test(word) || ![...word].every(c => !/[A-Za-z]/.test(c) || TWINS.has(c)) ? word : [...word].map(c => TWINS.get(c) ?? c).join(''));
  // «№1», «М416», «топ1»: a figure is a word of its own, and one capital letter before it has its name.
  t = t.replace(/(?:№|(?<![\p{L}\p{N}])No\.?)\s?(?=\d)/gu, 'номер ').replace(new RegExp(`(?<![\\p{L}\\p{N}+])([${U}])(?=\\d)`, 'gu'), (_, c: string) => `${LETTERS[c.toLowerCase()] ?? c.toLowerCase()} `).replace(new RegExp(`(?<=[${L}])(?=\\d)`, 'g'), ' ');
  t = t.replace(/(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/g, ' ').replace(new RegExp(`(?<=[${L}A-Za-z])-(?=\\d)|(?<=\\d)-(?=[A-Za-z])`, 'g'), ' ').replace(/[ \t]+/g, ' ');
  t = t.replace(/(?<![\d,.])\d{1,3}(?: \d{3})+(?![\d,]|\.\d)/g, m => m.replaceAll(' ', '')).replace(/(?<![\d,.])[1-9]\d{0,2}(?:\.\d{3})+(?![\d,]|\.\d)/g, m => m.replaceAll('.', '')).replace(/(?<![\d,.])(\d+)\.(\d+)(?!\d|\.\d)/g, '$1,$2');
  t = t.replace(/№/g, 'номер').replace(/(?:(?<=[\s("])|^)[-–](?=\d)/g, 'минус ').replace(/(?:(?<=[\s("])|^)\+(?=\d)/g, 'плюс ').replace(/(?<=\d)\s?\+\s?(?=\d)/g, ' плюс ').replace(/(?<!\d)(\d+)\s?[-–—]\s?(\d+)(?!\d)/g, (_, a: string, b: string) => Number(b) === Number(a) + 1 && Number(b) <= 10 ? `${a}-${b}` : `${a} — ${b}`).replace(/[~≈]\s?(?=\d)/g, 'около ').replace(/(?<=\d)\s?[×xхX*]\s?(?=\d)/g, ' на ').replace(/(?<=\d):(?=\d)/g, ' ').replace(/(?<=\d)\/(?=\d)/g, ' из ').replace(/([$₽])\s?(\d+)/g, '$2 $1');
  t = capitals(figures(t).replace(/(?<![\p{L}+])([вс]) (?=втор)/giu, '$1о ')).replace(/(?<![\p{L}\p{N}_])[A-Za-z]+(?:[-'][A-Za-z]+)*(?![\p{L}\p{N}_])/gu, words => words.split('-').map(w => latin(w.replaceAll("'", ''))).join(' '));
  return tidy(t.replace(/&/g, ' и ').replace(/=/g, ' равно ').replace(/%/g, ' процентов ').replace(new RegExp(`\\+(?![${V}])`, 'g'), ' плюс '));
}
