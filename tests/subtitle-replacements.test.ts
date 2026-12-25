import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createDraftStorage} from '../src/draft';
import {createEditHistory} from '../src/edit-history';
import {forgetSubtitleReplacement,readSubtitleDictionary,rememberSubtitleReplacement} from '../src/subtitle-dictionary';
import {DEFAULT_SETTINGS,parseProject,serializeProject} from '../src/project';
import {
  CURRENT_SUBTITLE_MODEL,MAX_SUBTITLE_REPLACEMENTS,canReplaceSubtitleWords,createRecognizedSubtitles,
  editSubtitleWord,parseVoiceSubtitles,recognizedSubtitleText,removeSubtitleReplacement,replaceSubtitleWords,resetSubtitleWord,
  subtitleReplacementMatches,type SubtitleWord,
} from '../src/subtitles';
import {steadyWords,suggestAccents,tidyWords} from '../src/auto/captions';
import {changedWord} from '../src/auto/kit';

const soundId='sound-'+'a'.repeat(64);
const words=['патов','ПАТОВ','суперпатов','паков','патов'].map((text,start)=>({text,start,end:start+.5}));
const fresh=()=>createRecognizedSubtitles(soundId,words);
const texts=(track:ReturnType<typeof fresh>)=>track.words.map(w=>w.text);

test('recognition never replaces a word unless the user opts in, and rules use exact whole tokens',()=>{
  const track=fresh();
  assert.deepEqual(track,{soundId,words,model:CURRENT_SUBTITLE_MODEL});
  assert.equal(subtitleReplacementMatches(track,0),3);
  const corrected=replaceSubtitleWords(track,0,'паков');
  assert.deepEqual(texts(corrected),['паков','паков','суперпатов','паков','паков']);
  assert.deepEqual(corrected.replacements,[{from:'патов',to:'паков'}]);
  assert.deepEqual(corrected.words.map(({start,end})=>({start,end})),words.map(({start,end})=>({start,end})));
  // A replacement is never input to another rule, nor does removing one touch genuine words.
  const withSecond=replaceSubtitleWords(corrected,3,'пачек');
  assert.deepEqual(texts(withSecond),['паков','паков','суперпатов','пачек','паков']);
  assert.deepEqual(texts(removeSubtitleReplacement(withSecond,'ПАТОВ')),['патов','ПАТОВ','суперпатов','пачек','патов']);
  const updated=replaceSubtitleWords(corrected,1,'пачек');
  assert.equal(updated.replacements?.length,1);
  assert.deepEqual(texts(updated),['пачек','пачек','суперпатов','паков','пачек']);
  assert.deepEqual(removeSubtitleReplacement(corrected,'патов'),track);
});

test('a single-word correction is not a rule and can override or rejoin the glossary',()=>{
  const track=editSubtitleWord(fresh(),0,'патронов');
  assert.equal(track.replacements,undefined);
  assert.deepEqual(texts(track),['патронов','ПАТОВ','суперпатов','паков','патов']);
  assert.equal(subtitleReplacementMatches(track,1),2);
  const corrected=replaceSubtitleWords(track,1,'паков');
  assert.deepEqual(texts(corrected),['патронов','паков','суперпатов','паков','паков']);
  assert.deepEqual(texts(removeSubtitleReplacement(corrected,'патов')),texts(track));
  assert.deepEqual(texts(resetSubtitleWord(corrected,0)),['паков','паков','суперпатов','паков','паков']);
  const keepOriginal=editSubtitleWord(corrected,1,'ПАТОВ');
  assert.deepEqual(keepOriginal.words[1],{...words[1],recognizedText:'ПАТОВ',manual:true});
  assert.deepEqual(replaceSubtitleWords(keepOriginal,1,'паков').words,corrected.words);
});

test('regeneration reapplies only saved rules and exactly aligned edits of the same recording',()=>{
  const corrected=replaceSubtitleWords(editSubtitleWord(fresh(),0,'патронов'),1,'паков');
  const regenerated=[words[0],{...words[1],start:1.1},{...words[2],text:'патов'},words[3]];
  assert.deepEqual(texts(createRecognizedSubtitles(soundId,regenerated,corrected)),['патронов','паков','паков','паков']);
  assert.deepEqual(texts(createRecognizedSubtitles(soundId,[{...words[0],end:.6},...words.slice(1)],corrected)),['паков','паков','суперпатов','паков','паков']);
  const unmatched=createRecognizedSubtitles(soundId,[{...words[0],text:'мимо'}],corrected);
  assert.deepEqual(texts(unmatched),['мимо']);
  assert.deepEqual(unmatched.replacements,corrected.replacements);
  const different=createRecognizedSubtitles('sound-'+'b'.repeat(64),regenerated,corrected);
  assert.deepEqual(different.words,regenerated);
  assert.equal(different.replacements,undefined);
});

test('project files, drafts, undo and redo persist explicit rules and edit provenance',()=>{
  const original=fresh(), corrected=replaceSubtitleWords(editSubtitleWord(original,0,'патронов'),1,'паков');
  const settings={...DEFAULT_SETTINGS,voiceSubtitles:corrected};
  const json=serializeProject([],[],settings,'voice');
  assert.deepEqual(parseProject(json).settings.voiceSubtitles,corrected);
  const memory=new Map<string,string>();
  const draft=createDraftStorage({getItem:key=>memory.get(key)??null,setItem:(key,value)=>{memory.set(key,value);},removeItem:key=>{memory.delete(key);}});
  draft.writeDraft(json,soundId);
  const restored=draft.readDraft()!.project.settings.voiceSubtitles;
  assert.deepEqual(restored,corrected);
  assert.deepEqual(createRecognizedSubtitles(soundId,words,restored),corrected);
  const history=createEditHistory({settings:{...settings,voiceSubtitles:original},segments:[]});
  history.push({settings,segments:[]});
  assert.deepEqual(history.undo()?.settings.voiceSubtitles,original);
  assert.deepEqual(history.redo()?.settings.voiceSubtitles,corrected);
});

test('import rejects malformed rule and provenance metadata, and editing respects the same bounds',()=>{
  const track=fresh();
  for(const replacements of [null,{},[{from:'патов',to:'два слова'}],[{from:'патов',to:'патов'}],
    [{from:'патов',to:'паков'},{from:'ПАТОВ',to:'другое'}],Array.from({length:MAX_SUBTITLE_REPLACEMENTS+1},(_,i)=>({from:`x${i}`,to:'xx'}))]){
    assert.throws(()=>parseVoiceSubtitles({...track,replacements}));
  }
  for(const props of [{manual:true},{recognizedText:'два слова'},{recognizedText:'патов',manual:false}]){
    assert.throws(()=>parseVoiceSubtitles({...track,words:[{...words[0],...props}]}));
  }
  for(const text of ['', ' ', 'два слова','ж'.repeat(97)]){
    assert.equal(editSubtitleWord(track,0,text),track);
    assert.equal(replaceSubtitleWords(track,0,text),track);
  }
  const full=parseVoiceSubtitles({...track,replacements:Array.from({length:MAX_SUBTITLE_REPLACEMENTS},(_,i)=>({from:`x${i}`,to:'xx'}))});
  assert.equal(canReplaceSubtitleWords(full,0,'паков'),false);
});

test('browser rules are opt-in, persist across reads, and are snapshotted only for new audio',()=>{
  let raw:string|null=null;
  const storage={getItem:()=>raw,setItem:(_key:string,value:string)=>{raw=value;}};
  assert.deepEqual(readSubtitleDictionary(storage),[]);
  const rule={from:'патов',to:'паков'};
  rememberSubtitleReplacement(rule,storage);
  rememberSubtitleReplacement({from:'дроп',to:'лут'},storage);
  const saved=readSubtitleDictionary(storage);
  assert.equal(saved.length,2);
  const recognized=createRecognizedSubtitles(soundId,words,undefined,saved);
  assert.deepEqual(recognized.replacements,[rule]);
  assert.deepEqual(texts(recognized),['паков','паков','суперпатов','паков','паков']);
  assert.deepEqual(createRecognizedSubtitles(soundId,words,fresh(),saved),fresh());
  assert.deepEqual(rememberSubtitleReplacement({from:'ПАТОВ',to:'пачек'},storage).map(r=>r.to),['лут','пачек']);
  assert.deepEqual(forgetSubtitleReplacement('патов',storage).map(r=>r.to),['лут']);
  const now=readSubtitleDictionary(storage);
  assert.deepEqual(createRecognizedSubtitles(soundId,words,recognized,now),recognized);
  assert.deepEqual(createRecognizedSubtitles('sound-'+'b'.repeat(64),words,undefined,now).words,words);
});

test('browser dictionary validates all records, limits storage, and does not block recognition if unavailable',()=>{
  let raw:string|null=null;
  const storage={getItem:()=>raw,setItem:(_key:string,value:string)=>{raw=value;}};
  for(const invalid of ['[', ' '.repeat(131073), JSON.stringify([{from:'патов',to:'два слова'}])]){
    raw=invalid;
    assert.deepEqual(readSubtitleDictionary(storage),[]);
  }
  assert.deepEqual(readSubtitleDictionary({getItem:()=>{throw new Error('denied');},setItem:()=>{}}),[]);
  raw=JSON.stringify(Array.from({length:MAX_SUBTITLE_REPLACEMENTS},(_,i)=>({from:`x${i}`,to:'xx'})));
  const previous=raw;
  assert.throws(()=>rememberSubtitleReplacement({from:'патов',to:'паков'},storage));
  assert.equal(raw,previous);
  assert.throws(()=>rememberSubtitleReplacement({from:'x0',to:'two words'},storage));
  assert.equal(raw,previous);
  assert.equal(rememberSubtitleReplacement({from:'X0',to:'паков'},storage).length,MAX_SUBTITLE_REPLACEMENTS);
});

test('another recognition of the narration of a reel leaves every word as the person has made it',()=>{
  const heard=tidyWords('привет во вторых метро роял патов хватит патов нет патов ищи подпишис'.split(' ').map((text,i)=>({text,start:i*.6,end:i*.6+.4}))),length=9;
  const again=(track:ReturnType<typeof fresh>,words=heard)=>createRecognizedSubtitles(soundId,words,track,[],true);
  // The way of a reel: the dictionary, colours, corrections in the list of narrations, then every word stays until the next one.
  let list=suggestAccents(tidyWords(createRecognizedSubtitles(soundId,heard,undefined,[{from:'патов',to:'паков'}]).words));
  const at=(text:string,from=0)=>list.findIndex((w,i)=>i>=from&&recognizedSubtitleText(w)===text);
  const change=(i:number,patch:Partial<SubtitleWord>)=>{list=changedWord(list,i,patch,length);};
  const third=at('патов',at('патов',at('патов')+1)+1);
  change(at('подпишис'),{text:'подпишись'});change(at('патов'),{text:'патронов'});change(third,{text:'патов'});change(at('метро'),{start:heard[at('метро')].start+.1});
  const reel=editSubtitleWord(parseVoiceSubtitles({soundId,words:steadyWords(list,length),model:CURRENT_SUBTITLE_MODEL}),at('роял'),'рояль');
  assert.deepEqual(texts(reel),['привет','во-вторых','метро','рояль','патронов','хватит','паков','нет','патов','ищи','подпишись']);
  const same=again(reel);
  assert.deepEqual(texts(same),texts(reel));assert.deepEqual(same.words.map(w=>[w.start,w.end,w.accent]),reel.words.map(w=>[w.start,w.end,w.accent]),'neither its time nor its colour moves');
  assert.deepEqual(again(same),same);assert.deepEqual(texts(createRecognizedSubtitles(soundId,heard,same,[],false)),texts(reel),'now they are known as corrected');
  assert.equal(resetSubtitleWord(same,10).words[10].text,'подпишис','what was heard can be had back');
  // The model hears one word more: the others keep what belongs to them.
  const more=again(reel,[...heard,{text:'пока',start:8,end:8.5}]);
  assert.deepEqual(texts(more).slice(2,6),['метро','рояль','патронов','хватит']);assert.equal(more.words[3].end,reel.words[3].end);
  const coloured={...fresh(),words:fresh().words.map((w,i)=>i===2?{...w,accent:true as const}:w)};
  assert.deepEqual(createRecognizedSubtitles(soundId,words,coloured),coloured,'an ordinary montage keeps its colours too');
  assert.match(readFileSync('src/main.tsx','utf8'),/made=!!settings\.captions[\s\S]{0,200}createRecognizedSubtitles\(selectedSoundId,made\?tidyWords\(words\):words,[^;]*,made\);/);
});

test('words that an automatic montage brings corrected survive another correction and another recognition',()=>{
  // It hands over the words that the dictionary has corrected, without the rules behind them.
  const {replacements:rules,...made}=createRecognizedSubtitles(soundId,words,undefined,[{from:'патов',to:'паков'}]);
  assert.equal(rules?.length,1);assert.deepEqual(texts(made),['паков','паков','суперпатов','паков','паков']);
  const everywhere=replaceSubtitleWords(made,2,'суперпаков');
  assert.deepEqual(texts(everywhere),['паков','паков','суперпаков','паков','паков']);
  assert.deepEqual(texts(removeSubtitleReplacement(everywhere,'суперпатов')),texts(made),'only the words of that rule go back');
  assert.deepEqual(texts(resetSubtitleWord(editSubtitleWord(made,2,'пачек'),2)),texts(made));
  const again=createRecognizedSubtitles(soundId,words,made);
  assert.deepEqual(texts(again),texts(made));assert.deepEqual(again.replacements,rules);
  assert.deepEqual(texts(removeSubtitleReplacement(again,'патов')),words.map(w=>w.text),'the rule can be taken back again');
  // Two different corrections of one word are no rule.
  const mixed={...made,words:made.words.map((w,i)=>i?w:{...w,text:'пачек'})};
  assert.equal(createRecognizedSubtitles(soundId,words,mixed).replacements,undefined);
});
