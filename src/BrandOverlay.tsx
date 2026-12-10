import type {EditSettings} from './contracts';
import {BRAND_LOGO_PATH,DEFAULT_LOGO_OPACITY,brandGeometry,logoOpacity} from './branding';
import {getOutputDimensions} from './render';
import './branding.css';

type Props={settings:EditSettings};
export function BrandPreview({settings}:Props){
  const alpha=logoOpacity(settings.logoOpacity);if(!alpha)return null;
  const {width,height}=getOutputDimensions(settings),box=brandGeometry(width,height);
  return <img className="brand-preview" src={import.meta.env.BASE_URL+BRAND_LOGO_PATH} alt="hsoftt с иконкой Telegram" draggable={false} style={{left:box.x/width*100+'%',top:box.y/height*100+'%',width:box.width/width*100+'%',height:box.height/height*100+'%',opacity:alpha}}/>;
}
export function BrandControls({settings,onChange}:Props&{onChange:(patch:Partial<EditSettings>)=>void}){
  const alpha=logoOpacity(settings.logoOpacity);
  return <div className="brand-controls"><label className="brand-enable"><input type="checkbox" checked={alpha>0} onChange={event=>onChange({logoOpacity:event.target.checked?DEFAULT_LOGO_OPACITY:0})}/><span><strong>Логотип hsoftt</strong><small>Telegram · {settings.format==='vertical'?'маленький, справа чуть выше низа':'справа внизу'} · на всём видео</small></span></label>{alpha>0&&<label className="slider-label">Заметность логотипа <span>{Math.round(alpha*100)}%</span><input type="range" min="0" max="1" step=".05" value={alpha} onChange={event=>onChange({logoOpacity:Number(event.target.value)})}/></label>}</div>;
}
