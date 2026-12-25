export const VOICE_MAX_SECONDS = 60;
export const VOICE_MAX_SAMPLE_RATE = 48000;
export const VOICE_MAX_PCM_BYTES = VOICE_MAX_SECONDS * VOICE_MAX_SAMPLE_RATE * 4;

export function validateVoiceSampleRate(sampleRate:number):void {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > VOICE_MAX_SAMPLE_RATE)
    throw new Error('Неподдерживаемая частота микрофона. Нужна частота от 8 до 48 кГц.');
}

/** Bounded mono PCM. Oversized final chunks are trimmed before retaining them. */
export class VoicePcmBuffer {
  private chunks:Float32Array[] = [];
  private count = 0;
  readonly maxFrames:number;
  constructor(readonly sampleRate:number) {
    validateVoiceSampleRate(sampleRate);
    this.maxFrames = sampleRate * VOICE_MAX_SECONDS;
  }
  get frames(){return this.count;}
  get duration(){return this.count / this.sampleRate;}
  get byteLength(){return this.count * 4;}
  get full(){return this.count === this.maxFrames;}
  append(chunk:Float32Array):number {
    if (!(chunk instanceof Float32Array)) throw new Error('Некорректные данные микрофона.');
    const length = Math.min(chunk.length, this.maxFrames - this.count);
    let peak = 0;
    for (let i = 0; i < length; i++) {
      if (!Number.isFinite(chunk[i])) throw new Error('Микрофон вернул некорректный звук.');
      peak = Math.max(peak, Math.abs(chunk[i]));
    }
    if (length) {
      // Copy only the accepted range: a view must not retain an oversized backing buffer.
      this.chunks.push(chunk.slice(0, length));
      this.count += length;
    }
    return Math.min(1, peak);
  }
  clear(){this.chunks = [];this.count = 0;}
  encodeWav():ArrayBuffer {
    if (!this.count) throw new Error('Запись пустая. Запиши хотя бы секунду речи.');
    const buffer = new ArrayBuffer(44 + this.count * 2);
    const view = new DataView(buffer);
    const text = (offset:number, value:string)=>{for(let i=0;i<value.length;i++)view.setUint8(offset+i,value.charCodeAt(i));};
    text(0,'RIFF');view.setUint32(4,buffer.byteLength-8,true);text(8,'WAVE');
    text(12,'fmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
    view.setUint32(24,this.sampleRate,true);view.setUint32(28,this.sampleRate*2,true);
    view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,this.count*2,true);
    let offset=44;
    for(const chunk of this.chunks)for(const value of chunk){
      const sample=Math.max(-1,Math.min(1,value));
      view.setInt16(offset,Math.round(sample*(sample<0?32768:32767)),true);offset+=2;
    }
    return buffer;
  }
}

export type VoiceRecording = {wav:ArrayBuffer;duration:number;sampleRate:number;/** The microphone broke off before anybody pressed stop. */ cut?:true};
export type VoiceCaptureEnvironment = {
  getUserMedia:()=>Promise<MediaStream>;
  createContext:()=>AudioContext;
  createNode:(context:AudioContext)=>AudioWorkletNode;
};
export type VoiceCaptureOptions = {
  workletUrl:string;
  onStarted:()=>void;
  onProgress:(duration:number,peak:number)=>void;
  onComplete:(recording:VoiceRecording)=>void;
  onError:(error:Error)=>void;
  environment?:VoiceCaptureEnvironment;
};

export function voiceErrorMessage(error:unknown):string {
  const name=error instanceof Error?error.name:'';
  if(name==='NotAllowedError'||name==='SecurityError')return 'Нет доступа к микрофону. Разреши его в настройках сайта и попробуй снова.';
  if(name==='NotFoundError'||name==='DevicesNotFoundError')return 'Микрофон не найден. Подключи его и попробуй снова.';
  if(name==='NotReadableError'||name==='TrackStartError')return 'Микрофон занят или недоступен. Закрой другие приложения с записью.';
  return 'Не удалось записать микрофон. Проверь его подключение и разрешение сайта, затем попробуй снова.';
}

/** One-use session. Cancel is synchronous and invalidates every pending async step. */
export class VoiceCapture {
  private live=true;
  private stopping=false;
  private cut=false;
  private context:AudioContext|null=null;
  private stream:MediaStream|null=null;
  private source:MediaStreamAudioSourceNode|null=null;
  private node:AudioWorkletNode|null=null;
  private silent:GainNode|null=null;
  private pcm:VoicePcmBuffer|null=null;
  private cutoff:ReturnType<typeof setTimeout>|undefined;
  private flushTimeout:ReturnType<typeof setTimeout>|undefined;
  constructor(private options:VoiceCaptureOptions){}
  async start():Promise<void> {
    if(!this.live||this.context)return;
    try {
      const env=this.options.environment??{
        getUserMedia:()=>{
          if(!globalThis.isSecureContext||!navigator.mediaDevices?.getUserMedia)
            throw new Error('Микрофон доступен только через HTTPS или localhost в современном браузере.');
          return navigator.mediaDevices.getUserMedia({audio:{channelCount:1},video:false});
        },
        createContext:()=>new AudioContext({sampleRate:48000}),
        createNode:(context:AudioContext)=>new AudioWorkletNode(context,'voice-capture',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{maxSeconds:VOICE_MAX_SECONDS}}),
      };
      const context=env.createContext();this.context=context;
      // Resume during the explicit click, before awaiting the permission prompt.
      const resumed=context.resume();void resumed.catch(()=>{});
      const stream=await env.getUserMedia();
      if(!this.live){stream.getTracks().forEach(track=>track.stop());return;}
      this.stream=stream;
      await resumed;
      if(!this.live)return;
      if(!context.audioWorklet)throw new Error('AudioWorklet недоступен в этом браузере.');
      this.pcm=new VoicePcmBuffer(context.sampleRate);
      await context.audioWorklet.addModule(this.options.workletUrl);
      if(!this.live)return;
      const node=env.createNode(context);this.node=node;
      node.port.onmessage=(event:MessageEvent)=>{
        if(!this.live)return;
        try {
          const data=event.data;
          if(data?.type==='chunk'){
            const peak=this.pcm!.append(data.samples);
            this.options.onProgress(this.pcm!.duration,peak);
            if(this.pcm!.full)this.finish();
          }else if(data?.type==='done')this.finish();
        }catch(error){this.broke(error);}
      };
      node.onprocessorerror=()=>this.broke(new Error('Не удалось обработать звук микрофона. Попробуй записать снова.'));
      const source=context.createMediaStreamSource(stream);this.source=source;
      const silent=context.createGain();this.silent=silent;silent.gain.value=0;
      source.connect(node);node.connect(silent);silent.connect(context.destination);
      for(const track of stream.getTracks())track.onended=()=>this.broke(new Error('Микрофон отключён. Подключи его и запиши снова.'));
      this.cutoff=setTimeout(()=>this.stop(),VOICE_MAX_SECONDS*1000);
      this.options.onStarted();
    }catch(error){this.fail(error);}
  }
  stop():void {
    if(!this.live||this.stopping)return;
    if(!this.node){this.cancel();return;}
    this.stopping=true;
    clearTimeout(this.cutoff);
    // Release the physical microphone immediately; allow the worklet to flush its last block.
    this.stream?.getTracks().forEach(track=>{track.onended=null;track.stop();});
    try{this.source?.disconnect();}catch{}
    this.flushTimeout=setTimeout(()=>this.finish(),300);
    try{this.node.port.postMessage({type:'stop'});}catch{this.finish();}
  }
  cancel():void {
    if(!this.live)return;
    this.live=false;this.cleanup();this.pcm?.clear();this.pcm=null;
  }
  private finish():void {
    if(!this.live)return;
    try{
      const pcm=this.pcm!;
      const recording:VoiceRecording={wav:pcm.encodeWav(),duration:pcm.duration,sampleRate:pcm.sampleRate,...(this.cut?{cut:true}:{})};
      this.live=false;this.cleanup();pcm.clear();this.pcm=null;
      this.options.onComplete(recording);
    }catch(error){this.fail(error);}
  }
  /** The recording cannot go on. What has been said until now is handed out as after a stop, only an empty one is an error. */
  private broke(error:unknown):void {
    if(!this.live||this.stopping)return;
    if(!this.pcm?.frames){this.fail(error);return;}
    this.cut=true;this.stop();
  }
  private fail(error:unknown):void {
    if(!this.live)return;
    this.live=false;this.cleanup();this.pcm?.clear();this.pcm=null;
    const named=error instanceof Error&&['NotAllowedError','SecurityError','NotFoundError','DevicesNotFoundError','NotReadableError','TrackStartError'].includes(error.name);
    this.options.onError(new Error(named?voiceErrorMessage(error):error instanceof Error&&/[А-Яа-яЁё]/.test(error.message)?error.message:voiceErrorMessage(error)));
  }
  private cleanup():void {
    clearTimeout(this.cutoff);clearTimeout(this.flushTimeout);
    if(this.node){this.node.port.onmessage=null;this.node.onprocessorerror=null;try{this.node.port.close();}catch{}}
    for(const item of [this.source,this.node,this.silent])try{item?.disconnect();}catch{}
    this.stream?.getTracks().forEach(track=>{track.onended=null;track.stop();});
    if(this.context&&this.context.state!=='closed')void this.context.close().catch(()=>{});
    this.stream=null;this.source=null;this.node=null;this.silent=null;this.context=null;
  }
}
