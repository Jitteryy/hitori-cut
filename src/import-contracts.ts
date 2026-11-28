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
export type CleanupOptions = { signal?: AbortSignal; onProgress?: (value:CleanupProgress)=>void; model?: 'mrx' | 'tiger' };
export type CleanupResult = { file: File; originalWav: Blob; effectsWav: Blob; duration: number; warning: string; model: string };
export const IMPORT_API = import.meta.env?.DEV ? 'http://127.0.0.1:8791' : 'https://media.157.228.191.202.sslip.io';
