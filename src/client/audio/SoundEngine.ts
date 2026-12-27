import type { EquippableWeaponId } from "../../shared/types.js";

export type BgmMode = "none" | "stealth" | "disco";

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private bgmTimer: number | null = null;
  private bgmRunningMode: BgmMode = "none";
  private bgmStep = 0;
  private bgmMode: BgmMode = "none";
  private bgmPaused = false;
  muted = false;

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
    this.syncBgmLoop();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.syncBgmLoop();
  }

  setPaused(paused: boolean): void {
    this.bgmPaused = paused;
    this.syncBgmLoop();
  }

  setBgmMode(mode: BgmMode): void {
    this.bgmMode = mode;
    this.syncBgmLoop();
  }

  setDisco(enabled: boolean): void {
    this.setBgmMode(enabled ? "disco" : "none");
  }

  private syncBgmLoop(): void {
    const shouldPlay =
      this.ctx !== null &&
      !this.muted &&
      !this.bgmPaused &&
      this.bgmMode !== "none";
    if (!shouldPlay) {
      this.stopBgmLoop();
      return;
    }
    if (this.bgmTimer !== null && this.bgmRunningMode === this.bgmMode) {
      return;
    }
    this.stopBgmLoop();
    this.bgmRunningMode = this.bgmMode;
    if (this.bgmMode === "disco") this.startDiscoLoop();
    else if (this.bgmMode === "stealth") this.startStealthLoop();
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

  private startStealthLoop(): void {
    if (this.bgmTimer !== null || !this.ctx) return;
    // Playful A-minor spy-jazz walking bassline (~116 BPM)
    const bassNotes = [
      110, 0, 130.8, 146.8,
      164.8, 0, 155.6, 146.8,
      130.8, 0, 110, 98,
      103.8, 0, 123.5, 98,
    ];
    const vibeNotes: Record<number, number> = {
      0: 329.6,
      3: 349.2,
      6: 329.6,
      8: 293.7,
      12: 261.6,
      14: 246.9,
    };
    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.bgmPaused || this.bgmMode !== "stealth") return;
      const now = this.ctx.currentTime;
      const idx = this.bgmStep % bassNotes.length;
      const freq = bassNotes[idx];
      this.bgmStep++;

      // Walking upright bass
      if (freq > 0) {
        const osc = this.ctx.createOscillator();
        const lp = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.985, now + 0.21);
        lp.type = "lowpass";
        lp.frequency.value = 420;
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.linearRampToValueAtTime(0.036, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
        osc.connect(lp).connect(gain).connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + 0.24);
      }

      // Soft brushed jazz hi-hat on offbeats
      if (this.noiseBuffer && idx % 2 === 1) {
        const src = this.ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const hp = this.ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 7000;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.009, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        src.connect(hp).connect(ng).connect(this.ctx.destination);
        src.start(now);
        src.stop(now + 0.05);
      }

      // Sparse spy vibraphone motif
      const vibe = vibeNotes[idx];
      if (vibe) {
        const vo = this.ctx.createOscillator();
        const vg = this.ctx.createGain();
        vo.type = "sine";
        vo.frequency.setValueAtTime(vibe, now);
        vg.gain.setValueAtTime(0.001, now);
        vg.gain.linearRampToValueAtTime(0.017, now + 0.02);
        vg.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
        vo.connect(vg).connect(this.ctx.destination);
        vo.start(now);
        vo.stop(now + 0.38);
      }
    }, 260);
  }

  private startDiscoLoop(): void {
    if (this.bgmTimer !== null || !this.ctx) return;
    const bassNotes = [110, 110, 130.8, 146.8, 164.8, 146.8, 130.8, 98];
    this.bgmTimer = window.setInterval(() => {
      if (!this.ctx || this.muted || this.bgmPaused || this.bgmMode !== "disco") return;
      const now = this.ctx.currentTime;
      const freq = bassNotes[this.bgmStep % bassNotes.length];
      this.bgmStep++;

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
      if (this.noiseBuffer && this.bgmStep % 2 === 0) {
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

  private stopBgmLoop(): void {
    if (this.bgmTimer !== null) {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
    this.bgmRunningMode = "none";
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
    this.stopBgmLoop();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
