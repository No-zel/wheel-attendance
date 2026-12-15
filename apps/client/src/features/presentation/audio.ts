import { pendingWheelSpeed } from '../raffle/wheelMotion';

// All sounds are synthesized locally. Creating/resuming a context requires a gesture.
export class PresentationAudio {
  private context: AudioContext | null = null;
  private output: GainNode | null = null;
  private level = 0.35;
  private lastTick = -Infinity;
  private oscillators = new Set<OscillatorNode>();
  async activate() {
    const Constructor =
      window.AudioContext ??
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Constructor) return false;
    if (!this.context) {
      this.context = new Constructor();
      this.output = this.context.createGain();
      this.output.gain.value = this.level;
      this.output.connect(this.context.destination);
    }
    if (this.context.state !== 'running') await this.context.resume();
    return this.context.state === 'running';
  }
  setVolume(percent: number) {
    this.level = Math.max(0, Math.min(100, percent)) / 100;
    if (this.context && this.output)
      this.output.gain.setTargetAtTime(this.level, this.context.currentTime, 0.025);
  }
  private tone(
    frequency: number,
    start: number,
    duration: number,
    gain: number,
    type: OscillatorType = 'sine',
  ) {
    if (!this.context || !this.output || this.context.state !== 'running' || document.hidden)
      return;
    const oscillator = this.context.createOscillator(),
      envelope = this.context.createGain();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(gain, start + 0.008);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(this.output);
    this.oscillators.add(oscillator);
    oscillator.onended = () => {
      this.oscillators.delete(oscillator);
      oscillator.disconnect();
      envelope.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }
  tick(speed: number) {
    if (this.context?.state !== 'running' || document.hidden) return;
    const time = this.context.currentTime;
    if (time - this.lastTick < 0.06) return;
    this.lastTick = time;
    const pace = Math.min(1, speed / pendingWheelSpeed);
    this.tone(650 + 1050 * pace, time, 0.04 - 0.015 * pace, 0.02 + 0.025 * pace, 'triangle');
  }
  reveal() {
    if (!this.context) return;
    const time = this.context.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((frequency, i) =>
      this.tone(frequency, time + i * 0.085, 0.65, 0.085),
    );
  }
  silence() {
    for (const oscillator of this.oscillators) {
      try {
        oscillator.stop();
      } catch {
        /* A scheduled oscillator may already have ended. */
      }
    }
    this.oscillators.clear();
  }
  async dispose() {
    this.silence();
    const context = this.context;
    this.context = null;
    this.output = null;
    if (context && context.state !== 'closed') await context.close();
  }
}
