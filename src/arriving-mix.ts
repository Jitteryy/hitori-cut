import type {EditSettings} from './contracts';
import type {SeparateTrack} from './kuaishou-handoff';

/** What a recording may change in the sound of the desk it comes to. On an empty desk it sounds as it did before.
 * A montage keeps its narration, the cuts in it and its volumes: they were set for the recordings that are there. */
export function arrivingMix(desk:{recordings:number;sound:boolean},own?:Pick<SeparateTrack,'gameVolume'|'musicVolume'|'musicStart'>):{takesSound:boolean;settings:Partial<EditSettings>}{
  const empty=!desk.recordings&&!desk.sound;
  if(!own||desk.sound)return {takesSound:false,settings:empty?{gameVolume:1}:{}};
  return {takesSound:true,settings:{musicVolume:own.musicVolume,musicStart:own.musicStart,musicRanges:undefined,...(empty?{gameVolume:own.gameVolume}:{})}};
}
