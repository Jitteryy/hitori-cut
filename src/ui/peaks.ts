/** The outline of a sound: the loudest value of every column, 0 to 1. The files are short, so they are read here and not in a worker. */
const kept=new WeakMap<File,Promise<Float32Array>>();
const COLUMNS=1200;
export function peaksOf(file:File):Promise<Float32Array>{
  let known=kept.get(file);
  if(!known){
    known=(async()=>{
      const audio=await new OfflineAudioContext(1,1,22050).decodeAudioData(await file.arrayBuffer()),data=audio.getChannelData(0),peaks=new Float32Array(COLUMNS),step=data.length/COLUMNS;
      for(let i=0;i<COLUMNS;i++){
        let most=0;
        for(let k=Math.floor(i*step),end=Math.floor((i+1)*step);k<end;k++)most=Math.max(most,Math.abs(data[k]));
        peaks[i]=most;
      }
      return peaks;
    })();
    kept.set(file,known);known.catch(()=>kept.delete(file));
  }
  return known;
}
