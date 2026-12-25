import { cloneSoundLayers } from './project';
import { cloneAudioRanges } from './audio-timeline';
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

/** Path of the only number or text that differs, null when anything else or more than one does. A missing one counts: a cut of 0 is not saved. */
function onlyField(a:unknown,b:unknown,path=''):string|null{
  if(!a||!b||typeof a!=='object'||typeof b!=='object')return [a,b].every(v=>v===undefined||typeof v==='number'||typeof v==='string')?path:null;
  const [x,y]=[a,b] as Record<string,unknown>[],keys=Object.keys({...x,...y}).filter(key=>JSON.stringify(x[key])!==JSON.stringify(y[key]));
  return keys.length===1?onlyField(x[keys[0]],y[keys[0]],path+'/'+keys[0]):null;
}
/** What sliders and text fields change. Pieces, cuts of the sound and corrected words always keep a step of their own. */
const FIELD=/^\/settings\/(?!musicRanges|voiceSubtitles)/;

/** limit counts retained snapshots, including the current one. All boundaries copy. */
export function createEditHistory(initial: EditSnapshot, limit = 40) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error('Лимит истории должен быть положительным целым числом.');
  }
  let snapshots = [cloneSnapshot(initial)];
  let cursor = 0;
  /** The step that a drag or a typed text is still filling: its press and its field. */
  let open: string | null = null;

  return {
    current(): EditSnapshot {
      return cloneSnapshot(snapshots[cursor]);
    },
    /** `press` numbers the presses of the mouse or a finger. The same field changed again within one press
     * (a slider being dragged, a text being typed) stays one step; the state before it is the step before. */
    push(snapshot: EditSnapshot, press?: number): boolean {
      const next = cloneSnapshot(snapshot);
      // Explicit field copies give a stable order even if callers build objects differently.
      if (JSON.stringify(next) === JSON.stringify(snapshots[cursor])) return false;
      const field = press === undefined ? null : onlyField(snapshots[cursor], next);
      const step = field && FIELD.test(field) ? press + field : null, same = step !== null && step === open;
      open = step;
      if (same) {
        snapshots[cursor] = next;
        // Moved there and back: a step without a change would be a dead press of undo.
        if (cursor && JSON.stringify(next) === JSON.stringify(snapshots[cursor - 1])) { snapshots.pop(); cursor--; open = null; }
        return true;
      }
      snapshots = snapshots.slice(0, cursor + 1);
      snapshots.push(next);
      if (snapshots.length > limit) snapshots.splice(0, snapshots.length - limit);
      cursor = snapshots.length - 1;
      return true;
    },
    undo(): EditSnapshot | null {
      open = null;
      if (cursor === 0) return null;
      return cloneSnapshot(snapshots[--cursor]);
    },
    redo(): EditSnapshot | null {
      open = null;
      if (cursor === snapshots.length - 1) return null;
      return cloneSnapshot(snapshots[++cursor]);
    },
    reset(snapshot: EditSnapshot): void {
      snapshots = [cloneSnapshot(snapshot)];
      cursor = 0;
      open = null;
    },
    canUndo(): boolean { return cursor > 0; },
    canRedo(): boolean { return cursor < snapshots.length - 1; },
  };
}
