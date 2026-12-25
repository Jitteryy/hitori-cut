import type {EditSettings} from './contracts';
import type {SeparateTrack} from './kuaishou-handoff';
import {followGameVolume} from './project';

/** What a recording may change in the sound of the desk it comes to. On an empty desk it sounds as it did before.
 * A montage keeps its narration, the cuts in it and its volumes: they were set for the recordings that are there.
 * `awaited`: an opened project has a narration whose file is still to be added. It goes with the last recording of that project.
 * `layered`: other sounds lie on the track already. Under the first own sound the game gets quieter, unless its volume was set by hand. */
export function arrivingMix(desk:{recordings:number;sound:boolean;awaited?:boolean;gameVolume?:number;layered?:boolean},own?:Pick<SeparateTrack,'gameVolume'|'musicVolume'|'musicStart'>):{takesSound:boolean;settings:Partial<EditSettings>}{
  const narrated=desk.sound||!!desk.awaited&&desk.recordings>0,empty=!desk.recordings&&!narrated;
  if(!own||narrated)return {takesSound:false,settings:empty?{gameVolume:1}:{}};
  return {takesSound:true,settings:{musicVolume:own.musicVolume,musicStart:own.musicStart,musicRanges:undefined,bpm:null,...(empty?{gameVolume:own.gameVolume}:desk.gameVolume===undefined?{}:{gameVolume:followGameVolume(desk.gameVolume,!!desk.layered,true)})}};
}
