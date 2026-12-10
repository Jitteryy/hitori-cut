import assert from 'node:assert/strict';
import test from 'node:test';
import {createEditHistory} from '../src/edit-history';
import {DEFAULT_SETTINGS,parseProject,serializeProject} from '../src/project';
import {withDouyinBrand} from '../src/douyin-profile';
import {exportFileName} from '../src/editor-ui';

test('Douyin delivery does not change the regular edit or its logo preference',()=>{
  for(const logoOpacity of [0,.22,.8]){
    const off={...DEFAULT_SETTINGS,logoOpacity};const on={...off,douyinExport:true};
    assert.equal(withDouyinBrand(off),off);
    assert.deepEqual(withDouyinBrand(on),{...on,logoOpacity:.45});
    assert.equal(on.logoOpacity,logoOpacity);
    assert.match(exportFileName(['clip.mp4'],on),/-tiktok-hsoftt\.mp4$/);
    assert.ok(!exportFileName(['clip.mp4'],off).includes('tiktok'));
    const history=createEditHistory({settings:off,segments:[]});history.push({settings:on,segments:[]});
    assert.equal(history.undo()?.settings.douyinExport,off.douyinExport);assert.equal(history.redo()?.settings.douyinExport,true);
  }
});
test('projects retain explicit profile and reject invalid flags, legacy projects stay ordinary',()=>{
  for(const flag of [true,false,undefined]){
    const settings={...DEFAULT_SETTINGS,douyinExport:flag};
    assert.equal(parseProject(serializeProject([],[],settings,null)).settings.douyinExport,flag);
  }
  const invalid=JSON.parse(serializeProject([],[],DEFAULT_SETTINGS,null));invalid.settings.douyinExport='yes';
  assert.throws(()=>parseProject(JSON.stringify(invalid)),/профиль экспорта/);
});
