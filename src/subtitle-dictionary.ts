import {parseSubtitleReplacements,subtitleTokenKey,type SubtitleReplacement} from './subtitles';

const STORAGE_KEY='hitori-cut-subtitle-dictionary-v1';
const MAX_STORED_LENGTH=128*1024;
type DictionaryStorage=Pick<Storage,'getItem'|'setItem'>;

function decode(text:string|null):readonly SubtitleReplacement[] {
  if(text===null||text.length>MAX_STORED_LENGTH)return [];
  try{return parseSubtitleReplacements(JSON.parse(text));}
  catch{return [];}
}

/** Optional browser-local rules. Storage denial must not prevent recognition. */
export function readSubtitleDictionary(storage?:DictionaryStorage):readonly SubtitleReplacement[] {
  try{return decode((storage??globalThis.localStorage).getItem(STORAGE_KEY));}
  catch{return [];}
}

function updateDictionary(change:(rules:readonly SubtitleReplacement[])=>readonly SubtitleReplacement[],storage?:DictionaryStorage) {
  const target=storage??globalThis.localStorage;
  const updated=parseSubtitleReplacements(change(decode(target.getItem(STORAGE_KEY))));
  target.setItem(STORAGE_KEY,JSON.stringify(updated));
  return updated;
}

export function rememberSubtitleReplacement(rule:SubtitleReplacement,storage?:DictionaryStorage):readonly SubtitleReplacement[] {
  return updateDictionary(rules=>[...rules.filter(({from})=>subtitleTokenKey(from)!==subtitleTokenKey(rule.from)),rule],storage);
}

export function forgetSubtitleReplacement(from:string,storage?:DictionaryStorage):readonly SubtitleReplacement[] {
  return updateDictionary(rules=>rules.filter(rule=>subtitleTokenKey(rule.from)!==subtitleTokenKey(from)),storage);
}
