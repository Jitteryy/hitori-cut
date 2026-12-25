import { LIMITS, shotSeconds, type Shot, type YouTubeProject } from './contracts';

/** A shot at its place in the finished video. */
export type Place = {
  shot: Shot;
  /** Seconds of the finished video, on whole frames. */
  start: number; seconds: number;
  /** The same counted in frames. */
  first: number; frames: number;
  /** Where the shot would begin without rounding. Picture and sound are read against this, so pieces of one recording join without a jump. */
  exact: number;
};

/** Every border is rounded from the whole sum, never from the border before it: nothing drifts, however many shots there are. */
export function place({ shots, fps }: Pick<YouTubeProject, 'shots' | 'fps'>): Place[] {
  let sum = 0;
  return shots.map(shot => {
    const exact = sum, first = Math.round(exact * fps);
    sum += shotSeconds(shot);
    const frames = Math.round(sum * fps) - first;
    return { shot, start: first / fps, seconds: frames / fps, first, frames, exact };
  });
}
export const framesOf = (places: readonly Place[]): number => { const last = places.at(-1); return last ? last.first + last.frames : 0; };
export const lengthOf = (project: Pick<YouTubeProject, 'shots' | 'fps'>): number => framesOf(place(project)) / project.fps;

/** The moment of the recording that is seen at a time of the finished video. */
export function sourceTime({ shot, exact }: Pick<Place, 'shot' | 'exact'>, time: number): number {
  return shot.hold !== undefined ? shot.from : Math.min(shot.to, Math.max(shot.from, shot.from + (time - exact) * shot.speed));
}
const endOf = (shot: Shot) => shot.hold !== undefined ? shot.from : shot.to;
/** The second shot goes on where the first one stopped: the viewer sees no cut. */
export const goesOn = (a: Shot | undefined, b: Shot | undefined): boolean => !!a && !!b && a.sourceId === b.sourceId && Math.abs(b.from - endOf(a)) < .003;

/**
 * Times of the counted eliminations in the finished video, in order. A shot that only shows something in advance, like the teaser, carries no `kills`.
 * Should one be marked twice all the same, it counts where it is told the last time.
 */
export function killMoments(places: readonly Place[]): number[] {
  const seen = new Map<string, { index: number; time: number }[]>();
  places.forEach(({ shot, start, seconds, exact }, index) => {
    for (const kill of new Set(shot.kills ?? [])) {
      const still = shot.hold !== undefined;
      if (still ? Math.abs(kill - shot.from) > 1e-6 : kill < shot.from - 1e-6 || kill >= shot.to - 1e-6) continue;
      const time = still ? start : exact + (kill - shot.from) / shot.speed, key = `${shot.sourceId} ${Math.round(kill * 1000)}`;
      seen.set(key, [...seen.get(key) ?? [], { index, time: Math.min(Math.max(start, time), start + seconds) }]);
    }
  });
  return [...seen.values()].map(all => {
    let i = all.length - 1;
    // A held picture and the shot after it begin at the same moment: that is one showing, not two.
    while (i && all[i].index === all[i - 1].index + 1) i--;
    return all[i].time;
  }).sort((a, b) => a - b);
}

const SIZES = [[1920, 1080], [1280, 720]];
const between = (value: unknown, min: number, max: number) => typeof value === 'number' && value >= min - 1e-6 && value <= max + 1e-6;
/** The last look before a long job. `seconds` are the real lengths of the recordings. */
export function checkProject(project: YouTubeProject, seconds: ReadonlyMap<string, number>): void {
  const fail = (what: string): never => { throw new Error(`План видео не сошёлся: ${what}. Собери его заново.`); };
  const { shots, fps, narration, cards, cues, chapters, music, outro } = project;
  if (project.version !== 1 || !SIZES.some(([w, h]) => project.width === w && project.height === h) || fps !== 30 && fps !== 60) fail('неизвестный размер кадра');
  if (!shots.length) fail('нет ни одного кадра');
  shots.forEach((shot, i) => {
    const length = seconds.get(shot.sourceId), n = `кусок ${i + 1}`;
    if (length === undefined) return fail(`${n} взят из записи, которой нет`);
    if (!between(shot.from, 0, length) || !between(shot.to, shot.from, length + .25)) fail(`${n} выходит за край записи`);
    if (!between(shot.speed, .4, 4) || !between(shot.sound, 0, 1.5)) fail(`у куска ${i + 1} странная скорость или громкость`);
    if (shot.hold === undefined ? !(shot.to > shot.from) : !between(shot.hold, 1 / fps, 10)) fail(`${n} пустой`);
    const zoom = shot.zoom;
    if (zoom && !(between(zoom.from, 1, 2) && between(zoom.to, 1, 2) && between(zoom.x, 0, 1) && between(zoom.y, 0, 1))) fail(`у куска ${i + 1} странное приближение`);
  });
  if (Object.values(project.trims ?? {}).some(trim => !between(trim, 0, .25))) fail('слишком много срезано сверху');
  const places = place(project), total = framesOf(places) / fps, within = (at: number, length: number) => between(at, 0, total) && length > 0 && at + length <= total + .1;
  if (places.some(p => !p.frames)) fail('есть кусок короче одного кадра');
  if (total > LIMITS.recordingSeconds + 1) fail(`видео длиннее ${LIMITS.recordingSeconds / 60} минут`);
  let end = 0;
  for (const line of narration) {
    if (!within(line.at, line.seconds)) fail('голос не помещается в видео');
    if (line.at < end - .02) fail('две фразы звучат сразу');
    end = line.at + line.seconds;
  }
  if (cards.some(card => !within(card.at, card.seconds) || !card.text.trim())) fail('надпись не помещается в видео');
  if (cues.some(cue => !between(cue.at, 0, total) || !between(cue.gain, 0, 4))) fail('звук не помещается в видео');
  if (chapters.some((chapter, i) => !between(chapter.at, i ? chapters[i - 1].at : 0, total))) fail('главы стоят не по порядку');
  if (!between(project.gameUnder, 0, 2) || !between(project.logoOpacity, 0, 1) || music && !(between(music.alone, 0, 2) && between(music.under, 0, 2))) fail('странная громкость');
  if (outro && !between(outro.seconds, .5, total)) fail('приглашение длиннее видео');
}
