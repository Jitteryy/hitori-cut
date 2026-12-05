import { cloneSoundLayers } from './project';
import { cloneAudioRanges } from './audio-timeline';
import type { EditSettings, Segment } from './contracts';

/** Editing decisions only: source Files, media bytes and object URLs never belong here. */
export type EditSnapshot = { segments: Segment[]; settings: EditSettings };

function cloneSnapshot(snapshot: EditSnapshot): EditSnapshot {
  const s = snapshot.settings;
  return {
    segments: snapshot.segments.map(segment => ({
      id: segment.id, sourceId: segment.sourceId, start: segment.start,
      duration: segment.duration, score: segment.score, reason: segment.reason,
    })),
    settings: {
      ...(s.keepFullVideo===undefined?{}:{keepFullVideo:s.keepFullVideo}),
      ...(s.videoCuts===undefined?{}:{videoCuts:s.videoCuts}),
      ...(s.douyinExport===undefined?{}:{douyinExport:s.douyinExport}),
      ...(s.logoOpacity===undefined?{}:{logoOpacity:s.logoOpacity}),
      ...(s.introTitle===undefined?{}:{introTitle:{...s.introTitle}}),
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

/** limit counts retained snapshots, including the current one. All boundaries copy. */
export function createEditHistory(initial: EditSnapshot, limit = 40) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new Error('Лимит истории должен быть положительным целым числом.');
  }
  let snapshots = [cloneSnapshot(initial)];
  let cursor = 0;

  return {
    current(): EditSnapshot {
      return cloneSnapshot(snapshots[cursor]);
    },
    push(snapshot: EditSnapshot): boolean {
      const next = cloneSnapshot(snapshot);
      // Explicit field copies give a stable order even if callers build objects differently.
      if (JSON.stringify(next) === JSON.stringify(snapshots[cursor])) return false;
      snapshots = snapshots.slice(0, cursor + 1);
      snapshots.push(next);
      if (snapshots.length > limit) snapshots.splice(0, snapshots.length - limit);
      cursor = snapshots.length - 1;
      return true;
    },
    undo(): EditSnapshot | null {
      if (cursor === 0) return null;
      return cloneSnapshot(snapshots[--cursor]);
    },
    redo(): EditSnapshot | null {
      if (cursor === snapshots.length - 1) return null;
      return cloneSnapshot(snapshots[++cursor]);
    },
    reset(snapshot: EditSnapshot): void {
      snapshots = [cloneSnapshot(snapshot)];
      cursor = 0;
    },
    canUndo(): boolean { return cursor > 0; },
    canRedo(): boolean { return cursor < snapshots.length - 1; },
  };
}
