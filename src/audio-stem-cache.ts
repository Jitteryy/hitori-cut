import {decodePcmWav,validatePcm,MAX_PCM_BYTES,MAX_AUDIO_SECONDS} from './audio-clean-dsp';

/** Retained estimates may exceed 0dBFS while cancelling in the source. Never clip them to PCM16. */
export function encodeStemWav(channels:readonly Float32Array[],sampleRate:number):ArrayBuffer{
  const length=validatePcm(channels,sampleRate),count=channels.length;
  const buffer=new ArrayBuffer(44+length*count*4),v=new DataView(buffer);
  const text=(at:number,value:string)=>{for(let i=0;i<value.length;i++)v.setUint8(at+i,value.charCodeAt(i));};
  text(0,'RIFF');v.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');text(12,'fmt ');v.setUint32(16,16,true);
  v.setUint16(20,3,true);v.setUint16(22,count,true);v.setUint32(24,sampleRate,true);v.setUint32(28,sampleRate*count*4,true);
  v.setUint16(32,count*4,true);v.setUint16(34,32,true);text(36,'data');v.setUint32(40,length*count*4,true);
  for(let i=0,at=44;i<length;i++)for(const c of channels){if(!Number.isFinite(c[i]))throw new Error('Cannot cache nonfinite stem audio.');v.setFloat32(at,c[i],true);at+=4;}
  return buffer;
}

/** Reads strict cache Float32 WAV and legacy PCM16; rejects malformed shapes before allocation. */
export function decodeStemWav(buffer:ArrayBuffer):{channels:Float32Array[];sampleRate:number}{
  if(buffer.byteLength<44||buffer.byteLength>MAX_PCM_BYTES+65536)throw new Error('Invalid retained WAV size.');
  const v=new DataView(buffer),text=(at:number)=>String.fromCharCode(...new Uint8Array(buffer,at,4));
  if(text(0)!=='RIFF'||text(8)!=='WAVE'||v.getUint32(4,true)!==buffer.byteLength-8)throw new Error('Invalid retained WAV header.');
  let format=0,bits=0,count=0,rate=0,start=0,bytes=0,formats=0,dataChunks=0;
  for(let at=12;at<buffer.byteLength;){
    if(at+8>buffer.byteLength)throw new Error('Truncated retained WAV.');
    const size=v.getUint32(at+4,true),end=at+8+size;if(end+(size&1)>buffer.byteLength)throw new Error('Truncated retained WAV.');
    if(text(at)==='fmt '){
      if(++formats!==1||size<16)throw new Error('Invalid retained WAV format.');
      format=v.getUint16(at+8,true);count=v.getUint16(at+10,true);rate=v.getUint32(at+12,true);bits=v.getUint16(at+22,true);
      if(!((format===1&&bits===16)||(format===3&&bits===32))||![1,2].includes(count)||!Number.isInteger(rate)||rate<8000||rate>96000
        ||v.getUint16(at+20,true)!==count*bits/8||v.getUint32(at+16,true)!==rate*count*bits/8)throw new Error('Unsupported retained WAV format.');
    }else if(text(at)==='data'){dataChunks++;start=at+8;bytes=size;}
    at=end+(size&1);
  }
  if(formats!==1||dataChunks!==1||!bytes||bytes%(count*bits/8))throw new Error('Invalid retained WAV chunks.');
  if(format===1)return decodePcmWav(buffer);
  const length=bytes/(count*4);
  if(length/rate>MAX_AUDIO_SECONDS||length*count*4>MAX_PCM_BYTES)throw new Error('Retained audio exceeds cleanup limits.');
  const channels=Array.from({length:count},()=>new Float32Array(length));
  for(let i=0,at=start;i<length;i++)for(const c of channels){const n=v.getFloat32(at,true);if(!Number.isFinite(n))throw new Error('Nonfinite retained stem.');c[i]=n;at+=4;}
  return {channels,sampleRate:rate};
}
