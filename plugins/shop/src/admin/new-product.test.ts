import { describe, expect, it } from 'vitest';
import { findPattern, patternDocument } from './new-product';

const patterns = [
  { id: '11111111-1111-4111-8111-111111111111', title: 'Preventivo prodotto', synced: true },
  { id: '22222222-2222-4222-8222-222222222222', title: 'Banner', synced: false },
];

describe('the pattern of new products', () => {
  it('finds a synced pattern by its title, case and spaces ignored', () => {
    expect(findPattern(patterns, '  preventivo PRODOTTO ')?.id).toBe(patterns[0]!.id);
  });

  it('skips patterns that are not synced, unknown names and an empty setting', () => {
    expect(findPattern(patterns, 'Banner')).toBeUndefined();
    expect(findPattern(patterns, 'Altro')).toBeUndefined();
    expect(findPattern(patterns, '  ')).toBeUndefined();
  });

  it('makes a document with the synced pattern block', () => {
    const document = patternDocument(patterns[0]!.id);
    expect(document.schema).toBe(1);
    expect(document.blocks).toEqual([
      expect.objectContaining({ type: 'cleitext/pattern', v: 1, attrs: { ref: patterns[0]!.id } }),
    ]);
  });
});
