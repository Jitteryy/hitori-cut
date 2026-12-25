import { cloneSoundLayers, followGameVolume } from './project';
import { cloneAudioRanges } from './audio-timeline';
import { fullVideoSegments, MAX_VIDEO_PIECES, validateEditedVideo } from './full-video';
import type { EditSettings, Segment } from './contracts';

/** Editing decisions only: source Files, media bytes and object URLs never belong here. */
export type EditSnapshot = { segments: Segment[]; settings: EditSettings; sourceOrder?:string[] };

/** False when pieces of several recordings alternate, as in an automatic edit. */
export function grouped(sources:readonly {id:string}[],segments:readonly Segment[]){
  const order=sources.flatMap(source=>segments.filter(clip=>clip.sourceId===source.id));
  return order.length===segments.length&&order.every((clip,i)=>clip===segments[i]);
}
/** Pieces after the list of recordings changed. An arrangement made on purpose keeps its order, new footage goes last.
 * `was` is such an arrangement from before a recording was taken out: its pieces go back behind the footage they followed.
 * What is on the track keeps its id. A piece that comes in gets a free one if a cut made meanwhile has taken its own. */
export function joinSources<T extends {id:string}>(before:readonly T[],next:readonly T[],segments:readonly Segment[],fresh:(source:T)=>readonly Segment[],was?:readonly Segment[]):Segment[]{
  const known=(id:string)=>before.some(source=>source.id===id),used=new Set(segments.map(clip=>clip.id));
  const enter=(clip:Segment)=>{
    let id=clip.id;
    for(let n=1;used.has(id);n++)id=`back-${n}`;
    used.add(id);
    return id===clip.id?clip:{...clip,id};
  };
  if(was){
    const track=segments.slice();
    let at=0;
    for(const clip of was){
      if(!known(clip.sourceId))track.splice(at++,0,enter(clip));
      // What it followed may be split, trimmed or gone by now: the last piece that still shows this footage counts.
      else track.forEach((other,i)=>{if(i>=at&&other.sourceId===clip.sourceId&&Math.min(other.start+other.duration,clip.start+clip.duration)-Math.max(other.start,clip.start)>1e-6)at=i+1;});
    }
    return track;
  }
  const come=(source:T)=>fresh(source).map(enter);
  if(grouped(before,segments))return next.flatMap(source=>known(source.id)?segments.filter(clip=>clip.sourceId===source.id):come(source));
  return [...segments.filter(clip=>next.some(source=>source.id===clip.sourceId)),...next.filter(source=>!known(source.id)).flatMap(come)];
}

/** A montage without one recording. When no piece of the others is left they show whole: an empty track can be neither edited nor saved.
 * `bare` are these others, which stood on the desk without a piece. */
export function withoutSource(sources:readonly {id:string}[],segments:readonly Segment[],id:string,cut:boolean):{segments:Segment[];videoCuts:boolean;bare:string[]}{
  const left=segments.filter(clip=>clip.sourceId!==id),videoCuts=cut&&left.length>0;
  return {segments:left,videoCuts,bare:cut&&!videoCuts?sources.filter(source=>source.id!==id).map(source=>source.id):[]};
}
/** The track when a cut recording is back beside others that show whole by now. The bare ones stand without a piece again,
 * one that came since is new footage and belongs to the montage. */
export function returnedTrack<T extends {id:string}>(next:readonly T[],back:{source:{id:string};kept:readonly Segment[];bare:readonly string[]},whole:(source:T)=>readonly Segment[]):Segment[]{
  return next.flatMap(source=>source.id===back.source.id?back.kept:back.bare.includes(source.id)?[]:whole(source));
}

/** Why so many more pieces cannot come to the track. Over the limit a montage can be neither edited nor saved. */
export function noRoom(there:number,more:number):string|null{
  return there+more>MAX_VIDEO_PIECES?`На дорожке может быть до ${MAX_VIDEO_PIECES} фрагментов. Удали лишние и повтори.`:null;
}

/** Move a recording with all its retained fragments, never reconstruct removed footage. */
export function reorderSources<T extends {id:string}>(sources:readonly T[],segments:readonly Segment[],index:number,delta:-1|1){
  const next=index+delta;
  if(!sources[index]||!sources[next]||segments.some(clip=>!sources.some(source=>source.id===clip.sourceId)))return null;
  const ordered=sources.slice();
  [ordered[index],ordered[next]]=[ordered[next],ordered[index]];
  const clips=grouped(sources,segments)?ordered.flatMap(source=>segments.filter(clip=>clip.sourceId===source.id)):segments.slice();
  const first=clips.findIndex(clip=>clip.sourceId===sources[index].id);
  return {sources:ordered,segments:clips,position:first<0?0:clips.slice(0,first).reduce((sum,clip)=>sum+clip.duration,0)};
}

function cloneSnapshot(snapshot: EditSnapshot): EditSnapshot {
  const s = snapshot.settings;
  return {
    ...(snapshot.sourceOrder?{sourceOrder:snapshot.sourceOrder.slice()}:{}),
    segments: snapshot.segments.map(segment => ({
      id: segment.id, sourceId: segment.sourceId, start: segment.start,
      duration: segment.duration, score: segment.score, reason: segment.reason,
      ...(segment.punch===undefined?{}:{punch:{at:segment.punch.at,scale:segment.punch.scale}}),
      ...(segment.pan===undefined?{}:{pan:segment.pan.slice()}),
      ...(segment.grade===undefined?{}:{grade:{...segment.grade}}),
      ...(segment.kills===undefined?{}:{kills:segment.kills.slice()}),
    })),
    settings: {
      ...(s.keepFullVideo===undefined?{}:{keepFullVideo:s.keepFullVideo}),
      ...(s.videoCuts===undefined?{}:{videoCuts:s.videoCuts}),
      ...(s.logoOpacity===undefined?{}:{logoOpacity:s.logoOpacity}),
      ...(s.logoY===undefined?{}:{logoY:s.logoY}),
      ...(s.introTitle===undefined?{}:{introTitle:{...s.introTitle}}),
      ...(s.captions===undefined?{}:{captions:{...s.captions}}),
      ...(s.killCounter===undefined?{}:{killCounter:{...s.killCounter}}),
      ...(s.outro===undefined?{}:{outro:{...s.outro}}),
      ...(s.pictureShape===undefined?{}:{pictureShape:s.pictureShape}),
      ...(s.cutTop===undefined?{}:{cutTop:s.cutTop}),
      ...(s.cutBottom===undefined?{}:{cutBottom:s.cutBottom}),
      ...(s.voiceSubtitles===undefined?{}:{voiceSubtitles:{
        ...s.voiceSubtitles,
        words:s.voiceSubtitles.words.map(w=>({...w})),
        ...(s.voiceSubtitles.replacements===undefined?{}:{replacements:s.voiceSubtitles.replacements.map(({from,to})=>({from,to}))}),
      }}),
      ...(s.soundLayers===undefined?{}:{soundLayers:cloneSoundLayers(s.soundLayers)}),
      duration: s.duration, format: s.format, fit: s.fit, cropX: s.cropX,
      resolution: s.resolution, fps: s.fps, musicStart: s.musicStart,
      ...(s.musicRanges === undefined ? {} : {musicRanges: cloneAudioRanges(s.musicRanges)}),
      musicVolume: s.musicVolume, gameVolume: s.gameVolume, bpm: s.bpm,
    },
  };
}

const sameFootage = (a: readonly Segment[], b: readonly Segment[]): boolean => a.length === b.length && a.every((clip, i) => Math.abs(clip.start - b[i].start) < 1e-6 && Math.abs(clip.duration - b[i].duration) < 1e-6);

/** Path of the only number or text that differs, null when anything else or more than one does. A missing one counts: a cut of 0 is not saved. */
function onlyField(a:unknown,b:unknown,path=''):string|null{
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return [a,b].every(v=>v===undefined||typeof v==='number'||typeof v==='string')?path:null;
  const [x,y]=[a,b] as Record<string,unknown>[],keys=Object.keys({...x,...y}).filter(key=>JSON.stringify(x[key])!==JSON.stringify(y[key]));
  return keys.length===1?onlyField(x[keys[0]],y[keys[0]],path+'/'+keys[0]):null;
}
/** What sliders and text fields change. Pieces, cuts of the sound and corrected words always keep a step of their own. */
const FIELD=/^\/settings\/(?!musicRanges|voiceSubtitles)/;

/** What the steps stand beside: the recordings on the desk and the main sound. `awaited`: a project has one whose file is still to be added. */
export type EditDesk = { recordings: readonly { id: string; duration: number }[]; sound: string | null; awaited?: boolean };
/** `made` is the step as it was made and still knows recordings that have left. `shown` fits the desk, null when it cannot.
 * A number as `sound` counts the times without a main sound: each is one of its own. `quiet`: the step was made under a main sound, here or awaited. */
type Step = { made: EditSnapshot; sound: string | number; quiet: boolean; shown: EditSnapshot | null; look: string };

/** What the person sees of a step. Two steps in a row with the same look would be a dead press of undo. */
function lookOf(shown: EditSnapshot, recordings: EditDesk['recordings']): string {
  const whole = shown.settings.keepFullVideo && !shown.settings.videoCuts && shown.sourceOrder && recordings.length;
  const segments = whole ? shown.sourceOrder!.flatMap(id => recordings.filter(r => r.id === id).map(r => ({ sourceId: id, start: 0, duration: r.duration }))) : shown.segments;
  return JSON.stringify({ ...shown, segments }, (key, value) => ['id', 'score', 'reason', 'videoCuts'].includes(key) || key === 'soundLayers' && !value?.length ? undefined : value);
}
/** Other sounds lie on the track. */
const layered = ({ soundLayers }: EditSettings): boolean => !!soundLayers?.length;
/** The part of the settings that belongs to the main sound. */
const mixOf = ({ musicStart, musicRanges, musicVolume, bpm, voiceSubtitles }: EditSettings) => ({ musicStart, musicRanges, musicVolume, bpm, voiceSubtitles });

/** What was set for the narrations that have been the main sound of this montage: one that is chosen again sounds as it did. */
export function createSoundMixes(limit = 8) {
  const kept = new Map<string, ReturnType<typeof mixOf>>();
  return {
    keep(id: string | null, settings: EditSettings): void { if (!id) return; kept.delete(id); kept.set(id, mixOf(settings)); if (kept.size > limit) kept.delete(kept.keys().next().value!); },
    of: (id: string) => kept.get(id),
    clear(): void { kept.clear(); },
  };
}

/** limit counts retained snapshots, including the current one. All boundaries copy. */
export function createEditHistory(initial: EditSnapshot, limit = 40) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error('Лимит истории должен быть положительным целым числом.');
  }
  let desk: EditDesk = { recordings: [], sound: null }, main: Step['sound'] = 0, silent = 0;
  /** Start, cuts, volume and words of the present main sound as it came: steps made with another sound show these. */
  let mix = mixOf(cloneSnapshot(initial).settings);
  /** Pieces that a returning recording brings to the steps made while it was away. */
  const brought = new Map<string, Segment[]>();
  const quiet = () => typeof main === 'string' || !!desk.awaited;
  const stepOf = (shown: EditSnapshot): Step => ({ made: shown, sound: main, quiet: quiet(), shown, look: lookOf(shown, desk.recordings) });
  let steps = [stepOf(cloneSnapshot(initial))];
  let cursor = 0;
  /** The step that a drag or a typed text is still filling: its press and its field. */
  let open: string | null = null;

  /** The same step beside the recordings and the sound that are here now. */
  function refit({ made, sound, quiet: under }: Step): Step {
    const { recordings } = desk, before = made.sourceOrder ?? recordings.map(r => r.id), order = before.slice();
    // Behind everything that stands before it on the desk, also where the step had another order.
    recordings.forEach(({ id }, i) => { if (!order.includes(id)) order.splice(Math.max(-1, ...recordings.slice(0, i).map(r => order.indexOf(r.id))) + 1, 0, id); });
    const whole = (id: string) => fullVideoSegments(recordings.filter(r => r.id === id)), known = before.every(id => recordings.some(r => r.id === id));
    // The return of a cut recording is no step of its own: one without cuts gets its pieces beside the others whole.
    const cuts = made.settings.videoCuts || known && order.some(id => !before.includes(id) && brought.has(id) && !sameFootage(brought.get(id)!, whole(id)));
    if (cuts && order.length > before.length) {
      const list = (ids: string[]) => ids.map(id => ({ id })), there = made.settings.videoCuts ? made.segments : before.flatMap(whole);
      made = { ...made, segments: joinSources(list(before), list(order), there, ({ id }) => brought.get(id) ?? whole(id)), settings: { ...made.settings, videoCuts: true } };
    }
    made = { ...made, sourceOrder: order };
    // A step made without a sound takes the first one that comes for its own.
    if (typeof sound === 'number' && typeof main === 'string') {
      made = { ...made, settings: { ...made.settings, ...mix, gameVolume: followGameVolume(made.settings.gameVolume, under || layered(made.settings), true) } };
      sound = main; under = true;
    }
    const here = (id: string) => recordings.some(r => r.id === id), segments = made.segments.filter(clip => here(clip.sourceId)), settings = { ...made.settings };
    // Nothing left of a cut montage: the other recordings show whole, as an empty track cannot be edited.
    if (settings.videoCuts && !segments.length) settings.videoCuts = false;
    if (sound !== main) Object.assign(settings, mix);
    if (settings.soundLayers) settings.soundLayers = settings.soundLayers.filter(layer => layer.soundId !== main);
    // An undone cut must not make the game loud under a narration that came after it, nor quiet when the narration has left.
    settings.gameVolume = followGameVolume(settings.gameVolume, under || layered(made.settings), quiet() || layered(settings));
    const shown = settings.videoCuts && validateEditedVideo(recordings, segments, 3010) ? null : cloneSnapshot({ segments, settings, sourceOrder: order.filter(here) });
    return { made, sound, quiet: under, shown, look: shown ? lookOf(shown, recordings) : '' };
  }
  /** The nearest step that looks different from the present one. */
  function nearest(step: -1 | 1): number {
    for (let i = cursor + step; steps[i]; i += step) if (steps[i].shown && steps[i].look !== steps[cursor].look) return i;
    return -1;
  }
  /** Puts a step behind the present one and stands on it. */
  function insert(step: Step): void { steps.splice(++cursor, 0, step); if (steps.length > limit) { steps.shift(); cursor--; } }
  function reset(snapshot: EditSnapshot, next: EditDesk = desk): void {
    desk = next; main = next.sound ?? ++silent; mix = mixOf(cloneSnapshot(snapshot).settings); brought.clear();
    steps = [stepOf(cloneSnapshot(snapshot))];
    cursor = 0;
    open = null;
  }

  return {
    current(): EditSnapshot {
      return cloneSnapshot(steps[cursor].shown!);
    },
    /** `press` numbers the presses of the mouse or a finger. The same field changed again within one press
     * (a slider being dragged, a text being typed) stays one step; the state before it is the step before. */
    push(snapshot: EditSnapshot, press?: number): boolean {
      const next = cloneSnapshot(snapshot), now = steps[cursor].shown;
      // Explicit field copies give a stable order even if callers build objects differently.
      if (JSON.stringify(next) === JSON.stringify(now)) return false;
      const field = press === undefined ? null : onlyField(now, next);
      const step = field && FIELD.test(field) ? press + field : null, same = step !== null && step === open;
      open = step;
      if (same) {
        steps[cursor] = stepOf(next);
        // Moved there and back: a step without a change would be a dead press of undo.
        if (cursor && JSON.stringify(next) === JSON.stringify(steps[cursor - 1].shown)) { steps.pop(); cursor--; open = null; }
        return true;
      }
      steps = steps.slice(0, cursor + 1);
      insert(stepOf(next));
      return true;
    },
    /** A recording came or left, or the main sound is another one. The earlier steps stay and take the new desk over;
     * the change itself is no step, it has its own way back. The first recording begins a new montage.
     * True when nothing was left of the one before it, neither a recording nor the main sound. */
    move(snapshot: EditSnapshot, next: EditDesk): boolean {
      if (!desk.recordings.length && next.recordings.some(r => !brought.has(r.id))) {
        const cleared = next.sound === null && steps.some(({ made }) => made.sourceOrder?.length);
        reset(snapshot, next);
        return cleared;
      }
      if (next.sound === null ? typeof main === 'string' : next.sound !== main) { main = next.sound ?? ++silent; mix = mixOf(cloneSnapshot(snapshot).settings); }
      desk = next; open = null;
      // Undone steps stay to be redone: undo pressed to get the recording back has taken an edit away instead.
      steps = steps.map(refit); brought.clear();
      const live = stepOf(cloneSnapshot(snapshot)), now = steps[cursor];
      if (now.look === live.look) steps[cursor] = { ...now, shown: live.shown }; else insert(live);
      return false;
    },
    /** Said before `move`: the removed recording comes back with the pieces it had. */
    returning(id: string, pieces: readonly Segment[]): void { brought.set(id, pieces.map(clip => ({ ...clip }))); },
    undo(): EditSnapshot | null {
      open = null;
      const at = nearest(-1);
      if (at < 0) return null;
      cursor = at;
      return cloneSnapshot(steps[cursor].shown!);
    },
    redo(): EditSnapshot | null {
      open = null;
      const at = nearest(1);
      if (at < 0) return null;
      cursor = at;
      // Steps that look alike on this desk count as one. Stand on the last of them: a new edit then keeps them all.
      for (let i = at + 1; steps[i] && (!steps[i].shown || steps[i].look === steps[at].look); i++) if (steps[i].shown) cursor = i;
      return cloneSnapshot(steps[cursor].shown!);
    },
    reset,
    canUndo(): boolean { return nearest(-1) >= 0; },
    canRedo(): boolean { return nearest(1) >= 0; },
  };
}
