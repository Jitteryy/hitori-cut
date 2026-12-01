import test from 'node:test';
import assert from 'node:assert/strict';
import {editorHandoff,retainedBytes} from '../src/kuaishou-handoff';
const file=(name:string,bytes:number)=>new File([new Uint8Array(bytes)],name);
const original=file('raw.mp4',10),editFile=file('mixed.mp4',9),recording=file('full.wav',20);
const appliedSound={file:recording,name:'Voice',id:'saved-1',duration:47};
const item={original,editFile,appliedSound,audioApplied:true,audioSettings:{originalVolume:.1,addedStart:3,addedVolume:.7}};

test('hands off full original files and applied track settings, not draft or mixed files',()=>{
  const second=file('raw-2.mp4',11);
  const plan=editorHandoff([item,{...item,original:second}]);
  assert.equal(plan.files[0],original);assert.equal(plan.files[1],second);
  assert.deepEqual(plan.separate,{...appliedSound,musicStart:3,musicVolume:.7,gameVolume:.1});
  assert.equal(plan.separate?.file,recording);assert.equal(plan.audioAdjusted,false);
});
test('legacy game-volume-only results keep their adjusted file',()=>{
  const plan=editorHandoff([{...item,appliedSound:null}]);
  assert.equal(plan.files[0],editFile);assert.equal(plan.separate,undefined);assert.equal(plan.audioAdjusted,true);
});
test('rejects incompatible track identities, offsets, levels and absent tracks',()=>{
  for(const other of [{...item,appliedSound:null},{...item,appliedSound:{...appliedSound,id:'other'}},
    ...Object.keys(item.audioSettings).map(key=>({...item,audioSettings:{...item.audioSettings,[key]:0}}))]){
    assert.throws(()=>editorHandoff([item,other]),/Открывай ролики по одному/);
  }
});
test('accounts for pinned recordings after reselection without double counting shared Files',()=>{
  const mixed={...item,file:editFile};
  assert.equal(retainedBytes([mixed,mixed],recording),39);
  assert.equal(retainedBytes([mixed,mixed],file('next.wav',13)),52);
});
