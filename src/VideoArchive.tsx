import {useEffect, useRef, useState} from 'react';
import {getVideoMetadata} from './analyze';
import {clock} from './project';
import {type ArchivedVideo, listVideos, saveVideo, loadVideo, deleteVideo} from './video-archive';
import './video-archive.css';

type Props = {onBusyChange: (busy: boolean) => void};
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

export default function VideoArchive({onBusyChange}: Props) {
  const [items, setItems] = useState<ArchivedVideo[] | null>(null);
  const [operation, setOperation] = useState('Открываю архив…');
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const picker = useRef<HTMLInputElement>(null), owner = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null), downloads = useRef(new Map<string, number>());
  const busyChange = useRef(onBusyChange);
  busyChange.current = onBusyChange;

  function releasePreview() {
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = null;
  }
  function closePreview() { releasePreview(); setPreview(null); }
  async function refresh(signal: AbortSignal) {
    const videos = await listVideos();
    if (!signal.aborted) setItems([...videos].sort((a,b) => b.savedAt - a.savedAt));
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
    if (!window.confirm(`Удалить «${item.name}» из архива? Исчезнет только копия в этом браузере. Файл на устройстве останется.`)) return;
    void run('Удаляю копию…', async signal => {
      await deleteVideo(item.id); if (signal.aborted) return;
      if (preview?.id === item.id) closePreview();
      setItems(old => old?.filter(video => video.id !== item.id) ?? null);
      setNotice(`Копия «${item.name}» удалена из архива.`);
    });
  }
  const locked = Boolean(operation);
  return <section className="video-archive" aria-labelledby="video-archive-title">
    <div className="va-heading"><div><h2 id="video-archive-title">Видеоархив</h2>
      <p>Здесь хранятся копии готовых роликов в этом браузере. Прежние экспорты не появятся автоматически — добавь их с устройства.</p></div>
      <input ref={picker} type="file" hidden multiple accept="video/*,.mp4,.webm,.mov,.m4v,.mkv" aria-label="Добавить видео в архив" onChange={e => { const files = Array.from(e.currentTarget.files || []); e.currentTarget.value = ''; void add(files); }}/>
      <button type="button" className="va-add" disabled={locked} onClick={() => picker.current?.click()}><span aria-hidden="true">＋</span> Добавить видео</button>
    </div>
    <div className="va-status" role="status">{operation || notice}</div>
    {error && <div className="va-error"><p role="alert">{error}</p><button type="button" disabled={locked} onClick={() => void reload()}>Обновить список</button></div>}
    {items && (items.length === 0 ? <p className="va-empty">В архиве пока нет видео.</p> : <>
      <div className="va-index"><strong>Сохранённые видео <span>({items.length})</span></strong><small>Сначала новые</small></div>
      <ul className="va-list">{items.map(item => <li key={item.id}>
        <div className="va-entry"><button type="button" className="va-play" disabled={locked} aria-label={`${preview?.id === item.id ? 'Закрыть' : 'Смотреть'}: ${item.name}`} aria-expanded={preview?.id === item.id} onClick={() => play(item)}>
          <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">{preview?.id === item.id ? <rect x="6" y="6" width="12" height="12" rx="1"/> : <path d="m7 3 14 9-14 9z"/>}</svg>
        </button><div className="va-info"><strong>{item.name}</strong><div className="va-meta"><span aria-label="Длительность">{clock(item.duration)}</span><span>{bytes(item.size)}</span><time dateTime={new Date(item.savedAt).toISOString()}>{date.format(item.savedAt)}</time></div></div>
        <div className="va-actions"><button type="button" disabled={locked} aria-label={`Скачать: ${item.name}`} onClick={() => download(item)}>Скачать</button><button type="button" disabled={locked} aria-label={`Удалить копию: ${item.name}`} onClick={() => remove(item)}>Удалить копию</button></div></div>
        {preview?.id === item.id && <video key={preview.url} controls playsInline autoPlay src={preview.url} aria-label={item.name} onError={() => { if (previewUrl.current === preview.url) { closePreview(); setError('Не удалось воспроизвести видео. Скачай файл и открой его в другом плеере.'); } }}/>}
      </li>)}</ul></>)}
    <p className="va-storage">Очистка данных сайта удалит архив. Важные ролики скачай на устройство.</p>
  </section>;
}
