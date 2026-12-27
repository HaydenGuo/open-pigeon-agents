import type { EquippableWeaponId } from "../../shared/types.js";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private discoTimer: number | null = null;
  private discoBeat = 0;
  muted = false;
  private discoEnabled = false;

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.buildNoiseBuffer();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopDiscoLoop();
    else if (this.discoEnabled) this.startDiscoLoop();
  }

  setDisco(enabled: boolean): void {
    this.discoEnabled = enabled;
    if (enabled && !this.muted) this.startDiscoLoop();
    else this.stopDiscoLoop();
  }

  private buildNoiseBuffer(): void {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 0.6;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
  }

  private startDiscoLoop(): void {
    if (this.discoTimer !== null || !this.ctx) return;
    const bassNotes = [110, 110, 130.8, 146.8, 164.8, 146.8, 130.8, 98];
    this.discoTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || !this.discoEnabled) return;
      const now = this.ctx.currentTime;
      const freq = bassNotes[this.discoBeat % bassNotes.length];
      this.discoBeat++;

      // Funky bass pulse
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.16);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.2);

      // Hi-hat tick
      if (this.noiseBuffer && this.discoBeat % 2 === 0) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 6500;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.018, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
        src.connect(hp).connect(ng).connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.045);
      }
    }, 240);
  }

  private stopDiscoLoop(): void {
    if (this.discoTimer !== null) {
      window.clearInterval(this.discoTimer);
      this.discoTimer = null;
    }
  }

  playCoo(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(510, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(290, now + 0.22);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playPeck(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.055);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playDrawSunglasses(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    // Crisp spy "shing!" chord
    [660, 990].forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, now + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(f * 1.15, now + 0.14);
      gain.gain.setValueAtTime(0.045, now + idx * 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now + idx * 0.03);
      osc.stop(now + 0.19);
    });
  }

  playHolster(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(200, now + 0.08);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playBinoculars(on: boolean): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(on ? 380 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 620 : 380, now + 0.09);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playShot(weapon: EquippableWeaponId, volumeScale = 1): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const v = Math.max(0.08, Math.min(1, volumeScale));
    const now = this.ctx.currentTime;

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const ng = this.ctx.createGain();

    if (weapon === "revolver") {
      filter.type = "bandpass";
      filter.frequency.value = 1100;
      filter.Q.value = 0.8;
      ng.gain.setValueAtTime(0.24 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.2);

      // Punchy low thump
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.12);
      og.gain.setValueAtTime(0.16 * v, now);
      og.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(og).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } else if (weapon === "shotgun") {
      filter.type = "lowpass";
      filter.frequency.value = 1400;
      ng.gain.setValueAtTime(0.32 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.36);
    } else if (weapon === "smg") {
      filter.type = "bandpass";
      filter.frequency.value = 1750;
      filter.Q.value = 1.1;
      ng.gain.setValueAtTime(0.12 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.085);
    } else {
      // Bazooka whoosh
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(320, now);
      filter.frequency.exponentialRampToValueAtTime(980, now + 0.24);
      ng.gain.setValueAtTime(0.26 * v, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      src.connect(filter).connect(ng).connect(this.ctx.destination);
      src.start(now);
      src.stop(now + 0.4);
    }
  }

  playExplosion(volumeScale = 1): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const v = Math.max(0.12, Math.min(1, volumeScale));
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(620, now);
    lp.frequency.exponentialRampToValueAtTime(110, now + 0.52);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.38 * v, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    src.connect(lp).connect(ng).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.56);
  }

  playChimneyShatter(): void {
    if (!this.ctx || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 820;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.22, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(bp).connect(ng).connect(this.ctx.destination);
    src.start(now);
    src.stop(now + 0.48);
  }

  playHitmarker(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(1500, now);
    osc.frequency.exponentialRampToValueAtTime(900, now + 0.045);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  playKill(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [523, 659, 784].forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      g.gain.setValueAtTime(0.065, now + idx * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.2);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.22);
    });
  }

  playAngryFlock(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    [420, 310, 460].forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      osc.frequency.linearRampToValueAtTime(f * 0.72, now + idx * 0.09 + 0.14);
      g.gain.setValueAtTime(0.07, now + idx * 0.09);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.16);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.17);
    });
  }

  playDryFire(): void {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(310, now + 0.032);
    g.gain.setValueAtTime(0.06, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.042);
  }

  dispose(): void {
    this.stopDiscoLoop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
