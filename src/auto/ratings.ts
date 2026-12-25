import type { Ratings } from './memory';
import { DEFAULT_LOOK, DEFAULT_TASTE, type Taste } from './plan';

/** Rules, not a model: every complaint moves one plain number, and the person can put them back. */
export type Rules = Taste & { /** Least share of sharp frames a feed clip needs. */ minClarity: number; /** Weight of the picture when clips are ranked. */ clarityWeight: number; accents: boolean; /** The kill counter on the picture. */ counter: boolean };
const step = (values: readonly number[], n: number) => values[Math.min(n, values.length - 1)];

/** `look` is how long the person wants to see the enemy before the first shot. */
export function rulesFrom(ratings: Ratings, effects = true, look = DEFAULT_LOOK): Rules {
  const seen = Math.min(look, step([look, .65, .5, .4], ratings.gaps));
  return {
    ...DEFAULT_TASTE,
    // A kill in doubt has .74, a confirmed one at least .8. Plain knocks go only with the second complaint.
    minConfidence: step([DEFAULT_TASTE.minConfidence, .78, .8], ratings.kills),
    knocks: ratings.kills < 2,
    look: seen, maxLook: seen + (ratings.gaps ? .4 : 1.4), maxOpening: seen + (ratings.gaps ? 1.5 : 2),
    maxLead: seen + step([4, 2.6, 2.1, 1.7], ratings.gaps),
    punch: effects && ratings.effects < 1,
    accents: ratings.effects < 2,
    counter: ratings.effects < 2,
    minClarity: step([.5, .8, .9, .95], ratings.quality),
    clarityWeight: step([.25, .5, .8], ratings.quality),
  };
}
/** The same rules in words, for the settings. Empty when nothing was rated. */
export function describeRules(ratings: Ratings, look = DEFAULT_LOOK): string[] {
  const rules = rulesFrom(ratings, true, look), lines: string[] = [], seconds = (v: number) => v.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
  if (ratings.kills) lines.push(rules.knocks ? 'Слабые киллы: сомнительные моменты больше не беру.' : 'Слабые киллы: беру только подтверждённые киллы, без ноков.');
  if (ratings.gaps) lines.push(`Паузы: на врага до выстрела смотрю не дольше ${seconds(rules.look)} с, вся подводка к киллу не длиннее ${seconds(rules.maxLead)} с.`);
  if (ratings.quality) lines.push(`Картинка: из ленты беру только ролики, где чёткие не меньше ${Math.round(rules.minClarity * 100)}% кадров.`);
  if (ratings.effects) lines.push(rules.accents ? 'Эффекты: без приближения на киллах.' : 'Эффекты: без приближения, цветных слов и счётчика киллов.');
  return lines;
}
