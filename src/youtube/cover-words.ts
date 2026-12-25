import { dice } from './cover-pixels';

/** Two lines of a thumbnail: the first is white, the second is large and coloured. */
export type CoverWords = { top: string; bottom: string };
/** What is known for sure about the video. What is not known is left out, and then no text speaks of it. */
export type CoverFacts = {
  /** Eliminations that the video shows. */
  kills?: number;
  /** Minutes in which they were made, not the length of the video when that is another thing. */
  minutes?: number;
  /** The most eliminations in a row without a death or a long wait, as the caller counts them. */
  streak?: number;
  /** A whole match from the first to the last minute. */
  whole?: boolean;
  /** The player had no team. */
  solo?: boolean;
  /** Enemies are marked through walls in the picture. */
  sight?: boolean;
  /** What was carried out, in the money of the game. */
  money?: number;
};

export const form = (n: number, one: string, few: string, many: string): string => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? one : d > 1 && d < 5 && (h < 12 || h > 14) ? few : many; };
export const killsText = (n: number): string => `${n} ${form(n, 'КИЛЛ', 'КИЛЛА', 'КИЛЛОВ')}`;
/** «За 21 минуту»: the time a thing took. */
export const withinMinutes = (n: number): string => `ЗА ${n} ${form(n, 'МИНУТУ', 'МИНУТЫ', 'МИНУТ')}`;
const minutesText = (n: number): string => `${n} ${form(n, 'МИНУТА', 'МИНУТЫ', 'МИНУТ')}`;
const grouped = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ' ');

/** Boasting. None of these lines says that something happened, how many there were or what the cheat promises. */
const BOASTS = `
  УНИЖАЮ | С ЧИТАМИ
  УНИЖАЮ ВСЕХ | С ЧИТАМИ
  УНИЖАЮ МЕТРО | С ЧИТАМИ
  РАЗНОШУ ВСЕХ | С ЧИТАМИ
  РАЗНОШУ МЕТРО | С ЧИТАМИ
  РАЗРЫВАЮ ВСЕХ | С ЧИТАМИ
  ВЫНОШУ ВСЕХ | С ЧИТАМИ
  УНИЧТОЖАЮ | С ЧИТАМИ
  НАГИБАЮ МЕТРО | С ЧИТАМИ
  КОШМАРЮ МЕТРО | С ЧИТАМИ
  ДОМИНИРУЮ | С ЧИТАМИ
  ХОЗЯИН МЕТРО | С ЧИТАМИ
  КОРОЛЬ МЕТРО | С ЧИТАМИ
  ГРОЗА МЕТРО | С ЧИТАМИ
  АД В МЕТРО | С ЧИТАМИ
  МЯСОРУБКА | С ЧИТАМИ
  МЯСОРУБКА | В МЕТРО
  ДИКАЯ КАТКА | С ЧИТАМИ
  ЖЁСТКАЯ КАТКА | С ЧИТАМИ
  ЛУЧШАЯ КАТКА | С ЧИТАМИ
  ИЗИ КАТКА | С ЧИТАМИ
  ЖЁСТКИЙ РАЗНОС | С ЧИТАМИ
  ЛЕГКО И ДЕРЗКО | С ЧИТАМИ
  ВКЛЮЧАЮ ЧИТЫ | И УНИЖАЮ
  ТЕРПИТЕ, | Я С ЧИТАМИ
  ПРЯЧЬТЕСЬ, | Я С ЧИТАМИ
  ЧИТЫ | НА МАКСИМУМ
  ЧИТЫ | РЕШАЮТ ВСЁ
  ЭТИ ЧИТЫ | РАЗРЫВАЮТ
  ЭТИ ЧИТЫ | ТВОРЯТ ДИЧЬ
  ЧТО ТВОРЯТ | ЭТИ ЧИТЫ?
  МЕТРО В ШОКЕ | ОТ ЧИТОВ
  МЕТРО ПЛАЧЕТ | ОТ ЧИТОВ
  РЕЖИМ ЗВЕРЯ | ВКЛЮЧЁН
  У НИХ | НЕТ ШАНСОВ
  ЭТО НЕ БОЙ, | ЭТО РАЗНОС
  СПАСАЙСЯ, | КТО МОЖЕТ
  НУ И КТО | СЛЕДУЮЩИЙ?
  ПОЩАДЫ | НЕ БУДЕТ
  НИКОГО | НЕ ЖАЛКО`;
const SIGHT = `
  ВИЖУ ВСЕХ | СКВОЗЬ СТЕНЫ
  ОТ ЧИТОВ | НЕ СПРЯТАТЬСЯ
  НЕ ПРЯЧЬСЯ, | Я ВСЁ ВИЖУ`;
const SOLO = `
  ОДИН | ПРОТИВ ВСЕХ
  СОЛО | ПРОТИВ ВСЕХ
  СОЛО КАТКА | С ЧИТАМИ`;
const WHOLE = `
  ЦЕЛАЯ КАТКА | С ЧИТАМИ
  ВСЯ КАТКА | С ЧИТАМИ
  КАТКА ЦЕЛИКОМ | С ЧИТАМИ`;
const read = (text: string): CoverWords[] => text.trim().split('\n').map(line => { const [top, bottom] = line.split('|').map(part => part.trim()); return { top, bottom }; });
const count = (n: number | undefined, least: number): number => n !== undefined && Number.isFinite(n) && Math.floor(n) >= least ? Math.floor(n) : 0;
/** Fewer eliminations are true as well, but nobody boasts of them on a cover. */
export const WORTH = { kills: 5, streak: 3, minutes: 3, money: 100_000 } as const;

/** Texts for one video, the best first: a fact and a boast by turns, so that the first three are of different kinds. The same seed gives the same list. */
export function coverWords(facts: CoverFacts, seed: number): CoverWords[] {
  const next = dice(seed), mixed = <T>(list: T[]): T[] => { const out = [...list]; for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out; };
  const kills = count(facts.kills, WORTH.kills), streak = count(facts.streak, WORTH.streak), minutes = count(facts.minutes, WORTH.minutes), money = count(facts.money, WORTH.money), sure: CoverWords[] = [], also: CoverWords[] = [];
  if (kills) {
    sure.push({ top: killsText(kills), bottom: 'С ЧИТАМИ' }, { top: `МИНУС ${kills}`, bottom: 'С ЧИТАМИ' });
    if (facts.whole) sure.push({ top: killsText(kills), bottom: 'ЗА КАТКУ' }, { top: `МИНУС ${kills}`, bottom: 'ЗА КАТКУ' });
    if (minutes) sure.push({ top: killsText(kills), bottom: withinMinutes(minutes) });
  }
  if (streak && streak !== kills) also.push({ top: killsText(streak), bottom: 'ПОДРЯД' }, { top: `МИНУС ${streak}`, bottom: 'ПОДРЯД' });
  if (money) also.push({ top: `+${grouped(money)}`, bottom: facts.whole ? 'ЗА КАТКУ' : 'С ЧИТАМИ' });
  if (minutes && !kills) also.push({ top: minutesText(minutes), bottom: 'РАЗНОСА' }, { top: minutesText(minutes), bottom: 'С ЧИТАМИ' });
  if (facts.whole) also.push(...read(WHOLE));
  if (facts.solo) also.push(...read(SOLO));
  if (facts.sight) also.push(...read(SIGHT));
  const true_ = [...mixed(sure), ...mixed(also)], loud = mixed(read(BOASTS)), first = next() < .5, out: CoverWords[] = [];
  // Another fact stands before the second text about the same number.
  if (sure.length && also.length) true_.splice(1, 0, ...true_.splice(sure.length, 1));
  for (let i = 0; i < Math.max(true_.length, loud.length); i++) out.push(...(first ? [true_[i], loud[i]] : [loud[i], true_[i]]).filter(Boolean));
  return out;
}
