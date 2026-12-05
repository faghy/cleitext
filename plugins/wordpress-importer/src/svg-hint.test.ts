import { describe, expect, it } from 'vitest';
import { svgRefusedHint } from './svg-hint';

const refused = (file: string) =>
  `Media "${file}" not imported: This type of file is not allowed. Upload images, PDF or Office documents, MP4 or MP3.`;

describe('svgRefusedHint', () => {
  it('names the refused SVG files and the setting to turn on', () => {
    const hint = svgRefusedHint([refused('logo_white-1.svg'), refused('logo_white_test.svg')]);
    expect(hint).toContain('2 SVG file(s)');
    expect(hint).toContain('logo_white-1.svg, logo_white_test.svg');
    expect(hint).toContain('Settings → Media');
  });

  it('ignores other files and other errors', () => {
    expect(svgRefusedHint([refused('data.exe'), 'Media "a.svg" not imported: timeout'])).toBeNull();
    expect(svgRefusedHint([])).toBeNull();
  });

  it('lists at most five files', () => {
    const hint = svgRefusedHint(Array.from({ length: 7 }, (_, i) => refused(`i${i}.svg`)));
    expect(hint).toContain('7 SVG file(s)');
    expect(hint).toContain('i4.svg, …');
    expect(hint).not.toContain('i5.svg');
  });
});

describe('svgRefusedHint in Italian', () => {
  it('is translated by the report', async () => {
    const { REPORT_IT, translateReportLine } = await import('./report-i18n');
    const hint = svgRefusedHint([
      'Media "logo.svg" not imported: This type of file is not allowed. Upload images.',
    ])!;
    const it = translateReportLine(hint, (key: string, values?: Record<string, unknown>) =>
      (REPORT_IT[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => String(values?.[k] ?? '')),
    );
    expect(it).toContain('1 file SVG non importati');
    expect(it).toContain('(logo.svg)');
  });
});
