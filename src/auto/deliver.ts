import { saveFolder, type Placed } from '../save-folder';

/** The reel and what to write under it, with the same name side by side. Null while no folder is chosen: then the reel waits on the page. */
export async function deliver(blob: Blob, name: string, text: string, folder: Pick<typeof saveFolder, 'state' | 'place'> = saveFolder): Promise<Placed | null> {
  if (!await folder.state()) return null;
  return folder.place([{ name, blob }, { name: name.replace(/\.mp4$/i, '') + '.txt', blob: new Blob([text], { type: 'text/plain;charset=utf-8' }) }]);
}
