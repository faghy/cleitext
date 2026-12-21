import { describe, expect, it } from 'vitest';
import { clock, parseCaptions } from './captions.ts';

describe('captions', () => {
  it('reads cues, with or without hours and ids, dropping tags and notes', () => {
    const cues = parseCaptions(
      '\uFEFFWEBVTT - demo\r\n\r\nNOTE a note\r\n\r\n00:01.000 --> 00:02.500 align:start\r\n<i>Ciao</i> &amp; benvenuti\r\n\r\nid-2\r\n01:00:00.000 --> 01:00:01.000\r\nUn’ora dopo',
    );
    expect(cues).toEqual([
      { start: 1, end: 2.5, text: 'Ciao & benvenuti' },
      { start: 3600, end: 3601, text: 'Un’ora dopo' },
    ]);
  });

  it('gives nothing for a text that is not WebVTT, or for broken times', () => {
    expect(parseCaptions('Una descrizione del video.')).toEqual([]);
    expect(parseCaptions('WEBVTT\n\n00:02.000 --> 00:01.000\nAl contrario')).toEqual([]);
    expect(parseCaptions('WEBVTT\n\n00:99.000 --> 01:00.000\nSecondi sbagliati')).toEqual([]);
  });

  it('writes a start as a clock', () => {
    expect(clock(7.9)).toBe('0:07');
    expect(clock(125)).toBe('2:05');
  });
});
