import {fragmentToken, incomingPack, restoreLocalPack, senderOrigin} from './local-sound-pack';

import {boundedBackup, localRequest, trustedNavigation} from './local-sound-transfer';

const token = fragmentToken(location.hash);
const button = document.querySelector<HTMLButtonElement>('#receive')!;
const status = document.querySelector<HTMLElement>('#status')!;
let opened: Window | null = null;
let timer: number | undefined;
button.disabled = !token;
if (!token) status.textContent = 'Открой полную ссылку из программы отправки.';

async function importBackup(backup: Blob | null) {
  const result = {type: 'hitori-local-sound-pack-result-v1', token};
  try {
    status.textContent = 'Проверяю набор и добавляю новые звуки…';
    if (!backup) throw new Error('Invalid pack');
    const counts = await restoreLocalPack(backup);
    status.textContent = `Готово. Добавлено: ${counts.added}. Пропущено повторов: ${counts.duplicates}.`;
    return {...result, ok: true, ...counts};
  } catch {
    status.textContent = 'Не удалось завершить импорт. Проверь набор и свободное место, затем повтори попытку. Уже сохранённые звуки останутся в библиотеке.';
    return {...result, ok: false, message: 'Import failed.'};
  }
}

async function automaticImport(packToken: string) {
  button.disabled = true;
  status.textContent = 'Получаю набор из программы отправки…';
  try {
    const response = await fetch(`${senderOrigin}/backup/${packToken}`, {...localRequest, signal:AbortSignal.timeout(120_000)});
    const result = await importBackup(await boundedBackup(response));
    try {
      const receipt = await fetch(`${senderOrigin}/result/${packToken}`, {...localRequest, method:'POST',
        signal:AbortSignal.timeout(10_000), headers:{'Content-Type':'application/json'}, body:JSON.stringify(result)});
      if (!receipt.ok) throw new Error('Receipt failed');
    } catch { status.textContent += ' Программа отправки не получила подтверждение.'; }
  } catch {
    status.textContent = 'Не удалось получить набор автоматически. Нажми «Импортировать набор», чтобы открыть окно отправки.';
  } finally { button.disabled = false; }
}

if (token && trustedNavigation(document.referrer, window.top === window.self)) void automaticImport(token);

button.addEventListener('click', event => {
  if (!event.isTrusted || !token || button.disabled) return;
  opened = window.open(`${senderOrigin}/pack/${token}`, '_blank');
  if (!opened) {
    status.textContent = 'Браузер заблокировал окно отправки. Разреши всплывающие окна для этой страницы и повтори импорт.';
    return;
  }
  button.disabled = true;
  status.textContent = 'Ожидаю набор из окна отправки…';
  const deadline = Date.now() + 120_000;
  timer = window.setInterval(() => {
    if (!opened?.closed && Date.now() < deadline) return;
    clearInterval(timer);
    opened = null;
    button.disabled = false;
    status.textContent = 'Набор не получен. Проверь, что программа отправки запущена, и повтори импорт.';
  }, 1000);
});

window.addEventListener('message', async event => {
  const sender = opened;
  const pack = incomingPack(event, sender, token);
  if (!sender || !pack) return;
  opened = null; // Consume the attempt synchronously, before parsing or writing.
  clearInterval(timer);
  try {
    sender.postMessage(await importBackup(pack.backup), senderOrigin);
  } finally {
    button.disabled = false;
  }
});
