import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { KeysoundCheckDialog } from '../../../src/renderer/components/KeysoundCheckDialog';

const HEAD = '#WAV01 kick.wav\n#WAV02 snare.wav\n';

function setup(baseText: string, currentText: string) {
  const enc = new TextEncoder().encode(baseText);
  (window as unknown as { api: unknown }).api = {
    file: {
      openBmsFile: vi.fn().mockResolvedValue('C:/songs/_BLANK.bms'),
      readBms: vi.fn().mockResolvedValue(enc),
    },
  };
  const onJump = vi.fn();
  render(<KeysoundCheckDialog open onClose={() => {}} getCurrentText={() => currentText} onJump={onJump} />);
  return { onJump };
}

describe('KeysoundCheckDialog', () => {
  it('lists a misaligned keysound and jumps to where it is now', async () => {
    const base = HEAD + '#00101:0102\n';
    const cur = HEAD + `#00101:01${'00'.repeat(96)}02${'00'.repeat(94)}\n`;
    const { onJump } = setup(base, cur);
    fireEvent.click(screen.getByTestId('keysound-check-open'));
    await waitFor(() => expect(screen.getAllByRole('row').length).toBe(2));
    expect(screen.getByText('_BLANK.bms')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('row')[1].querySelector('button')!);
    expect(onJump).toHaveBeenCalledWith(1, 97 / 192);
  });

  it('says all good when every keysound is in place', async () => {
    const text = HEAD + '#00101:0102\n';
    setup(text, HEAD + '#00101:0002\n#00111:0100\n');
    fireEvent.click(screen.getByTestId('keysound-check-open'));
    await waitFor(() => expect(screen.getByTestId('keysound-check-ok')).toBeInTheDocument());
  });
});
