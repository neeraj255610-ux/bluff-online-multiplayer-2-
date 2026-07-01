// Lightweight synthesized sound effects via WebAudio — zero external assets/cost.
type SoundName = 'deal' | 'play' | 'flip' | 'bluff' | 'victory' | 'defeat' | 'tap' | 'pass' | 'discard' | 'emoji' | 'chat';

class SoundManager {
  private ctx: AudioContext | null = null;
  private muted = localStorage.getItem('bluff_muted') === '1';

  private getCtx() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  isMuted() { return this.muted; }
  setMuted(m: boolean) { this.muted = m; localStorage.setItem('bluff_muted', m ? '1' : '0'); }

  private tone(freq: number, duration: number, type: OscillatorType = 'sine', gain = 0.08, delay = 0) {
    if (this.muted) return;
    try {
      const ctx = this.getCtx();
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0, ctx.currentTime + delay);
      g.gain.linearRampToValueAtTime(gain, ctx.currentTime + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + duration);
      osc.connect(g).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + duration + 0.02);
    } catch { /* ignore audio errors (autoplay restrictions, etc.) */ }
  }

  play(name: SoundName) {
    switch (name) {
      case 'tap': this.tone(620, 0.05, 'square', 0.05); break;
      case 'deal': for (let i = 0; i < 4; i++) this.tone(420 + i * 30, 0.06, 'triangle', 0.04, i * 0.04); break;
      case 'play': this.tone(300, 0.1, 'sine', 0.07); this.tone(450, 0.08, 'sine', 0.05, 0.05); break;
      case 'flip': this.tone(800, 0.05, 'square', 0.04); this.tone(500, 0.05, 'square', 0.04, 0.06); break;
      case 'bluff': this.tone(180, 0.25, 'sawtooth', 0.09); break;
      case 'victory': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.07, i * 0.1)); break;
      case 'defeat': [400, 350, 280, 220].forEach((f, i) => this.tone(f, 0.22, 'sawtooth', 0.06, i * 0.12)); break;
      case 'pass': this.tone(250, 0.08, 'sine', 0.05); break;
      case 'discard': this.tone(200, 0.15, 'triangle', 0.06); this.tone(150, 0.2, 'triangle', 0.05, 0.08); break;
      case 'emoji': this.tone(700, 0.06, 'sine', 0.04); break;
      case 'chat': this.tone(900, 0.04, 'sine', 0.03); break;
    }
  }

  haptic(pattern: number | number[] = 15) {
    if (this.muted) return;
    if ('vibrate' in navigator) { try { navigator.vibrate(pattern); } catch { /* unsupported */ } }
  }
}

export const sounds = new SoundManager();
