import {useEffect, useRef, useState} from 'react';
import {getVideoMetadata} from './analyze';
import {type ArchivedVideo, listVideos, saveVideo, openVideo, deleteVideo} from './video-archive';
import {saveFolder} from './save-folder';
import ArchiveFrame, {frameShape} from './ArchiveFrame';
import {Glyph} from './ui/Glyph';
import {Monitor, timecode} from './ui/Monitor';
import {InBar} from './ui/Shell';

type Props = {
  onBusyChange: (busy: boolean) => void;
  onUseInEditor: (file: File) => Promise<void>;
  onOpenEditor?: () => void;
};
const byName = new Intl.Collator('ru', {numeric: true, sensitivity: 'base'});
const lengths = {all: 'Все', short: 'До минуты', long: 'Длиннее'};
type Preview = {id: string; url: string};
const date = new Intl.DateTimeFormat('ru-RU', {day:'numeric', month:'long', year:'numeric', hour:'2-digit', minute:'2-digit'});
const dayOf = (at: number) => new Date(at).toLocaleDateString('ru-RU', {day:'numeric', month:'short', ...(new Date(at).getFullYear() === new Date().getFullYear() ? {} : {year:'numeric'})}).replace('.', '');
/** Without the extension and without the date that the montage puts before the caption: it stands below anyway. */
const title = (name: string) => { const bare = name.replace(/\.(mp4|webm|mov|m4v|mkv)$/i, ''); return bare.replace(/^\p{L}+ \d\d\.\d\d\.\d{4} \d\d-\d\d-\d\d /u, '') || bare; };
/** Until the frame is here: the site makes short videos upright and long ones wide. */
const guess = (item: ArchivedVideo) => frameShape(item.id) ?? (item.duration > 90 ? 16 / 9 : 9 / 16);
const LIMIT = 4 * 1024 ** 3;
const number = new Intl.NumberFormat('ru-RU', {maximumFractionDigits:1});
function bytes(n: number) {
  if (n < 1024) return `${n} Б`;
  if (n < 1024 ** 2) return `${number.format(n / 1024)} КБ`;
  if (n < 1024 ** 3) return `${number.format(n / 1024 ** 2)} МБ`;
  return `${number.format(n / 1024 ** 3)} ГБ`;
}
function detail(e: unknown) { return e instanceof Error ? e.message : String(e); }

/** The length of the video under the picture, to seek in it. It moves without renders. */
function Scrub({video, length}: {video: HTMLVideoElement | null; length: number}) {
  const track = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = track.current;
    if (!video || !input) return;
    let frame = 0;
    const draw = () => { input.value = String(video.currentTime); input.style.setProperty('--v', `${Math.min(100, 100 * video.currentTime / length)}%`); };
    const run = () => { draw(); frame = requestAnimationFrame(run); }, rest = () => { cancelAnimationFrame(frame); draw(); };
    const listen = new AbortController(), {signal} = listen;
    video.addEventListener('playing', () => { cancelAnimationFrame(frame); run(); }, {signal}); video.addEventListener('pause', rest, {signal}); video.addEventListener('seeked', draw, {signal});
    video.addEventListener('timeupdate', () => input.setAttribute('aria-valuetext', `${timecode(video.currentTime, false)} из ${timecode(length, false)}`), {signal});
    draw(); if (!video.paused) run();
    return () => { listen.abort(); cancelAnimationFrame(frame); };
  }, [video, length]);
  return <input ref={track} className="archive-scrub" type="range" min={0} max={length} step={.05} defaultValue={0} aria-label="Перемотка" onChange={event => { if (video) video.currentTime = Number(event.target.value); }}/>;
}

export default function VideoArchive({onBusyChange, onUseInEditor, onOpenEditor}: Props) {
  const [sort, setSort] = useState('new');
  const [length, setLength] = useState('all');
  const [dragging, setDragging] = useState(false);
  const alert = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null), confirm = useRef<HTMLDialogElement>(null);
  const [player, setPlayer] = useState<HTMLVideoElement | null>(null);
  const [doomed, setDoomed] = useState<ArchivedVideo | null>(null), [shapes, setShapes] = useState<Record<string, number>>({});
  const [items, setItems] = useState<ArchivedVideo[] | null>(null);
  const [operation, setOperation] = useState('Открываю видео…');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const picker = useRef<HTMLInputElement>(null), owner = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null), downloads = useRef(new Map<string, number>());
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;

  useEffect(() => { if (error) alert.current?.scrollIntoView({block:'nearest'}); }, [error]);
  useEffect(() => { if (doomed) confirm.current?.showModal(); }, [doomed]);
  // Not at once: when the length becomes known, the player shows its keys as in a pause.
  useEffect(() => {
    const start = () => void player?.play().catch(() => { /* The player waits for a press. */ });
    if (player && player.readyState > 1) start(); else player?.addEventListener('loadeddata', start, {once: true});
    return () => player?.removeEventListener('loadeddata', start);
  }, [player]);
  // The sheet becomes narrower when the player opens. The chosen frame must not leave the sight.
  useEffect(() => { if (preview) sheet.current?.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'}); }, [preview?.id]);
  useEffect(() => {
    if (!preview) return;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && !document.fullscreenElement && !document.querySelector('dialog[open]')) closePreview(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [preview]);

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
  const reload = () => run('Открываю видео…', refresh);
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
      setNotice(added ? `Добавил ${added} из ${files.length}.` : '');
      setError(failures.join('\n'));
      await refresh(signal);
    });
  }
  function play(item: ArchivedVideo) {
    if (preview?.id === item.id) { closePreview(); return; }
    void run('Открываю видео…', async signal => {
      const blob = await openVideo(item.id, saveFolder.allow); if (signal.aborted) return;
      const url = URL.createObjectURL(blob); releasePreview(); previewUrl.current = url;
      setPreview({id:item.id, url});
    });
  }
  function edit(item: ArchivedVideo) {
    player?.pause();
    void run('Открываю в редакторе…', async signal => {
      const blob = await openVideo(item.id, saveFolder.allow);
      if (!signal.aborted) await onUseInEditor(new File([blob], item.name, {type: blob.type, lastModified: item.savedAt}));
    });
  }
  function download(item: ArchivedVideo) {
    void run('Готовлю файл…', async signal => {
      const blob = await openVideo(item.id, saveFolder.allow); if (signal.aborted) return;
      const url = URL.createObjectURL(blob);
      downloads.current.set(url, window.setTimeout(() => { URL.revokeObjectURL(url); downloads.current.delete(url); }, 60000));
      const link = document.createElement('a'); link.href = url; link.download = item.name;
      document.body.append(link); try { link.click(); } finally { link.remove(); }
    });
  }
  function remove(item: ArchivedVideo) {
    confirm.current?.close();
    void run('Удаляю копию…', async signal => {
      await deleteVideo(item.id); if (signal.aborted) return;
      if (preview?.id === item.id) closePreview();
      setItems(old => old?.filter(video => video.id !== item.id) ?? null);
      setNotice(`Удалил «${title(item.name)}».`);
    });
  }
  const locked = Boolean(operation);
  const used = (items ?? []).reduce((sum, item) => sum + (item.linked ? 0 : item.size), 0);
  const visible = (items ?? []).filter(item => length === 'all' || (length === 'short' ? item.duration < 60 : item.duration >= 60));
  if (sort === 'old') visible.reverse();
  if (sort === 'name') visible.sort((a,b) => byName.compare(a.name, b.name));
  if (sort === 'size') visible.sort((a,b) => b.size - a.size);
  if (sort === 'duration') visible.sort((a,b) => b.duration - a.duration);
  const shown = preview && items?.find(item => item.id === preview.id);
  const full = used > LIMIT * .85;
  const addButton = (solid = false) => <button type="button" className={solid ? 'btn solid tall' : 'btn'} aria-label="Добавить видео" disabled={locked} onClick={() => picker.current?.click()}><Glyph name="plus"/>{solid ? 'Добавить видео' : <span className="more-words">Добавить</span>}</button>;
  return <section className="archive" aria-labelledby="video-archive-title" data-over={dragging || undefined} data-open={!!shown || undefined}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = locked ? 'none' : 'copy';
      setDragging(!locked);
    }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => { event.preventDefault(); setDragging(false); if (!locked) void add(Array.from(event.dataTransfer.files)); }}>
    <h1 className="sr-only" id="video-archive-title">Мои видео</h1>
    <input ref={picker} type="file" hidden multiple accept="video/*,.mp4,.webm,.mov,.m4v,.mkv" aria-label="Добавить видео в архив" onChange={e => { const files = Array.from(e.currentTarget.files || []); e.currentTarget.value = ''; void add(files); }}/>
    {!!items?.length && <>
      <InBar side="left"><div className="switch" role="group" aria-label="Фильтр по длительности">{Object.entries(lengths).map(([key, name]) => <button type="button" key={key} disabled={locked} aria-pressed={length === key} onClick={() => { if (key !== length) { closePreview(); setLength(key); } }}>{name}</button>)}</div></InBar>
      <InBar side="right">{addButton()}</InBar>
    </>}
    <div className="archive-sheet" ref={sheet}>
      {error && <div className="alert error" ref={alert} role="alert"><div>{error}</div><button type="button" className="text-button" disabled={locked} onClick={() => void reload()}>Обновить список</button></div>}
      {items && (items.length === 0 ? <div className="start">
        <h2>Здесь будут твои видео</h2>
        <p>Готовые ролики попадают сюда сами. Можно добавить и файлы с устройства, до 1 ГБ каждый.</p>
        <div className="start-keys">{addButton(true)}{onOpenEditor && <button type="button" className="btn" disabled={locked} onClick={onOpenEditor}><Glyph name="scissors"/>Открыть редактор</button>}</div>
        <small>{operation || 'Файлы можно просто перетащить сюда'}</small>
      </div> : <>
        <header className="archive-line">
          <p role="status">{operation || <>{length === 'all' ? items.length : `${visible.length} из ${items.length}`} видео, <span data-full={full || undefined}>{bytes(used)} из 4 ГБ</span>{notice && <b>{notice}</b>}</>}</p>
          <select aria-label="Сортировка видео" disabled={locked} value={sort} onChange={event => setSort(event.target.value)}>
            <option value="new">Сначала новые</option><option value="old">Сначала старые</option><option value="name">По названию</option><option value="size">Сначала тяжёлые</option><option value="duration">Сначала длинные</option>
          </select>
        </header>
        {!visible.length && <div className="archive-none"><p>Видео такой длины нет.</p><button type="button" className="text-button" onClick={() => setLength('all')}>Показать все</button></div>}
        <ul className="archive-list">{visible.map(item => {
          const shape = shapes[item.id] ?? guess(item), open = preview?.id === item.id;
          return <li key={item.id} data-wide={shape > 1.2 || undefined} data-loose={Math.abs(shape / (shape > 1.2 ? 16 / 9 : 9 / 16) - 1) > .26 || undefined}>
            <div className="archive-screen">
              <button type="button" className="archive-play" disabled={locked} aria-current={open || undefined} aria-label={`${open ? 'Закрыть' : 'Смотреть'}: ${item.name}`} onClick={() => play(item)}>
                <ArchiveFrame id={item.id} onShape={value => setShapes(old => old[item.id] === value ? old : {...old, [item.id]: value})}/>
                <span className="archive-time">{timecode(item.duration, false)}</span>
              </button>
              <div className="archive-quick">
                <button type="button" className="icon-button" disabled={locked} title="В редактор" aria-label={`Открыть в редакторе: ${item.name}`} onClick={() => edit(item)}><Glyph name="scissors" size={16}/></button>
                <button type="button" className="icon-button" disabled={locked} title="Скачать" aria-label={`Скачать: ${item.name}`} onClick={() => download(item)}><Glyph name="download-simple" size={16}/></button>
                <button type="button" className="icon-button" disabled={locked} title="Удалить" aria-label={`Удалить копию: ${item.name}`} onClick={() => setDoomed(item)}><Glyph name="trash" size={16}/></button>
              </div>
            </div>
            <strong title={item.name}>{title(item.name)}</strong>
            <small><time dateTime={new Date(item.savedAt).toISOString()}>{dayOf(item.savedAt)}</time>, {bytes(item.size)}{item.linked && ', в папке'}</small>
          </li>;
        })}</ul>
        <p className="archive-rule">Видео лежат только в этом браузере, кроме тех, что в твоей папке. Если очистить данные сайта, они пропадут, поэтому важное скачай.</p>
      </>)}
      {!items && !error && <p className="archive-wait" role="status">{operation}</p>}
    </div>
    {shown && preview && <aside className="archive-viewer" aria-label="Просмотр">
      <header><h2 title={shown.name}>{title(shown.name)}</h2><button type="button" className="icon-button" title="Закрыть (Esc)" aria-label={`Закрыть: ${shown.name}`} onClick={closePreview}><Glyph name="x"/></button></header>
      <Monitor id={shown.id} url={preview.url} label={shown.name} onVideo={setPlayer}><Scrub video={player} length={shown.duration}/></Monitor>
      <footer>
        <p><time dateTime={new Date(shown.savedAt).toISOString()}>{date.format(shown.savedAt)}</time>, {bytes(shown.size)}</p>
        <div><button type="button" className="btn solid" disabled={locked} onClick={() => download(shown)}><Glyph name="download-simple"/>Скачать</button>
          <button type="button" className="btn" disabled={locked} onClick={() => edit(shown)}><Glyph name="scissors"/>В редактор</button>
          <button type="button" className="icon-button" disabled={locked} title="Удалить" aria-label={`Удалить копию: ${shown.name}`} onClick={() => setDoomed(shown)}><Glyph name="trash"/></button></div>
      </footer>
    </aside>}
    <dialog ref={confirm} className="archive-confirm" aria-labelledby="archive-confirm-title" onClose={() => setDoomed(null)} onClick={event => { if (event.target === event.currentTarget) confirm.current?.close(); }}>{doomed && <div>
      <h2 id="archive-confirm-title">Удалить «{title(doomed.name)}»?</h2>
      <p>{doomed.linked ? 'Уберу его только из этого списка. Сам файл останется в твоей папке.' : 'Вернуть это видео не получится. Если оно нужно, сначала скачай его.'}</p>
      <div><button type="button" className="btn" autoFocus onClick={() => confirm.current?.close()}>Оставить</button><button type="button" className="btn danger" onClick={() => remove(doomed)}><Glyph name="trash"/>Удалить</button></div>
    </div>}</dialog>
  </section>;
}
