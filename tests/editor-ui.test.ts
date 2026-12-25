import test from 'node:test';import assert from 'node:assert/strict';
import {exportFileName,elapsedLabel,progressLabel,exportErrorHint,stoppedText,previewProblem,isLivePreviewPatch,mayBeRecording,recordingProblem,refusedText,removedNote,afterListRead,giveOut} from '../src/editor-ui';
import {DEFAULT_SETTINGS} from '../src/project';
import {applyPreset} from '../src/montage-tools';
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
  // Stopped by the person: the faster setting is no advice when it is on already.
  const tall={format:'vertical',fit:'blur'} as const,wide=applyPreset(DEFAULT_SETTINGS,'youtube');
  assert.match(stoppedText({...tall,resolution:1080,fps:60}),/^Экспорт остановлен\. .*«Быстрый»/);assert.match(stoppedText({...tall,resolution:720,fps:60}),/«Быстрый»/);
  assert.equal(stoppedText({...tall,resolution:720,fps:30}),'Экспорт остановлен.');assert.equal(stoppedText({...wide,resolution:720,fps:30}),'Экспорт остановлен.');
  // The ready-made setting would turn a wide video upright and a filled frame into one with a blurred background.
  assert.equal(applyPreset(wide,'quick').format,'vertical');
  for(const other of [wide,{...DEFAULT_SETTINGS,fit:'crop' as const}]){assert.doesNotMatch(stoppedText(other),/«Быстрый»/);assert.match(stoppedText(other),/720p и 30 fps.*«Разрешение» и «Плавность»/);}
  // An MP4 with H.264 that breaks in the middle is not helped by the advice to take an MP4 with H.264.
  assert.match(previewProblem(3,'0:07'),/повреждена около 0:07/);assert.doesNotMatch(previewProblem(3,'0:07')+previewProblem(2,'0:07'),/H\.264/);
  assert.match(previewProblem(2,'0:07'),/больше не читается/);assert.match(previewProblem(4,'0:00'),/H\.264/);assert.equal(previewProblem(undefined,'0:00'),previewProblem(4,'0:00'));
  assert.match(exportErrorHint('WORKERFS is unavailable; memory-copy fallback limited')!,/Chrome/);
  assert.match(exportErrorHint('Full output video track verification failed; no partial result')!,/Неполный/);
  assert.equal(exportErrorHint('Автор ограничил доступ к видео'),null);
});
test('a damaged recording is named as damaged and never in the words of the decoder',()=>{
  for(const raw of ['Decoder error. (Unable to determine size of bitstream buffer.)',"Could not inspect the recording's audio (exit 1). Try a standard MP4, MOV, or WebM file. Conversion failed!"])assert.match(exportErrorHint(raw)!,/Запись повреждена.*с запасом/);
});
test('an export without the internet says so, whatever words the browser has for a part that did not load',()=>{
  for(const said of [
    'Failed to fetch dynamically imported module: https://example.com/hitori-cut/assets/esm-D2c0fSBz.js',
    'error loading dynamically imported module: https://example.com/hitori-cut/assets/esm-D2c0fSBz.js',
    'Importing a module script failed.',
  ])assert.match(exportErrorHint(said)!,/видеодвижок.*интернет/,said);
});
const GB=1024**3,recording=(size=9e6,name='match.mp4',type='video/mp4')=>({name,size,type});
test('a recording that is too big or too long hears which piece fits and where a whole match goes',()=>{
  const big=recordingProblem(recording(1.8*GB))!,long=recordingProblem(recording(),1230)!;
  assert.match(big,/1,5 ГБ/);
  for(const text of [big,long]){
    assert.match(text,/до 5 минут/);assert.match(text,/галере/);
    assert.match(text,/«Монтаж».*«Для YouTube».*«Из своих записей»/);
    assert.doesNotMatch(text,/без сокращения|не поддерживается/);
  }
  // The limits themselves stay where they were.
  for(const fits of [recordingProblem(recording(1.5*GB)),recordingProblem(recording(),301),recordingProblem(recording(),.2)])assert.equal(fits,null);
});
test('what is no recording is refused as before, and the name decides where the system knows no type',()=>{
  for(const file of [recording(0),recording(5e5,'anim.gif','image/gif'),recording(3e6,'match.ts','')])assert.ok(recordingProblem(file),file.name);
  assert.ok(recordingProblem(recording(),.1));
  assert.equal(recordingProblem(recording(9e6,'Матч.MKV','')),null);
});
test('files refused for one reason share one sentence, and every file is named',()=>{
  const long='запись длиннее 5 минут.',full='Можно добавить максимум 10 записей.';
  assert.equal(refusedText([['a.mp4',long],['b.mp4','нужен видеофайл.'],['c.mp4',long],['',full]]),`a.mp4, c.mp4: ${long} b.mp4: нужен видеофайл. ${full}`);
});
test('a video without an ending in its name is tried, an empty file and other kinds are refused in their own words',()=>{
  const file=(name:string,size=10,type='')=>({name,size,type});
  for(const good of [file('match.mp4'),file('MATCH.MOV'),file('match',10,'video/mp4'),file('Запись экрана 24 декабря'),file('match')])assert.equal(recordingProblem(good),null,good.name);
  assert.match(recordingProblem(file('match.mp4',0,'video/mp4'))!,/пустой/);
  // Dropped on the page, a recording over the limit has to reach the words about the limit.
  assert.ok(mayBeRecording(file('match',9*GB)));assert.ok(!mayBeRecording(file('song.mp3',10,'audio/mpeg')));
  for(const other of [file('song.mp3',10,'audio/mpeg'),file('song',10,'audio/mpeg'),file('notes.txt'),file('match.zip')])assert.match(recordingProblem(other)!,/нужен видеофайл/,other.name);
});
test('a deleted piece takes its own sound along, and the words say so',()=>{
  for(const own of [true,false])assert.match(removedNote(own),/удалён вместе со своим звуком/);
  assert.match(removedNote(true),/Озвучка и музыка остались/);assert.doesNotMatch(removedNote(false),/осталась|остались|остался/);
});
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
