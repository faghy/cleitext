import { describe, expect, it } from 'vitest';
import { seoStatus } from './config.js';

describe('the SEO column of the lists (refs #80)', () => {
  it('tells what an entry sets of its search snippet', () => {
    expect(seoStatus(undefined)).toEqual({ title: false, description: false, keyword: false });
    expect(
      seoStatus({ vetta: { title: ' Mosca ', description: '', keywords: 'russia, mosca' } }),
    ).toEqual({
      title: true,
      description: false,
      keyword: true,
    });
    // Values imported from Yoast SEO or Rank Math count too.
    expect(
      seoStatus({ seo: { description: 'Reportage a Mosca', keyphrase: 'mosca' } }).description,
    ).toBe(true);
  });
});
