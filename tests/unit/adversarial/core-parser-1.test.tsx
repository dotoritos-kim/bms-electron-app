/**
 * core-parser-1: a `#WAVxx` line without a file name crashes the editor.
 *
 * Lines are trimmed (compiler splitLines), so `#WAV0A` and `#WAV0A   ` both hit
 * the header regex with an absent value group and `chart.headers.set('WAV0A',
 * undefined)`. KeySounds.fromBMSChart / parseHeadersToData copy that undefined
 * into their `id -> filename` maps, and KeysoundPanel's folder grouping calls
 * `filename.lastIndexOf` on it -> TypeError -> App ErrorBoundary.
 *
 * Pinned: keysound maps only contain strings, and KeysoundPanel survives a
 * value-less definition.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import React from 'react';
import { render } from '@testing-library/react';
import { BMSParser, KeySounds, parseHeadersToData } from '@rhythm-archive/bms-core';
import { KeysoundPanel } from '@rhythm-archive/bms-editor';

const TEXT = ['#PLAYER 1', '#BPM 120', '#WAV01 kick.wav', '#WAV0A', '#WAV0B   ', '#00111:0101'].join('\n');

function compile() {
  return new BMSParser().compileString(TEXT);
}

describe('core-parser-1: value-less #WAVxx definitions', () => {
  it('KeySounds.fromBMSChart never maps an id to a non-string', () => {
    const map = KeySounds.fromBMSChart(compile()).all();
    expect(map['01']).toBe('kick.wav');
    for (const v of Object.values(map)) expect(typeof v).toBe('string');
  });

  it('parseHeadersToData never stores a non-string WAV value', () => {
    const data = parseHeadersToData(compile().headers);
    expect(data.wav.get('01')).toBe('kick.wav');
    for (const v of data.wav.values()) expect(typeof v).toBe('string');
  });

  it('KeysoundPanel renders the parsed keysound map without throwing', () => {
    const keysounds = { ...KeySounds.fromBMSChart(compile()).all() } as Record<string, string>;
    expect(() =>
      render(<KeysoundPanel keysounds={keysounds} currentKeysound="01" onSelect={() => {}} />)
    ).not.toThrow();
  });
});
