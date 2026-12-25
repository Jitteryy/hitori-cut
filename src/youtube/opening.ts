import { confirmed } from '../auto/plan';
import { LIGHT_STEP } from '../auto/shots';
import { SAYINGS, type Bragger, type Theme } from './bragger';
import type { Line, Opening, Shot, StoryOptions, Word } from './contracts';
import { dice, kills as inWords, unmarked } from './phrases';
import type { Film } from './whole';

/**
 * The first seconds of a film. Three kinds take turns, so that ten films in a row do not begin alike:
 *
 *   stop   one falls, a second one falls, the third is on the crosshair, and everything stops: nobody has said hello yet. He is finished off later, in his own place
 *   bet    three fall under the hello, then a number stands there: so many today, or the channel goes. The film counts up to it
 *   run    two fall under the hello, then an enemy gets a head start of three seconds, and it does not help him
 *
 * Nothing is made up. Every kill was shown by the game, the enemy is seen in the picture, and there are at least as many kills as the number says.
 * The kills shown here count where they are told. A recording without good kills gets no opening: then the film begins with the hello, as it always did.
 */

export type Kind = Opening['kind'];
const KINDS: readonly Kind[] = ['stop', 'bet', 'run'];
type Part = 'one' | 'two' | 'halt' | 'hello' | 'bet' | 'run' | 'late';
/** A kill that is understood without anything around it. `first`, `at`: its first shot and its result in seconds of the recording, `film`: when the film itself shows it. */
export type Good = { sourceId: string; first: number; at: number; film: number; tape: number; worth: number; /** The enemy is in the picture some time before the first shot, and the fight is short. */ runs: boolean };
/** Which kills are shown, and what is said. Plain data. */
export type Choice = { kind: Kind; quick: Good[]; last?: Good; goal?: number; lines: Partial<Record<Part, Line>> };

/** What is shown here comes in its own place at least a minute later. */
const SOON = 60;
/** So much around a kill has to be shown by the film as well, without a cut. */
const ROOM = { before: 1.4, after: .85 };
/** Quicker than this nobody sees who falls. */
const LEAST = { before: .55, after: .38 };
/** The third one is stopped so long before the game shows his end, and the record scratches for so long before anybody speaks. */
const SHY = .14, BRAKE = .2;
/** For the run: the enemy is looked at for so long before the first shot, and then he falls within so many seconds. */
const LOOK = .55, FALL = { from: .25, to: 2.3 };
/** The number of a bet is reached in this part of the film, and so many seconds before its end. */
const PAID = { from: .8, to: .97, rest: 12, least: 10 };

export function goodOnes(film: Film): Good[] {
  const { kills } = film, last = kills[kills.length - 1];
  return film.parts.flatMap(({ material: { id, scan, clip }, offset }) => scan.events.flatMap((e): Good[] => {
    const tape = e.result + offset; if (!e.own || !confirmed(e) || tape === last || !kills.includes(tape)) return [];
    const piece = film.pieces.find(p => p.speed === 1 && p.from <= tape - ROOM.before && p.to >= tape + ROOM.after), light = scan.light[Math.floor(e.result / LIGHT_STEP)] ?? 99;
    if (!piece || piece.at + tape - piece.from < SOON || light < 55 || (e.visible ?? 1) < .7 || scan.cuts.some(c => c > e.result - ROOM.before && c < e.result + LEAST.after)) return [];
    // Somebody's own words under the fight, another kill at the same moment and a hidden enemy make it harder to understand.
    const worded = scan.words.times.some(w => w.start < e.result && w.end > e.result - 1), crowd = kills.some(k => k !== tape && Math.abs(k - tape) < 1.2), hidden = e.gaps?.some(g => Math.min(...g) < .7 && Math.max(...g) > .1);
    const calm = Math.min(3, e.calm ?? .8), wait = e.result - e.start;
    return [{ sourceId: id, first: e.start, at: e.result, film: piece.at + tape - piece.from, tape, worth: (e.visible ?? .7) + calm / 4 - .5 * Number(worded) - .4 * Number(crowd) - .5 * Number(!!hidden),
      runs: !!clip && e.visible !== undefined && !crowd && !worded && calm >= .8 && wait >= FALL.from && wait <= FALL.to && piece.from <= e.start + offset - LOOK - .1 && !e.gaps?.some(g => Math.min(...g) < wait + .3 && Math.max(...g) > wait) }];
  }));
}

/** The best ones, each from another recording as long as there are others, and never two from one fight. `next` lets equal ones take turns. */
function best(list: readonly Good[], count: number, next: () => number, not: readonly Good[] = []): Good[] {
  const open = list.map(g => ({ g, order: g.worth + next() * .5 })).sort((a, b) => b.order - a.order).map(o => o.g), out: Good[] = [];
  for (const far of [(a: Good, b: Good) => a.sourceId !== b.sourceId, (a: Good, b: Good) => Math.abs(a.tape - b.tape) > 8]) for (const g of open) if (out.length < count && [...out, ...not].every(o => far(o, g))) out.push(g);
  return out;
}
/** So many are promised: a round number that is reached near the end, or else the last kill that leaves some time. No missed kill can make it less. */
export function goalOf({ kills, pieces, seconds }: Pick<Film, 'kills' | 'pieces' | 'seconds'>): number | null {
  if (kills.length < PAID.least) return null;
  const late = kills.flatMap((k, i) => { const p = pieces.find(p => k < p.to), at = p ? p.at + Math.max(0, k - p.from) / p.speed : seconds; return at > seconds * PAID.from && at < Math.min(seconds * PAID.to, seconds - PAID.rest) ? [i + 1] : []; });
  return late.find(n => n % 10 === 0) ?? late.find(n => n % 5 === 0) ?? late.pop() ?? null;
}

/* ---- the words ---- */

type Heard = readonly [saying: string, from: number, to: number];
/** Words that the recorded voice says inside other phrases. Pairs with the same place in the two lists belong together. */
const COUNTED: readonly (readonly [Heard, Heard])[] = [[['count1-2', 0, 2], ['count2-1', 0, 2]], [['count1-1', 0, 2], ['count2-2', 0, 2]], [['count1-3', 0, 2], ['count2-3', 0, 2]]];
const THIRD: readonly Heard[] = [['count3-3', 0, 2], ['count3-1', 0, 1]], HALT: Heard = ['before-12', 4, 6], WAIT: Heard = ['knock-17', 2, 5];
const all = new Map(Object.values(SAYINGS).flat().map(s => [s.id, s.text]));
export const marked = (text: string): string[] => text.split(/\s+/).filter(w => /[а-яёa-z0-9]/i.test(w));
/** A few words of another phrase as a line of their own. The last one ends the sentence. */
function heard(teller: Bragger, [saying, from, to]: Heard, id: string): Line {
  teller.skip(saying);
  const of = all.get(saying)!, spoken = marked(of).slice(from, to).join(' ').replace(/[,:]$/, '!');
  return { id, spoken, shown: unmarked(spoken), style: 'lively', cut: { of, from, to } };
}
/** The hello itself is the same nine words in every film; they are taken from another recording of them each time. */
const helloOf = (teller: Bragger, next: () => number, kind: Kind): Line => { const list = [...SAYINGS.hello, ...SAYINGS.helloMany]; return heard(teller, [list[Math.floor(next() * list.length)].id, 0, 9], `${kind}-hello`); };
/** The call for the stopped one when he falls at last. */
export const calledThird = (teller: Bragger, room: number): Line | null => teller.say(['waited'], { room }) ?? (room > 1.2 ? heard(teller, THIRD[Math.floor(teller.random() * THIRD.length)], 'stop-third') : null);

/** The kind that was used longest ago comes first; without a memory the seed decides. */
export function turnOf(before: readonly string[], seed: number): Kind[] {
  const start = seed % KINDS.length, last = (kind: Kind) => before.lastIndexOf(`${kind}-hello`);
  return KINDS.map((_, i) => KINDS[(start + i) % KINDS.length]).sort((a, b) => last(a) - last(b));
}
/** What this film opens with, or nothing when there is nothing good enough to show. */
export function chooseOpening(film: Film, teller: Bragger, { narrator, whole: { before } }: Pick<StoryOptions, 'narrator' | 'whole'>, seed: number): Choice | null {
  const next = dice(seed ^ 0x2f6e2b1), good = goodOnes(film), goal = goalOf(film), say = (theme: Theme, room: number) => narrator ? teller.say([theme], { room }) : null;
  if (good.length < 2) return null;
  for (const kind of turnOf(before, seed)) {
    const hello = narrator ? { hello: helloOf(teller, next, kind) } : {};
    if (kind === 'stop') {
      // The one who has to wait stands in the picture longest.
      const [last] = best(good, 1, () => next() * .6), quick = best(good, 2, next, [last]), pair = COUNTED[Math.floor(next() * COUNTED.length)]; if (!quick.length) continue;
      return { kind, quick: quick.reverse(), last, lines: narrator ? { ...hello, one: heard(teller, pair[0], 'stop-one'), ...(quick.length > 1 ? { two: heard(teller, pair[1], 'stop-two') } : {}), halt: say('halt', 2.6) ?? heard(teller, HALT, 'stop-halt') } : {} };
    }
    if (kind === 'bet') {
      const quick = best(good, 3, next); if (!goal || quick.length < 2) continue;
      const bet = say('bet', 4);
      return { kind, quick: quick.reverse(), goal, lines: { ...hello, ...(bet ? { bet } : {}) } };
    }
    const [last] = best(good.filter(g => g.runs), 1, next), quick = last ? best(good, 2, next, [last]) : []; if (quick.length < 2) continue;
    const late = say('late', 1.6);
    return { kind, quick: quick.reverse(), last, lines: { ...hello, ...(narrator ? { run: say('run', 4) ?? heard(teller, WAIT, 'run-wait') } : {}), ...(late ? { late } : {}) } };
  }
  return null;
}
/** In the order in which they are heard. */
export const linesOf = (choice: Choice | null): Line[] => (choice?.kind === 'stop' ? ['one', 'two', 'halt', 'hello'] as const : ['hello', 'bet', 'run', 'late'] as const).flatMap(part => choice?.lines[part] ?? []);

/* ---- the seconds ---- */

export type Voice = { /** Seconds of a line, 0 without a voice. */ long(line: Line): number; /** When its words sound, as far as that is known. */ words(line: Line): readonly Word[] | undefined };
type Take = Omit<Shot, 'id'>;
export type Laid = { opening: Opening; shots: Take[]; said: { line: Line; at: number; seconds: number }[]; /** The second of the film itself when the voice is free again: below zero when it was so before the film began. */ free: number };
const round = (v: number) => Math.round(v * 1e4) / 1e4;
/** The share of «Всем привет!» in the hello, when the times of its words are not known. */
const GREETING = .33;

/** Puts the chosen kills and the lines on one clock. The words lead, the pictures follow them. */
export function layOutOpening(film: Film, choice: Choice, voice: Voice): Laid {
  const { kind, quick, last, goal, lines } = choice, shots: Take[] = [], said: Laid['said'] = [], words: Opening['words'] = [], hits: number[] = [];
  let now = 0;
  const takes = (g: Good, from: number, to: number, more: Partial<Take> = {}) => {
    const { speed = 1, hold } = more, offset = g.tape - g.at;
    if (hold === undefined) hits.push(...film.kills.filter(k => k >= from + offset && k < to + offset).map(k => round(now + (k - offset - from) / speed)));
    shots.push({ sourceId: g.sourceId, from, to, speed, sound: 1, ...more }); now += hold ?? (to - from) / speed;
  };
  /** A kill at this second of the opening; the piece before it ends where this one begins. */
  const look = (g: Good, hit: number, until: number) => takes(g, g.at - (hit - now), g.at + (until - hit));
  /** Says a line and gives the second when it is over. */
  const say = (part: Part, at: number): number => { const line = lines[part], seconds = line ? voice.long(line) : 0; if (!line || !seconds) return at; said.push({ line, at: round(at), seconds }); return at + seconds; };
  const word = (at: number, to: number, text: string, more: Partial<Opening['words'][number]> = {}) => { if (to - at > .3) words.push({ at: round(at), seconds: round(to - at), text: text.toUpperCase().replace(/[!.,]+$/, ''), ...more }); };
  const greeting = (at: number, to: number) => word(at, to, 'Всем привет', { note: 'СЕГОДНЯ УНИЖАЮ С ЧИТАМИ' });
  let stop: Opening['stop'], free = 0;

  if (kind === 'stop' && last) {
    const calls = [['one', 'Первый пошёл'], ['two', 'Второй пошёл']] as const;
    let hit = .7, over = 0, end = 0;
    quick.forEach((g, i) => {
      const [part, text] = calls[i], another = quick.length - i > 1;
      over = say(part, hit + .05);
      const then = Math.max(hit + 1.1, over + .06), cut = another ? Math.min(hit + ROOM.after - .05, then - .7) : hit + .42;
      look(g, hit, cut); word(hit, another ? then - .05 : Math.max(over, hit + .9), lines[part]?.shown ?? text); end = hit + .9; hit = then;
    });
    // Half speed on the third one, right up to the moment before he falls.
    const at = round(Math.max(now + .95, over + .1, end + .05)), halt = last.at - SHY, half = .5;
    takes(last, halt - (at - now) * half, halt, { speed: half, zoom: { from: 1, to: 1.16, x: .5, y: .5 } });
    const halted = say('halt', at + BRAKE), hello = halted + (halted > at + BRAKE ? .12 : .3), spoken = say('hello', hello), long = spoken - hello, first = lines.hello && voice.words(lines.hello)?.[2]?.from;
    // After a long sentence the film goes on with the hello, after a short one with «Сегодня».
    const go = round(Math.max(at + 1.3, halted - at - BRAKE > 1.2 ? hello - .04 : hello + (long ? first ?? long * GREETING : 1) - .05));
    takes(last, halt, halt, { hold: go - at, zoom: { from: 1.16, to: 1.3, x: .5, y: .5 } });
    word(at + .03, go, lines.halt?.shown.split(/(?<=[!?]) /)[0] ?? 'Стоп', { note: 'Я ЕЩЁ НЕ ПОЗДОРОВАЛСЯ' }); greeting(go + .08, go + 2.1);
    stop = { from: at, to: go, hush: true }; free = spoken - go;
  } else {
    // Under the hello one falls after the other, the last one at its end.
    const over = say('hello', .1), sung = Math.max(over, .1 + 2.6), each = Math.max(LEAST.before + LEAST.after, (sung + .05) / quick.length);
    greeting(.14, sung - .05);
    quick.forEach((g, i) => { const from = now, until = each * (i + 1); look(g, from + Math.min(ROOM.before, Math.max(LEAST.before, each - .45)), until); });
    if (kind === 'bet') {
      const g = quick[quick.length - 1], { to } = shots[shots.length - 1], at = now, spoken = say('bet', at + .12), stands = round(Math.max(1.8, spoken - at + .25));
      takes(g, to, to, { hold: stands, zoom: { from: 1.04, to: 1.2, x: .5, y: .5 } });
      word(at + .02, at + stands, inWords(goal!)[1], { note: 'ИЛИ УДАЛЯЮ КАНАЛ', big: true }); stop = { from: round(at), to: round(at + stands), hush: false };
      free = Math.max(-.3, spoken - now);
    } else {
      const g = last!, start = g.first - .1;
      takes(g, start - LOOK, start);
      const at = now, spoken = say('run', at + BRAKE), line = lines.run, numbers = (line && voice.words(line) || []).filter(w => /^(?:раз|один|два|три)[!.,…]*$/i.test(w.word)).slice(-3);
      // The numbers stand there when they are said; when nobody says them they come after the words, one every half a second.
      const counted = numbers.length === 3 ? numbers.map(n => at + BRAKE + n.from) : [0, .5, 1].map(n => Math.max(spoken + .1, at + 1) + n), begun = round(Math.max(counted[2] + .5, spoken + .05)), digits = numbers.length === 3 && /^(?:раз|один)/i.test(numbers[0].word) ? '123' : '321';
      takes(g, start, start, { hold: begun - at, zoom: { from: 1.02, to: 1.14, x: .5, y: .5 } });
      word(at + .03, counted[0] - .04, 'Беги', { note: 'Я ПОДОЖДУ' }); counted.forEach((t, i) => word(t, counted[i + 1] ?? begun, digits[i], { big: true }));
      stop = { from: round(at), to: begun, hush: true };
      const hit = now + g.at - start, late = say('late', hit + .1);
      takes(g, start, g.at + ROOM.after - .05); word(hit, now, 'Не успел'); free = Math.max(-.3, late - now);
    }
  }
  return { opening: { kind, seconds: round(now), hits: hits.sort((a, b) => a - b), words, ...(stop ? { stop } : {}), ...(kind === 'stop' && last ? { waits: { sourceId: last.sourceId, at: last.at } } : {}), ...(goal ? { goal } : {}) }, shots, said, free };
}
