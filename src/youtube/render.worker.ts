import { StoryProblem, type YouTubeProject } from './contracts';
import { makeFilm, type FilmFiles, type Sink } from './film';
import { createParts } from './parts';

export type FilmJob = { project: YouTubeProject; files: FilmFiles; /** A file of the browser's own disk; without it the video is gathered in pieces. */ handle: FileSystemFileHandle | null };
export type FilmMessage = { type: 'progress'; share: number; note: string } | { type: 'done'; seconds: number; file: Blob | null } | { type: 'problem'; text: string; /** The person can do something about it. */ known: boolean; full: boolean };
type Access = { write(data: Uint8Array<ArrayBuffer>, options: { at: number }): number; truncate(size: number): void; flush(): void; close(): void };

const post = (message: FilmMessage) => (self as unknown as { postMessage(m: FilmMessage): void }).postMessage(message);

onmessage = async ({ data: { project, files, handle } }: MessageEvent<FilmJob>) => {
  let access: Access | undefined;
  try {
    access = handle ? await (handle as unknown as { createSyncAccessHandle(): Promise<Access> }).createSyncAccessHandle().catch(() => undefined) : undefined;
    const parts = access ? undefined : createParts(), disk = access;
    const sink: Sink = disk ? { write(position, data) { if (disk.write(data, { at: position }) !== data.byteLength) throw new DOMException('short write', 'QuotaExceededError'); } } : parts!;
    disk?.truncate(0);
    const { seconds } = await makeFilm(project, files, sink, (share, note) => post({ type: 'progress', share, note }));
    disk?.flush(); disk?.close(); access = undefined;
    post({ type: 'done', seconds, file: parts?.finish() ?? null });
  } catch (error) {
    try { access?.close(); } catch { /* It may be closed already. */ }
    const text = error instanceof Error ? error.message : '';
    // Codecs and the file system speak English; that is for the console, not for the person.
    console.warn('Сборка видео:', error);
    post({ type: 'problem', text: /[а-яё]/i.test(text) ? text : 'Видео не собралось. Закрой лишние вкладки и попробуй ещё раз, а если не поможет, выбери 720p.', known: error instanceof StoryProblem, full: error instanceof DOMException && error.name === 'QuotaExceededError' });
  }
};
