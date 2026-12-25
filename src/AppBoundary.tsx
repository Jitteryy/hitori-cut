import {Component,type ReactNode} from 'react';

type Props={children:ReactNode};
type State={error:string|null};
/** A local render failure must never turn into a blank page or a storage reset. */
export default class AppBoundary extends Component<Props,State>{
  state:State={error:null};
  static getDerivedStateFromError(error:unknown):State{return{error:error instanceof Error?error.message:String(error)}}
  render(){
    if(this.state.error===null)return this.props.children;
    return <main className="app-recovery" role="alert"><h1>Редактор не смог продолжить</h1><p>Перезагрузи страницу и открой сохранённый проект. Файлы на устройстве и библиотека звуков не очищались.</p>
      <div><button className="btn solid" onClick={()=>location.reload()}>Перезагрузить редактор</button><a className="btn" href="https://github.com/Jitteryy/hitori-cut/releases/latest/download/hitori-cut-offline.zip">Скачать офлайн-версию</a></div>
      <small>Если ошибка повторяется, попробуй другой браузер. Не очищай данные сайта, пока не сохранишь копию звуков.</small>
      <details><summary className="text-button">Технические подробности</summary><pre>{this.state.error}</pre></details></main>;
  }
}
