import {useState} from 'react';

export function useTheme():[boolean,()=>void]{
  const [night,setNight]=useState(()=>document.documentElement.dataset.theme!=='day');
  return [night,()=>{
    const theme=night?'day':'night';
    document.documentElement.dataset.theme=theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',night?'#f0f0f2':'#131314');
    setNight(!night);
    try{localStorage.setItem('hitori-cut:theme',theme);}catch{/* Only not remembered. */}
  }];
}
