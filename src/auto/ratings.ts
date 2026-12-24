import type { Ratings } from './memory';
import { DEFAULT_TASTE, type Taste } from './plan';

/** Rules, not a model: every complaint moves one plain number, and the person can put them back. */
export type Rules = Taste & { /** Least share of sharp frames a feed clip needs. */ minClarity: number; /** Weight of the picture when clips are ranked. */ clarityWeight: number; accents: boolean; /** The kill counter on the picture. */ counter: boolean };
const step = (values: readonly number[], n: number) => values[Math.min(n, values.length - 1)];

export function rulesFrom(ratings: Ratings, effects = true): Rules {
  return {
    ...DEFAULT_TASTE,
    minConfidence: step([DEFAULT_TASTE.minConfidence, .7, .8], ratings.kills),
    knocks: ratings.kills < 2,
    maxLead: step([DEFAULT_TASTE.maxLead, 2.1, 1.75, 1.5], ratings.gaps),
    punch: effects && ratings.effects < 1,
    accents: ratings.effects < 2,
    counter: ratings.effects < 2,
    minClarity: step([.5, .8, .9, .95], ratings.quality),
    clarityWeight: step([.25, .5, .8], ratings.quality),
  };
}
/** The same rules in words, for the settings. Empty when nothing was rated. */
export function describeRules(ratings: Ratings): string[] {
  const rules = rulesFrom(ratings), lines: string[] = [];
  if (ratings.kills) lines.push(rules.knocks ? 'Слабые киллы: сомнительные моменты больше не беру.' : 'Слабые киллы: беру только подтверждённые киллы, без ноков.');
  if (ratings.gaps) lines.push(`Паузы: подводка к киллу не длиннее ${rules.maxLead.toLocaleString('ru-RU')} с.`);
  if (ratings.quality) lines.push(`Картинка: из ленты беру только ролики, где чёткие не меньше ${Math.round(rules.minClarity * 100)}% кадров.`);
  if (ratings.effects) lines.push(rules.accents ? 'Эффекты: без приближения на последнем килле.' : 'Эффекты: без приближения, цветных слов и счётчика киллов.');
  return lines;
}
