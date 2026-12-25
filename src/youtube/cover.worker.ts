import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } from 'mediabunny';
import { blackBorders, greyOf } from '../auto/borders';
import { makeCovers, type Make, type Part } from './cover';
import { makePosters } from './cover-poster';
import { coverWords } from './cover-words';
import { scenesOf, type Still } from './cover-scenes';
import { openCutter } from './hero';
import type { CoverJob, CoverMessage } from './make-cover';
import { framingOf, loadFonts } from './paint';

// Looks for the best moments, cuts the player out and draws the thumbnails, on this device.
const post = (message: CoverMessage) => (self as unknown as { postMessage(m: CoverMessage): void }).postMessage(message);
const make: Make = (width, height) => new OffscreenCanvas(width, height);
/** Frames that are looked at in all. A large picture takes 8 MB, so fewer of those. */
const FRAMES = 40, LARGE_FRAMES = 26;
/** How long before an elimination the enemy is still at the crosshair. */
const BEFORE = .28;

export type Reel = { file: Blob; at: readonly number[]; trim: number; marks: readonly Part[]; /** Cut like in the film, or taken as it is. */ raw: boolean };
/** Moments to look at: key frames, because they are the sharpest and open at once, spread over the whole recording, and the moments right before eliminations. */
export function momentsToSee(keys: readonly number[], kills: readonly number[], most: number): number[] {
  const aims = [...kills].sort((a, b) => a - b), step = Math.max(1, aims.length / 4), before = aims.length ? [...new Set(Array.from({ length: Math.min(4, aims.length) }, (_, i) => aims[Math.floor(i * step)]))].map(at => Math.max(0, at - BEFORE)) : [];
  // The notice of an elimination lies on the hero's back for some seconds.
  const clean = keys.filter(key => !aims.some(at => key >= at - .1 && key < at + 3.6)), from = clean.length >= most / 2 ? clean : keys, room = Math.max(4, most - before.length), every = Math.max(1, from.length / room);
  return [...new Set([...before, ...Array.from({ length: Math.min(room, from.length) }, (_, i) => from[Math.floor(i * every)])])].sort((a, b) => a - b);
}

async function look(reel: Reel, index: number, share: number): Promise<Still[]> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(reel.file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack(); if (!video || !await video.canDecode()) return [];
    const width = await video.getDisplayWidth(), height = await video.getDisplayHeight(), packets = new EncodedPacketSink(video), sink = new VideoSampleSink(video), only = { metadataOnly: true }, keys: number[] = [];
    if (width < height) return [];
    for (let p = await packets.getFirstPacket(only); p; p = await packets.getNextKeyPacket(p, only)) keys.push(p.timestamp);
    const length = await input.computeDuration([video]), most = Math.max(8, Math.round((width * height > 1_300_000 ? LARGE_FRAMES : FRAMES) * share));
    // Hardly any key frames: then every few seconds. The very first and last moments are a title or a black picture.
    const usable = (keys.length >= most ? keys : Array.from({ length: most * 2 }, (_, i) => (i + .5) * length / most / 2)).filter(t => t > Math.min(2, length * .05) && t < length - Math.min(2, length * .05));
    const frames: { time: number; canvas: OffscreenCanvas }[] = [], looks: Uint8Array[] = [], w = Math.min(480, width), h = Math.max(16, Math.round(w * height / width)), small = make(w, h).getContext('2d', { alpha: false, willReadFrequently: true })!;
    for await (const sample of sink.samplesAtTimestamps(momentsToSee(usable, reel.at, most))) {
      if (!sample) continue;
      try {
        const canvas = make(width, height), ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true })!; sample.draw(ctx, 0, 0, width, height); frames.push({ time: sample.timestamp, canvas });
        if (looks.length < 12) { small.drawImage(canvas, 0, 0, w, h); looks.push(greyOf(small.getImageData(0, 0, w, h).data)); }
      } finally { sample.close(); }
      post({ type: 'step' });
    }
    const view = reel.raw ? framingOf({ width: 1280, height: 720 }, { width, height }, blackBorders(looks, w, h), reel.trim).view : { x: 0, y: 0, width, height };
    const avoid = reel.marks.map(m => ({ left: (m.left * width - view.x) / view.width, right: (m.right * width - view.x) / view.width, top: (m.top * height - view.y) / view.height, bottom: (m.bottom * height - view.y) / view.height })).filter(m => m.right > 0 && m.left < 1 && m.bottom > 0 && m.top < 1);
    return frames.map(({ time, canvas }) => {
      let picture = canvas;
      if (reel.raw) { picture = make(Math.round(view.width), Math.round(view.height)); picture.getContext('2d', { alpha: false, willReadFrequently: true })!.drawImage(canvas, view.x, view.y, view.width, view.height, 0, 0, picture.width, picture.height); canvas.width = canvas.height = 1; }
      return { picture, width: picture.width, height: picture.height, reel: index, time, since: Math.min(999, ...reel.at.filter(k => k <= time + .01).map(k => time - k)), until: Math.min(999, ...reel.at.filter(k => k > time + .01).map(k => k - time)), avoid };
    });
  } finally { input.dispose(); }
}

async function work({ film, kills, facts, seed, count, avoid = [], sources = [] }: CoverJob): Promise<CoverMessage> {
  const clear = [...sources].sort((a, b) => b.at.length - a.at.length).slice(0, 4).map(({ file, at, trim = 0, marks = [] }): Reel => ({ file, at, trim, marks, raw: true })), stills: Still[] = [];
  for (const [i, reel] of clear.entries()) stills.push(...await look(reel, i, 1 / clear.length).catch(error => { console.warn('Обложка, запись:', error); return []; }));
  // The film itself when there is nothing clean.
  if (stills.length < 4) stills.push(...await look({ file: film, at: kills, trim: 0, marks: avoid, raw: false }, clear.length, 1));
  if (!stills.length) return { type: 'problem', text: 'нет ни одного кадра' };
  await loadFonts(); const cutter = await openCutter(); post({ type: 'step' });
  const scenes = await scenesOf(stills, cutter, make, { heroes: Math.max(3, count), tell: () => post({ type: 'step' }) }).catch(async error => { console.warn('Обложка, герой:', error); return scenesOf(stills, null, make); });
  await cutter?.release().catch(() => {});
  const options = { count, make, onCover: () => post({ type: 'step' }) }, posters = await makePosters(scenes, facts, seed, options).catch(error => { console.warn('Обложка, плакат:', error); return []; });
  // Fewer kinds of posters than wanted: the rest are frames of the recording.
  const texts = coverWords(facts, seed).filter(w => !posters.some(p => p.words.top === w.top && p.words.bottom === w.bottom)), covers = [...posters, ...posters.length < count ? await makeCovers(scenes, facts, seed, { ...options, texts, count: count - posters.length }) : []];
  return { type: 'done', covers: covers.map(({ file, words }) => ({ file, words: `${words.top} ${words.bottom}` })) };
}

if (typeof document === 'undefined' && typeof self !== 'undefined') onmessage = async ({ data }: MessageEvent<CoverJob>) => { try { post(await work(data)); } catch (error) { post({ type: 'problem', text: error instanceof Error ? error.message : String(error) }); } };
