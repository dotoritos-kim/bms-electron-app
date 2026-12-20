import { compareKeysounds, divisionOf, extractKeysoundObjects } from '../../../src/renderer/lib/keysoundCheck';

const HEAD = '#WAV01 kick.wav\n#WAV02 snare.wav\n#WAV03 hat.wav\n';

describe('divisionOf', () => {
  it('finds the smallest denominator', () => {
    expect(divisionOf(0)).toBe(1);
    expect(divisionOf(0.5)).toBe(2);
    expect(divisionOf(0.5625)).toBe(16);
    expect(divisionOf(1 / 12)).toBe(12);
    expect(divisionOf(1 / 3840)).toBe(3840);
  });
});

describe('compareKeysounds', () => {
  it('treats a BGM sound moved onto a note lane at the same spot as in place', () => {
    const base = HEAD + '#00101:01020300\n';
    const cur = HEAD + '#00101:00020300\n#00111:01000000\n';
    const r = compareKeysounds(base, cur);
    expect(r.entries).toEqual([]);
  });

  it('reports a shifted sound as misaligned and a lost one as missing', () => {
    const base = HEAD + '#00101:010203\n';
    // 02 shifted by 1/192 of a measure, 03 gone, 01 kept
    const cur = HEAD + `#00101:01${'00'.repeat(63)}02${'00'.repeat(128)}\n`;
    const r = compareKeysounds(base, cur);
    expect(r.misaligned).toBe(1);
    expect(r.missing).toBe(1);
    expect(r.added).toBe(0);
    const mis = r.entries.find((e) => e.status === 'misaligned')!;
    expect(mis.object.id).toBe('02');
    expect(mis.movedTo!.fraction).toBeCloseTo(64 / 192);
  });

  it('counts extra sounds as added', () => {
    const base = HEAD + '#00101:01\n';
    const cur = HEAD + '#00101:01\n#00111:0003\n';
    const r = compareKeysounds(base, cur);
    expect(r.added).toBe(1);
    expect(r.entries[0].object.id).toBe('03');
  });

  it('matches different ids pointing to the same file unless disabled', () => {
    const base = '#WAV01 kick.wav\n#00101:01\n';
    const cur = '#WAVZZ kick.wav\n#00101:ZZ\n';
    expect(compareKeysounds(base, cur).entries).toEqual([]);
    expect(compareKeysounds(base, cur, { matchByFile: false }).missing).toBe(1);
  });

  it('ignores LNOBJ end markers and 5x pair ends', () => {
    const objs = extractKeysoundObjects('#LNOBJ ZZ\n#WAV01 a.wav\n#00111:01ZZ\n#00151:0101\n');
    expect(objs.map((o) => o.channel)).toEqual(['11', '51']);
  });

  it('reports resolution finer than 1/192', () => {
    const cur = HEAD + `#00101:01${'00'.repeat(3839)}\n#00201:${'00'.repeat(1)}01${'00'.repeat(3838)}\n`;
    const r = compareKeysounds(cur, cur);
    expect(r.currentResolution.maxDivision).toBe(3840);
    expect(r.currentResolution.offGridCount).toBe(1);
  });
});

describe('compareKeysounds: file formats', () => {
  it('matches a CRLF base against the LF text the editor writes', () => {
    const base = '#WAV01 kick.wav\r\n#00101:01\r\n';
    const cur = '#WAV01 kick.wav\n#00111:01\n';
    expect(compareKeysounds(base, cur).entries).toEqual([]);
  });

  it('keeps #BASE 62 ids case-sensitive', () => {
    const base = '#BASE 62\n#WAVBQ a.wav\n#WAVBq b.wav\n#00101:BQ\n';
    const cur = '#BASE 62\n#WAVBQ a.wav\n#WAVBq b.wav\n#00101:Bq\n';
    // Bq names b.wav, not a.wav: the sound at that spot changed
    expect(compareKeysounds(base, cur).soundChanged).toBe(1);
    expect(compareKeysounds(base, cur, { matchByFile: false }).soundChanged).toBe(1);
    // Without #BASE 62 the two spellings are one id
    expect(compareKeysounds('#WAVBQ a.wav\n#00101:BQ\n', '#WAVBQ a.wav\n#00101:Bq\n').entries).toEqual([]);
  });
});

describe('compareKeysounds: sound changed', () => {
  it('flags the same id at the same spot naming another file', () => {
    const base = '#BASE 62\n#WAV3N a.wav\n#00101:3N\n';
    const cur = '#BASE 62\n#WAV3N other.wav\n#WAV3n a.wav\n#00111:3N\n';
    const r = compareKeysounds(base, cur);
    expect(r.soundChanged).toBe(1);
    expect(r.missing).toBe(0);
    expect(r.added).toBe(0);
    expect(r.entries[0].movedTo!.file).toBe('other.wav');
  });
});

describe('compareKeysounds: case-folded base', () => {
  it('warns when a #BASE 62 base has lost its lower-case ids', () => {
    const cur = '#BASE 62\n#WAVBQ a.wav\n#WAVbq b.wav\n#00101:BQbq\n';
    expect(compareKeysounds('#BASE 62\n#WAVBQ b.wav\n#00101:BQBQ\n', cur).baseCaseFolded).toBe(true);
    expect(compareKeysounds(cur, cur).baseCaseFolded).toBe(false);
  });
});
