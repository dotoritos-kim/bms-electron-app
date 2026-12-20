import { PlaybackDisplayClock, beatAtSeconds } from '../../../src/renderer/lib/playbackClock';

describe('PlaybackDisplayClock', () => {
  it('starts exactly at the audio clock', () => {
    const c = new PlaybackDisplayClock();
    expect(c.sample(3.2, 1000, 1)).toBe(3.2);
  });

  it('moves at an even pace when the audio clock advances in coarse steps', () => {
    const c = new PlaybackDisplayClock();
    c.sample(0, 0, 1);
    const steps: number[] = [];
    let prev = 0;
    // 60 fps frames, audio clock quantized to 10 ms chunks
    for (let f = 1; f <= 120; f++) {
      const t = f * (1000 / 60);
      const audio = Math.floor(t / 10) / 100;
      const sec = c.sample(audio, t, 1);
      steps.push(sec - prev);
      prev = sec;
      // stays close to what is heard
      expect(Math.abs(sec - t / 1000)).toBeLessThan(0.02);
    }
    // never backward, and frame steps stay near one frame (no stepping/shake)
    for (const s of steps.slice(10)) {
      expect(s).toBeGreaterThan(0);
      expect(Math.abs(s - 1 / 60)).toBeLessThan(0.006);
    }
  });

  it('never runs backward on a small correction and does not run far ahead of a stalled audio clock', () => {
    const c = new PlaybackDisplayClock();
    c.sample(1, 0, 1);
    let prev = 1;
    for (let f = 1; f <= 30; f++) {
      const sec = c.sample(1, f * 16, 1); // audio clock held (start delay)
      expect(sec).toBeGreaterThanOrEqual(prev);
      expect(sec).toBeLessThanOrEqual(1.05 + 1e-9);
      prev = sec;
    }
  });

  it('snaps to the audio clock on a seek', () => {
    const c = new PlaybackDisplayClock();
    c.sample(10, 0, 1);
    c.sample(10.016, 16, 1);
    expect(c.sample(2, 32, 1)).toBe(2);
  });

  it('follows the playback speed', () => {
    const c = new PlaybackDisplayClock();
    c.sample(0, 0, 2);
    let sec = 0;
    for (let f = 1; f <= 60; f++) sec = c.sample((f * 16) / 1000 * 2, f * 16, 2);
    expect(sec).toBeCloseTo(1.92, 2);
  });
});

describe('beatAtSeconds', () => {
  it('inverts a constant-tempo timing', () => {
    const timing = { beatToSeconds: (b: number) => b * 0.5 }; // 120 BPM
    expect(beatAtSeconds(timing, 3, 100)).toBeCloseTo(6, 6);
    expect(beatAtSeconds(timing, 0, 100)).toBeCloseTo(0, 6);
  });
});
