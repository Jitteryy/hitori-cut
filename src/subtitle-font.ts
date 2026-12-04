export const SUBTITLE_FONT = '900 16px "Unbounded Captions"';
let loading: Promise<void> | undefined;

/** Canvas text doesn't trigger a CSS font download by itself. Use both local subsets
 * before painting frames, so Cyrillic looks identical in preview and export. */
export function loadSubtitleFont(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
  return loading ??= document.fonts.load(SUBTITLE_FONT, 'АаЯяЁё Aa09').then(faces => {
    if (faces.length !== 2) throw new Error('Не удалось загрузить шрифт субтитров.');
  }).catch(error => { loading = undefined; throw error; });
}
