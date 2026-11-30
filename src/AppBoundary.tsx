import {Component,type ReactNode} from 'react';

type Props={children:ReactNode};
type State={error:string|null};
/** A local render failure must never turn into a blank page or a storage reset. */
export default class AppBoundary extends Component<Props,State>{
  state:State={error:null};
  static getDerivedStateFromError(error:unknown):State{return{error:error instanceof Error?error.message:String(error)}}
  render(){
    if(this.state.error===null)return this.props.children;
    return <main className="app-recovery" role="alert"><div className="app-recovery-mark">H</div><h1>Редактор не смог продолжить</h1><p>Перезагрузи страницу и восстанови сохранённый проект. Исходные файлы на устройстве и библиотека звуков не очищались.</p><button className="primary" onClick={()=>location.reload()}>Перезагрузить редактор</button><details><summary>Технические подробности</summary><pre>{this.state.error}</pre></details><p className="micro-note">Если ошибка повторяется, попробуй другой браузер или офлайн-копию. Не очищай данные сайта без резервной копии своих звуков.</p><a href="https://github.com/Jitteryy/hitori-cut/releases/latest/download/hitori-cut-offline.zip">Скачать офлайн-версию</a></main>;
  }
}
