import { describe, expect, it } from 'vitest';
import { measureSchema, productInputSchema } from './catalog';
import { measuresOf, saveProductSchema } from './products';

describe('weights and dimensions', () => {
  it('are read back as numbers', () => {
    expect(measuresOf({ weight: '1.250', length: '30.00', width: null, height: '0.00' })).toEqual({
      weight: 1.25,
      length: 30,
      width: null,
      height: 0,
    });
  });

  it('are accepted as numbers or as the text of a number', () => {
    const parse = (value: unknown) => measureSchema.safeParse(value);
    expect(parse(2.5).data).toBe(2.5);
    expect(parse('1.250').data).toBe(1.25);
    expect(parse(' 1,5 ').data).toBe(1.5);
    expect(parse('').data).toBeNull();
    expect(parse(null).data).toBeNull();
    for (const bad of ['abc', '1e3', '-1', '1.2.3', 'Infinity', '2000000', -1, true])
      expect(parse(bad).success, String(bad)).toBe(false);
  });

  it('sent back as GET gave them save (product and variations)', () => {
    const read = { weight: '0.500', length: '10.00', width: '5.00', height: null };
    const saved = saveProductSchema.safeParse({
      product: read,
      variations: [{ attributes: { Size: 'M' }, ...read }],
    });
    expect(saved.success).toBe(true);
    expect(saved.data?.product).toMatchObject({ weight: 0.5, length: 10, width: 5, height: null });
    expect(saved.data?.variations?.[0]).toMatchObject({ weight: 0.5, length: 10, height: null });
    // And as numbers, from measuresOf, too.
    expect(productInputSchema.safeParse(measuresOf(read)).success).toBe(true);
  });
});
