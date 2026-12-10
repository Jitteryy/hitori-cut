import type { EditSettings, MusicSource, Segment, VideoSource } from './contracts';
import { validateSegments } from './planner';
import {editedOutputIssue} from './edited-timing';
import {audioLength, audioRanges} from './audio-timeline';
import {nativeFrameCount} from './native-video-quality';
import {validateEditedVideo,validateFullVideo} from './full-video';

export type PresetId = 'shorts' | 'youtube' | 'quick';
export type OutputPreset = { id: PresetId; name: string; description: string; patch: Partial<EditSettings> };
export type MontageCheck = { id: string; kind: 'error' | 'warning' | 'info'; message: string };

/** Output choices only: never overwrite the user's music, mix, BPM or length. */
export const PRESETS: OutputPreset[] = [
  { id: 'shorts', name: 'TikTok / Shorts · 9:16', description: '1080p · 60 кадров/с · весь кадр, логотип по твоей настройке', patch: { format: 'vertical', resolution: 1080, fps: 60, fit: 'blur' } },
  { id: 'youtube', name: 'YouTube · 16:9', description: '1080p · 60 кадров/с · весь кадр без обрезки', patch: { format: 'landscape', resolution: 1080, fps: 60, fit: 'contain' } },
  { id: 'quick', name: 'Быстрый экспорт', description: '720p · 30 кадров/с · вертикальный кадр с размытым фоном', patch: { format: 'vertical', resolution: 720, fps: 30, fit: 'blur' } },
];

export function applyPreset(settings: EditSettings, id: PresetId): EditSettings {
  return { ...settings, ...PRESETS.find(preset => preset.id === id)?.patch };
}

/** Scores rank editing opportunities, not confirmed kills. Ties keep their original order. */
export function strongOpening(segments: Segment[]): Segment[] {
  const hasManual = segments.some(segment => segment.reason === 'manual');
  let bestIndex = -1;
  let bestScore = -Infinity;
  segments.forEach((segment, index) => {
    if (hasManual ? segment.reason !== 'manual' : !['audio', 'motion'].includes(segment.reason)) return;
    // A malformed manual mark still takes precedence, but never outranks a finite manual score.
    if (!hasManual && !Number.isFinite(segment.score)) return;
    const score = Number.isFinite(segment.score) ? segment.score : -Infinity;
    if (bestIndex < 0 || score > bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  });
  if (bestIndex <= 0) return [...segments];
  return [segments[bestIndex], ...segments.slice(0, bestIndex), ...segments.slice(bestIndex + 1)];
}

const SEGMENT_MESSAGES: Record<string, string> = {
  'Video source IDs must be unique': 'Добавьте записи заново: идентификаторы исходников повторяются.',
  'The montage has no clips': 'Соберите монтаж или добавьте фрагменты вручную.',
  'A clip refers to a missing source video': 'Верните исходную запись для фрагмента или удалите его.',
  'A source video has an invalid duration': 'Перезагрузите запись: не удалось определить её длительность.',
  'Clip IDs must be unique': 'Пересоберите монтаж: идентификаторы фрагментов повторяются.',
  'Clip times must be finite and positive': 'Проверьте начало и длительность фрагментов.',
  'A clip extends past the end of its source': 'Укоротите фрагмент, выходящий за конец записи.',
  'A clip has invalid analysis data': 'Пересоберите монтаж: данные оценки фрагмента некорректны.',
  'Clips reuse overlapping footage from the same source': 'Уберите пересечение фрагментов одной записи.',
};
const EPSILON = 0.001;
const validDuration = (value: number) => Number.isFinite(value) && value > 0;
// Inspect metadata only. Do not read, decode or allocate a copy of the media.
const localFile = (file: File | null | undefined) => !!file && Number.isSafeInteger(file.size) && file.size > 0 && typeof file.arrayBuffer === 'function';

/** Advisory preflight, not a replacement for the encoder's authoritative validation. */
export function inspectMontage(sources: VideoSource[], segments: Segment[], music: MusicSource | null, settings: EditSettings,
  {endWithVideo = false}: {endWithVideo?: boolean} = {}): MontageCheck[] {
  const checks: MontageCheck[] = [];
  const add = (id: string, kind: MontageCheck['kind'], message: string) => checks.push({ id, kind, message });
  if (!sources.length) add('missing-video', 'error', 'Добавьте хотя бы одну запись игры.');
  if (sources.some(source => !localFile(source.file))) add('video-files', 'error', 'Выберите локальные видеофайлы заново: часть файлов недоступна или пуста.');

  const full=settings.keepFullVideo===true;
  const edited=full&&settings.videoCuts===true;
  const segmentError = full?(edited?validateEditedVideo:validateFullVideo)(sources,segments):validateSegments(sources, segments);
  if (segmentError) add('segments', 'error', full?(/[А-Яа-яЁё]/.test(segmentError)?segmentError:'Нужны полные записи от начала до конца, в порядке добавления. Суммарно не более 5 минут.'):SEGMENT_MESSAGES[segmentError] ?? 'Проверьте фрагменты или соберите монтаж заново.');
  if (!full&&(!Number.isFinite(settings.duration) || settings.duration < 20 || settings.duration > 30)) {
    add('target-duration', 'error', 'Выберите длительность от 20 до 30 секунд.');
  }
  const total = segments.reduce((sum, segment) => sum + segment.duration, 0);
  if (!full&&segments.length && (!Number.isFinite(total) || total < 20 - EPSILON || total > 30 + EPSILON)) {
    add('selected-duration', 'error', 'Суммарная длительность фрагментов должна быть 20–30 секунд.');
  }
  // A manual 20–30s selection is exportable independently of the automatic target.
  if (!full&&!segments.length && sources.length && sources.every(source => validDuration(source.duration)) && new Set(sources.map(source => source.id)).size === sources.length) {
    const available = sources.reduce((sum, source) => sum + source.duration, 0);
    if (validDuration(settings.duration) && available + EPSILON < settings.duration) {
      add('insufficient-footage', 'error', 'Для выбранной длительности не хватает уникального видео: добавьте запись или сократите монтаж.');
    }
  }

  let musicSeconds = 0;
  if (!music) {
    if (full && settings.musicRanges !== undefined) add('music-cuts-missing', 'error', 'Подключите аудиофайл, чтобы сохранить вырезки звука.');
    else add('missing-music', 'info', 'Добавьте музыку, если нужен музыкальный монтаж.');
  } else {
    if (!localFile(music.file)) add('music-file', 'error', 'Выберите локальный аудиофайл заново: файл недоступен или пуст.');
    if (!validDuration(music.duration)) add('music-duration', 'error', 'Перезагрузите музыку: не удалось определить её длительность.');
    if (!Number.isFinite(settings.musicStart) || settings.musicStart < 0) {
      add('music-offset', 'error', 'Укажите начало музыки не раньше нулевой секунды.');
    } else if (validDuration(music.duration)) {
      if ((!full || settings.musicRanges === undefined) && settings.musicStart >= music.duration) {
        add('music-offset', 'error', 'Сдвиньте начало музыки до конца аудиофайла.');
      } else {
        try {
          musicSeconds = full ? audioLength(audioRanges(music.duration, settings.musicStart, settings.musicRanges)) : music.duration - settings.musicStart;
          if (musicSeconds + EPSILON < total) add('music-short', 'warning', 'Музыка закончится раньше монтажа: сдвиньте начало или выберите более длинный трек.');
        } catch { add('music-ranges', 'error', 'Проверьте вырезки звука: границы должны находиться внутри выбранной дорожки.'); }
      }
    }
  }
  if (full && !segmentError && (settings.fps === 30 || settings.fps === 60)) {
    const videoSeconds = edited ? total : segments.reduce((sum, s) => sum + nativeFrameCount(s.duration, settings.fps), 0) / settings.fps;
    const issue = editedOutputIssue(videoSeconds, endWithVideo ? 0 : musicSeconds, settings.fps);
    if (issue) add('edited-output-budget', 'error', issue);
  }
  if(full&&!edited&&!segmentError)add('full-video','info','Все записи целиком, в порядке добавления: начало, середина и конец сохраняются.');
  if (!full&&segments.length && segments.every(segment => segment.reason === 'fallback')) {
    add('fallback-only', 'warning', 'Выбраны только резервные фрагменты. Просмотрите их и добавьте ручные метки нужных моментов.');
  }

  const selectedIds = new Set(segments.map(segment => segment.sourceId));
  const selectedSources = sources.filter(source => selectedIds.has(source.id));
  const dimensionsKnown = (source: VideoSource) => validDuration(source.width) && validDuration(source.height);
  if (selectedSources.some(source => !dimensionsKnown(source))) {
    add('source-resolution', 'warning', 'Размер части исходников неизвестен: перезагрузите запись перед оценкой чёткости.');
  }
  if ((settings.resolution === 720 || settings.resolution === 1080) && ['vertical', 'landscape'].includes(settings.format) && ['blur', 'contain', 'crop'].includes(settings.fit)) {
    const short = settings.resolution;
    const long = short === 720 ? 1280 : 1920;
    const width = settings.format === 'vertical' ? short : long;
    const height = settings.format === 'vertical' ? long : short;
    const upscale = selectedSources.some(source => {
      if (!dimensionsKnown(source)) return false;
      const ratios = [width / source.width, height / source.height];
      return (settings.fit === 'crop' ? Math.max(...ratios) : Math.min(...ratios)) > 1 + 0.00001;
    });
    if (settings.format === 'vertical' && settings.fit !== 'crop' && selectedSources.some(source =>
      dimensionsKnown(source) && width * source.height < height * source.width / 2)) {
      add('small-vertical-picture', 'warning', 'Чёткая часть кадра займёт меньше половины высоты. Попробуй «Заполнить экран» и проверь, что цель и HUD остались видны.');
    }
    if (upscale) add('upscale', 'warning', settings.resolution === 1080
      ? 'Часть кадров будет увеличена относительно исходника. Попробуйте 720p или режим без обрезки.'
      : 'Часть кадров будет увеличена относительно исходника. Выберите более чёткую запись или режим без обрезки.');
  }
  if (settings.fit === 'crop') {
    add('framing', 'warning', 'Обрезка убирает края кадра: проверьте HUD или выберите «Весь кадр».');
  } else if (settings.fit === 'blur' || settings.fit === 'contain') {
    add('framing', 'info', 'Весь исходный кадр остаётся видимым. Проверьте читаемость HUD в предпросмотре.');
  }
  if (settings.fps === 60) add('output-fps', 'info', '60 кадров/с — настройка экспорта; частота исходников здесь не измеряется.');
  return checks;
}
