import {SOUND_LIBRARY_LIMITS} from './sound-library';

// Inspect the browser's supported audio formats without decoding the entire recording.
export async function readSoundDuration(file:File,signal?:AbortSignal):Promise<number>{
  if(signal?.aborted)throw new DOMException('Отменено','AbortError');
  if(!file.size)throw new Error('Аудиофайл пустой.');
  if(file.size>SOUND_LIBRARY_LIMITS.fileBytes)throw new Error('Звук больше 150 МБ. Выбери MP3 или сократи WAV.');
  if(!file.type.startsWith('audio/')&&!/\.(mp3|wav|m4a|ogg|opus|aac|flac)$/i.test(file.name))throw new Error('Нужен аудиофайл: MP3, WAV, M4A, OGG, AAC или FLAC.');
  const url=URL.createObjectURL(file),audio=document.createElement('audio');audio.preload='metadata';
  try{return await new Promise((resolve,reject)=>{
    const cleanup=()=>{clearTimeout(timer);audio.onloadedmetadata=null;audio.onerror=null;signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();reject(new DOMException('Отменено','AbortError'));};
    const timer=setTimeout(()=>{cleanup();reject(new Error('Не удалось прочитать звук за 15 секунд. Попробуй MP3 или WAV.'));},15000);
    signal?.addEventListener('abort',abort,{once:true});
    audio.onloadedmetadata=()=>{const duration=audio.duration;cleanup();if(!Number.isFinite(duration)||duration<=0)reject(new Error('Не удалось определить длину звука.'));else if(duration>SOUND_LIBRARY_LIMITS.duration)reject(new Error('Звук длиннее часа. Сначала сократи файл.'));else resolve(duration);};
    audio.onerror=()=>{cleanup();reject(new Error('Этот звук не поддерживается браузером. Попробуй MP3, M4A или WAV.'));};
    audio.src=url;
  });}finally{audio.removeAttribute('src');audio.load();URL.revokeObjectURL(url);}
}
