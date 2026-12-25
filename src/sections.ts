import type {Page} from './ui/Shell';

const hashes:Record<Page,string>={auto:'',edit:'#editor',import:'#feed',videos:'#videos'};
/** Old links stay valid. */
const former:Record<string,Page|undefined>={'#auto':'auto','#kuaishou':'import'};
const named=(hash:string)=>(Object.keys(hashes) as Page[]).find(page=>hashes[page]===hash)??former[hash];

/** The sections as entries of the browser: Back returns to the one before and leaves the site only from the first. Each entry carries its number. */
export function createSections(history:Pick<History,'state'|'pushState'|'replaceState'|'back'|'forward'>,location:Pick<Location,'pathname'|'search'|'hash'>){
  let at:number=history.state?.section??0;
  const write=(how:'pushState'|'replaceState',page:Page)=>history[how]({section:at},'',location.pathname+location.search+hashes[page]);
  const first=named(location.hash)??'auto';
  write('replaceState',first);
  return {
    first,
    /** The section that is open already adds nothing. */
    open(page:Page){if(location.hash!==hashes[page]){at++;write('pushState',page);}},
    /** The address changed by itself: Back, Forward, the skip link, an address typed by hand. Returns the section to show. */
    moved(shown:Page,busy:boolean):Page{
      const page=named(location.hash),to:number=history.state?.section??at+1;
      if(!page){write('replaceState',shown);return shown;}
      // During a job the person stays. A step to the open entry adds nothing, so the way back is as long as before.
      if(busy&&to!==at){if(to<at)history.forward();else history.back();return shown;}
      at=to;write('replaceState',page);return page;
    },
  };
}
