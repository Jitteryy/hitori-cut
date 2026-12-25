export const SUBTITLE_FONT = '900 16px "Unbounded Captions"';
/** Canvas text doesn't trigger a CSS font download by itself. Use both local subsets
 * before painting frames, so Cyrillic looks identical in preview and export. */
function loader(font: string, problem: string): () => Promise<void> {
  let loading: Promise<void> | undefined;
  return () => {
    if (typeof document === 'undefined' || !document.fonts) return Promise.resolve();
    return loading ??= document.fonts.load(font, 'АаЯяЁё Aa09').then(faces => {
      if (faces.length < 2) throw new Error(problem);
    }).catch(error => { loading = undefined; throw error; });
  };
}
export const loadSubtitleFont = loader(SUBTITLE_FONT, 'Не удалось загрузить шрифт субтитров.');
/** The font of the pages, for the smaller lines of the invitation. */
export const loadTextFont = loader('800 16px Manrope', 'Не удалось загрузить шрифт призыва.');
