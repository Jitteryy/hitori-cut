/** Clean gunshots for places where the recording's own shots are buried under somebody's song. Sound and table: gunshots.ogg, gunshots.json (CC0). */
export type GunClass = 'mk14' | 'rifle' | 'silenced' | 'smg' | 'sniper' | 'shotgun' | 'pistol';
export type GunKit = { sampleRate: number; play: { neverRepeatWithin: number; gainJitterDb: number; rateJitter: number; firstShotDb: number; tailWhenNextShotComesDb: number; tailFallSeconds: number }; classes: Record<GunClass, { gainDb: number; shots: { start: number; length: number }[] }> };
export type Shot = { /** Seconds from the start of the reel. */ time: number; gun: GunClass; gain?: number };

const gainOf = (db: number) => 10 ** (db / 20);
/** The same reel always sounds the same. */
function dice(seed: number) { let a = seed >>> 0; return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

/** Adds the shots to `out` (mono, 48 kHz). `sprite` is gunshots.ogg decoded at 48 kHz. The attack lands on the exact sample. A long video asks for one block after another: `from` is the sample where `out` begins. */
export function playShots(out: Float32Array, shots: readonly Shot[], sprite: Float32Array, kit: GunKit, seed = 1, from = 0): void {
  const roll = dice(seed), { play } = kit, list = [...shots].sort((a, b) => a.time - b.time), recent: Partial<Record<GunClass, number[]>> = {};
  list.forEach((shot, i) => {
    const { shots: takes, gainDb } = kit.classes[shot.gun], used = recent[shot.gun] ??= [], fresh = i === 0 || shot.time - list[i - 1].time > .35;
    const last = used.slice(-Math.min(play.neverRepeatWithin, takes.length - 2)), free = takes.map((_, k) => k).filter(k => !last.includes(k)), pick = free[Math.floor(roll() * free.length)];
    used.push(pick);
    const { start, length } = takes[pick], rate = 1 + (roll() * 2 - 1) * play.rateJitter, at = Math.round(shot.time * kit.sampleRate) - from, next = list[i + 1] ? Math.round(list[i + 1].time * kit.sampleRate) - from - at : Infinity;
    const gain = gainOf(gainDb + (roll() * 2 - 1) * play.gainJitterDb + (fresh ? play.firstShotDb : 0)) * (shot.gain ?? 1), fall = play.tailFallSeconds * kit.sampleRate, end = Math.min(Math.floor((length - 2) / rate), out.length - at);
    for (let n = Math.max(0, -at); n < end; n++) {
      const p = start + n * rate, k = Math.floor(p), value = sprite[k] + (sprite[k + 1] - sprite[k]) * (p - k);
      out[at + n] += value * gain * (n > next ? gainOf(play.tailWhenNextShotComesDb * Math.min(1, (n - next) / fall)) : 1);
    }
  });
}
