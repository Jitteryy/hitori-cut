/* Local-only mono PCM capture. The connected output is always silent. */
class VoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.limit = Math.floor(sampleRate * 60);
    this.frames = 0;
    this.block = new Float32Array(4096);
    this.used = 0;
    this.done = false;
    this.port.onmessage = event => { if (event.data?.type === 'stop') this.finish(); };
  }
  flush() {
    if (!this.used) return;
    const samples = this.block.slice(0, this.used);
    this.port.postMessage({ type: 'chunk', samples }, [samples.buffer]);
    this.used = 0;
  }
  finish() {
    if (this.done) return;
    this.done = true;
    this.flush();
    this.port.postMessage({ type: 'done' });
  }
  process(inputs, outputs) {
    for (const output of outputs) for (const channel of output) channel.fill(0);
    if (this.done) return false;
    const channels = inputs[0];
    if (!channels?.length) return true;
    const count = Math.min(channels[0].length, this.limit - this.frames);
    for (let i = 0; i < count; i++) {
      let mono = 0;
      for (const channel of channels) mono += channel[i] || 0;
      this.block[this.used++] = mono / channels.length;
      this.frames++;
      if (this.used === this.block.length) this.flush();
    }
    if (this.frames >= this.limit) this.finish();
    return !this.done;
  }
}
registerProcessor('voice-capture', VoiceCaptureProcessor);
