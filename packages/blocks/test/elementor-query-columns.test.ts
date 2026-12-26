/**
 * Elementor posts and loops with Elementor Pro's "Related" query, posts with
 * the image beside the text, and the horizontal align of columns.
 */
import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '../src/index.js';
import { elementorToFresco } from '../src/elementor.js';

const convert = (data: unknown[]) =>
  elementorToFresco(JSON.stringify(data), { mediaRef: () => undefined, warn: () => {} })!;

/** One converted widget (inside the wrapper container). */
const widget = (widgetType: string, settings: Record<string, unknown>) =>
  convert([{ id: 'x', elType: 'widget', widgetType, settings, elements: [] }])[0]!.children![0]!;

/** A section with one column holding the given widgets: the column. */
const column = (
  columnSettings: Record<string, unknown>,
  widgets: Record<string, unknown>[],
  sectionSettings: Record<string, unknown> = {},
): CxdBlock =>
  convert([
    {
      id: 's',
      elType: 'section',
      settings: sectionSettings,
      elements: [
        {
          id: 'c',
          elType: 'column',
          settings: { _column_size: 100, ...columnSettings },
          elements: widgets.map((settings, i) => ({
            id: `w${i}`,
            elType: 'widget',
            widgetType: 'heading',
            settings: { title: `T${i}`, ...settings },
            elements: [],
          })),
        },
      ],
    },
  ])[0]!.children![0]!;

describe('Elementor related posts', () => {
  it('turns the "Related" query into Fresco Pro\'s related source', () => {
    const posts = widget('posts', {
      posts_post_type: 'related',
      posts_exclude: ['manual_selection'],
    });
    expect(posts.attrs.query_source).toBe('related');
    expect(posts.attrs.source).toBeUndefined();
    // Elementor always leaves the shown entry out of related posts.
    expect(posts.attrs.exclude_current).toBeUndefined();
  });

  it('keeps the taxonomy and the fallback of loops', () => {
    const loop = widget('loop-grid', {
      post_query_post_type: 'related',
      post_query_related_by: ['post_tag'],
      post_query_related_fallback: 'fallback_recent',
    });
    expect(loop.type).toBe('fresco-pro/loop-grid');
    expect(loop.attrs).toMatchObject({
      query_source: 'related',
      related_taxonomy: 'tag',
      related_fallback: 'recent',
    });
    const both = widget('loop-grid', {
      post_query_post_type: 'related',
      post_query_related_by: ['category', 'post_tag'],
    });
    expect(both.attrs.related_taxonomy).toBeUndefined();
    expect(both.attrs.related_fallback).toBeUndefined();
  });
});

describe('Elementor posts with the image beside the text', () => {
  it("maps the classic skin's image position and width", () => {
    const left = widget('posts', {
      classic_thumbnail: 'left',
      classic_image_width: { unit: '%', size: 40 },
    });
    expect(left.attrs).toMatchObject({
      image_position: 'left',
      image_width: { size: 40, unit: '%' },
    });
    expect(left.attrs.skin).toBeUndefined();
    const right = widget('posts', { classic_thumbnail: 'right' });
    expect(right.attrs.image_position).toBe('right');
    expect(right.attrs.image_width).toBeUndefined();
    const top = widget('posts', {
      classic_thumbnail: 'top',
      classic_image_width: { unit: '%', size: 50 },
    });
    expect(top.attrs.image_position).toBeUndefined();
    expect(top.attrs.image_width).toBeUndefined();
  });

  it('keeps the cards skin', () => {
    const cards = widget('posts', { _skin: 'cards', cards_thumbnail: 'none' });
    expect(cards.attrs).toMatchObject({ skin: 'cards', show_image: false });
  });
});

describe('Elementor column horizontal align', () => {
  it('leaves full-width widgets as they are (no centered content)', () => {
    const col = column({ align: 'center', content_position: 'bottom' }, [{}, {}]);
    expect(col.attrs.align_items).toBeUndefined();
    expect(col.attrs.flex_direction).toBeUndefined();
    expect(col.attrs.justify_content).toBe('flex-end');
  });

  it('places inline widgets side by side, justified as the column says', () => {
    const col = column({ align: 'space-between', content_position: 'center' }, [
      { _element_width: 'auto' },
      { _element_width: 'initial', _element_custom_width: { unit: '%', size: 30 } },
      {},
    ]);
    expect(col.attrs).toMatchObject({
      flex_direction: 'row',
      flex_wrap: 'wrap',
      justify_content: 'space-between',
      align_content: 'center',
      align_items: 'center',
      column_gap: { size: 0, unit: 'px' },
    });
    const widths = col.children!.map((child) => child.attrs._width);
    expect(widths).toEqual(['auto', 'custom', 'full']);
  });

  it("takes the section's vertical position on the cross axis of such rows", () => {
    const col = column({ align: 'flex-end' }, [{ _element_width: 'auto' }], {
      content_position: 'middle',
    });
    expect(col.attrs).toMatchObject({ justify_content: 'flex-end', align_content: 'center' });
  });
});
