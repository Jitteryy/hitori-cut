import {listVideos,saveVideo} from './video-archive';

/**
 * Which files of this tab lie in «Мои видео». A video can be deleted there at any time, so the
 * archive itself is asked, and a file that is not there any more can be saved once again.
 */
export function createKept(){
  const ids=new WeakMap<File,string>();let there=new Set<string>();
  return {
    has:(file:File)=>there.has(ids.get(file)??''),
    async add(file:File,duration:number){const {id}=await saveVideo(file,file.name,duration);ids.set(file,id);there=new Set(there).add(id);},
    // A file that was saved in the meantime is not in this list yet.
    async look(){const before=there,now=new Set((await listVideos()).map(video=>video.id));if(there===before)there=now;},
  };
}
