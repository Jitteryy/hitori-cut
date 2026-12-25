import type {AudioRange} from './contracts';

/** Source seconds until mapped through the selected audio's retained ranges. */
export type SubtitleWord = {start:number; end:number; text:string; recognizedText?:string; manual?:true; accent?:true};
/** Optional caption look: the baseline as a share of the frame height, and a small settling motion instead of the swipe.
 * With `pairs` a short word shares the screen with the next one. */
export type CaptionStyle = Readonly<{y:number; pairs?:true}>;
export function parseCaptionStyle(value:unknown):CaptionStyle {
  const {y,pairs}=(value??{}) as Partial<CaptionStyle>;
  if(typeof y!=='number'||!Number.isFinite(y)||y<.2||y>.95)throw new Error('Некорректная высота субтитров.');
  if(pairs!==undefined&&pairs!==true)throw new Error('Некорректный вид субтитров.');
  return {y,...(pairs?{pairs}:{})};
}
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
    const {start,end,text,recognizedText,manual,accent}=w;
    if(recognizedText!==undefined&&!isSubtitleToken(recognizedText)||manual!==undefined&&(manual!==true||recognizedText===undefined)||accent!==undefined&&accent!==true)return fail();
    previousEnd=end;
    return {start,end,text,...(recognizedText!==undefined?{recognizedText}:{}),...(manual?{manual}:{}),...(accent?{accent}:{})};
  })};
}

function withReplacements(track:VoiceSubtitles,replacements:readonly SubtitleReplacement[]):VoiceSubtitles {
  const {replacements:previous=[],...base}=track;
  const rules=new Map(replacements.map(({from,to})=>[wordKey(from),to])), ruled=new Set(previous.map(({from})=>wordKey(from)));
  return {...base,...(replacements.length?{replacements}:{}),words:track.words.map(word=>{
    if(word.manual)return word;
    const {start,end}=word, original=recognizedSubtitleText(word), accent=word.accent?{accent:word.accent}:{};
    // A word that no rule of this track has corrected came so from an automatic montage and stays.
    const key=wordKey(original), text=rules.get(key)??(ruled.has(key)?original:word.text);
    return text===original?{start,end,text,...accent}:{start,end,text,recognizedText:original,...accent};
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
  const original:SubtitleWord={start:word.start,end:word.end,text:recognizedSubtitleText(word),...(word.accent?{accent:word.accent}:{})};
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

/** The rules of a track, with those behind words that an automatic montage has corrected by the dictionary: it hands over the words alone. */
function rulesOf({words,replacements=[]}:VoiceSubtitles):readonly SubtitleReplacement[] {
  const ruled=new Set(replacements.map(({from})=>wordKey(from))), found=new Map<string,SubtitleReplacement|null>();
  for(const word of words){
    const from=recognizedSubtitleText(word), key=wordKey(from), other=found.get(key);
    if(!word.manual&&word.text!==from&&!ruled.has(key))found.set(key,other===undefined||other?.to===word.text?other??{from,to:word.text}:null);
  }
  return [...replacements,...[...found.values()].filter(rule=>rule!==null)].slice(0,MAX_SUBTITLE_REPLACEMENTS);
}

/** A word of an automatic montage beside the one that is heard at its place again. The montage hands over no mark on what a person
 * has corrected or set back, but the same model hears the same: what differs was changed by hand. */
function madeWord(old:SubtitleWord,heard:SubtitleWord):SubtitleWord {
  const {text,recognizedText}=old, there=old.start<heard.end&&heard.start<old.end;
  return !old.manual&&(recognizedText===text||there&&recognizedText===undefined&&text!==heard.text)?{...old,recognizedText:recognizedText??heard.text,manual:true}:old;
}

/** Never infer a rule from an edit. Only carry rules and unambiguously aligned words, with their
 * edits and colours, over to another recognition of the same recording. `made`: the words before came from an automatic montage. */
export function createRecognizedSubtitles(soundId:string,words:SubtitleWord[],previous?:VoiceSubtitles,saved:readonly SubtitleReplacement[]=[],made=false):VoiceSubtitles {
  const track=parseVoiceSubtitles({soundId,words,model:CURRENT_SUBTITLE_MODEL});
  if(previous?.soundId!==soundId){
    if(!saved.length)return track;
    // Snapshot only relevant rules. Deleting a browser rule must not change old projects.
    const recognized=new Set(track.words.map(word=>wordKey(word.text)));
    return withReplacements(track,saved.filter(({from})=>recognized.has(wordKey(from))));
  }
  const before=previous.words, same=made&&previous.model===track.model&&before.length===track.words.length, starts=new Map(before.map(word=>[word.start,word]));
  const restored=track.words.map((word,i)=>{
    if(same)return madeWord(before[i],word);
    // In an automatic montage a word stays until the next one, so its end may lie behind the one that is heard.
    const old=starts.get(word.start);
    return old&&recognizedSubtitleText(old)===word.text&&old.end>=word.end&&old.end<=(track.words[i+1]?.start??Infinity)?old:word;
  });
  return withReplacements({...track,words:restored},rulesOf(previous));
}

/** Cuts in the picture never move captions; cuts in the voice clip and shift them. */
export function mapSubtitleWords(words:readonly SubtitleWord[],ranges:readonly AudioRange[]):SubtitleWord[] {
  const out:SubtitleWord[]=[];let offset=0,index=0;
  for(const range of ranges){
    const end=range.start+range.duration;
    while(index<words.length&&words[index].end<=range.start)index++;
    for(let i=index;i<words.length&&words[i].start<end;i++){
      const w=words[i];
      out.push({start:offset+(Math.max(range.start,w.start)-range.start),end:offset+(Math.min(end,w.end)-range.start),text:w.text,...(w.accent?{accent:w.accent}:{})});
    }
    offset+=range.duration;
  }
  return out;
}

const paired=new WeakMap<readonly SubtitleWord[],SubtitleWord[]>();
const PAIR_LENGTH=14,PAIR_SECONDS=.18;
/** «в», «с» or «не» alone flash by and say nothing, so they stay with the word they belong to. The stored words do not change. */
export function pairWords(words:readonly SubtitleWord[]):SubtitleWord[] {
  const known=paired.get(words);if(known)return known;
  const out:SubtitleWord[]=[];let short=false;
  for(const word of words){
    const last=out.at(-1);
    if(last&&short&&word.start-last.end<.05&&last.text.length+1+word.text.length<=PAIR_LENGTH){
      const {accent:_accent,...rest}=last,accent=last.accent||word.accent?{accent:true as const}:{};
      out[out.length-1]={...rest,end:word.end,text:`${last.text} ${word.text}`,...accent};
    }else out.push(word);
    short=word.text.length<=2||word.text.length===3&&word.end-word.start<PAIR_SECONDS;
  }
  paired.set(words,out);
  return out;
}

function activeSubtitle(words:readonly SubtitleWord[],time:number):SubtitleWord|undefined {
  let lo=0,hi=words.length;
  while(lo<hi){const mid=(lo+hi)>>>1;if(words[mid].end<=time)lo=mid+1;else hi=mid;}
  const word=words[lo];return word&&word.start<=time?word:undefined;
}

export function subtitleAt(words:readonly SubtitleWord[],time:number):string {
  return activeSubtitle(words,time)?.text??'';
}

export type SubtitlePose = Readonly<{text:string;phase:number;accent?:true;settle?:true}>;
const EMPTY_POSE:SubtitlePose={text:'',phase:0};
const POSE_STEPS=3;
export const samePose=(a:SubtitlePose|undefined,b:SubtitlePose)=>!!a&&a.text===b.text&&a.phase===b.phase&&a.accent===b.accent&&a.settle===b.settle;
// 95% -> 103% -> 100% within about a seventh of a second, in steps both exporters can draw.
const SETTLE=[.95,.985,1.015,1.03,1.02,1.008];
const SETTLE_SECONDS=.15;

/** One word on screen. Sample the eased edge motion on the edit clock so scrubbing
 * and either exporter see the same frame. Leave a steady center even for short words. */
export function subtitlePoseAt(words:readonly SubtitleWord[],time:number,style?:CaptionStyle):SubtitlePose {
  const word=activeSubtitle(style?.pairs?pairWords(words):words,time);
  if(!word)return EMPTY_POSE;
  const duration=word.end-word.start,accent=word.accent?{accent:word.accent}:{};
  if(style){
    const step=Math.floor((time-word.start)/Math.min(SETTLE_SECONDS,duration*.6)*SETTLE.length+1e-7);
    return {text:word.text,phase:step<SETTLE.length?step+1:0,settle:true,...accent};
  }
  // A flash shorter than about 3 frames needs to stay legible on every frame.
  if(duration<.1)return {text:word.text,phase:0,...accent};
  const enter=Math.min(.070,duration*.27),exit=Math.min(.045,duration*.20);
  const edge=(span:number,elapsed:number)=>Math.max(0,Math.ceil((1-elapsed/span)*POSE_STEPS-1e-7));
  const incoming=edge(enter,time-word.start),outgoing=edge(exit,word.end-time);
  return {text:word.text,phase:incoming||(-outgoing||0),...accent};
}

const CAPTION_BASELINE=.88;
/** Even bounds keep the FFmpeg transparent strip on its 4:2:0 chroma grid. */
export function subtitleStrip(width:number,height:number,style?:CaptionStyle) {
  const short=Math.min(width,height),baseline=height*(style?.y??CAPTION_BASELINE);
  const y=Math.max(0,2*Math.floor((baseline-.125*short)/2));
  const bottom=Math.min(height,2*Math.ceil((baseline+.075*short)/2));
  return {y,height:bottom-y};
}

const ACCENT='#5fe3ff';
export function drawSubtitle(ctx:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,width:number,height:number,{text,phase:pose,accent,settle}:SubtitlePose,rasterScale=1,style?:CaptionStyle):void {
  if(!text)return;
  const phase=settle?0:pose,pop=settle&&pose>0?SETTLE[pose-1]:1;
  const size=Math.max(1,Math.round(Math.min(width,height)*.076));
  const edge=Math.abs(phase)/POSE_STEPS,motion=edge*edge;
  const stretch=(1+.16*motion)*pop,limit=width*.86/stretch;
  ctx.save();
  try{
    ctx.filter='none';ctx.globalCompositeOperation='source-over';
    // The settling word grows around its own middle, not around the baseline.
    ctx.translate(width*.5,height*(style?.y??CAPTION_BASELINE)+Math.sign(phase)*.11*size*motion+(pop-1)*size*.27);
    ctx.scale(stretch,(1-.1*motion)*pop);
    ctx.font=`900 ${size}px "Unbounded Captions", "Arial Black", Arial, sans-serif`;
    ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
    ctx.lineWidth=size*.052;ctx.strokeStyle=settle?'rgba(12,11,16,.9)':'rgba(19,18,23,.68)';ctx.fillStyle=accent?ACCENT:'#fff';
    if(settle)ctx.lineWidth=size*.12;
    ctx.shadowColor='rgba(9,7,12,.83)';ctx.shadowBlur=size*.19*rasterScale;ctx.shadowOffsetY=size*.08*rasterScale;
    ctx.globalAlpha=1-.24*motion;
    ctx.strokeText(text,0,0,limit);
    ctx.shadowColor='transparent';
    if(phase){
      // Horizontal motion trails; no browser-dependent CSS animation or blur filter.
      ctx.globalAlpha=.18*motion;
      const spread=size*.24*motion;
      ctx.fillText(text,-spread,0,limit);ctx.fillText(text,spread,0,limit);
    }
    ctx.globalAlpha=1-.32*motion;
    ctx.fillText(text,0,0,limit);
  }finally{ctx.restore();}
}
