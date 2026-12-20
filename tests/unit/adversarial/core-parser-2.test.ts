/**
 * core-parser-2: one broken byte makes the reader pick a wrong code page or a
 * lossy UTF-8 decode for the whole file.
 *
 * decodeWithAutoDetect (vendor/bms-core/src/parser/modules/reader/index.ts)
 * drops every candidate whose output contains a single U+FFFD. A Shift_JIS
 * chart whose #TITLE was cut in the middle of a double-byte char (a lone lead
 * byte 0x83 before CRLF) is therefore rejected as Shift_JIS; if the file also
 * holds a 0x98 byte (和, 話 ...) windows-1251 is rejected too, and the reader
 * returns a lossy UTF-8 decode labelled 'utf-8'. The editor then saves the
 * U+FFFD characters as UTF-8 on a plain Ctrl+S: titles and #WAV file names are
 * destroyed for good. A valid UTF-8 file with one stray 0xFF byte is read as
 * windows-1251 (mojibake title, #WAV names no longer match files on disk).
 *
 * Pinned: the encoding that decodes almost all of the file wins, and a no-op
 * save never silently replaces the original bytes with U+FFFD.
 */
import { Reader } from '@rhythm-archive/bms-core';
import { openChart, saveChart } from '../../utils/saveRoundTrip';

const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const TESUTO = [0x83, 0x65, 0x83, 0x58, 0x83, 0x67]; // テスト
const WA_HANASHI = [0x98, 0x61, 0x98, 0x62]; // 和話
const DORAMU = [0x83, 0x68, 0x83, 0x89, 0x83, 0x80]; // ドラム

/** Shift_JIS chart: title truncated after a lead byte, artist with 0x98 bytes. */
const WAV_LINE = [...ascii('#WAV01 '), ...DORAMU, ...ascii('.wav')];
const SJIS = new Uint8Array([
  ...ascii('#PLAYER 1\r\n#BPM 120\r\n#TITLE '), ...TESUTO, 0x83, ...ascii('\r\n'),
  ...ascii('#ARTIST '), ...WA_HANASHI, ...ascii('\r\n'),
  ...WAV_LINE, ...ascii('\r\n'),
  ...ascii('#00111:01\r\n'),
]);

/** UTF-8 chart with one stray 0xFF byte. */
const UTF8 = new Uint8Array([
  ...new TextEncoder().encode('#PLAYER 1\r\n#BPM 120\r\n#TITLE 日本語のタイトル\r\n#WAV01 ドラム.wav\r\n'),
  0xff, 0x0d, 0x0a,
  ...new TextEncoder().encode('#00111:01\r\n'),
]);

function indexOfSeq(hay: Uint8Array, needle: number[]): number {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

describe('core-parser-2: a single broken byte must not flip the whole file encoding', () => {
  it('Shift_JIS with one truncated lead byte is still read as Shift_JIS', () => {
    const r = Reader.readWithEncoding(SJIS);
    expect(r.encoding).toBe('shift_jis');
    expect(r.text).toContain('#WAV01 ドラム.wav');
    expect(r.text).toContain('#ARTIST 和話');
  });

  it('UTF-8 with one stray 0xFF byte is still read as UTF-8', () => {
    const r = Reader.readWithEncoding(UTF8);
    expect(r.encoding).toBe('utf-8');
    expect(r.text).toContain('#TITLE 日本語のタイトル');
    expect(r.text).toContain('#WAV01 ドラム.wav');
  });

  it('a no-op Ctrl+S does not silently replace the original bytes with U+FFFD', async () => {
    const opened = await openChart({ bytes: SJIS, fileName: 'sjis-broken.bms' });
    const saved = saveChart(opened);
    const keptOriginal = indexOfSeq(saved.bytes, WAV_LINE) >= 0;
    const warned = !saved.ok || saved.toasts.some((t) => t.type === 'warning' || t.type === 'error');
    expect(keptOriginal || warned).toBe(true);
  });
});
