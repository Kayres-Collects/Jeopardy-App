// Synthesized Web Audio API studio sound engine (zero external audio dependencies, offline-ready PWA)

class StudioSoundEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean = false;
  private thinkInterval: number | null = null;

  constructor() {
    try {
      this.muted = localStorage.getItem('jeopardy_sound_muted') === '1';
    } catch {
      this.muted = false;
    }
  }

  private getContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(val: boolean): void {
    this.muted = val;
    try {
      localStorage.setItem('jeopardy_sound_muted', val ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (val) {
      this.stopFinalThinkMusic();
    }
  }

  public unlock(): void {
    this.getContext();
  }

  private playTone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.16,
    endFreq?: number
  ) {
    const ctx = this.getContext();
    if (!ctx) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(endFreq, startTime + duration);
    }
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public playBoardStart(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 392, 493.88, 587.33, 659.25, 783.99];
    notes.forEach((n, idx) => {
      this.playTone(n, now + idx * 0.075, 0.2, 'triangle', 0.14);
    });
  }

  public playClueOpen(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(440, now, 0.09, 'sine', 0.11, 554.37);
  }

  public playDailyDouble(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Iconic shimmering rapid laser arpeggio
    const freqs = [523.25, 783.99, 659.25, 1046.5, 783.99, 1318.5, 1046.5, 1567.98];
    freqs.forEach((f, idx) => {
      this.playTone(f, now + idx * 0.065, 0.16, 'sawtooth', 0.11, f * 1.12);
    });
  }

  public playBuzzIn(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(698.46, now, 0.12, 'triangle', 0.22);
    this.playTone(1046.5, now + 0.05, 0.22, 'sine', 0.18);
  }

  public playCorrect(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(523.25, now, 0.14, 'triangle', 0.18);
    this.playTone(659.25, now + 0.09, 0.14, 'triangle', 0.18);
    this.playTone(783.99, now + 0.18, 0.34, 'triangle', 0.2);
  }

  public playIncorrect(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    this.playTone(195, now, 0.22, 'sawtooth', 0.14, 155);
    this.playTone(155, now + 0.18, 0.32, 'sawtooth', 0.14, 130);
  }

  public playTimesUp(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.16, 0.32].forEach((offset) => {
      this.playTone(392, now + offset, 0.11, 'square', 0.12);
    });
  }

  public startFinalThinkMusic(durationMs = 30000): void {
    this.stopFinalThinkMusic();
    const ctx = this.getContext();
    if (!ctx) return;
    // Play an original classy broadcast countdown marimba pulse
    const pattern = [
      392, 523.25, 392, 329.63,
      392, 523.25, 392, 0,
      392, 523.25, 392, 523.25,
      659.25, 587.33, 523.25, 493.88,
    ];
    let step = 0;
    const startedAt = Date.now();
    const tick = () => {
      if (this.muted || Date.now() - startedAt >= durationMs) {
        this.stopFinalThinkMusic();
        if (!this.muted) this.playTimesUp();
        return;
      }
      const note = pattern[step % pattern.length];
      if (note > 0 && this.ctx) {
        this.playTone(note, this.ctx.currentTime, 0.24, 'triangle', 0.1);
      }
      step++;
    };
    tick();
    this.thinkInterval = window.setInterval(tick, 470);
  }

  public stopFinalThinkMusic(): void {
    if (this.thinkInterval !== null) {
      window.clearInterval(this.thinkInterval);
      this.thinkInterval = null;
    }
  }

  public playCue(
    type:
      | 'board_start'
      | 'clue_open'
      | 'daily_double'
      | 'buzz_in'
      | 'correct'
      | 'incorrect'
      | 'times_up'
      | 'final_start'
  ): void {
    switch (type) {
      case 'board_start':
        this.playBoardStart();
        break;
      case 'clue_open':
        this.playClueOpen();
        break;
      case 'daily_double':
        this.playDailyDouble();
        break;
      case 'buzz_in':
        this.playBuzzIn();
        break;
      case 'correct':
        this.playCorrect();
        break;
      case 'incorrect':
        this.playIncorrect();
        break;
      case 'times_up':
        this.playTimesUp();
        break;
      case 'final_start':
        this.startFinalThinkMusic(30000);
        break;
    }
  }
}

export const soundEngine = new StudioSoundEngine();
