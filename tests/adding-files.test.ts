import test from 'node:test';import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {awaitedBy,mistaken,namesake,reconcileProjectSources,sameRecording} from '../src/relink';
import {readable} from '../src/whole-file';
import {previewProblem} from '../src/editor-ui';
import {fullVideoSegments} from '../src/full-video';
import {DEFAULT_SETTINGS} from '../src/project';

const page=readFileSync('src/main.tsx','utf8').replace(/\r\n/g,'\n'),part=(from:string,to:string)=>{const at=page.indexOf(from);return page.slice(at,page.indexOf(to,at));};
const saved=(name:string,size:number)=>({id:name+size,name,size,lastModified:1,duration:60,candidates:[]});
test('a project that waits for its recording says when the file with that name is another one',()=>{
  const waits=[saved('game.mp4',100),saved('win.mp4',50)];
  assert.equal(namesake(waits,{name:'game.mp4',size:200},60)?.size,100);
  assert.equal(namesake(waits,{name:'game.mp4',size:100},60),null,'the recording itself');
  assert.equal(namesake(waits,{name:'other.mp4',size:200},60),null,'somebody adds one more recording');
  assert.equal(namesake([...waits,saved('game.mp4',200)],{name:'game.mp4',size:200},60),null,'two recordings of one name');
  assert.match(part('async function addFiles','\n  }\n  function'),/const other=namesake\(missed,file,seconds\);/);
});
test('the wrong recording leaves the film when the right one of that name comes, and nobody waits for a name that is here',()=>{
  const waits=[saved('VID_1.mp4',100),saved('VID_2.mp4',50)],on=(id:string,name:string,duration=60)=>({id,name,duration});
  const wrong=on('wrong','VID_1.mp4',45),more=on('more','win.mp4',8),first=on(waits[0].id,'VID_1.mp4'),second=on(waits[1].id,'VID_2.mp4');
  const desk=[wrong,more,first],gone=mistaken(desk,waits,new Set([first.id]));
  assert.deepEqual(gone,[wrong]);assert.deepEqual(fullVideoSegments(desk.filter(s=>!gone.includes(s))).map(s=>s.sourceId),['more',first.id],'a montage without cuts shows all that is on the desk');
  assert.deepEqual(mistaken([wrong,more,second],waits,new Set([second.id])),[],'its own recording is still to come');
  assert.deepEqual(mistaken([first,wrong,second],waits,new Set([second.id])),[],'added beside the right one it is wanted');
  const add=part('async function addFiles','\n  }\n  function');
  assert.match(add,/applyConnectedSources\(accepted\.filter\(source=>!wrong\.includes\(source\)\)\)/);assert.match(add,/wrong\.forEach\(source=>sourceUrls\.revoke\(source\.url\)\)/);
  assert.match(add,/const missed=pending\?\.sources\.filter\(item=>!accepted\.some\(source=>source\.id===item\.id\)\)/,'asked is only for what is not here yet');
});
test('the recording of a project is taken when this browser measures it a little longer, and told when it is too short',()=>{
  const waits=[saved('game.mkv',100)],file={name:'game.mkv',size:100},taken=(seconds:number)=>awaitedBy(waits,[],file,'new',seconds).length;
  for(const seconds of [59.9,60,60.2,60.9]){
    assert.equal(taken(seconds),1,String(seconds));assert.equal(namesake(waits,file,seconds),null);
    assert.equal(reconcileProjectSources([{id:waits[0].id,name:file.name,file:new File(['x'],file.name),url:'blob:1',duration:seconds,width:320,height:240,candidates:[],analyzed:false,audioAvailable:true}],{sources:waits,segments:fullVideoSegments(waits),settings:DEFAULT_SETTINGS}).sources[0].duration,60,'it has the length that the pieces were cut by');
  }
  for(const seconds of [59,65]){assert.equal(taken(seconds),0,String(seconds));assert.equal(namesake(waits,file,seconds)?.duration,60,'the person learns why');}
});
test('a clip of the feed that is on the desk already is shown there instead of being added twice',()=>{
  assert.ok(sameRecording(new File(['abc'],'kuaishou-3x.mp4',{lastModified:1}),new File(['xyz'],'kuaishou-3x.mp4',{lastModified:2})),'only the time of the download differs');
  assert.ok(!sameRecording({name:'a.mp4',size:1},{name:'a.mp4',size:2}));assert.ok(!sameRecording({name:'a.mp4',size:1},{name:'b.mp4',size:1}));
  const way=part('onUseInEditor={async(files,separate,reviewAt)','setTab(');
  assert.match(way,/sources\.find\(s=>sameRecording\(s\.file,files\[0\]\)\)/);assert.match(way,/files\.filter\(file=>!sources\.some\(s=>sameRecording\(s\.file,file\)\)\)/);
});
test('a recording that cannot be read any more is connected again when its file is chosen anew, as the page advises',async()=>{
  assert.match(previewProblem(2,'0:05'),/добавь его снова/);
  const gone={slice:()=>({arrayBuffer:()=>Promise.reject(new DOMException('The file was changed','NotReadableError'))})} as unknown as Blob;
  assert.equal(await readable(gone),false);assert.equal(await readable(new Blob(['video'])),true);
  const add=part('async function addFiles','\n  }\n  function');
  assert.match(add,/const lost=here&&\(!!videoRef\.current\?\.error&&videoRef\.current\.src===here\.url\|\|!await readable\(here\.file\)\);/,'or the player has given up on it');
  assert.match(add,/if\(lost\)\{sourceUrls\.revoke\(here\.url\);accepted\[at\]=\{\.\.\.here,file,url,/,'at its place, with its marks and a new address for the player');
  assert.ok(add.indexOf('if(!lost&&accepted.length>=10)')>0,'also with ten recordings on the desk');
  assert.match(add,/if\(accepted\.length===sources\.length&&!renewed\)\{/);
});
test('a picture that only takes long is not called broken, and one that never comes is still told',async()=>{
  const code=part('async function thumbnail(','\n}\n').replace(/\(url:string,signal:AbortSignal\):Promise<string\|undefined>/,'(url,signal)').replace(/finish=\(data:string\|undefined\)/,'finish=(data)')+'\n}';
  /** The page's own function with a player that answers as `play` says and with a clock that does not wait. */
  const picture=(play:(video:Record<string,()=>void>)=>void)=>{
    const video:Record<string,unknown>={removeAttribute(){},load(){},duration:9,set src(_:string){play(video as never);}},limits:number[]=[];
    const run=new Function('document','setTimeout','clearTimeout',`${code};return thumbnail;`)({createElement:(kind:string)=>kind==='video'?video:{getContext:()=>({drawImage(){}}),toDataURL:()=>'data:image/jpeg;base64,AA'}},(done:()=>void,ms:number)=>{limits.push(ms);return setImmediate(done);},clearImmediate);
    return (run('blob:1',new AbortController().signal) as Promise<string|undefined>).then(image=>({image,limit:limits[0]}));
  };
  assert.equal((await picture(video=>queueMicrotask(()=>{video.onloadeddata();video.onseeked();}))).image,'data:image/jpeg;base64,AA');
  assert.equal((await picture(video=>queueMicrotask(()=>video.onerror()))).image,undefined,'the browser says that it cannot');
  const late=await picture(()=>{});assert.equal(late.image,'');assert.ok(late.limit>=10000,'a weak laptop needs seconds for the first picture of a large file');
  assert.match(part('async function addFiles','\n  }\n  function'),/image===''\?'долго не открывается':'не открылась'/);
});
test('a refused video is told with its reason, and one that is there already is no failure',()=>{
  const add=part('async function addFiles','\n  }\n  function');
  assert.match(add,/setNotice\('Эти записи уже в проекте\.'\);return true;/);
  assert.equal(add.split('setError(refusal.current=refusedText(').length-1,2);
  assert.equal(page.split('throw new Error(refusal.current||').length-1,2,'the feed and the archive tell it where the button was pressed');
});
