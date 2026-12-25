import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createKept} from '../src/kept-files';
import {deleteVideo,listVideos} from '../src/video-archive';

test('a file that was deleted in «Мои видео» loses its tick and can be saved again',async()=>{
  const kept=createKept(),file=new File(['video'],'Ролик.mp4',{type:'video/mp4'}),other=new File(['video'],'Ролик.mp4',{type:'video/mp4'});
  await kept.add(file,12);await kept.look();
  assert.deepEqual([kept.has(file),kept.has(other)],[true,false]);
  await deleteVideo((await listVideos())[0].id);await kept.look();
  assert.equal(kept.has(file),false);
  await Promise.all([kept.look(),kept.add(file,12)]);assert.equal(kept.has(file),true);assert.equal((await listVideos()).length,1);
});
