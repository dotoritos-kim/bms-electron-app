/**
 * Smooth per-frame playback position for the editor view.
 *
 * The audio clock (`WorkerAudioScheduler.currentSec()`, i.e. AudioContext time)
 * is what is heard, but it advances in audio-callback sized steps (~3-10 ms) and
 * holds still for the scheduler's start delay. The worker tick that used to drive
 * the view arrives only every ~50 ms on a different clock. Driving the chart from
 * either one directly makes the judgment line step / shake.
 *
 * This clock advances with the frame time (`performance.now()` × speed) and is
 * gently pulled toward the audio clock, so it moves at an even pace, never runs
 * backward through a correction, and stays within a few ms of what is heard.
 * A large disagreement (seek, loop jump, stall) snaps straight to the audio clock.
 */

/** Disagreement beyond which the clock jumps instead of slewing (seek / loop / stall). */
const SNAP_SEC = 0.15;
/** Share of the remaining error removed per sample. */
const CORRECTION = 0.15;
/** How far the display may run ahead of the audio clock (covers its update granularity). */
const MAX_LEAD_SEC = 0.05;

export class PlaybackDisplayClock {
  private sec = 0;
  private lastMs = -1;

  /** Forget the history: the next sample starts exactly at the audio clock. */
  reset(): void {
    this.lastMs = -1;
  }

  /**
   * @param audioSec current chart time from the audio clock
   * @param nowMs    frame timestamp (performance.now())
   * @param speed    playback rate
   * @returns chart time to display
   */
  sample(audioSec: number, nowMs: number, speed: number): number {
    if (this.lastMs < 0) {
      this.sec = audioSec;
      this.lastMs = nowMs;
      return this.sec;
    }
    const dt = Math.max(0, (nowMs - this.lastMs) / 1000);
    this.lastMs = nowMs;
    const predicted = this.sec + dt * (speed > 0 ? speed : 1);
    const err = audioSec - predicted;
    if (Math.abs(err) > SNAP_SEC) {
      this.sec = audioSec;
      return this.sec;
    }
    let next = predicted + err * CORRECTION;
    // Never move backward because of a small correction: slow down instead.
    if (next < this.sec) next = this.sec;
    // Do not drift ahead of what is heard while the audio clock holds still.
    if (next > audioSec + MAX_LEAD_SEC) next = Math.max(this.sec, audioSec + MAX_LEAD_SEC);
    this.sec = next;
    return this.sec;
  }
}

/** Earliest beat (within 0..maxBeat) whose time is at or after `sec`. Matches the editor's seek search. */
export function beatAtSeconds(timing: { beatToSeconds(beat: number): number }, sec: number, maxBeat: number): number {
  let lo = 0;
  let hi = maxBeat;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (timing.beatToSeconds(mid) < sec) lo = mid;
    else hi = mid;
  }
  return lo;
}
