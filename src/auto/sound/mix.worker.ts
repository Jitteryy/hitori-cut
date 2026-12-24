import { encodeStemWav } from '../../audio-stem-cache';
import { RATE, type SoundTrack, type Stereo } from './contracts';
import { produce, type Parts, type Produced } from './produce';

// Mixes in its own thread, so the page does not freeze. The sound never leaves this device.
/** Names of the files, as the person sees them in the editor. */
export type MixOrder = Parts & { names: { mix: string; voice: string; shots: string; music: string } };
export type Mixed = Pick<Produced, 'map' | 'musicStart' | 'voiceVolume' | 'report'> & { mix: File; tracks: { voice: SoundTrack; shots: SoundTrack | null; music: SoundTrack | null } };
export type MixMessage = { done: Mixed; problem?: undefined } | { problem: string; done?: undefined };
const post = (message: MixMessage) => (self as unknown as { postMessage(m: MixMessage): void }).postMessage(message);

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
const wav = (sound: Stereo, name: string) => { const bytes = encodeStemWav(sound, RATE); return { bytes, file: new File([bytes], name.replace(/[\u0000-\u001f\u007f/\\]/g, ' ') + '.wav', { type: 'audio/wav' }) }; };
/** The same kind of ID as in the sound library: a hash of the file. */
const track = async (sound: Stereo, name: string): Promise<SoundTrack> => { const { bytes, file } = wav(sound, name); return { file, soundId: 'sound-' + hex(await crypto.subtle.digest('SHA-256', bytes)) }; };

onmessage = async ({ data: { names, ...parts } }: MessageEvent<MixOrder>) => {
  try {
    const { mix, voice, shots, music, ...rest } = produce(parts);
    post({ done: { ...rest, mix: wav(mix, names.mix).file, tracks: { voice: await track(voice, names.voice), shots: shots && await track(shots, names.shots), music: music && await track(music, names.music) } } });
  } catch (error) { post({ problem: error instanceof Error ? error.message : String(error) }); }
};
