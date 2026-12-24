import type { Segment } from './contracts';

/** Confirmed eliminations counted aloud: a small sign and a number that grows with every one of them. */
export type KillCounter = { /** Middle of the sign as a share of the frame height. */ y: number };
/** Above the title and the invitation, below the tabs of the phone app. */
export const DEFAULT_KILL_COUNTER: KillCounter = { y: .1 };
export const MAX_MARKS = 40;
export function parseKillCounter(value: unknown): KillCounter {
  const y = (value as Partial<KillCounter> | null)?.y;
  if (typeof y !== 'number' || !Number.isFinite(y) || y < .05 || y > .9) throw new Error('В проекте недопустимая высота счётчика киллов.');
  return { y };
}
/** Source times, so splitting or trimming a piece keeps every mark at its own frame. */
export function parseKills(value: unknown): number[] {
  if (!Array.isArray(value) || value.length > MAX_MARKS || value.some(v => typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 301)) throw new Error('В проекте недопустимые отметки киллов.');
  return [...value];
}

/** Times on the edited timeline, in order. A mark outside its piece is not shown and not counted. */
export function killTimes(segments: readonly Pick<Segment, 'start' | 'duration' | 'kills'>[]): number[] {
  const times: number[] = [];
  let offset = 0;
  for (const s of segments) {
    for (const at of s.kills ?? []) if (at >= s.start - 1e-6 && at < s.start + s.duration - 1e-6) times.push(offset + Math.max(0, at - s.start));
    offset += s.duration;
  }
  return times.sort((a, b) => a - b);
}

/** 100 -> 128 -> 100% in a third of a second, in steps every exporter can draw. */
const POP = [1.16, 1.28, 1.24, 1.17, 1.11, 1.06, 1.03, 1.01], POP_SECONDS = .32, IN = .16;
export type CounterPose = Readonly<{ count: number; phase: number; alpha: number }>;
export const HIDDEN: CounterPose = { count: 0, phase: 0, alpha: 0 };
/** Nothing before the first one: an empty zero would only take attention away from the fight. */
export function counterAt(times: readonly number[], time: number): CounterPose {
  let count = 0;
  while (count < times.length && times[count] <= time + 1e-7) count++;
  if (!count) return HIDDEN;
  const since = time - times[count - 1], step = Math.floor(since / POP_SECONDS * POP.length + 1e-7);
  return { count, phase: step < POP.length ? step + 1 : 0, alpha: count > 1 ? 1 : Math.ceil(Math.min(1, since / IN + .34) * 4) / 4 };
}
/** Half of the height the sign needs at its largest, in pixels of the output. */
export const counterRoom = (width: number, height: number): number => 72 * Math.min(width, height) / 1080;

const ACCENT = '#5fe3ff';
const SKULL = 'M24 2C11 2 3 11 3 22c0 7 3 12 8 15v7c0 2.5 1.5 4 4 4h3v-5h3.5v5h5v-5H30v5h3c2.5 0 4-1.500 4-4v-7c5-3 8-8 8-15C45 11 37 2 24 2ZM15.500 18.500a5.700 5.700 0 1 0 0 11.400 5.700 5.700 0 0 0 0-11.400ZM32.500 18.500a5.700 5.700 0 1 0 0 11.400 5.700 5.700 0 0 0 0-11.400ZM24 30l-3.200 6h6.400Z';
export function drawCounter(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number, { count, phase, alpha }: CounterPose, style: KillCounter): void {
  if (!count || !alpha) return;
  const u = Math.min(width, height) / 1080, pop = phase ? POP[phase - 1] : 1, size = 66 * u, text = String(count);
  ctx.save();
  try {
    ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = alpha; ctx.lineJoin = 'round';
    ctx.translate(width / 2, height * style.y); ctx.scale(pop, pop);
    ctx.font = `900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const icon = 62 * u, gap = 16 * u, wide = ctx.measureText(text).width, from = -(icon + gap + wide) / 2, skull = new Path2D(SKULL), k = icon / 48;
    ctx.shadowColor = 'rgba(5,8,18,.85)'; ctx.shadowBlur = 14 * u; ctx.shadowOffsetY = 4 * u;
    ctx.strokeStyle = 'rgba(8,10,20,.92)'; ctx.lineWidth = size * .14; ctx.strokeText(text, from + icon + gap, size * .35);
    ctx.save(); ctx.translate(from, -icon * .52); ctx.scale(k, k); ctx.lineWidth = 9; ctx.stroke(new Path2D('M24 2C11 2 3 11 3 22c0 7 3 12 8 15v7c0 2.500 1.500 4 4 4h18c2.500 0 4-1.500 4-4v-7c5-3 8-8 8-15C45 11 37 2 24 2Z')); ctx.shadowColor = 'transparent';
    ctx.fillStyle = 'rgba(8,10,20,.92)'; ctx.fill(new Path2D('M24 4C12 4 5 12 5 22c0 7 3 11 8 14v8c0 1.500 1 2 2 2h18c1 0 2-.5 2-2v-8c5-3 8-7 8-14C43 12 36 4 24 4Z'));
    ctx.fillStyle = ACCENT; ctx.fill(skull, 'evenodd'); ctx.restore();
    ctx.shadowColor = 'transparent'; ctx.fillStyle = phase ? ACCENT : '#fff'; ctx.fillText(text, from + icon + gap, size * .35);
  } finally { ctx.restore(); }
}
