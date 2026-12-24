/**
 * Russian text to the sounds that the local voice understands: clean-up, stress, pronunciation, tokens.
 * A port of tiny_voca_ru.frontend 0.2.3 (Apache-2.0, https://github.com/yilbegan/tiny-voca-ru); the stress words come from
 * RUAccent (MIT). The rules and their order are kept, so both give the same tokens. speech-words.ts reads numbers and Latin letters first.
 */

const PUNCTUATION = [',', '.', '?', '!', ';', ':', '"', "'", '(', ')', '—', '…'], VOWELS = ['a', 'o', 'e', 'i', 'u', 'ɨ', 'ɐ', 'ə'];
const PAIRS = ['p', 'b', 't', 'd', 'k', 'ɡ', 'f', 'v', 's', 'z'], SONOROUS = ['m', 'n', 'l', 'r'], both = (list: readonly string[]) => list.flatMap(p => [p, p + 'ʲ']);
/** The order is a part of the model. */
export const SYMBOLS: readonly string[] = ['<pad>', '<bos>', '<eos>', '<sp>', '<unk>', ...PUNCTUATION, ...both(PAIRS), 'ʂ', 'ʐ', 'ɕ', 'x', 'xʲ', 'ts', 'tɕ', ...both(SONOROUS), 'j', ...VOWELS];
const NUMBER = new Map(SYMBOLS.map((s, i) => [s, i])), isVowel = (p: string) => VOWELS.includes(p);
const SOFT = new Map([...PAIRS, 'x', ...SONOROUS].map(p => [p, p + 'ʲ'])), softened = new Set([...SOFT.values(), 'tɕ', 'ɕ', 'j']);
const VOICELESS = new Set([...both(['p', 't', 'k', 'f', 's', 'x']), 'ʂ', 'ɕ', 'ts', 'tɕ']);
const VOICED = new Map([['p', 'b'], ['pʲ', 'bʲ'], ['t', 'd'], ['tʲ', 'dʲ'], ['k', 'ɡ'], ['kʲ', 'ɡʲ'], ['f', 'v'], ['fʲ', 'vʲ'], ['s', 'z'], ['sʲ', 'zʲ'], ['ʂ', 'ʐ']]), MUTED = new Map([...VOICED].map(([a, b]) => [b, a]));

/* ---- clean-up ---- */

const LETTER = 'а-яёА-ЯЁ', VOWEL_LETTERS = 'аеёиоуыэюя', ALL_VOWELS = VOWEL_LETTERS + VOWEL_LETTERS.toUpperCase();
const SAME: Record<string, string> = { '«': '"', '»': '"', '„': '"', '“': '"', '”': '"', '‟': '"', '‘': "'", '’': "'", '‚': "'", '‛': "'", '`': "'", '´': "'", '[': '(', ']': ')', '{': '(', '}': ')', '−': '-', '‐': '-', '‑': '-', '‒': '–', '―': '—', '\u00a0': ' ', '\u2009': ' ', '\u202f': ' ', '\u2007': ' ', '℃': '°C', '¼': '1/4', '½': '1/2', '¾': '3/4', '⅓': '1/3', '⅔': '2/3' };
/** One spelling for quotes, dashes and spaces; an accent above a letter becomes a plus before it. */
export const unify = (text: string): string => [...text.normalize('NFC')].map(c => SAME[c] ?? c).join('')
  .replace(new RegExp(`([${ALL_VOWELS}])[\u0301\u0300]`, 'g'), '+$1').replace(/[\u00c0-\u024f]/g, c => c.normalize('NFD')[0]).replace(/[\u0300-\u036f]/g, '').replace(/\.{3,}/g, '…');
const FOREIGN = new RegExp(`[^\\s${LETTER}+\\-,.?!;:"'()—…]`, 'g'), LONE = new RegExp(`(?<![${LETTER}+])-|-(?![${LETTER}+])`, 'g');
export const tidy = (text: string): string => text.replace(/-{2,}|–/g, '—').replace(LONE, ' — ').replace(FOREIGN, ' ')
  .replace(/(?<=\S)—/g, ' —').replace(/—(?=\S)/g, '— ').replace(/(?<=[?!])\.\.(?!\.)/g, '').replace(/(?<!\.)\.\.(?!\.)/g, '.').replace(/\s+/g, ' ').trim();

/* ---- sentences ---- */

/** Short forms end with a full stop inside a sentence; so does one capital letter. */
const SHORT_END = /(?<![\p{L}\p{N}_])(?:тыс|млн|млрд|руб|коп|долл|ул|пр|просп|пер|наб|пл|обл|кв|корп|стр|рис|табл|см|ср|напр|проф|акад|доц|им|св|гр|тел|др|т\.\s?[едпкн]|[гдптчрвсн])\.$/iu, CAPITAL_END = /(?<![\p{L}\p{N}_])[A-ZА-ЯЁ]\.$/u;
export function splitSentences(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (const piece of text.replace(/[\s\ufeff]+/g, ' ').trim().split(/(?:(?<=[.!?…])|(?<=[.!?…]["')\]»“]))\s+(?=["'(\[«„]?\+?[A-ZА-ЯЁ0-9])/u)) {
    current = current ? `${current} ${piece}` : piece;
    const plain = current.replaceAll('+', '');
    if (!SHORT_END.test(plain) && !CAPITAL_END.test(plain)) { parts.push(current); current = ''; }
  }
  if (current) parts.push(current);
  return parts.filter(part => /[\p{L}\p{N}]/u.test(part));
}
/** The voice goes down at the end only when it sees a full stop. */
export function finished(text: string): string {
  const body = text.replace(/[\s\ufeff]+$/, '');
  if (!body) return text;
  const last = body.split(/[\s\ufeff]+/).pop()!;
  return (/[\p{L}\p{N}]/u.test(last) ? /[.!?…,;:]["'”’)\]»]*$/.test(last) : /[.!?…]/.test(last) || /^[,;:]$/.test(last)) ? text : `${body}.`;
}
/** A sentence that is too long for one breath: at its commas, or in half. */
export function splitClause(text: string): string[] {
  const clauses = text.split(/(?<=[,;:—])\s+/);
  if (clauses.length > 1) return clauses;
  const words = text.split(' '), half = Math.ceil(words.length / 2);
  return words.length < 2 ? [] : [words.slice(0, half).join(' '), words.slice(half).join(' ')];
}

/* ---- stress ---- */

const list = (text: string): ReadonlySet<string> => new Set(text.split(' '));
const CLITICS = list('без безо в во для до за из изо к ко на над о об обо от ото по под подо пред предо при про с со у и а но ни не же ж ли ль бы б');
const TAILS = list('то ка либо нибудь таки'), HEADS = list('кое кой'), NOT_WAS = list('был было были');
/** Readings that are meant more often than the first one of the dictionary. */
const PREFERRED = new Map('п+осле г+ода год+у д+ома вр+емени вод+ы г+ости с+амого с+амом с+амой пот+ом пор+а сад+у берег+у в+ечера моём нём с+емью лес+у семь+и объём подъём п+ятой пол+у ед+ы в+ека так+ая том+у должн+о м+ало н+ачал п+ередал светл+о широк+о ч+асти с+оли б+оли к+ости ж+еня андр+еевич алекс+еевна констант+инович ром+анович ив+анович п+авлович +игоревич дм+итриевич гл+ебович'.split(' ').map(w => [fold(w), w]));
const PATRONYMICS = list('андреевич алексеевна константинович романович иванович павлович игоревич дмитриевич глебович');
const WORD = /[а-яё+]+(?:-[а-яё+]+)*/giu;
/** Stressed readings of a word without ё, the most frequent one first. */
export type Dictionary = ReadonlyMap<string, readonly string[]>;
export type Guess = (word: string) => Promise<string | null> | string | null;
export function fold(word: string): string { return word.toLowerCase().replaceAll('+', '').replaceAll('ё', 'е'); }
const vowelsOf = (word: string) => [...word].flatMap((c, i) => VOWEL_LETTERS.includes(c) ? [i] : []);
const marked = (word: string, at: number) => `${word.slice(0, at)}+${word.slice(at)}`;
/** The parts of a word with hyphens; '' where nothing is stressed. */
const partsOf = (word: string): string[] => { const parts = word.toLowerCase().split('-'); return parts.map((p, i) => CLITICS.has(p) || i && TAILS.has(p) || i < parts.length - 1 && HEADS.has(p) ? '' : p); };

/** Every word whose stress has to be looked up. */
export function wordsToLookUp(text: string): Set<string> {
  const words = new Set<string>();
  for (const [word] of text.matchAll(WORD)) if (!word.includes('+')) { if (word.includes('-')) words.add(fold(word)); for (const part of partsOf(word)) if (part) words.add(fold(part)); }
  return words;
}
/** Takes only the wanted words out of the dictionary: one line a word, its readings divided by spaces. */
export function readDictionary(text: string, wanted: ReadonlySet<string>): Dictionary {
  const found = new Map<string, readonly string[]>();
  for (let from = 0; from < text.length && found.size < wanted.size;) {
    let end = text.indexOf('\n', from); if (end < 0) end = text.length;
    const space = text.indexOf(' ', from), key = fold(text.slice(from, space > 0 && space < end ? space : end));
    if (wanted.has(key)) {
      const readings = text.slice(from, end).split(' '), best = PREFERRED.get(key);
      found.set(key, best && readings.includes(best) ? [best, ...readings.filter(r => r !== best)] : best && PATRONYMICS.has(key) ? [best] : readings);
    }
    from = end + 1;
  }
  return found;
}
function known(word: string, dictionary: Dictionary): string | null {
  let found = dictionary.get(fold(word)) ?? [];
  if (word.includes('ё')) found = found.filter(r => r.replaceAll('+', '') === word);
  if (found.length) return found[0];
  if (word.includes('ё')) return word;
  const vowels = vowelsOf(word);
  return vowels.length === 1 ? marked(word, vowels[0]) : null;
}
/** Marks and ё of the reading, capital letters of the word. */
function apply(word: string, reading: string): string {
  let i = 0;
  return [...reading].map(c => { if (c === '+') return c; const own = word[i++]; return own !== own.toLowerCase() ? c.toUpperCase() : c; }).join('');
}
const quiet = (word: string): string => { const parts = partsOf(word.replaceAll('+', '')); return word.split('-').map((p, i) => parts[i] ? p.replaceAll('+ё', 'ё').replaceAll('+Ё', 'Ё') : p.replaceAll('+', '')).join('-'); };
/** Puts a plus before every stressed vowel. Marks that are already there stay. */
export async function accentuate(text: string, dictionary: Dictionary, guess: Guess = () => null): Promise<string> {
  const matches = [...text.matchAll(WORD)], words: string[] = [];
  for (const [word] of matches) {
    const whole = word.includes('+') ? word : word.includes('-') ? dictionary.get(fold(word))?.[0] : undefined;
    if (whole) { words.push(quiet(word.includes('+') ? word : apply(word, whole))); continue; }
    const parts = partsOf(word), out: string[] = [];
    for (const [i, part] of word.split('-').entries()) {
      const stressed = parts[i] ? known(parts[i], dictionary) ?? await guess(parts[i]) : null;
      out.push(stressed && fold(stressed) === fold(part) ? apply(part, stressed) : part);
    }
    words.push(quiet(out.join('-')));
  }
  for (let i = 1; i < words.length; i++) {
    const [a, b] = [matches[i - 1], matches[i]], between = text.slice(a.index + a[0].length, b.index);
    // «н+е был»: the stress goes to the little word.
    if (fold(words[i - 1]) === 'не' && NOT_WAS.has(fold(words[i])) && /^\s+$/.test(between) && !(a[0] + b[0]).includes('+')) { words[i - 1] = apply(a[0], 'н+е'); words[i] = words[i].replaceAll('+', ''); }
  }
  let out = '', end = 0;
  matches.forEach((m, i) => { out += text.slice(end, m.index) + words[i]; end = m.index + m[0].length; });
  return out + text.slice(end);
}
/** The little network that places the stress in unknown words. */
const ACCENT_LETTERS = ['[pad]', '[unk]', '[bos]', '[eos]', "'", '-', '.', '?', '`', 'c', 'e', '\u0301', ...'абвгдежзийклмнопрстуфхцчшщъыьэюяё'];
export const ACCENT_MAX = 58;
export const accentInput = (word: string): number[] => [2, ...[...word.toLowerCase()].map(c => Math.max(1, ACCENT_LETTERS.indexOf(c))), 3];
/** `scores` holds three numbers for every input. */
export function placeAccent(word: string, scores: ArrayLike<number>): string | null {
  let best = -1, top = -1;
  for (const i of vowelsOf(word.toLowerCase())) {
    const row = [0, 1, 2].map(k => scores[(i + 1) * 3 + k]), share = 1 / row.reduce((sum, v) => sum + Math.exp(v - row[1]), 0);
    if (share > top) { top = share; best = i; }
  }
  return best < 0 ? null : marked(word, best);
}

/* ---- pronunciation ---- */

const endings = (text: string) => new Set(['', ...text.split(' ')]);
const NOUN_ENDINGS = endings('а у ом е ы и ов ам ами ах ь ей ю ью я ем ям ями ях'), ADJECTIVE_ENDINGS = list('о а ы ый ий ой ая яя ое ее ые ие ого его ому ему ым им ом ем ую юю ых их ыми ими ей');
const table = (text: string) => new Map(text.split(' ').map(pair => pair.split('=') as [string, string]));
const WHOLE = table('что=што чтоб=штоб чтобы=штобы ничто=ништо нечто=нешто конечно=конешно нарочно=нарошно бог=бох кафе=кафэ шоссе=шоссэ пюре=пюрэ купе=купэ тире=тирэ турне=турнэ кашне=кашнэ пенсне=пенснэ кабаре=кабарэ реле=рэлэ резюме=резюмэ ателье=атэлье фрикасе=фрикасэ безе=безэ');
const NOUNS = table('тест=тэст интернет=интэрнэт модел=модэл отел=отэл компьютер=компьютэр менеджер=мэнэджэр менеджмент=мэнэджмэнт бизнес=бизнэс тенденци=тэндэнци теннис=тэннис темп=тэмп стенд=стэнд свитер=свитэр детектив=дэтэктив антенн=антэнн лидер=лидэр рейтинг=рэйтинг бренд=брэнд тренд=трэнд сленг=слэнг гаджет=гаджэт хакер=хакэр тостер=тостэр постер=постэр кластер=кластэр бартер=бартэр блогер=блогэр кетчуп=кэтчуп кемпинг=кэмпинг фейк=фэйк модем=модэм тембр=тэмбр партер=партэр диспансер=диспансэр бутерброд=бутэрброд интервал=интэрвал интерфейс=интэрфэйс тезис=тэзис пастел=пастэл модерн=модэрн демпинг=дэмпинг бестселлер=бэстсэллэр тент=тэнт тестировани=тэстировани тестировщик=тэстировщик сегодн=севодн яичниц=яишниц скворечник=скворешник');
const ADJECTIVES = table('скучн=скушн прачечн=прачешн сегодняшн=севодняшн тестов=тэстов компьютерн=компьютэрн модельн=модэльн теннисн=тэннисн');
const KEEP_G = list('ого много немного строго нестрого убого дорого недорого полого отлого разлого'), FULL_O = list('но то что чтоб радио какао трио кредо боа');
const LEANING = list('без безо в во для до за из изо к ко на над надо о об обо от ото по под подо пред предо при про с со у через сквозь между перед передо не ни'), FOLLOWING = list('бы б же ж ли ль');
const CLUSTERS: readonly [RegExp, string][] = [[/ть?ся$/, 'ца'], [/вств/g, 'ств'], [/стск/g, 'ск'], [/н[тд](?=ск|ц)/g, 'н'], [/нтг/g, 'нг'], [/ндш/g, 'нш'], [/стн/g, 'сн'], [/здн/g, 'зн'], [/стл/g, 'сл'], [/лнц/g, 'нц'], [/рдц/g, 'рц'], [/[тд]ств/g, 'цтв'], [/[тд]ск(?=(?:ий|ая|ое|ие|ого|ому|ом|ой|ую|их|им|ими|а|у|е)?$)/g, 'цк']];
const VOWEL_SOUND: Record<string, string> = { а: 'a', я: 'a', о: 'o', ё: 'o', у: 'u', ю: 'u', э: 'e', е: 'e', ы: 'ɨ', и: 'i' };
const CONSONANT: Record<string, string> = { б: 'b', в: 'v', г: 'ɡ', д: 'd', ж: 'ʐ', з: 'z', й: 'j', к: 'k', л: 'l', м: 'm', н: 'n', п: 'p', р: 'r', с: 's', т: 't', ф: 'f', х: 'x', ц: 'ts', ч: 'tɕ', ш: 'ʂ', щ: 'ɕ' };

type Unit = { text: string; key: string; hyphen: boolean; stressed: boolean };
type Sound = { phone: string; letter: string; /** What stands before a vowel: soft, hard, hush (ж ш ц) or nothing. */ context: string; stressed: boolean; full: boolean; last: boolean; initial: boolean; ending: boolean; loan: boolean; unit: number };
const sound = (phone: string, letter = '', context = '', stressed = false, full = false): Sound => ({ phone, letter, context, stressed, full, last: false, initial: false, ending: false, loan: false, unit: 0 });

function stem(plain: string): string | undefined {
  for (let cut = plain.length; cut > 0; cut--) {
    const [head, tail] = [plain.slice(0, cut), plain.slice(cut)], noun = NOUNS.get(head), adjective = ADJECTIVES.get(head);
    if (noun && NOUN_ENDINGS.has(tail)) return noun + tail;
    if (adjective && ADJECTIVE_ENDINGS.has(tail)) return adjective + tail;
  }
  return undefined;
}
function respell(word: string): string {
  const plain = word.replaceAll('+', '');
  let spelled = WHOLE.get(plain) ?? stem(plain) ?? plain;
  for (const [pattern, by] of CLUSTERS) spelled = spelled.replace(pattern, by);
  if (/[ое]го$/.test(spelled) && !KEEP_G.has(plain)) spelled = `${spelled.slice(0, -2)}во`;
  if (spelled === plain) return word;
  // The stress stays on the same vowel, counted from the beginning.
  const marks = new Set<number>();
  let count = 0, mark = false;
  for (const c of word) if (c === '+') mark = true; else if (VOWEL_LETTERS.includes(c)) { if (mark) marks.add(count); count++; mark = false; }
  count = 0;
  return [...spelled].map(c => VOWEL_LETTERS.includes(c) && marks.has(count++) ? `+${c}` : c).join('');
}
function spell(word: string): Sound[] {
  const letters: string[] = [], out: Sound[] = [];
  let stressed = new Set<number>();
  for (const c of word) if (c === '+') stressed.add(letters.length); else letters.push(c);
  if (!stressed.size) stressed = new Set(letters.flatMap((c, i) => c === 'ё' ? [i] : []));
  letters.forEach((c, i) => {
    const before = letters[i - 1] ?? '', after = letters[i + 1] ?? '';
    if (CONSONANT[c]) { const hard = CONSONANT[c]; out.push(sound(after && 'еёиюяь'.includes(after) ? SOFT.get(hard) ?? hard : hard, c)); return; }
    if (!VOWEL_SOUND[c]) return;
    let quality = VOWEL_SOUND[c], context = '';
    if (CONSONANT[before]) {
      if ('жшц'.includes(before)) { context = c === 'э' ? 'hard' : 'hush'; if (c === 'и') quality = 'ɨ'; } else context = softened.has(out[out.length - 1].phone) ? 'soft' : 'hard';
    } else if ('яюеё'.includes(c) || (before === 'ь' || before === 'ъ') && (c === 'и' || c === 'о')) { out.push(sound('j')); context = 'soft'; }
    out.push(sound(quality, c, context, stressed.has(i), c === 'ё' && !stressed.has(i)));
  });
  const last = out.filter(s => isVowel(s.phone)).pop();
  if (last) last.last = true;
  if (out.length) { out[0].initial = true; out[out.length - 1].ending = true; }
  return out;
}
const unitsOf = (word: string): Unit[] => word.toLowerCase().split('-').flatMap((part, i) => {
  const text = part.replace(/[^а-яё+]/g, '').replace(/\+(?![аеёиоуыэюя])/g, ''), key = text.replaceAll('+', '');
  return key ? [{ text, key, hyphen: i > 0, stressed: text.includes('+') || key.includes('ё') }] : [];
});
/** Little words belong to the stressed word beside them. */
function groupsOf(units: readonly Unit[]): Unit[][] {
  const groups: Unit[][] = [];
  let waiting: Unit[] = [];
  for (const unit of units) {
    const last = groups[groups.length - 1], end = last?.[last.length - 1];
    if (unit.stressed) { groups.push([...waiting, unit]); waiting = []; }
    else if (last && !waiting.length && (unit.hyphen || FOLLOWING.has(unit.key) || end.stressed && LEANING.has(end.key))) last.push(unit);
    else waiting.push(unit);
  }
  if (waiting.length) { if (groups.length) groups[groups.length - 1].push(...waiting); else groups.push(waiting); }
  return groups;
}
function soundsOf(units: readonly Unit[]): Sound[] {
  const all: Sound[] = [];
  units.forEach((unit, number) => {
    const text = respell(unit.text), spelled = spell(text), full = FULL_O.has(unit.key) && !unit.hyphen, loan = /[бвгджзклмнпрстфхц]\+?э/.test(text), first = spelled[0], end = all[all.length - 1];
    for (const s of spelled) { s.unit = number; s.loan = loan; s.full ||= full && s.phone === 'o'; }
    if (first && isVowel(first.phone) && end && !isVowel(end.phone) && !softened.has(end.phone)) { first.context = 'hard'; if (first.phone === 'i') first.phone = 'ɨ'; }
    all.push(...spelled);
  });
  return all;
}
function velar(all: readonly Sound[]): void {
  for (let i = 0; i + 1 < all.length; i++) { const [a, b] = [all[i], all[i + 1]]; if ((a.phone === 'ɡ' || a.phone === 'ɡʲ') && ['k', 'kʲ', 'tɕ'].includes(b.phone) && a.unit === b.unit) a.phone = a.phone === 'ɡ' ? 'x' : 'xʲ'; }
}
function voicing(all: readonly Sound[]): void {
  let state: 'voiceless' | 'voiced' | null = 'voiceless';
  for (const s of [...all].reverse()) {
    if (!VOICELESS.has(s.phone) && !MUTED.has(s.phone)) { state = null; continue; }
    if (state === 'voiceless') s.phone = MUTED.get(s.phone) ?? s.phone; else if (state === 'voiced') s.phone = VOICED.get(s.phone) ?? s.phone;
    if (s.letter !== 'в') state = VOICELESS.has(s.phone) ? 'voiceless' : 'voiced';
  }
}
function soften(all: readonly Sound[]): void {
  for (let i = all.length - 2; i >= 0; i--) {
    const [a, b] = [all[i], all[i + 1]], soft = SOFT.get(a.phone);
    if (soft && (b.phone === soft || a.unit === b.unit && (a.phone === 'n' && (b.phone === 'tɕ' || b.phone === 'ɕ') || (a.phone === 's' || a.phone === 'z') && ['tʲ', 'dʲ', 'nʲ'].includes(b.phone) && !a.initial && !a.loan))) a.phone = soft;
  }
}
function merge(all: readonly Sound[]): Sound[] {
  const out: Sound[] = [], hiss = (p: string) => p === 's' || p === 'sʲ', buzz = (p: string) => p === 'z' || p === 'zʲ';
  for (const s of all) {
    const last = out[out.length - 1], before = last?.phone, phone = s.phone;
    if (!last || isVowel(before) || isVowel(phone)) { out.push(s); continue; }
    if (last.unit === s.unit) {
      if (phone === before) continue;
      if ((hiss(before) || before === 'ʂ') && (phone === 'tɕ' || phone === 'ɕ') || hiss(before) && phone === 'ʂ' || buzz(before) && phone === 'ʐ' || ['t', 'tʲ', 'd', 'dʲ'].includes(before) && (phone === 'ts' || phone === 'tɕ')) last.phone = phone === 'tɕ' && (hiss(before) || before === 'ʂ') ? 'ɕ' : phone;
      else out.push(s);
    } else {
      if (hiss(before) && phone === 'ʂ' || buzz(before) && phone === 'ʐ' || (hiss(before) || before === 'ʂ') && phone === 'ɕ') last.phone = phone; else if ((hiss(before) || before === 'ʂ') && phone === 'tɕ') last.phone = 'ɕ';
      out.push(s);
    }
  }
  return out;
}
function reduce(all: readonly Sound[]): void {
  const vowels = all.flatMap((s, i) => isVowel(s.phone) ? [i] : []), stress = vowels.find(i => all[i].stressed);
  if (stress === undefined) return;
  vowels.forEach((i, k) => {
    const s = all[i], next = all[i + 1]?.phone ?? '', beyond = all[i + 2];
    if (s.stressed || s.full || ['u', 'i', 'ɨ'].includes(s.phone)) return;
    const after = i > stress, near = !after && vowels[k + 1] === stress, soft = softened.has(next), je = next === 'j' && !!beyond?.ending && beyond.letter === 'е' && beyond.unit === s.unit;
    if (s.phone === 'e' && after && (s.ending && s.context === 'hush' || je && (s.context === 'soft' || s.context === 'hush'))) s.phone = 'ə';
    else if (s.context === 'soft') s.phone = s.phone === 'a' && after && s.last && !soft ? 'ə' : 'i';
    else if (s.phone === 'e') s.phone = s.context === '' || s.context === 'hard' ? 'e' : 'ɨ';
    else s.phone = near || !after && s.context === '' ? 'ɐ' : 'ə';
  });
}
type Phone = readonly [string, 0 | 1];
function phrasePhones(words: readonly string[]): Phone[][] {
  return groupsOf(words.flatMap(unitsOf)).flatMap(group => {
    const all = soundsOf(group);
    velar(all); voicing(all); soften(all);
    const out = merge(all);
    reduce(out);
    return out.length ? [out.map((s): Phone => [s.phone, s.stressed ? 1 : 0])] : [];
  });
}

/* ---- tokens ---- */

export type Tokens = { ids: number[]; stress: number[] };
const PAUSE = [',', ';', ':', '—'], STOP = ['.', '!', '?'];
/** What the voice reads. The text is clean and carries its stress marks. Null when there is nothing to say. */
export function tokenize(text: string): Tokens | null {
  const pieces: (string | Phone[][])[] = [];
  let words: string[] = [];
  const flush = () => { const phrase = phrasePhones(words); if (phrase.length) pieces.push(phrase); words = []; };
  for (const [token] of tidy(unify(text)).matchAll(/[,.?!;:"'()—…]|[^\s,.?!;:"'()—…]+/g)) if (PUNCTUATION.includes(token)) { flush(); pieces.push(token); } else words.push(token);
  flush();
  const speech = pieces.map(p => typeof p !== 'string').lastIndexOf(true), out: string[] = ['<bos>'], stress: number[] = [0];
  if (speech < 0) return null;
  let spoke = false;
  const last = () => out[out.length - 1], before = () => [...out].reverse().find(s => s !== '"') ?? '<bos>', paused = () => PAUSE.includes(before()) || STOP.includes(before());
  const drop = (which: readonly string[]) => { while (out.length > 1 && which.includes(last())) { out.pop(); stress.pop(); } };
  pieces.forEach((piece, i) => {
    if (typeof piece === 'string') {
      const more = i < speech;
      let token = piece;
      if (piece === "'") return;
      if ('()—'.includes(piece)) { if (!spoke || !more || paused()) return; token = ','; }
      else if (piece === '…') {
        if (more) { if (!spoke || paused()) return; token = ','; } else { if (pieces.slice(i + 1).some(p => p === '!' || p === '?')) return; token = '.'; }
      } else if (STOP.includes(piece) && more) { if (!spoke || paused()) return; token = ','; }
      if (PAUSE.includes(token)) {
        if (!spoke) return;
        if ((token === ';' || token === ':') && last() === ',') drop([',']);
        if (paused()) return;
      } else if (STOP.includes(token)) { drop(PAUSE); if (STOP.includes(before())) return; }
      if (last() !== token) { out.push(token); stress.push(0); }
      return;
    }
    for (const word of piece) {
      if (NUMBER.get(last())! >= NUMBER.get('p')!) { out.push('<sp>'); stress.push(0); }
      for (const [phone, level] of word) { out.push(phone); stress.push(level); spoke = true; }
    }
  });
  out.push('<eos>'); stress.push(0);
  return { ids: out.map(s => NUMBER.get(s)!), stress };
}
