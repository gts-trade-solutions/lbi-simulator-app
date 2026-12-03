/** Playback clock for a simulation. Components subscribe to it instead of re-rendering every frame. */
export class Player {
  time = 0;
  duration = 0;
  playing = false;
  /** Playback speed multiplier; negative values play backwards. */
  rate = 1;
  private listeners = new Set<() => void>();
  private version = 0;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /** Changes on every update, so React's useSyncExternalStore can detect it. */
  getVersion = () => this.version;

  private emit() {
    this.version++;
    this.listeners.forEach((fn) => fn());
  }

  setDuration(duration: number) {
    this.duration = duration;
    this.time = Math.min(this.time, duration);
    this.emit();
  }

  seek(time: number) {
    this.time = Math.min(this.duration, Math.max(0, time));
    this.emit();
  }

  play(rate = this.rate) {
    this.rate = rate;
    if (rate > 0 && this.time >= this.duration) this.time = 0;
    if (rate < 0 && this.time <= 0) this.time = this.duration;
    this.playing = this.duration > 0;
    this.emit();
  }

  pause() {
    this.playing = false;
    this.emit();
  }

  setRate(rate: number) {
    this.rate = rate;
    this.emit();
  }

  /** Advance by `dt` seconds of real time. Returns true if the time changed. */
  tick(dt: number): boolean {
    if (!this.playing) return false;
    const next = this.time + dt * this.rate;
    if (next >= this.duration || next <= 0) {
      this.time = Math.min(this.duration, Math.max(0, next));
      this.playing = false;
    } else {
      this.time = next;
    }
    this.emit();
    return true;
  }
}
