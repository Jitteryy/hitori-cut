import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createSections} from '../src/sections';
import {Rail,type Page} from '../src/ui/Shell';

/** A browser as the page sees it: the entries, the address, and a word whenever a step changes it. Behind the first entry of the site lies the page before it. */
function visit(address=''){
  const entries:{hash:string;state:any}[]=[{hash:'',state:null},{hash:address,state:null}],steps:number[]=[];let at=1;
  const written=(state:unknown,url:string)=>{assert.ok(url.startsWith('/hitori-cut/?demo'),url);return {hash:url.replace(/^[^#]*/,''),state};};
  const history={
    get state(){return entries[at].state;},back(){steps.push(-1);},forward(){steps.push(1);},
    pushState(state:unknown,_:string,url:string){entries.splice(++at,99,written(state,url));},replaceState(state:unknown,_:string,url:string){entries[at]=written(state,url);},
  };
  const sections=createSections(history,{pathname:'/hitori-cut/',search:'?demo',get hash(){return entries[at].hash;}});
  const site={
    shown:sections.first,busy:false,
    open(page:Page){site.shown=page;sections.open(page);},
    /** The arrows of the browser, or an entry from their list. Quick presses come before the page has answered the first one. */
    press(...by:number[]){
      steps.push(...by);
      for(let n=0;steps.length;n++){assert.ok(n<40,'the page and the browser chase each other for ever');const to=at+steps.shift()!,was=entries[at].hash;if(entries[to]&&(at=to)&&entries[at].hash!==was)site.shown=sections.moved(site.shown,site.busy);}
    },
    /** An address inside the page, typed by hand or behind the skip link: the browser adds the entry itself. */
    go(hash:string){entries.splice(++at,99,{hash,state:null});site.shown=sections.moved(site.shown,site.busy);site.press();},
    /** The page is loaded anew, the browser keeps its entries. */
    reload(){return createSections(history,{pathname:'/hitori-cut/',search:'?demo',hash:entries[at].hash}).first;},
    /** Where the person stands among the entries of the site. */
    get trail(){return entries.map((e,i)=>`${i===at?'>':''}${i?e.hash||'/':'out'}`).join(' ');},
  };
  return site;
}

test('Back returns through the sections one by one and leaves the site only from the first',()=>{
  const site=visit(),seen:Page[]=[];
  for(const page of ['edit','videos','import'] as const)site.open(page);
  assert.equal(site.trail,'out / #editor #videos >#feed');
  for(const by of [-1,-1,-1,1,1,1]){site.press(by);seen.push(site.shown);}
  assert.deepEqual(seen,['videos','edit','auto','edit','videos','import']);
  assert.equal(site.trail,'out / #editor #videos >#feed','walking there and back adds nothing');
  site.press(-2);assert.equal(site.shown,'edit');site.open('auto');assert.equal(site.trail,'out / #editor >/');
  site.press(-1,-1);assert.equal(site.shown,'auto');site.press(-1);assert.equal(site.trail,'>out / #editor /');
});
test('a section that is already open needs no second press on Back',()=>{
  const site=visit('#videos');site.open('videos');site.open('edit');site.open('edit');site.open('auto');site.open('auto');
  assert.equal(site.trail,'out #videos #editor >/');
  site.press(-1);assert.equal(site.shown,'edit');site.press(-1);assert.equal(site.shown,'videos');
});
test('during an export Back changes nothing, and after it the way back is as long as before',()=>{
  const site=visit();for(const page of ['import','videos','edit','videos','auto'] as const)site.open(page);
  site.press(-2);assert.equal(site.trail,'out / #feed #videos >#editor #videos /');
  site.busy=true;
  // One press, many of them, two quick ones, an entry from the list, the arrow forward.
  for(const by of [[-1],[-1],[-1],[-1],[-1,-1],[-1,-1,-1],[-3],[1],[1,1],[2]]){
    site.press(...by);assert.equal(site.shown,'edit',by.join());assert.equal(site.trail,'out / #feed #videos >#editor #videos /',by.join());
  }
  site.busy=false;site.press(-1);assert.equal(site.shown,'videos');site.press(-1);assert.equal(site.shown,'import');
});
test('an export in the first section leaves Back to the browser, which asks before it goes',()=>{
  const site=visit('#editor');site.busy=true;site.press(-1);assert.equal(site.trail,'>out #editor');
});
test('an address typed during an export waits for the arrow forward',()=>{
  const site=visit();site.open('edit');site.busy=true;site.go('#videos');
  assert.equal(site.shown,'edit');assert.equal(site.trail,'out / >#editor #videos');
  site.busy=false;site.press(1);assert.equal(site.shown,'videos');site.press(-1);assert.equal(site.shown,'edit');
});
test('the skip link and any other address that is no section leave the person where they are',()=>{
  for(const [page,address] of [['edit','#editor'],['import','#feed'],['videos','#videos'],['auto','/']] as const)for(const busy of [false,true])for(const hash of ['#workspace','#nothing-like-that']){
    const site=visit(address==='/'?'':address);site.busy=busy;site.go(hash);
    assert.equal(site.shown,page);assert.equal(site.trail,`out ${address} >${address}`);
    site.busy=false;site.press(-1);assert.equal(site.shown,page);
  }
});
test('a link opens its section, old links stay valid, and a reload changes nothing',()=>{
  for(const [address,page] of [['','auto'],['#auto','auto'],['#feed','import'],['#kuaishou','import'],['#editor','edit'],['#videos','videos'],['#workspace','auto']] as const)assert.equal(visit(address).shown,page,address);
  const site=visit('#editor');site.go('#kuaishou');assert.equal(site.shown,'import');site.open('import');assert.equal(site.trail,'out #editor >#feed');
  site.open('videos');assert.equal(site.reload(),'videos');site.busy=true;site.press(-1);assert.equal(site.trail,'out #editor #feed >#videos');
  site.busy=false;site.press(-1);assert.equal(site.shown,'import');assert.equal(site.reload(),'import');
});
test('the open section keeps the keyboard while something is being done, the others are closed',()=>{
  (globalThis as {document?:unknown}).document={documentElement:{dataset:{}}};
  const nothing=()=>{},rail=(disabled:boolean)=>renderToStaticMarkup(createElement(Rail,{page:'videos',disabled,select:nothing,offline:false,saving:false,onOffline:nothing,onBackups:nothing}));
  const closed=(html:string)=>[...html.matchAll(/<button[^>]*id="tab-(\w+)"[^>]*>/g)].filter(([tag])=>/ disabled/.test(tag)).map(([,id])=>id);
  assert.deepEqual(closed(rail(true)),['auto','import','edit']);assert.deepEqual(closed(rail(false)),[]);
});
