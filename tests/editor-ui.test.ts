import test from 'node:test';import assert from 'node:assert/strict';
import {exportFileName,elapsedLabel,progressLabel,exportErrorHint,isLivePreviewPatch,afterListRead,giveOut} from '../src/editor-ui';
import {DEFAULT_SETTINGS} from '../src/project';
test('download names retain source identity, quality and the enabled user logo',()=>{
  assert.equal(exportFileName(['My game.mp4'],DEFAULT_SETTINGS),'My game-1080p60-hsoftt.mp4');
  assert.equal(exportFileName(['My game.mp4'],{...DEFAULT_SETTINGS,logoOpacity:0}),'My game-1080p60.mp4');
  assert.equal(exportFileName(['first.mov','second.mp4'],{...DEFAULT_SETTINGS,logoOpacity:0,resolution:720,fps:30}),'first-plus-1-720p30.mp4');
  assert.ok(exportFileName(['和平精英.mp4'],DEFAULT_SETTINGS).startsWith('和平精英-'));
  assert.ok(!exportFileName(['a:b?c\\d/thing.mp4'],DEFAULT_SETTINGS).match(/[<>:"/\\|?*\u0000-\u001f]/));
  assert.ok(exportFileName(['x'.repeat(500)+'.mp4'],DEFAULT_SETTINGS).length<130);
  assert.ok(exportFileName([],DEFAULT_SETTINGS).startsWith('video-'));
});
test('a finished MP4 is given out before its copy is made, so a slow or full archive cannot hold it back',async()=>{
  const steps:string[]=[];let copied=()=>{};
  const issue=giveOut(()=>steps.push('file'),()=>new Promise<void>(resolve=>{steps.push('copy');copied=resolve;}));
  assert.deepEqual(steps,['file','copy'],'the file is out although the copy is not ready');
  copied();assert.equal(await issue,undefined);
  assert.equal(await giveOut(()=>steps.push('file'),async()=>{throw new Error('Архив заполнен.');}),'Архив заполнен.');
  assert.equal(steps.at(-1),'file');
});
test('one-click MP4 defaults to the highest supported quality in either orientation',()=>{
  for(const format of ['landscape','vertical'] as const){
    const project={...DEFAULT_SETTINGS,format};
    assert.equal(project.resolution,1080);
    assert.equal(project.fps,60);
    assert.equal(exportFileName(['game.mp4'],project),'game-1080p60-hsoftt.mp4');
  }
});
test('volume/logo/position adjustments are live, but geometry and track offsets restart preview safely',()=>{
  for(const patch of [{gameVolume:.2},{musicVolume:.8,logoOpacity:.55},{cropX:.3}])assert.equal(isLivePreviewPatch(patch),true);
  for(const patch of [{},{format:'vertical' as const},{musicStart:2},{gameVolume:.2,fps:30 as const}])assert.equal(isLivePreviewPatch(patch),false);
});
test('layer gains can change live without changing any other track or restarting playback',()=>{
  const track={soundId:'one',name:'Effect',start:1,volume:.3};
  const other={soundId:'two',name:'Music',start:0,volume:.5};
  const current={soundLayers:[track,other]};
  for(const volume of [0,.23,1]){
    assert.equal(isLivePreviewPatch({soundLayers:[{...track,volume},other]},current),true);
  }
  for(const soundLayers of [[],[track],[other,track],[{...track,start:2},other],[{...track,soundId:'new'},other]]){
    assert.equal(isLivePreviewPatch({soundLayers},current),false);
  }
  assert.equal(isLivePreviewPatch({musicStart:2,soundLayers:[{...track,volume:0},other]},current),false);
});
test('elapsed time is measured honestly, finite and monotonic without fake ETA',()=>{
  assert.equal(elapsedLabel(0),'0:00');assert.equal(elapsedLabel(61999),'1:01');assert.equal(elapsedLabel(-50),'0:00');assert.equal(elapsedLabel(NaN),'0:00');
});
test('common progress phases use plain Russian; source-specific text is retained',()=>{
  assert.equal(progressLabel('Loading local encoder…'),'Запускаю локальный видеодвижок');
  assert.equal(progressLabel('Mixing music and packaging MP4…'),'Добавляю звук и сохраняю MP4');
  assert.equal(progressLabel('Обрабатываю запись целиком 1/2…'),'Обрабатываю запись целиком 1/2');
});
test('actionable hints distinguish memory, unsupported file reads and output validation, not a generic network error',()=>{
  assert.match(exportErrorHint('memory access out of bounds')!,/памяти/);
  assert.match(exportErrorHint('WORKERFS is unavailable; memory-copy fallback limited')!,/Chrome/);
  assert.match(exportErrorHint('Full output video track verification failed; no partial result')!,/Неполный/);
  assert.equal(exportErrorHint('Автор ограничил доступ к видео'),null);
});
test('a damaged recording is named as damaged and never in the words of the decoder',()=>{
  for(const raw of ['Decoder error. (Unable to determine size of bitstream buffer.)',"Could not inspect the recording's audio (exit 1). Try a standard MP4, MOV, or WebM file. Conversion failed!"])assert.match(exportErrorHint(raw)!,/Запись повреждена.*с запасом/);
test('reading the project list again never takes back a failed save; its own complaint goes when the list is read',()=>{
  const failed={text:'В браузере недостаточно места.'};
  assert.deepEqual(afterListRead(failed),failed);
  assert.deepEqual(afterListRead(failed,'Браузер не смог открыть локальные проекты.'),failed);
  const unread=afterListRead(null,'Браузер не смог открыть локальные проекты.');
  assert.equal(unread?.text,'Браузер не смог открыть локальные проекты.');
  assert.equal(afterListRead(unread),null);
  assert.equal(afterListRead(unread,'Всё ещё нет.')?.text,'Всё ещё нет.');
  assert.equal(afterListRead(null),null);
});
