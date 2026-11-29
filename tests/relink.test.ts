import test from 'node:test';import assert from 'node:assert/strict';
import {findSavedSource} from '../src/relink';
const a={id:'saved-a',name:'video.mp4',size:1000,lastModified:123,duration:25,candidates:[]};
test('relinks a unique original despite a changed filesystem timestamp',()=>{assert.equal(findSavedSource([a],{name:a.name,size:a.size},'new-key',25,new Set())?.id,a.id);});
test('ambiguous or different files are never guessed',()=>{assert.equal(findSavedSource([a,{...a,id:'second'}],a,'new',25,new Set()),undefined);for(const file of [{name:'other.mp4',size:1000},{name:a.name,size:999}])assert.equal(findSavedSource([a],file,'new',25,new Set()),undefined);assert.equal(findSavedSource([a],a,'new',30,new Set()),undefined);});
test('an exact compatible ID wins, and already attached files are not reused',()=>{const b={...a,id:'saved-b'};assert.equal(findSavedSource([a,b],a,a.id,25,new Set())?.id,a.id);assert.equal(findSavedSource([a],a,a.id,25,new Set([a.id])),undefined);assert.equal(findSavedSource([a],a,a.id,NaN,new Set()),undefined);});
