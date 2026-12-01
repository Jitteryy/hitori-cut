import type {EditSettings} from './contracts';

export const DOUYIN_SPEED = 1.025;
export const DOUYIN_LOGO_OPACITY = .45;

/** Keep the editor's regular logo preference intact when switching export profiles. */
export function withDouyinBrand(settings:EditSettings):EditSettings {
  return settings.douyinExport && settings.logoOpacity!==DOUYIN_LOGO_OPACITY
    ? {...settings,logoOpacity:DOUYIN_LOGO_OPACITY} : settings;
}
