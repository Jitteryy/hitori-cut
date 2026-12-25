import test,{after,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {EMPTY_KIT,readKit,writeKit} from '../src/auto/kit';
import {addReel,readMemory,writeMemory,type Memory} from '../src/auto/memory';
import {readSeries,writeSeries} from '../src/series';
import {readWish,writeWish,type Wish} from '../src/wish';
import {addAside,readAside,readChoice,readPast,readStock,withFilm,writeChoice,writePast,writeStock} from '../src/youtube/keep';

// A browser that lets no site save anything, as Chrome with «Не разрешать сайтам сохранять данные на устройстве»: the very name `localStorage` throws.
const native=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),empty:Memory={reels:[],unsuitable:[],used:[],forgiven:0};
const refuse=()=>{throw new DOMException("Failed to read the 'localStorage' property from 'Window': Access is denied for this document.",'SecurityError');};
beforeEach(()=>{Object.defineProperty(globalThis,'localStorage',{configurable:true,get:refuse});});
after(()=>{if(native)Object.defineProperty(globalThis,'localStorage',native);else Reflect.deleteProperty(globalThis,'localStorage');});

test('the site opens in a browser that lets it save nothing',async()=>{
  // Both read what is remembered while they load. Whatever is thrown there leaves an empty page.
  const {runner}=await import('../src/auto/live'),{filmRunner}=await import('../src/youtube/live');
  assert.deepEqual([runner.get().memory,filmRunner.get().past],[empty,[]]);
  assert.deepEqual([readKit(),readMemory(),readSeries('a'),readPast(),readStock().films,readAside().size],[EMPTY_KIT,empty,1,[],0,0]);
  assert.deepEqual(readChoice(),{narrator:true,quality:'best',music:'auto'});
});
test('it still says that the settings were not kept',()=>{
  assert.throws(()=>writeKit(EMPTY_KIT),/Браузер не сохранил настройки автомонтажа\. Проверь, что сайту разрешено хранить данные\./);
  assert.equal(writeMemory(empty),false);
});
test('what was made and chosen counts until the page is closed, so the next video differs',()=>{
  writeMemory(addReel(empty,{id:'1',at:1,title:'Т',phrase:'Т',name:'т.mp4',duration:18,clips:['clip'],patterns:[[3]],signature:'s',opening:'o',complaints:[]}));
  assert.deepEqual(readMemory().reels.map(r=>r.clips),[['clip']]);
  writeStock(withFilm(readStock(),{clips:['a','b'],title:'Катка',at:5}));assert.deepEqual([[...readStock().clips.keys()],readStock().films],[['a','b'],1]);
  addAside('c');assert.deepEqual([...readAside()],['c']);
  writePast([{id:'f',at:5,title:'Катка',name:'к.mp4',seconds:600,description:'',chapters:'',subtitles:''}]);assert.equal(readPast()[0].title,'Катка');
  writeChoice({narrator:true,music:null,quality:'light'});assert.deepEqual(readChoice(),{narrator:true,music:null,quality:'light'});
  writeSeries('a',5);assert.equal(readSeries('a'),5);
  const wish:Wish={kind:'reel',of:3,made:['r'],beat:Date.now(),tries:0};writeWish(wish);assert.deepEqual(readWish(),wish);writeWish(null);assert.equal(readWish(),null);
});
test('where saving is allowed everything goes into the browser as before, and a full disk keeps the old settings',()=>{
  const data=new Map<string,string>();let full=false;
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>data.get(k)??null,setItem:(k:string,v:string)=>{if(full)throw new DOMException('Full','QuotaExceededError');data.set(k,v);}}});
  assert.equal(readSeries('a'),1,'notes of a page do not get in');
  writeKit({...EMPTY_KIT,look:2});assert.equal(writeMemory(empty),true);assert.deepEqual([...data.keys()],['hitori-cut:auto-kit:v1','hitori-cut:auto-memory:v1']);
  full=true;assert.throws(()=>writeKit({...EMPTY_KIT,look:1}),/не сохранил настройки/);assert.equal(readKit().look,2);
});
