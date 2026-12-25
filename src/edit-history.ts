import { cloneSoundLayers } from './project';
import { cloneAudioRanges } from './audio-timeline';
import type { EditSettings, Segment } from './contracts';

/** Editing decisions only: source Files, media bytes and object URLs never belong here. */
export type EditSnapshot = { segments: Segment[]; settings: EditSettings; sourceOrder?:string[] };

/** False when pieces of several recordings alternate, as in an automatic edit. */
function grouped(sources:readonly {id:string}[],segments:readonly Segment[]){
  const order=sources.flatMap(source=>segments.filter(clip=>clip.sourceId===source.id));
  return order.length===segments.length&&order.every((clip,i)=>clip===segments[i]);
}
/** Pieces after the list of recordings changed. An arrangement made on purpose keeps its order, new footage goes last. */
export function joinSources<T extends {id:string}>(before:readonly T[],next:readonly T[],segments:readonly Segment[],fresh:(source:T)=>readonly Segment[]):Segment[]{
  const known=(id:string)=>before.some(source=>source.id===id);
  if(grouped(before,segments))return next.flatMap(source=>known(source.id)?segments.filter(clip=>clip.sourceId===source.id):fresh(source));
  return [...segments.filter(clip=>next.some(source=>source.id===clip.sourceId)),...next.filter(source=>!known(source.id)).flatMap(fresh)];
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

/** Settings that are typed or pulled: every letter and every step of a slider arrives as a change of its own. */
const GRADUAL=new Set(['gameVolume','musicVolume','musicStart','logoOpacity','logoY','cropX','introTitle','captions','pictureShape','cutTop','cutBottom','outro','soundLayers']);
/** The one gradual setting in which two snapshots differ, or null when anything else has changed as well. */
function gradualChange(before:EditSnapshot,after:EditSnapshot):string|null{
  const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b),a=before.settings as Record<string,unknown>,b=after.settings as Record<string,unknown>;
  if(!same({...before,settings:null},{...after,settings:null}))return null;
  const changed=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(key=>!same(a[key],b[key]));
  if(changed.length!==1||!GRADUAL.has(changed[0]))return null;
  // A sound that is added or removed is a step, only its fader is gradual.
  const ids=(settings:EditSettings)=>settings.soundLayers?.map(layer=>layer.soundId);
  return changed[0]==='soundLayers'&&!same(ids(before.settings),ids(after.settings))?null:changed[0];
}
const PULL_MS=1000;

/** limit counts retained snapshots, including the current one. All boundaries copy. */
export function createEditHistory(initial: EditSnapshot, limit = 40) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error('Лимит истории должен быть положительным целым числом.');
  }
  let snapshots = [cloneSnapshot(initial)];
  let cursor = 0;
  let pulled: { setting: string; at: number } | null = null;

  return {
    current(): EditSnapshot {
      return cloneSnapshot(snapshots[cursor]);
    },
    push(snapshot: EditSnapshot, now = Date.now()): boolean {
      const next = cloneSnapshot(snapshot);
      // Explicit field copies give a stable order even if callers build objects differently.
      if (JSON.stringify(next) === JSON.stringify(snapshots[cursor])) return false;
      // One title or one pull of a slider is one step for the person. Counted letter by letter it would push an earlier cut out of the history.
      const setting = gradualChange(snapshots[cursor], next), goesOn = setting !== null && setting === pulled?.setting && now - pulled.at <= PULL_MS;
      pulled = setting === null ? null : { setting, at: now };
      if (goesOn) {
        if (JSON.stringify(next) === JSON.stringify(snapshots[cursor - 1])) { snapshots.pop(); cursor--; pulled = null; }
        else snapshots[cursor] = next;
        return true;
      }
      snapshots = snapshots.slice(0, cursor + 1);
      snapshots.push(next);
      if (snapshots.length > limit) snapshots.splice(0, snapshots.length - limit);
      cursor = snapshots.length - 1;
      return true;
    },
    undo(): EditSnapshot | null {
      if (cursor === 0) return null;
      pulled = null;
      return cloneSnapshot(snapshots[--cursor]);
    },
    redo(): EditSnapshot | null {
      if (cursor === snapshots.length - 1) return null;
      pulled = null;
      return cloneSnapshot(snapshots[++cursor]);
    },
    reset(snapshot: EditSnapshot): void {
      snapshots = [cloneSnapshot(snapshot)];
      cursor = 0;
      pulled = null;
    },
    canUndo(): boolean { return cursor > 0; },
    canRedo(): boolean { return cursor < snapshots.length - 1; },
  };
}
