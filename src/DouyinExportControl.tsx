import {DOUYIN_LOGO_OPACITY} from './douyin-profile';

export function DouyinExportControl({enabled,onChange}:{enabled:boolean;onChange:(enabled:boolean)=>void}){
  return <div className="brand-controls">
    <label className="brand-enable"><input type="checkbox" checked={enabled} onChange={event=>onChange(event.target.checked)}/><span>
      <strong>Douyin → TikTok</strong><small>Дополнительные эффекты, не нужны для публикации</small>
    </span></label>
    {enabled&&<p className="micro-note">В MP4: зум 1,04×, скорость видео и звука +2,5%, лёгкая цветокоррекция и зерно. Первые 0,3 с — плавное появление из чёрного. Водяной знак hsoftt — {DOUYIN_LOGO_OPACITY*100}%. Исходные теги не копируются.</p>}
  </div>;
}
