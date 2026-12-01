import type {SubtitleWord} from './subtitles';

const RATE = 16000;
// Clips can start mid-onset or end without any room tone. Supply context at
// both edges for the acoustic encoder; these samples are not on the timeline.
const PAD_SECONDS = .24, PAD = Math.round(RATE * PAD_SECONDS);
export function sourceWordTimes(words:SubtitleWord[],duration:number):SubtitleWord[] {
  return words.flatMap(w=>{
    const start=Math.max(0,w.start-PAD_SECONDS), end=Math.min(duration,w.end-PAD_SECONDS);
    return end>start?[{text:w.text,start,end}]:[];
  });
}

/** Decode only on-device; transfer mono PCM to a disposable inference worker.
 * CTC times are relative to the original voice file, before timeline trimming. */
export async function transcribeVoice(file: File, signal: AbortSignal, progress: (message: string) => void): Promise<SubtitleWord[]> {
  signal.throwIfAborted();
  let worker: Worker | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop!: (reason: Error) => void;
  const interrupted = new Promise<never>((_,reject) => {stop=reject;});
  const abort = () => stop(new DOMException('Распознавание отменено.', 'AbortError'));
  signal.addEventListener('abort',abort,{once:true});
  const watchdog = () => {
    clearTimeout(timer);
    timer=setTimeout(() => stop(new Error('Распознавание не отвечает. Повторите попытку.')),300_000);
  };
  try {
    progress('Декодирование аудио…');
    const decode = async () => {
      const context = new OfflineAudioContext(1,1,RATE);
      const bytes = await file.arrayBuffer();
      signal.throwIfAborted();
      const audio = await context.decodeAudioData(bytes);
      signal.throwIfAborted();
      if (audio.duration>3600) throw new Error('Для субтитров выберите аудио не длиннее часа.');
      const mono = new Float32Array(audio.length+2*PAD);
      const channels = Array.from({length:audio.numberOfChannels}, (_,i) => audio.getChannelData(i));
      // Limit each main-thread task. Browser decoding itself has no abort API.
      for (let at=0; at<audio.length; at+=262144) {
        signal.throwIfAborted();
        const end=Math.min(at+262144,audio.length);
        for (const channel of channels) for(let i=at;i<end;i++) mono[i+PAD]+=channel[i]/channels.length;
        if (end<audio.length) await new Promise(r => setTimeout(r,0));
      }
      return mono;
    };
    const pcm = await Promise.race([decode(),interrupted]);
    const duration=(pcm.length-2*PAD)/RATE;
    signal.throwIfAborted();
    progress('Запуск локального распознавания…');
    worker = new Worker(new URL('./transcribe.worker.ts',import.meta.url),{type:'module'});
    const active=worker;
    const result = new Promise<SubtitleWord[]>((resolve,reject) => {
      active.onerror=e=>reject(new Error(e.message || 'Ошибка запуска GigaAM.'));
      active.onmessageerror=()=>reject(new Error('Не удалось прочитать ответ GigaAM.'));
      active.onmessage=({data})=>{
        if (data.type==='status') {watchdog();progress(data.message);}
        else if (data.type==='done') resolve(data.words);
        else reject(new Error(data.message || 'Ошибка распознавания GigaAM.'));
      };
      active.postMessage(pcm,[pcm.buffer]);
    });
    watchdog();
    const words = await Promise.race([result,interrupted]);
    signal.throwIfAborted();
    progress('Распознавание завершено.');
    return sourceWordTimes(words,duration);
  } finally {
    clearTimeout(timer);
    worker?.terminate(); // interrupts WASM initialization, inference and pending fetches
    signal.removeEventListener('abort',abort);
  }
}
