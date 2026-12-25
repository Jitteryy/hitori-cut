import { saveFolder, type Placed } from '../save-folder';

/** The reel and what to write under it, with the same name side by side. Null while no folder is chosen: then the reel waits on the page. Without a text only the video is written, over the file it had before. */
export async function deliver(blob: Blob, name: string, text: string | null, folder: Pick<typeof saveFolder, 'state' | 'place'> = saveFolder): Promise<Placed | null> {
  if (!await folder.state()) return null;
  if (text === null) return folder.place([{ name, blob }], undefined, true);
  return folder.place([{ name, blob }, { name: name.replace(/\.mp4$/i, '') + '.txt', blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) }]);
}
