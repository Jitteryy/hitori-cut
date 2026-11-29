import {useEffect,useRef,useState} from 'react';
import type {CleanupOptions} from './import-contracts';
import {extractKuaishouLinks,importFromKuaishou} from './kuaishou-api';
import {cleanupAudio,cancelAudioCleanup} from './audio-clean';
import {convertVideoQuality,cancelVideoQuality} from './video-quality';
import type {QualityFormat} from './video-quality';
import {clock,sizeLabel} from './project';
import {getVideoMetadata} from './analyze';
import './kuaishou.css';
import './quality-controls.css';

type Downloaded={
  id:string;name:string;file:File;editFile:File;original:File;url:string;originalUrl:string;editUrl:string;
  cleaned:boolean;warning:string;quality:string;sourceQuality:string;qualityNote:string;
  delivery:'source'|'1080p60'|'failed';duration?:number;
};
type Props={onUseInEditor:(files:File[],quality?:QualityFormat)=>Promise<void>;onBusyChange:(busy:boolean)=>void};
const MAX_RETAINED_BYTES=600*1024**2;
const messageOf=(error:unknown)=>error instanceof Error?error.message:String(error);
function revokeResult(item:Downloaded){new Set([item.url,item.originalUrl,item.editUrl]).forEach(url=>URL.revokeObjectURL(url));}
function retainedBytes(items:Pick<Downloaded,'file'|'original'|'editFile'>[]):number{
  return [...new Set(items.flatMap(item=>[item.file,item.original,item.editFile]))].reduce((sum,file)=>sum+file.size,0);
}
function cleanupStatus(message:string):string{
  const block=/^(MRX|TIGER): effects block (\d+)\/(\d+)/.exec(message);
  if(block)return `${block[1]}: выделяю эффекты, блок ${block[2]} из ${block[3]}…`;
  if(message.startsWith('Loading local audio'))return 'Загружаю инструменты звука…';
  if(message.startsWith('Decoding source'))return 'Читаю исходный звук на устройстве…';
  if(message.includes('Loading local')&&message.includes('model'))return 'Загружаю аудиомодель…';
  if(message.includes('separating')||message.includes('Starting real'))return 'Отделяю музыку и речь от эффектов…';
  if(message.includes('Copying original')||message.includes('Remuxing'))return 'Собираю дорожку эффектов без пережатия картинки…';
  if(message.includes('ready'))return 'Дорожка эффектов готова.';
  return message;
}
function qualityFields(output:Awaited<ReturnType<typeof convertVideoQuality>>){
  if(!Number.isFinite(output.fps)||Math.abs(output.fps-60)>.01||Math.min(output.width,output.height)!==1080)throw new Error('Готовый файл не прошёл проверку 1080p / 60 fps.');
  const fps=output.sourceFps===null?'частота не определена':`${Number(output.sourceFps.toFixed(2))} fps`;
  const notes:string[]=[];
  if(output.upscaled)notes.push('Размер увеличен: утраченная детализация исходника не восстановлена.');
  if(output.duplicatedFrames)notes.push('Для 60 fps повторяются кадры: это не новые кадры движения.');
  if(output.sourceFps===null)notes.push('Частота исходника неизвестна; настоящая дополнительная плавность не обещается.');
  return {file:output.file,name:output.file.name,quality:`1080p · ${output.width}×${output.height} · 60 fps`,
    sourceQuality:`${output.sourceWidth}×${output.sourceHeight} · ${fps}`,qualityNote:notes.join(' ')||'MP4 подготовлен с высоким качеством. Пропорции и полный кадр сохранены.',
    delivery:'1080p60' as const,duration:output.duration};
}

export default function KuaishouPanel({onUseInEditor,onBusyChange}:Props){
  const [text,setText]=useState(''),[clean,setClean]=useState(true),[model,setModel]=useState<NonNullable<CleanupOptions['model']>>('mrx');
  const [qualityFormat,setQualityFormat]=useState<QualityFormat>('1080p60');
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [results,setResults]=useState<Downloaded[]>([]),[originalPreview,setOriginalPreview]=useState<string|null>(null);
  const controller=useRef<AbortController|null>(null),items=useRef(results),locked=useRef(false),mounted=useRef(true);
  items.current=results;
  useEffect(()=>{onBusyChange(busy);},[busy,onBusyChange]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;controller.current?.abort();cancelAudioCleanup();cancelVideoQuality();items.current.forEach(revokeResult);};},[]);
  function remove(id:string){setResults(current=>{const item=current.find(item=>item.id===id);if(item)revokeResult(item);return current.filter(item=>item.id!==id);});}
  function begin(){
    if(locked.current)return null;locked.current=true;setBusy(true);setError('');setStatus('');setProgress(0);
    const abort=new AbortController();controller.current=abort;return abort;
  }
  function finish(){locked.current=false;controller.current=null;if(mounted.current)setBusy(false);}
  function stop(){controller.current?.abort();cancelAudioCleanup();cancelVideoQuality();}
  function check(abort:AbortController){if(abort.signal.aborted||!mounted.current)throw new DOMException('Отменено','AbortError');}
  async function prepare1080(file:File,abort:AbortController,onProgress:(state:{progress:number;message:string})=>void){
    const output=await convertVideoQuality(file,{signal:abort.signal,onProgress});check(abort);
    const fields=qualityFields(output);
    let editFile=file;
    try{await getVideoMetadata(file,abort.signal);}catch(error){check(abort);editFile=fields.file;}
    return {...fields,editFile};
  }
  async function run(){
    if(locked.current)return;setError('');setStatus('');setProgress(0);let links:string[];
    try{links=extractKuaishouLinks(text);}catch(error){setError(messageOf(error));return;}
    const abort=begin();if(!abort)return;
    const wants1080=qualityFormat==='1080p60';
    let finished=0,hdReady=0;const errors:string[]=[];const working=[...results];
    try{
      for(let index=0;index<links.length;index++){
        if(abort.signal.aborted)break;
        if(retainedBytes(working)>=MAX_RETAINED_BYTES){errors.push('Вкладка уже хранит 600 МБ результатов. Скачай готовые файлы и убери их перед следующей партией.');break;}
        const part=(fraction:number,message:string)=>{if(!mounted.current)return;setProgress(current=>Math.max(current,(index+fraction)/links.length));setStatus(`${index+1} / ${links.length}: ${message}`);};
        part(0,'Открываю публичный ролик…');
        try{
          const downloaded=await importFromKuaishou(links[index],abort.signal,job=>part(job.progress*.2,job.message),{videoValidation:wants1080?'encoder':'browser'});check(abort);
          if(retainedBytes(working)+downloaded.file.size*2>MAX_RETAINED_BYTES)throw new Error('Недостаточно места в памяти вкладки. Скачай готовые файлы и нажми «Убрать все».');
          let file=downloaded.file,cleaned=false,warning=clean?'Очистка не выполнена.':'Звук оставлен без изменений.';
          let duration=downloaded.metadata?.duration;
          if(clean){
            try{const output=await cleanupAudio(file,{model,signal:abort.signal,onProgress:step=>part(.2+step.progress*(wants1080 ? .35 : .79),cleanupStatus(step.message))});file=output.file;cleaned=true;warning=`${output.model}: оставлены предполагаемые эффекты. Возможны артефакты, остатки голоса и потеря отдельных игровых звуков — сравни с оригиналом.`;duration=output.duration;}
            catch(error){check(abort);warning='Видео скачано, но очистка звука не получилась: '+messageOf(error);}
          }
          check(abort);
          let editFile=file;
          const meta=downloaded.metadata;
          let quality=meta?`${Math.min(meta.width,meta.height)}p · ${meta.width}×${meta.height}`:downloaded.job.quality||'Лучший найденный поток',sourceQuality=quality;
          let qualityNote='Лучший найденный поток без увеличения разрешения и перекодирования картинки.';
          let delivery:Downloaded['delivery']='source';
          if(wants1080){
            try{
              const start=clean ? .55 : .2;
              const fields=await prepare1080(editFile,abort,step=>part(start+step.progress*(.99-start),step.message));
              check(abort);editFile=fields.editFile;
              file=fields.file;quality=fields.quality;sourceQuality=fields.sourceQuality;qualityNote=fields.qualityNote;delivery=fields.delivery;duration=fields.duration;
            }catch(error){check(abort);delivery='failed';qualityNote='1080p / 60 fps не подготовлен: '+messageOf(error);errors.push(`Ссылка ${index+1}: ${qualityNote} Исходный файл сохранён отдельно.`);}
          }
          check(abort);
          if(retainedBytes([...working,{file,editFile,original:downloaded.file}])>MAX_RETAINED_BYTES)throw new Error('Результат превысил бюджет памяти вкладки. Скачай предыдущие файлы и очисти список.');
          const url=URL.createObjectURL(file);
          const originalUrl=downloaded.file===file?url:URL.createObjectURL(downloaded.file);
          const editUrl=editFile===file?url:editFile===downloaded.file?originalUrl:URL.createObjectURL(editFile);
          const result:Downloaded={id:crypto.randomUUID(),name:file.name,file,editFile,original:downloaded.file,url,originalUrl,editUrl,cleaned,warning,quality,sourceQuality,qualityNote,delivery,duration};
          working.push(result);setResults(current=>[result,...current]);finished++;if(delivery==='1080p60')hdReady++;
          part(1,delivery==='1080p60'?'MP4 1080p / 60 fps готов.':delivery==='failed'?'Источник сохранён; 1080p / 60 fps не подготовлен.':'Поток источника сохранён.');
        }catch(error){if(abort.signal.aborted)break;errors.push(`Ссылка ${index+1}: ${messageOf(error)}`);}
      }
      if(!mounted.current)return;
      if(abort.signal.aborted)setStatus(`Остановлено. Готовых файлов: ${finished}.`);
      else if(finished&&wants1080&&hdReady<finished){setProgress(hdReady?1:0);setStatus(hdReady?`1080p / 60 fps готово: ${hdReady} из ${links.length}. У остальных сохранены только исходники; причины ниже.`:`1080p / 60 fps не готов. Сохранено исходников: ${finished}. Точная причина указана ниже.`);}
      else if(finished){setProgress(1);setStatus(errors.length?`Сохранено ${finished} из ${links.length}. Не все этапы выполнены — проверь предупреждения.`:`Готово: ${finished} из ${links.length}. Результаты ниже.`);}
      else{setProgress(0);setStatus('Видео не получено. Причина указана ниже — после исправления можно повторить загрузку.');}
      if(errors.length)setError(errors.join(' '));
    }finally{finish();}
  }
  async function upgrade(item:Downloaded){
    const abort=begin();if(!abort)return;
    try{
      const fields=await prepare1080(item.editFile,abort,step=>{if(mounted.current){setProgress(step.progress);setStatus(step.message);}});check(abort);
      const updated={...item,...fields};
      if(retainedBytes(items.current.map(other=>other.id===item.id?updated:other))>MAX_RETAINED_BYTES)throw new Error('Недостаточно места в бюджете памяти. Скачай и убери остальные файлы.');
      const url=URL.createObjectURL(fields.file),editUrl=fields.editFile===fields.file?url:item.editUrl;
      const keep=new Set([url,editUrl,item.originalUrl]);new Set([item.url,item.editUrl,item.originalUrl]).forEach(old=>{if(!keep.has(old))URL.revokeObjectURL(old);});
      setResults(current=>current.map(other=>other.id===item.id?{...updated,url,editUrl}:other));setProgress(1);setStatus('MP4 1080p / 60 fps готов.');
    }catch(error){if(mounted.current){if(abort.signal.aborted)setStatus('Подготовка 1080p / 60 fps отменена. Источник остался.');else{setError(messageOf(error));setStatus('1080p / 60 fps не подготовлен. Источник остался без изменений.');}setProgress(0);}}
    finally{finish();}
  }
  return <section className="kuaishou-panel" aria-labelledby="kuaishou-title">
    <div className="kuaishou-heading"><div><span className="new-tool">Импорт по ссылке</span><h1 id="kuaishou-title">Геймплей из Kuaishou.</h1><p>Лучший доступный оригинал. Готовый файл — в выбранном качестве, звук обрабатывается локально.</p></div><span className="import-privacy">Видео не отправляется в чужие ИИ-сервисы</span></div>
    <div className="import-layout"><div className="import-form">
      <label htmlFor="kuaishou-links">Ссылки на ролики</label><textarea id="kuaishou-links" value={text} onChange={event=>setText(event.target.value)} disabled={busy} placeholder={'https://v.kuaishou.com/…\nhttps://www.kuaishou.com/short-video/…'} rows={5} spellCheck={false}/>
      <p className="import-field-note">Можно вставить текст из кнопки «Поделиться». До 10 ссылок, по одной на строку.</p>
      <fieldset className="import-quality" disabled={busy}><legend>Качество скачивания</legend>
        <label className={qualityFormat==='1080p60'?'quality-choice selected':'quality-choice'}><input type="radio" name="delivery-quality" value="1080p60" checked={qualityFormat==='1080p60'} onChange={()=>setQualityFormat('1080p60')}/><span><strong>1080p / 60 fps</strong><small>Высокое качество MP4 · полный кадр</small></span></label>
        <label className={qualityFormat==='original'?'quality-choice selected':'quality-choice'}><input type="radio" name="delivery-quality" value="original" checked={qualityFormat==='original'} onChange={()=>setQualityFormat('original')}/><span><strong>Оригинальный размер</strong><small>Лучший поток площадки без пережатия</small></span></label>
      </fieldset>
      <p className="quality-honesty">{qualityFormat==='1080p60'?'Если источник ниже 1080p / 60 fps, выполняются увеличение и повтор кадров — без новых деталей. Пересчёт долгий: держи вкладку открытой.':'Размер и частота останутся такими, какими их отдаёт площадка. Оригинал 576p не будет обозначен как 1080p.'}</p>
      <label className="clean-toggle"><input type="checkbox" checked={clean} disabled={busy} onChange={event=>setClean(event.target.checked)}/><span><strong>Оставить звуковые эффекты</strong><small>Убрать речь и музыку моделью разделения. Возможны остатки голоса и потеря отдельных игровых звуков.</small></span></label>
      <details className="import-options"><summary>Настройки звука</summary><label>Модель<select value={model} disabled={busy} onChange={event=>setModel(event.target.value as NonNullable<CleanupOptions['model']>)}><option value="mrx">MRX · быстрее, 31 МБ весов</option><option value="tiger">TIGER · значительно дольше</option></select></label><p>Модель скачивается один раз. Лучше запускать на компьютере; обработка требует памяти.</p></details>
      <div className="import-submit"><button className="primary" onClick={()=>void run()} disabled={busy||!text.trim()}>{busy?'Обрабатываю…':qualityFormat==='1080p60'?'Подготовить 1080p / 60 fps':'Обработать ссылки'}</button>{busy&&<button onClick={stop}>Остановить</button>}</div>
      {(busy||status)&&<div className="import-progress" role="status"><progress max="1" value={progress} aria-label="Обработка ссылок"/><p>{status}</p></div>}{error&&<div className="alert error" role="alert">{error}</div>}
    </div>
    <aside className="import-explainer"><h2>От оригинала до готового MP4</h2><ol><li><strong>Ищу лучший публичный поток</strong><span>Используется максимальное доступное качество самого ролика, а не произвольный рекомендованный клип.</span></li><li><strong>{qualityFormat==='1080p60'?'Готовлю файл 1080p / 60 fps':'Сохраняю картинку без пережатия'}</strong><span>{qualityFormat==='1080p60'?'Высококачественное кодирование на устройстве, без обрезки HUD и растягивания пропорций. Увеличение низкого источника отмечается отдельно.':'Видео остаётся в исходном размере и частоте. Впаянные надписи и логотипы автоматически не удаляются.'}</span></li><li><strong>Отделяю речь и музыку</strong><span>При включённой очистке в файл идёт предполагаемая дорожка эффектов. Доступен и оригинал для сравнения.</span></li></ol><div className="import-caveat">1080p / 60 fps — параметры готового файла, а не обещание, что низкокачественный источник стал настоящим Full HD. Сравни результат с оригиналом.</div><p>Только публичные ролики, которые тебе разрешено скачивать и перерабатывать. Вход, CAPTCHA, платный доступ и закрытые видео не обходятся.</p></aside></div>
    {results.length>0&&<div className="import-results"><div className="import-results-title"><h2>Готовые файлы</h2><span>{results.length} в этой вкладке</span><div className="import-results-tools"><button disabled={busy} onClick={()=>void onUseInEditor([...results].reverse().map(item=>item.editFile),results.some(item=>item.delivery==='1080p60')?'1080p60':'original')}>Всю партию в монтаж</button><button className="text-button" disabled={busy} onClick={()=>{results.forEach(revokeResult);setResults([]);setOriginalPreview(null);}}>Убрать все</button></div></div>
      {results.map(item=><article className="import-result" key={item.id}><div className="import-result-preview"><video src={originalPreview===item.id?item.originalUrl:item.url} controls playsInline preload="metadata"/><button className="text-button" disabled={busy} onClick={()=>setOriginalPreview(originalPreview===item.id?null:item.id)}>{originalPreview===item.id?'Показать результат':'Сравнить с оригиналом'}</button></div><div className="import-result-copy"><div className="import-result-badges"><span className={'import-result-badge '+(item.delivery==='1080p60'?'hd':item.delivery==='failed'?'quality-failed':'original')}>{item.delivery==='1080p60'?'1080p / 60 fps':item.delivery==='failed'?'1080p / 60 fps не выполнено':'Исходное разрешение'}</span><span className={'import-result-badge '+(item.cleaned?'processed':'original')}>{item.cleaned?'Дорожка эффектов выделена':'Исходный звук'}</span></div><h3>{item.name}</h3><p>{sizeLabel(item.file.size)}{item.duration?' · '+clock(item.duration):''} · {item.quality}</p><p className="quality-source">Источник: {item.sourceQuality}</p><p className={'quality-disclosure'+(item.delivery==='failed'?' failed':'')}>{item.qualityNote}</p><p className="import-warning">{item.warning}</p><p className="watermark-disclosure">Впаянные водяные знаки не удалялись. {item.delivery==='1080p60'&&item.editFile===item.file?'Для монтажа используется подготовленный совместимый H.264.':'Для монтажа используется исходная картинка с выбранным звуком, чтобы не пережимать видео дважды.'}</p><div className="import-result-actions"><a className="export-button" href={item.url} download={item.name}>{item.delivery==='1080p60'?'Скачать 1080p / 60 fps':'Скачать исходный размер'}</a>{item.delivery!=='1080p60'&&<button disabled={busy} onClick={()=>void upgrade(item)}>Подготовить 1080p / 60 fps</button>}<button disabled={busy} onClick={()=>void onUseInEditor([item.editFile],item.delivery==='1080p60'?'1080p60':'original')}>Добавить в монтаж</button><a className="text-link" href={item.originalUrl} download={item.original.name}>Скачать оригинал</a>{item.editFile!==item.original&&item.editFile!==item.file&&<a className="text-link" href={item.editUrl} download={item.editFile.name}>Исходный размер с эффектами · для проекта</a>}<button className="text-button" disabled={busy} onClick={()=>remove(item.id)}>Убрать</button></div></div></article>)}
    </div>}
    <p className="import-bottom-note">Для ссылок нужен интернет и отдельный обработчик. Сервер временно получает оригинал; очистка звука и подготовка 1080p / 60 fps выполняются в браузере, без нагрузки на твой магазин и без платного ИИ.</p>
  </section>;
}
