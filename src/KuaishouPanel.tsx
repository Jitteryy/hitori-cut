import {useEffect,useRef,useState} from 'react';
import type {CleanupOptions} from './import-contracts';
import {extractKuaishouLinks,importFromKuaishou} from './kuaishou-api';
import {cleanupAudio,cancelAudioCleanup} from './audio-clean';
import {clock,sizeLabel} from './project';
import './kuaishou.css';

type Downloaded={id:string;name:string;file:File;original:File;url:string;originalUrl:string;cleaned:boolean;warning:string;quality:string;duration?:number};
type Props={onUseInEditor:(files:File[])=>Promise<void>;onBusyChange:(busy:boolean)=>void};
const MAX_RETAINED_BYTES=600*1024**2;
function cleanupStatus(message:string):string{
  const block=/^(MRX|TIGER): effects block (\d+)\/(\d+)/.exec(message);
  if(block)return `${block[1]}: выделяю эффекты, блок ${block[2]} из ${block[3]}…`;
  if(message.startsWith('Loading local audio'))return 'Загружаю инструменты звука…';
  if(message.startsWith('Decoding source'))return 'Читаю исходный звук на устройстве…';
  if(message.includes('Loading local')&&message.includes('model'))return 'Загружаю аудиомодель…';
  if(message.includes('separating')||message.includes('Starting real'))return 'Отделяю музыку и речь от эффектов…';
  if(message.includes('Copying original')||message.includes('Remuxing'))return 'Собираю MP4 без пережатия картинки…';
  if(message.includes('ready'))return 'Дорожка эффектов готова.';
  return message;
}
export default function KuaishouPanel({onUseInEditor,onBusyChange}:Props){
  const [text,setText]=useState(''),[clean,setClean]=useState(true),[model,setModel]=useState<NonNullable<CleanupOptions['model']>>('mrx');
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [results,setResults]=useState<Downloaded[]>([]),[originalPreview,setOriginalPreview]=useState<string|null>(null);
  const controller=useRef<AbortController|null>(null),items=useRef(results);
  items.current=results;
  useEffect(()=>{onBusyChange(busy);},[busy,onBusyChange]);
  useEffect(()=>()=>{controller.current?.abort();cancelAudioCleanup();items.current.forEach(item=>{URL.revokeObjectURL(item.url);URL.revokeObjectURL(item.originalUrl);});},[]);
  function remove(id:string){setResults(current=>{const item=current.find(item=>item.id===id);if(item){URL.revokeObjectURL(item.url);URL.revokeObjectURL(item.originalUrl);}return current.filter(item=>item.id!==id);});}
  async function run(){
    if(busy)return;setError('');setStatus('');setProgress(0);let links:string[];
    try{links=extractKuaishouLinks(text);}catch(error){setError(error instanceof Error?error.message:String(error));return;}
    setBusy(true);setProgress(0);const abort=new AbortController();controller.current=abort;
    let finished=0,retained=results.reduce((sum,item)=>sum+item.file.size+item.original.size,0);const errors:string[]=[];
    try{
      for(let index=0;index<links.length;index++){
        if(abort.signal.aborted)break;
        if(retained>=MAX_RETAINED_BYTES){errors.push('Вкладка уже хранит 600 МБ результатов. Скачай готовые файлы и убери их перед следующей партией.');break;}
        const part=(fraction:number,message:string)=>{setProgress(current=>Math.max(current,(index+fraction)/links.length));setStatus(`${index+1} / ${links.length}: ${message}`);};
        part(0,'Открываю публичный ролик…');
        try{
          const downloaded=await importFromKuaishou(links[index],abort.signal,job=>part(job.progress*.3,job.message));
          if(abort.signal.aborted)throw new DOMException('Отменено','AbortError');
          if(retained+downloaded.file.size*2>MAX_RETAINED_BYTES)throw new Error('Недостаточно места в бюджете памяти вкладки. Скачай готовые файлы и нажми «Убрать все».');
          let file=downloaded.file,cleaned=false,warning=clean?'Очистка не выполнена.':'Звук оставлен без изменений.',duration:number|undefined;
          if(clean){
            try{const output=await cleanupAudio(downloaded.file,{model,signal:abort.signal,onProgress:step=>part(.3+step.progress*.69,cleanupStatus(step.message))});file=output.file;cleaned=true;warning=`${output.model}: музыка и речь отделены в другие дорожки. В этом файле оставлены предполагаемые эффекты. Возможны артефакты, остатки голоса и потеря части игровых звуков — сравни с оригиналом.`;duration=output.duration;}
            catch(error){if(abort.signal.aborted)throw error;warning='Видео скачано, но очистка звука не получилась: '+(error instanceof Error?error.message:String(error));}
          }
          const result:Downloaded={id:crypto.randomUUID(),name:file.name,file,original:downloaded.file,url:URL.createObjectURL(file),originalUrl:URL.createObjectURL(downloaded.file),cleaned,warning,quality:downloaded.job.quality||'Лучший найденный поток',duration};
          retained+=result.file.size+result.original.size;
          if(retained>MAX_RETAINED_BYTES){URL.revokeObjectURL(result.url);URL.revokeObjectURL(result.originalUrl);throw new Error('Результат превысил бюджет памяти вкладки. Скачай предыдущие файлы и очисти список.');}
          setResults(current=>[result,...current]);finished++;part(1,cleaned?'Видео и отдельные звуковые эффекты готовы.':'Исходное видео скачано.');
        }catch(error){if(abort.signal.aborted)break;errors.push(`Ссылка ${index+1}: ${error instanceof Error?error.message:String(error)}`);}
      }
      if(abort.signal.aborted)setStatus(`Остановлено. Готовых файлов: ${finished}.`);
      else if(finished){setProgress(1);setStatus(`Готово: ${finished} из ${links.length}. Результаты ниже.`);}
      else{setProgress(0);setStatus('Видео не получено. Причина указана ниже — после исправления можно повторить загрузку.');}
      if(errors.length)setError(errors.join(' '));
    }finally{setBusy(false);controller.current=null;}
  }
  return <section className="kuaishou-panel" aria-labelledby="kuaishou-title">
    <div className="kuaishou-heading"><div><span className="new-tool">Импорт по ссылке</span><h1 id="kuaishou-title">Геймплей из Kuaishou.</h1><p>Лучший доступный поток. Музыку и речь отделит нейросеть на твоём устройстве.</p></div><span className="import-privacy">Видео не отправляется в чужие ИИ-сервисы</span></div>
    <div className="import-layout"><div className="import-form"><label htmlFor="kuaishou-links">Ссылки на ролики</label><textarea id="kuaishou-links" value={text} onChange={event=>setText(event.target.value)} disabled={busy} placeholder={'https://v.kuaishou.com/…\nhttps://www.kuaishou.com/short-video/…'} rows={5} spellCheck={false}/><p className="import-field-note">Можно вставить текст из кнопки «Поделиться». До 10 ссылок, по одной на строку.</p><label className="clean-toggle"><input type="checkbox" checked={clean} disabled={busy} onChange={event=>setClean(event.target.checked)}/><span><strong>Оставить звуковые эффекты</strong><small>Убрать речь и музыку моделью разделения. Возможны остатки голоса и потеря отдельных игровых звуков.</small></span></label><details className="import-options"><summary>Настройки звука</summary><label>Модель<select value={model} disabled={busy} onChange={event=>setModel(event.target.value as NonNullable<CleanupOptions['model']>)}><option value="mrx">MRX · быстрее, 31 МБ весов</option><option value="tiger">TIGER · значительно дольше</option></select></label><p>Модель скачивается один раз. Лучше запускать на компьютере; обработка может занять несколько минут и потребовать много памяти.</p></details><div className="import-submit"><button className="primary" onClick={()=>void run()} disabled={busy||!text.trim()}>{busy?'Обрабатываю…':'Обработать ссылки'}</button>{busy&&<button onClick={()=>{controller.current?.abort();cancelAudioCleanup();}}>Остановить</button>}</div>{(busy||status)&&<div className="import-progress" role="status"><progress max="1" value={progress} aria-label="Обработка ссылок"/><p>{status}</p></div>}{error&&<div className="alert error" role="alert">{error}</div>}</div>
    <aside className="import-explainer"><h2>Что происходит автоматически</h2><ol><li><strong>Получаю публичное видео</strong><span>Выбираю лучший поток, который площадка реально отдаёт. Без искусственного увеличения разрешения.</span></li><li><strong>Сохраняю картинку без пережатия</strong><span>Прямой поток часто не содержит площадочной водянки. Впаянные автором надписи не считаются удалёнными.</span></li><li><strong>Выделяю эффекты</strong><span>Модель делит звук на речь, музыку и эффекты. В итог идёт дорожка эффектов, а не полная тишина.</span></li></ol><div className="import-caveat">Это не гарантия идеальной очистки. Сравни результат с оригиналом перед публикацией.</div><p>Только публичные ролики, которые тебе разрешено скачивать и перерабатывать. Вход, CAPTCHA, платный доступ и закрытые видео не обходятся.</p></aside></div>
    {results.length>0&&<div className="import-results"><div className="import-results-title"><h2>Готовые файлы</h2><span>{results.length} в этой вкладке</span><div className="import-results-tools"><button disabled={busy} onClick={()=>void onUseInEditor([...results].reverse().map(item=>item.file))}>Всю партию в монтаж</button><button className="text-button" disabled={busy} onClick={()=>{results.forEach(item=>{URL.revokeObjectURL(item.url);URL.revokeObjectURL(item.originalUrl);});setResults([]);setOriginalPreview(null);}}>Убрать все</button></div></div>{results.map(item=><article className="import-result" key={item.id}><div className="import-result-preview"><video src={originalPreview===item.id?item.originalUrl:item.url} controls playsInline preload="metadata"/><button className="text-button" onClick={()=>setOriginalPreview(originalPreview===item.id?null:item.id)}>{originalPreview===item.id?'Показать результат':'Сравнить с оригиналом'}</button></div><div className="import-result-copy"><span className={'import-result-badge '+(item.cleaned?'processed':'original')}>{item.cleaned?'Дорожка эффектов выделена':'Исходный звук'}</span><h3>{item.name}</h3><p>{sizeLabel(item.file.size)}{item.duration?' · '+clock(item.duration):''} · {item.quality}</p><p className="import-warning">{item.warning}</p><p className="watermark-disclosure">Впаянные водяные знаки не удалялись. Не выдавай чужой ролик за свой.</p><div className="import-result-actions"><a className="export-button" href={item.url} download={item.name}>Скачать MP4</a><button disabled={busy} onClick={()=>void onUseInEditor([item.file])}>Добавить в монтаж</button><a className="text-link" href={item.originalUrl} download={item.original.name}>Скачать оригинал</a><button className="text-button" disabled={busy} onClick={()=>remove(item.id)}>Убрать</button></div></div></article>)}</div>}
    <p className="import-bottom-note">Для ссылок нужен интернет и отдельный обработчик. Сервер хранит файл временно, а после передачи браузеру удаляет. Ограничения нагрузки защищают твой существующий сервер; монтажёр по-прежнему работает локально без подписки.</p>
  </section>;
}
