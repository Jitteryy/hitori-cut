import type {AudioRange} from './contracts';

/** Source seconds until mapped through the selected audio's retained ranges. */
export type SubtitleWord = {start:number; end:number; text:string; recognizedText?:string; manual?:true};
export type SubtitleReplacement = Readonly<{from:string; to:string}>;
export const CURRENT_SUBTITLE_MODEL = 'gigaam-v3-ctc-int8' as const;
export const MAX_SUBTITLE_REPLACEMENTS = 200;
export type VoiceSubtitles = {
  soundId:string; words:SubtitleWord[]; model?:typeof CURRENT_SUBTITLE_MODEL;
  replacements?:readonly SubtitleReplacement[];
};

export function isSubtitleToken(text:unknown):text is string {
  return typeof text==='string'&&!!text.length&&text.length<=96&&!/[\s\x00-\x1f]/u.test(text);
}
const wordKey=(text:string)=>text.normalize('NFC').toLowerCase();
export {wordKey as subtitleTokenKey};
export const recognizedSubtitleText=(word:SubtitleWord)=>word.recognizedText??word.text;

export function parseSubtitleReplacements(value:unknown):readonly SubtitleReplacement[] {
  const fail=():never=>{throw new Error('Некорректные правила замены субтитров.');};
  if(!Array.isArray(value)||value.length>MAX_SUBTITLE_REPLACEMENTS)return fail();
  const keys=new Set<string>();
  const rules=value.map(rule=>{
    if(!rule||!isSubtitleToken(rule.from)||!isSubtitleToken(rule.to)||rule.from===rule.to)return fail();
    const key=wordKey(rule.from);
    if(keys.has(key))return fail();
    keys.add(key);
    return {from:rule.from,to:rule.to};
  });
  return rules;
}

export function parseVoiceSubtitles(value:unknown):VoiceSubtitles {
  const fail=():never=>{throw new Error('Некорректные слова или таймкоды субтитров.');};
  if(!value||typeof value!=='object')return fail();
  const {soundId,words,model,replacements}=value as Partial<VoiceSubtitles>;
  if(typeof soundId!=='string'||!/^sound-[a-f0-9]{64}$/.test(soundId)||!Array.isArray(words)||!words.length||words.length>6000)return fail();
  const rules=replacements===undefined?[]:parseSubtitleReplacements(replacements);
  let previousEnd=0;
  return {soundId,...(model===CURRENT_SUBTITLE_MODEL?{model}:{}),...(rules.length?{replacements:rules}:{}),words:words.map(w=>{
    if(!w||!Number.isFinite(w.start)||!Number.isFinite(w.end)||w.start<previousEnd||w.end<=w.start||w.end>3601||!isSubtitleToken(w.text))return fail();
    const {start,end,text,recognizedText,manual}=w;
    if(recognizedText!==undefined&&!isSubtitleToken(recognizedText)||manual!==undefined&&(manual!==true||recognizedText===undefined))return fail();
    previousEnd=end;
    return {start,end,text,...(recognizedText!==undefined?{recognizedText}:{}),...(manual?{manual}:{})};
  })};
}

function withReplacements(track:VoiceSubtitles,replacements:readonly SubtitleReplacement[]):VoiceSubtitles {
  const {replacements:_previous,...base}=track;
  const rules=new Map(replacements.map(({from,to})=>[wordKey(from),to]));
  return {...base,...(replacements.length?{replacements}:{}),words:track.words.map(word=>{
    if(word.manual)return word;
    const {start,end}=word, original=recognizedSubtitleText(word);
    const text=rules.get(wordKey(original))??original;
    return text===original?{start,end,text}:{start,end,text,recognizedText:original};
  })};
}

export function editSubtitleWord(track:VoiceSubtitles,index:number,text:string):VoiceSubtitles {
  const word=track.words[index];
  if(!word||!isSubtitleToken(text)||text===word.text)return track;
  const edited:SubtitleWord={...word,text,recognizedText:recognizedSubtitleText(word),manual:true};
  return {...track,words:track.words.map((w,i)=>i===index?edited:w)};
}

export function resetSubtitleWord(track:VoiceSubtitles,index:number):VoiceSubtitles {
  const word=track.words[index];
  if(!word?.manual)return track;
  const original={start:word.start,end:word.end,text:recognizedSubtitleText(word)};
  return withReplacements({...track,words:track.words.map((w,i)=>i===index?original:w)},track.replacements??[]);
}

export function subtitleReplacementMatches(track:VoiceSubtitles,index:number):number {
  const word=track.words[index];
  if(!word)return 0;
  const key=wordKey(recognizedSubtitleText(word));
  return track.words.filter((w,i)=>(!w.manual||i===index)&&wordKey(recognizedSubtitleText(w))===key).length;
}

export function canReplaceSubtitleWords(track:VoiceSubtitles,index:number,text:string):boolean {
  const word=track.words[index];
  if(!word||!isSubtitleToken(text))return false;
  const from=recognizedSubtitleText(word), existing=track.replacements?.find(rule=>wordKey(rule.from)===wordKey(from));
  return from!==text&&(existing?existing.to!==text||!!word.manual:(track.replacements?.length??0)<MAX_SUBTITLE_REPLACEMENTS);
}

export function replaceSubtitleWords(track:VoiceSubtitles,index:number,text:string):VoiceSubtitles {
  if(!canReplaceSubtitleWords(track,index,text))return track;
  const from=recognizedSubtitleText(track.words[index]), key=wordKey(from);
  const rules=(track.replacements??[]).filter(rule=>wordKey(rule.from)!==key);
  return withReplacements(resetSubtitleWord(track,index),[...rules,{from,to:text}]);
}

export function removeSubtitleReplacement(track:VoiceSubtitles,from:string):VoiceSubtitles {
  return withReplacements(track,(track.replacements??[]).filter(rule=>wordKey(rule.from)!==wordKey(from)));
}

/** Never infer a rule from an edit. Only carry rules and unambiguously aligned
 * individual edits over to another recognition of the same recording. */
export function createRecognizedSubtitles(soundId:string,words:SubtitleWord[],previous?:VoiceSubtitles,saved:readonly SubtitleReplacement[]=[]):VoiceSubtitles {
  const track=parseVoiceSubtitles({soundId,words,model:CURRENT_SUBTITLE_MODEL});
  if(previous?.soundId!==soundId){
    if(!saved.length)return track;
    // Snapshot only relevant rules. Deleting a browser rule must not change old projects.
    const recognized=new Set(track.words.map(word=>wordKey(word.text)));
    return withReplacements(track,saved.filter(({from})=>recognized.has(wordKey(from))));
  }
  const manualEdits=new Map(previous.words.filter(word=>word.manual).map(word=>[word.start,word]));
  const restored=track.words.map(word=>{
    const edited=manualEdits.get(word.start);
    return edited?.end===word.end&&recognizedSubtitleText(edited)===word.text?edited:word;
  });
  return withReplacements({...track,words:restored},previous.replacements??[]);
}

/** Cuts in the picture never move captions; cuts in the voice clip and shift them. */
export function mapSubtitleWords(words:readonly SubtitleWord[],ranges:readonly AudioRange[]):SubtitleWord[] {
  const out:SubtitleWord[]=[];let offset=0,index=0;
  for(const range of ranges){
    const end=range.start+range.duration;
    while(index<words.length&&words[index].end<=range.start)index++;
    for(let i=index;i<words.length&&words[i].start<end;i++){
      const w=words[i];
      out.push({start:offset+(Math.max(range.start,w.start)-range.start),end:offset+(Math.min(end,w.end)-range.start),text:w.text});
    }
    offset+=range.duration;
  }
  return out;
}

export function subtitleAt(words:readonly SubtitleWord[],time:number):string {
  let lo=0,hi=words.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(words[mid].end<=time)lo=mid+1;else hi=mid;}
  const w=words[lo];return w&&w.start<=time?w.text:'';
}

/** One narrow, high-contrast line inside the bottom safe area, as in the reference. */
export function drawSubtitle(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,width:number,height:number,text:string):void {
  if(!text)return;
  const size=Math.round(Math.min(width,height)*.078),x=width*.5,y=height*.90,limit=width*.87;
  const label=text.toLocaleUpperCase('ru');
  ctx.save();
  try{
    ctx.filter='none';ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
    ctx.font=`900 ${size}px Impact, "Arial Black", Arial, sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
    ctx.lineWidth=size*.13;ctx.strokeStyle='#17151a';ctx.fillStyle='#fffdf8';
    ctx.shadowColor='rgba(8,6,12,.75)';ctx.shadowBlur=size*.055;ctx.shadowOffsetY=size*.055;
    ctx.strokeText(label,x,y,limit);ctx.shadowColor='transparent';ctx.fillText(label,x,y,limit);
  }finally{ctx.restore();}
}
