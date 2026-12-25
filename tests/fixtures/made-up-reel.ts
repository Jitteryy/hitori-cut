import type { ReelSound, SoundRequest } from '../../src/auto/sound/contracts';

export const track = (name: string, letter: string) => ({ file: new File([name], name + '.wav', { type: 'audio/wav' }), soundId: 'sound-' + letter.repeat(64) });
/** What the sound of a reel comes back with: two shots, and the tune when there is one. */
export const heard = (request: SoundRequest): ReelSound => ({
  mix: new File([`${request.tune?.name ?? '-'} ${request.volumes.shots} ${request.volumes.music}`], 'mix.wav'),
  tracks: { voice: track('voice', 'b'), shots: request.volumes.shots > 0 ? track('shots', 'c') : null, music: request.tune && request.volumes.music > 0 ? track(request.tune.name, 'd') : null }, voiceVolume: .9,
  found: request.known ?? (request.volumes.shots > 0 ? { shots: [{ time: 1, gun: 'mk14' }, { time: 1.1, gun: 'mk14' }], by: 'counter' } : null), musicStart: request.tune ? 27.3 : null, report: { loudness: -12.7, peak: -1.2, unclear: 0 },
});
