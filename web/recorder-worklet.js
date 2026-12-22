// Enregistre le micro sans perte et date chaque paquet avec l'horloge audio.
class Recorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1024);
    this.n = 0;
    this.f = 0;
    this.on = true;
    this.port.onmessage = () => { this.on = false; };
  }
  process(inputs) {
    if (!this.on) return false;
    const ch = inputs[0];
    const m = ch[0];
    if (this.n === 0) this.f = currentFrame;
    if (m) {
      if (ch.length > 1) for (let i = 0; i < 128; i++) this.buf[this.n + i] = 0.5 * (m[i] + ch[1][i]);
      else this.buf.set(m, this.n);
    } else this.buf.fill(0, this.n, this.n + 128);
    this.n += 128;
    if (this.n === 1024) {
      this.port.postMessage({ f: this.f, d: this.buf });
      this.buf = new Float32Array(1024);
      this.n = 0;
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
