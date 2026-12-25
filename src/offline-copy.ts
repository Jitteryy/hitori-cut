/** Waits until the browser has saved the offline copy. As long as files keep coming there is no reason to give up on a slow line. The browser itself
 * ends every installation after five minutes; the next one keeps what has been saved by then. Only a whole file is reported, and the largest one,
 * 32 MB, may take all of these minutes, so silence means nothing before they are over. */
export function copySaved(worker: Pick<ServiceWorker, 'state' | 'addEventListener' | 'removeEventListener'>, messages: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>, quiet = 330_000): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (problem?: string) => {
      clearTimeout(timer); worker.removeEventListener('statechange', changed); messages.removeEventListener('message', came);
      if (problem) reject(new Error(problem)); else resolve();
    };
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => end('Загрузка остановилась. Нажми ещё раз при стабильном интернете: продолжу с того же места.'), quiet); };
    const came = (event: Event) => { if ((event as MessageEvent).data?.type === 'offline-progress') wait(); };
    const changed = () => {
      if (worker.state === 'activated') end();
      else if (worker.state === 'redundant') end('Офлайн-версия не сохранилась. Проверь свободное место и интернет, потом нажми ещё раз: продолжу с того же места.');
    };
    worker.addEventListener('statechange', changed); messages.addEventListener('message', came);
    wait(); changed();
  });
}
