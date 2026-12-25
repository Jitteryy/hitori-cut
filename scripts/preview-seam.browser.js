// Browser smoke check: load a 6s fixture (2s blue, 2s red, 2s green at 30fps),
// delete [2,4] in the editor, then evaluate this script in the page.
(async () => {
  const video = document.querySelector('.preview-stage video');
  const seek = document.querySelector('.montage-transport input');
  const play = document.querySelector('.transport-toggle');
  if (!video || !seek || !play || video.controls || Math.abs(Number(seek.max)-4)>.05) throw Error('Expected 4s edited monitor without native transport');
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(seek,0); seek.dispatchEvent(new Event('input',{bubbles:true}));
  const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const colors=[];
  const paint=()=>{if(video.readyState<2)return;ctx.drawImage(video,0,0,1,1);const [r,g,b]=ctx.getImageData(0,0,1,1).data;const color=r>200?'red':g>160?'green':b>160?'blue':'other';if(colors.at(-1)!==color)colors.push(color);};
  const wait=condition=>new Promise((res,rej)=>{const until=performance.now()+12000;const tick=()=>{if(condition())return res();if(performance.now()>until)return rej(Error('Monitor timed out: '+seek.value+' '+colors));requestAnimationFrame(tick);};tick();});
  await wait(()=>!video.seeking&&Math.abs(video.currentTime)<.05);
  play.click();await wait(()=>!video.paused);
  await wait(()=>{paint();return play.getAttribute('aria-label')==='Смотреть монтаж'&&Number(seek.value)>3.9;});
  if(colors.join(',')!=='blue,green')throw Error('Unexpected displayed colors: '+colors);
  return {colors,elapsed:Number(seek.value),sourceEnd:video.currentTime};
})()
