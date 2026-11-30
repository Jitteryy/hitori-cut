import test from 'node:test';import assert from 'node:assert/strict';
import {createSourceUrlPool,prepareSourcePreview} from '../src/source-urls';
function fixture(){const revoked:string[]=[];let next=0;const pool=createSourceUrlPool({createObjectURL:()=>`blob:owned-${++next}`,revokeObjectURL:url=>revoked.push(url)});return{pool,revoked};}
const file=new File(['video'],'game.mp4');
test('all provisional and attached source URLs belong to one cleanup pool',()=>{
  const{pool,revoked}=fixture();pool.create(file);pool.create(file);assert.equal(pool.size,2);pool.clear();assert.equal(pool.size,0);assert.deepEqual(revoked,['blob:owned-1','blob:owned-2']);pool.clear();pool.revoke('blob:owned-1');assert.equal(revoked.length,2);
});
test('cancel during the asynchronous thumbnail does not attach or leak a fresh file',async()=>{
  const{pool,revoked}=fixture(),controller=new AbortController();let finish!:(value:string)=>void;
  const pending=prepareSourcePreview(file,controller.signal,pool,()=>new Promise<string>(resolve=>finish=resolve));
  assert.equal(pool.size,1);controller.abort();finish('image');await assert.rejects(pending,{name:'AbortError'});assert.equal(pool.size,0);assert.deepEqual(revoked,['blob:owned-1']);
});
test('unmount cleanup releases earlier completed and current provisional files exactly once',async()=>{
  const{pool,revoked}=fixture(),controller=new AbortController();
  const first=await prepareSourcePreview(file,controller.signal,pool,async()=>undefined);assert.equal(first.url,'blob:owned-1');
  let finish!:()=>void;const second=prepareSourcePreview(file,controller.signal,pool,()=>new Promise<undefined>(resolve=>finish=()=>resolve(undefined)));
  controller.abort();pool.clear();finish();await assert.rejects(second,{name:'AbortError'});assert.equal(pool.size,0);assert.deepEqual(revoked,['blob:owned-1','blob:owned-2']);
});
test('thumbnail failure and pre-cancelled upload never leave owned URLs behind',async()=>{
  const{pool,revoked}=fixture(),controller=new AbortController();
  await assert.rejects(prepareSourcePreview(file,controller.signal,pool,async()=>{throw new Error('failed');}),/failed/);assert.equal(pool.size,0);
  controller.abort();await assert.rejects(prepareSourcePreview(file,controller.signal,pool,async()=>undefined),{name:'AbortError'});assert.equal(revoked.length,1);
});
