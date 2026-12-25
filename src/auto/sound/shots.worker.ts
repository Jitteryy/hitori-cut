import { ALL_FORMATS, BlobSource, EncodedPacketSink, Input, VideoSampleSink } from 'mediabunny';
import { flashesIn, GLOW, glowBox, lightOf, withFlashes } from './flash';
import { partDrawer } from './part';
import type { Seen } from './place-shots';
import { createPanelSearch, createShotCounter, DIGITS, digitsOf, LINES, type Box, type Panel } from './shotcounter';
import { AROUND, type ShotsMessage, type ShotsOrder } from './shots';
import { SHAPE, weaponOf } from './weapon';
import { KNOWN } from './weapon.shapes';

// Reads the ammo counter in the pieces of the reel, on this device. Nothing but the times of the shots leaves this thread.
// The pieces are read twice: some looks for the place of the counter, then every picture, but only the counter itself and the light in the middle.
const post = (message: ShotsMessage) => (self as unknown as { postMessage(m: ShotsMessage): void }).postMessage(message);
/** Looks at a piece to find the weapon. They are judged in groups, because a notice may lie on the weapon for half a piece. */
const LOOKS = 18, GROUP = 6;
/** Looks at the whole recording when the pieces show no weapon. */
const KEYS = 36;
/** Frames that are read back from the graphics card together, and seconds from one look at the weapon's shape to the next. */
const SHEET = 32, SHAPES = .25;
/** So many small pictures of the counter, ten kilobytes each, are waited for before they are read. A reel stays below that, a long video would fill the memory. */
const HELD = 6000;
/** Not willReadFrequently: the frame stays on the graphics card, only the small picture is read back. */
const sheet = (width: number, height: number) => { const canvas = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: false })!; canvas.imageSmoothingQuality = 'medium'; return canvas; };

async function look({ file, pieces, joints }: ShotsOrder['jobs'][number], progress: (part: number) => void): Promise<Seen[] | null> {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file, { maxCacheSize: 8 * 1024 * 1024 }) });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || !await video.canDecode()) return null;
    const width = await video.getDisplayWidth(), height = await video.getDisplayHeight(), k = height / LINES, sink = new VideoSampleSink(video), scaled = ({ x, y, width: w, height: h }: Box) => [x * k, y * k, w * k, h * k] as const;
    const find = async (moments: readonly number[], whole: boolean, from: number, to: number): Promise<Panel[]> => {
      const search = createPanelSearch(width, height, whole), { box } = search, wide = sheet(box.width, box.height);
      let at = 0;
      for await (const sample of sink.samplesAtTimestamps(moments)) {
        if (at++ % GROUP === 0) search.piece();
        if (!sample) continue;
        try { sample.draw(wide, ...scaled(box), 0, 0, box.width, box.height); } finally { sample.close(); }
        search.add(wide.getImageData(0, 0, box.width, box.height).data);
        progress(from + (to - from) * at / moments.length);
      }
      return search.finish();
    };
    // The pieces come in the order of the recording, so nothing is decoded twice.
    const moments = pieces.flatMap(({ start, end }) => Array.from({ length: LOOKS }, (_, i) => start + (end - start) * (i + .5) / LOOKS));
    let panels = await find(moments, false, 0, .2);
    if (!panels.length) {
      // A faint counter shows itself in many looks. Key frames cost one picture each. A few players keep the weapon somewhere else.
      const packets = new EncodedPacketSink(video), length = await video.computeDuration(), keys = new Set<number>();
      for (let i = 0; i < KEYS; i++) { const packet = await packets.getKeyPacket((i + .5) * length / KEYS); if (packet) keys.add(packet.timestamp); }
      panels = await find([...keys].sort((a, b) => a - b), false, .2, .25);
      if (!panels.length) panels = await find(moments, true, .25, .3);
    }
    const places = panels.map(p => scaled(digitsOf(p))), glow = glowBox(width, height), row = DIGITS.height * panels.length, size = DIGITS.width * DIGITS.height * 4, bright = GLOW.width * GLOW.height * 4, form = SHAPE.width * SHAPE.height * 4;
    const crops = panels.length ? sheet(DIGITS.width, row * SHEET) : null, light = sheet(GLOW.width, GLOW.height * SHEET), forms = panels.length ? sheet(SHAPE.width, SHAPE.height * panels.length * SHEET) : null, times: number[] = [], steps: number[] = [];
    const drawDigits = places.map(() => partDrawer(crops!)), drawLight = partDrawer(light), drawForms = panels.map(() => partDrawer(forms!));
    let read: { start: number; end: number; times: number[]; crops: Uint8ClampedArray[][]; light: Float32Array[]; shapes: Uint8ClampedArray[][] }[] = [], held = 0, looks = 0;
    const count = (): Seen[] => {
      const frame = [...steps].sort((a, b) => a - b)[steps.length >> 1] ?? 1 / 30, counter = createShotCounter(panels, frame);
      for (const piece of read) { counter.piece(piece.start, piece.end); piece.times.forEach((time, i) => counter.add(time, piece.crops[i])); piece.crops = []; }
      return counter.finish(joints).map((piece, i) => {
        // The counter is right whenever it can be read, also when it stands still. Light counts only without one: it may belong to somebody else.
        const { panel, bursts: counted, numbers } = piece, rows = flashesIn(read[i].light, read[i].times, frame), bursts = withFlashes(piece, rows);
        if (!panel) return { from: rows.length ? 'flash' : null, bursts, weapon: null };
        const { kind, sure } = weaponOf(read[i].shapes[panels.indexOf(panel)] ?? [], KNOWN, counted, numbers.reduce((a, b) => Math.max(a, b), 0));
        const [x, y, w, h] = scaled(digitsOf(panel));
        return { from: 'counter', bursts, weapon: { kind, sure }, rounds: { left: x / width, top: (y + h * .1) / height, right: (x + w) / width, bottom: (y + h * .95) / height } };
      });
    }, all: Seen[] = [];
    for (const [n, { start, end }] of pieces.entries()) {
      const piece: typeof read[number] = { start: Math.max(0, start - AROUND), end: end + AROUND, times: [], crops: [], light: [], shapes: panels.map(() => []) };
      read.push(piece);
      const take = () => {
        if (!times.length) return;
        const data = crops?.getImageData(0, 0, DIGITS.width, row * times.length).data, glows = light.getImageData(0, 0, GLOW.width, GLOW.height * times.length).data;
        times.forEach((time, r) => {
          piece.times.push(time); piece.light.push(lightOf(glows.subarray(r * bright, (r + 1) * bright)));
          piece.crops.push(panels.map((_, p) => data!.subarray((r * panels.length + p) * size, (r * panels.length + p + 1) * size)));
        });
        if (forms && looks) { const drawn = forms.getImageData(0, 0, SHAPE.width, SHAPE.height * panels.length * looks).data; for (let l = 0; l < looks; l++) piece.shapes.forEach((own, p) => own.push(drawn.subarray((l * panels.length + p) * form, (l * panels.length + p + 1) * form))); }
        times.length = looks = 0;
        progress(.3 + .7 * (n + Math.min(1, Math.max(0, piece.times[piece.times.length - 1] - start) / (end - start)) * .9) / pieces.length);
      };
      let last = NaN, shape = start;
      for await (const sample of sink.samples(piece.start, piece.end)) {
        const { timestamp } = sample;
        try {
          places.forEach((place, p) => drawDigits[p](sample, place, [0, times.length * row + p * DIGITS.height, DIGITS.width, DIGITS.height]));
          drawLight(sample, [glow.x, glow.y, glow.width, glow.height], [0, times.length * GLOW.height, GLOW.width, GLOW.height]);
          if (forms && timestamp >= shape && timestamp < end) { shape = timestamp + SHAPES; panels.forEach((panel, p) => drawForms[p](sample, scaled(panel), [0, (looks * panels.length + p) * SHAPE.height, SHAPE.width, SHAPE.height])); looks++; }
        } finally { sample.close(); }
        if (timestamp > last) steps.push(timestamp - last);
        last = timestamp;
        if (times.push(last) === SHEET) take();
      }
      take();
      held += piece.times.length * panels.length;
      if (held >= HELD || n === pieces.length - 1) { all.push(...count()); read = []; held = 0; progress(.3 + .7 * (n + 1) / pieces.length); }
    }
    return all;
  } finally { input.dispose(); }
}

onmessage = async ({ data: { jobs } }: MessageEvent<ShotsOrder>) => {
  const total = jobs.reduce((n, j) => n + j.pieces.length, 0);
  let passed = 0;
  for (const [index, job] of jobs.entries()) {
    // One damaged file does not take the shots of the others away.
    const seen = await look(job, part => post({ type: 'progress', progress: (passed + part * job.pieces.length) / total })).catch(error => { console.warn('Счётчик патронов:', error); return null; });
    passed += job.pieces.length;
    post({ type: 'job', index, seen });
  }
  post({ type: 'done' });
};
