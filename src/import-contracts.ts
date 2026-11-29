import type { GameAudioMixSettings } from './game-audio-mix';
export type { GameAudioMixSettings } from './game-audio-mix';

export type ImportState = 'queued' | 'resolving' | 'downloading' | 'ready' | 'error';
export type ImportJob = {
  id: string;
  state: ImportState;
  progress: number;
  message: string;
  title?: string;
  bytes?: number;
  fileName?: string;
  expiresAt?: number;
  quality?: string;
  watermark?: 'unverified-source';
  error?: string;
};
export type CleanupProgress = { progress: number; message: string };
export type CleanupMixSource = { original: Blob; dialogue: Blob; music: Blob; effects: Blob };
export type CleanupOptions = { signal?: AbortSignal; onProgress?: (value:CleanupProgress)=>void; model?: 'mrx' | 'tiger'; mix?: Partial<GameAudioMixSettings> };
export type CleanupResult = {
  file: File; originalWav: Blob;
  /** Compatibility name: this is the gentle game-audio mix, NOT isolated effects. */
  effectsWav: Blob;
  mixSource?: CleanupMixSource; mixSettings: GameAudioMixSettings;
  duration: number; warning: string; model: string;
};
export const IMPORT_API = import.meta.env?.DEV ? 'http://127.0.0.1:8791' : 'https://media.157.228.191.202.sslip.io';
