import {useState} from 'react';

export function ThemeSwitch(){
  const [night,setNight]=useState(()=>document.documentElement.dataset.theme==='night');
  function toggle(){
    const theme=night?'day':'night';
    document.documentElement.dataset.theme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',night?'#ffffff':'#101116');
    setNight(!night);
    try{localStorage.setItem('hitori-cut:theme',theme);}catch{/* Session-only theme if storage is unavailable. */}
  }
  const action=night?'Включить светлую тему':'Включить тёмную тему';
  return <button className="theme-switch" type="button" title={action} aria-label={action} onClick={toggle}>
    <svg key={String(night)} aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      {night?<><circle cx="12" cy="12" r="4"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6M18.4 18.4 20 20M4 20l1.6-1.6M18.4 5.6 20 4"/></>:<path d="M21 14A9.2 9.2 0 0 1 10 3 9.2 9.2 0 1 0 21 14Z"/>}
    </svg>
  </button>;
}
