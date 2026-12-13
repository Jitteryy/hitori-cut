import {useEffect, useRef, useState} from 'react';
import {getVideoMetadata} from './analyze';
import {clock} from './project';
import {type ArchivedVideo, listVideos, saveVideo, loadVideo, deleteVideo} from './video-archive';
import ArchiveFrame from './ArchiveFrame';
import './video-archive.css';

type Props = {
  onBusyChange: (busy: boolean) => void;
  onUseInEditor: (file: File) => Promise<void>;
  onOpenEditor?: () => void;
};
const byName = new Intl.Collator('ru', {numeric: true, sensitivity: 'base'});
const icons = {
  plus: 'M12 4v16M4 12h16',
  cut: 'M8 8l12 12M8 16L20 4M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0M9 18a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  download: 'M12 3v13m-5-5 5 5 5-5M4 17v4h16v-4',
  remove: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  close: 'M6 6l12 12M6 18L18 6',
  storage: 'M3 5h18v14H3zM3 13h18M6 16h1m3 0h1',
};
function Icon({name}: {name: keyof typeof icons}) {
  return <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]}/></svg>;
}
type Preview = {id: string; url: string};
const date = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'});
const number = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:1});
function bytes(n: number) {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 ** 2) return `${number.format(n / 1024)} КБ`;
  if (n < 1024 ** 3) return `${number.format(n / 1024 ** 2)} МБ`;
  return `${number.format(n / 1024 ** 3)} ГБ`;
}
function detail(e: unknown) { return e instanceof Error ? e.message : String(e); }

export default function VideoArchive({onBusyChange, onUseInEditor, onOpenEditor}: Props) {
  const [sort, setSort] = useState('new');
  const [length, setLength] = useState('all');
  const [dragging, setDragging] = useState(false);
  const alert = useRef<HTMLParagraphElement>(null);
  const playback = useRef<HTMLVideoElement>(null);
  const [items, setItems] = useState<ArchivedVideo[] | null>(null);
  const [operation, setOperation] = useState('Открываю архив…');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const picker = useRef<HTMLInputElement>(null), owner = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null), downloads = useRef(new Map<string, number>());
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;

  useEffect(() => { if (error) alert.current?.scrollIntoView({block:'nearest'}); }, [error]);

  function releasePreview() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }
  function closePreview() { releasePreview(); setPreview(null); }
  async function refresh(signal: AbortSignal) {
    const videos = await listVideos();
    if (!signal.aborted) setItems(videos);
  }
  async function run(label: string, work: (signal: AbortSignal) => Promise<void>) {
    if (owner.current) return;
    const controller = new AbortController(); owner.current = controller;
    setOperation(label); setError(''); setNotice(''); busyChange.current(true);
    try { await work(controller.signal); }
    catch (e) { if (!controller.signal.aborted) setError(detail(e)); }
    finally {
      if (owner.current === controller) {
        owner.current = null; setOperation(''); busyChange.current(false);
      }
    }
  }
  const reload = () => run('Открываю архив…', refresh);
  useEffect(() => {
    void reload();
    return () => {
      if (owner.current) { owner.current.abort(); owner.current = null; busyChange.current(false); }
      releasePreview();
      for (const [url,timer] of downloads.current) { window.clearTimeout(timer); URL.revokeObjectURL(url); }
      downloads.current.clear();
    };
  }, []);

  async function add(files: File[]) {
    if (!files.length) return;
    await run('Добавляю видео…', async signal => {
      let added = 0; const failures: string[] = [];
      for (const [index, file] of files.entries()) {
        if (signal.aborted) return;
        setOperation(`Добавляю ${index + 1} из ${files.length}: ${file.name}`);
        try {
          let duration: number;
          try { ({duration} = await getVideoMetadata(file, signal)); }
          catch { throw new Error('Браузер не смог прочитать видеодорожку.'); }
          if (signal.aborted) return;
          await saveVideo(file, file.name, duration); added++;
        } catch (e) { failures.push(`${file.name}: ${detail(e)}`); }
      }
      if (signal.aborted) return;
      if (added) { setLength('all'); setSort('new'); }
      setNotice(`Добавлено файлов: ${added} из ${files.length}.`);
      setError(failures.join('\n'));
      await refresh(signal);
    });
  }
  function play(item: ArchivedVideo) {
    if (preview?.id === item.id) { closePreview(); return; }
    void run('Открываю видео…', async signal => {
      const blob = await loadVideo(item.id); if (signal.aborted) return;
      const url = URL.createObjectURL(blob); releasePreview(); previewUrl.current = url;
      setPreview({id:item.id, url});
    });
  }
  function edit(item: ArchivedVideo) {
    playback.current?.pause();
    void run('Открываю в редакторе…', async signal => {
      const blob = await loadVideo(item.id);
      if (!signal.aborted) await onUseInEditor(new File([blob], item.name, {type: blob.type, lastModified: item.savedAt}));
    });
  }
  function download(item: ArchivedVideo) {
    void run('Готовлю файл…', async signal => {
      const blob = await loadVideo(item.id); if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      downloads.current.set(url, window.setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 60000));
      const link = document.createElement('a'); link.href = url; link.download = item.name;
      document.body.append(link); try { link.click(); } finally { link.remove(); }
    });
  }
  function remove(item: ArchivedVideo) {
    if (!window.confirm(`Удалить «${item.name}» из архива?\n${date.format(item.savedAt)}, ${bytes(item.size)}\n\nКопию в браузере нельзя будет восстановить. Если видео нужно, сначала скачай его на устройство.`)) return;
    void run('Удаляю копию…', async signal => {
      await deleteVideo(item.id); if (signal.aborted) return;
      if (preview?.id === item.id) closePreview();
      setItems(old => old?.filter(video => video.id !== item.id) ?? null);
      setNotice(`Копия «${item.name}» удалена из архива.`);
    });
  }
  const locked = Boolean(operation);
  const used = (items ?? []).reduce((sum, item) => sum + item.size, 0);
  const visible = (items ?? []).filter(item => length === 'all' || (length === 'short' ? item.duration < 60 : item.duration >= 60));
  if (sort === 'old') visible.reverse();
  if (sort === 'name') visible.sort((a,b) => byName.compare(a.name, b.name));
  if (sort === 'size') visible.sort((a,b) => b.size - a.size);
  if (sort === 'duration') visible.sort((a,b) => b.duration - a.duration);
  const addButton = <button type="button" className="va-add" disabled={locked} onClick={() => picker.current?.click()}><Icon name="plus"/>Добавить видео</button>;
  return <section className="video-archive" aria-labelledby="video-archive-title" data-dragging={dragging}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = locked ? 'none' : 'copy';
      setDragging(!locked);
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => { event.preventDefault(); setDragging(false); if (!locked) void add(Array.from(event.dataTransfer.files)); }}>
    <input ref={picker} type="file" hidden multiple accept="video/*,.mp4,.webm,.mov,.m4v,.mkv" aria-label="Добавить видео в архив" onChange={e => { const files = Array.from(e.currentTarget.files || []); e.currentTarget.value = ''; void add(files); }}/>
    <div className="va-heading"><div><h2 id="video-archive-title">Мои видео</h2>
      <p>Готовые ролики и записи с устройства. Всё хранится в этом браузере.</p></div>
      {!!items?.length && addButton}
    </div>
    <div className="va-status" role="status">{operation || notice}</div>
    {error && <div className="va-error"><p ref={alert} role="alert">{error}</p><button type="button" disabled={locked} onClick={() => void reload()}>Обновить список</button></div>}
    {items && (items.length === 0 ? <div className="va-start">
      <span className="va-prints" aria-hidden="true" style={{display:'var(--va-art, none)'}}><i/><i/><i/></span>
      <h3>Здесь появится твой первый ролик</h3>
      <p>Сохрани MP4 в редакторе — копия появится здесь автоматически. Можно и просто добавить готовые видео с устройства.</p>
      <div>{addButton}{onOpenEditor && <button type="button" disabled={locked} onClick={onOpenEditor}><Icon name="cut"/>Открыть редактор</button>}</div>
      <small><span>Перетащи файлы сюда. </span>До 1 ГиБ на видео.</small>
    </div> : <>
      <div className="va-toolbar">
        <div role="status"><strong>{length === 'all' ? `${items.length} видео` : `${visible.length} из ${items.length} видео`}</strong>
          <span>{bytes(used)} из 4 ГиБ</span>
          <span className="va-capacity" aria-hidden="true" style={{display:'var(--va-art, none)'}}><i style={{width:`${Math.min(100, 100 * used / (4 * 1024 ** 3))}%`}}/></span>
        </div>
        <select aria-label="Фильтр по длительности" disabled={locked} value={length} onChange={event => { closePreview(); setLength(event.target.value); }}>
          <option value="all">Любая длина</option><option value="short">До минуты</option><option value="long">От минуты</option>
        </select>
        <select aria-label="Сортировка видео" disabled={locked} value={sort} onChange={event => setSort(event.target.value)}>
          <option value="new">Сначала новые</option><option value="old">Сначала старые</option><option value="name">По названию</option><option value="size">По размеру ↓</option><option value="duration">По длине ↓</option>
        </select>
      </div>
      {!visible.length && <div className="va-reset">Нет видео такой длины. <button type="button" onClick={() => setLength('all')}>Показать все</button></div>}
      <ul className="va-list">{visible.map(item => <li key={item.id}>
        <div className="va-screen">
          {preview?.id === item.id ? <>
            <video ref={playback} key={preview.url} controls playsInline autoPlay src={preview.url} aria-label={item.name} onError={() => { if (previewUrl.current === preview.url) { closePreview(); setError('Не удалось воспроизвести видео. Скачай файл и открой его в другом плеере.'); } }}/>
            <button type="button" className="va-close" aria-label={`Закрыть: ${item.name}`} onClick={closePreview}><Icon name="close"/></button>
          </> : <button type="button" className="va-play" disabled={locked} aria-label={`Смотреть: ${item.name}`} onClick={() => play(item)}>
            <ArchiveFrame id={item.id}/>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="m7 3 14 9-14 9z"/></svg>
            <span className="va-time">{clock(item.duration)}</span>
          </button>}
        </div>
        <div className="va-info"><strong title={item.name}>{item.name}</strong><div className="va-meta"><time dateTime={new Date(item.savedAt).toISOString()}>{date.format(item.savedAt)}</time><span>{bytes(item.size)}</span></div></div>
        <div className="va-tools">
          <button type="button" disabled={locked} aria-label={`Открыть в редакторе: ${item.name}`} onClick={() => edit(item)}><Icon name="cut"/>В редактор</button>
          <button type="button" disabled={locked} title="Скачать" aria-label={`Скачать: ${item.name}`} onClick={() => download(item)}><Icon name="download"/></button>
          <button type="button" disabled={locked} title="Удалить копию" aria-label={`Удалить копию: ${item.name}`} onClick={() => remove(item)}><Icon name="remove"/></button>
        </div>
      </li>)}</ul></>)}
    <p className="va-storage"><Icon name="storage"/>Очистка данных сайта удалит архив. Скачай важные ролики на устройство.</p>
  </section>;
}
