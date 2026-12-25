import type {EditSettings} from './contracts';
import {BRAND_LOGO_PATH,DEFAULT_LOGO_OPACITY,brandGeometry,logoOpacity} from './branding';
import {getOutputDimensions} from './render';
import {Slider,Toggle} from './StudioControls';

type Props={settings:EditSettings};
export function BrandPreview({settings}:Props){
  const alpha=logoOpacity(settings.logoOpacity);if(!alpha)return null;
  const {width,height}=getOutputDimensions(settings),box=brandGeometry(width,height,settings.logoY);
  return <img className="brand-preview" src={import.meta.env.BASE_URL+BRAND_LOGO_PATH} alt="hsoftt с иконкой Telegram" draggable={false} style={{left:box.x/width*100+'%',top:box.y/height*100+'%',width:box.width/width*100+'%',height:box.height/height*100+'%',opacity:alpha}}/>;
}
export function BrandControls({settings,onChange}:Props&{onChange:(patch:Partial<EditSettings>)=>void}){
  const alpha=logoOpacity(settings.logoOpacity);
  return <section className="brand-controls">
    <Toggle name="Логотип hsoftt" note={settings.format==='vertical'?'Справа, чуть выше низа, на всём видео':'Справа внизу, на всём видео'} on={alpha>0} onChange={on=>onChange({logoOpacity:on?DEFAULT_LOGO_OPACITY:0})}/>
    {alpha>0&&<Slider name="Заметность логотипа" said={Math.round(alpha*100)+'%'} min={0} max={1} step={.05} value={alpha} onChange={logoOpacity=>onChange({logoOpacity})}/>}
  </section>;
}
