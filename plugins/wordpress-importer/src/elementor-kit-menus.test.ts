/**
 * Which Elementor kit gives the site its colors and fonts (never an empty
 * one), and which location the menus of nav menu widgets get.
 */
import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '@cleitext/blocks';
import { wxrToDocument } from './wxr';

/** PHP's serialize(), as WordPress writes arrays of post meta in its exports. */
function php(value: unknown): string {
  if (value === null || value === undefined) return 'N;';
  if (typeof value === 'boolean') return `b:${value ? 1 : 0};`;
  if (typeof value === 'number') return Number.isInteger(value) ? `i:${value};` : `d:${value};`;
  if (typeof value === 'string') return `s:${Buffer.byteLength(value, 'utf8')}:"${value}";`;
  const entries = Array.isArray(value)
    ? value.map((v, i) => [i, v] as const)
    : Object.entries(value as object);
  return `a:${entries.length}:{${entries.map(([k, v]) => `${typeof k === 'number' ? `i:${k};` : php(k)}${php(v)}`).join('')}}`;
}

const meta = (key: string, value: string) =>
  `<wp:postmeta><wp:meta_key>${key}</wp:meta_key><wp:meta_value><![CDATA[${value}]]></wp:meta_value></wp:postmeta>`;

const item = (fields: { id: number; title: string; type: string; date?: string; metas?: string }) =>
  `<item><title>${fields.title}</title><dc:creator>ann</dc:creator>
<wp:post_id>${fields.id}</wp:post_id><wp:post_date_gmt>${fields.date ?? '2026-01-01 10:00:00'}</wp:post_date_gmt><wp:post_name>p${fields.id}</wp:post_name>
<wp:post_type>${fields.type}</wp:post_type><wp:status>publish</wp:status><content:encoded><![CDATA[]]></content:encoded>${fields.metas ?? ''}</item>`;

const kit = (id: number, date: string, settings: Record<string, unknown> | null) =>
  item({
    id,
    title: `Kit ${id}`,
    type: 'elementor_library',
    date,
    metas:
      meta('_elementor_template_type', 'kit') +
      (settings ? meta('_elementor_page_settings', php(settings)) : ''),
  });

const colors = (color: string) => ({
  system_colors: [{ _id: 'primary', title: 'Primary', color }],
});

const builder = (elements: unknown[]) =>
  meta('_elementor_edit_mode', 'builder') + meta('_elementor_data', JSON.stringify(elements));

const nav = (settings: Record<string, unknown>) => ({
  id: 'n',
  elType: 'widget',
  widgetType: 'nav-menu',
  settings,
});

const menuItem = (id: number, slug: string, name: string) =>
  item({
    id,
    title: name,
    type: 'nav_menu_item',
    metas:
      meta('_menu_item_type', 'custom') +
      meta('_menu_item_url', 'https://shop.example/') +
      meta('_menu_item_menu_item_parent', '0'),
  }).replace(
    '</item>',
    `<category domain="nav_menu" nicename="${slug}"><![CDATA[${name}]]></category></item>`,
  );

const wxr = (body: string) => `<?xml version="1.0"?>
<rss version="2.0" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel><title>Shop</title><link>https://shop.example</link><wp:wxr_version>1.2</wp:wxr_version><wp:base_blog_url>https://shop.example</wp:base_blog_url>
<wp:author><wp:author_id>1</wp:author_id><wp:author_login>ann</wp:author_login><wp:author_email>ann@shop.example</wp:author_email></wp:author>
<wp:term><wp:term_id>8</wp:term_id><wp:term_taxonomy>nav_menu</wp:term_taxonomy><wp:term_slug>zeta-menu</wp:term_slug><wp:term_name>Zeta</wp:term_name></wp:term>
<wp:term><wp:term_id>9</wp:term_id><wp:term_taxonomy>nav_menu</wp:term_taxonomy><wp:term_slug>footer-links</wp:term_slug><wp:term_name>Footer links</wp:term_name></wp:term>
<wp:term><wp:term_id>10</wp:term_id><wp:term_taxonomy>nav_menu</wp:term_taxonomy><wp:term_slug>alpha-menu</wp:term_slug><wp:term_name>Alpha</wp:term_name></wp:term>
${body}
${menuItem(60, 'zeta-menu', 'Zeta')}
${menuItem(61, 'footer-links', 'Footer links')}
${menuItem(62, 'alpha-menu', 'Alpha')}
<item><title>Home</title><dc:creator>ann</dc:creator><wp:post_id>30</wp:post_id><wp:post_date_gmt>2026-01-01 10:00:00</wp:post_date_gmt><wp:post_name>home</wp:post_name><wp:post_type>page</wp:post_type><wp:status>publish</wp:status><content:encoded><![CDATA[]]></content:encoded>${builder([{ id: 'h', elType: 'widget', widgetType: 'heading', settings: { title: 'Hi' } }])}</item>
</channel></rss>`;

const freskoKit = (document: ReturnType<typeof wxrToDocument>['document']) =>
  (document.plugins?.fresco as { kit?: { colors?: { value: string }[] } } | undefined)?.kit;

describe('The Elementor kit of a site', () => {
  const xml = wxr(
    kit(2, '2024-01-01 10:00:00', colors('#112233')) +
      kit(3, '2025-01-01 10:00:00', colors('#445566')) +
      // The newest kits are empty: an import that was dropped, a reset.
      kit(5, '2026-06-01 10:00:00', {}) +
      kit(6, '2026-07-01 10:00:00', null),
  );

  it('is never an empty one: the most recent with colors or fonts', () => {
    const { document } = wxrToDocument(xml, { locale: 'en' });
    expect(freskoKit(document)?.colors?.[0]?.value).toBe('#445566');
  });

  it('is the active one when its id is known', () => {
    const { document } = wxrToDocument(xml, { locale: 'en', elementorActiveKit: 2 });
    expect(freskoKit(document)?.colors?.[0]?.value).toBe('#112233');
    // An empty active kit is passed over.
    const empty = wxrToDocument(xml, { locale: 'en', elementorActiveKit: 5 }).document;
    expect(freskoKit(empty)?.colors?.[0]?.value).toBe('#445566');
  });
});

describe('Menus of Elementor nav menu widgets', () => {
  const template = (id: number, kind: string, settings: Record<string, unknown>) =>
    item({
      id,
      title: `${kind} ${id}`,
      type: 'elementor_library',
      metas:
        meta('_elementor_template_type', kind) +
        meta('_elementor_conditions', php(['include/general'])) +
        builder([{ id: 'c', elType: 'container', settings: {}, elements: [nav(settings)] }]),
    });
  const navOf = (document: ReturnType<typeof wxrToDocument>['document'], ref: string) =>
    (document.entries!.find((e) => e.ref === ref)!.document.blocks[0] as CxdBlock).children!.find(
      (b) => b.type === 'fresco/nav-menu',
    )!;

  it("go to the locations every theme has: the header's to primary, the footer's to footer", () => {
    const { document } = wxrToDocument(
      wxr(
        template(20, 'header', { menu: 'zeta-menu' }) +
          template(21, 'footer', { menu: '9' }) +
          template(22, 'section', { menu: 'alpha-menu' }),
      ),
      { locale: 'en' },
    );
    expect(navOf(document, 'post:20').attrs.location).toBe('primary');
    expect(navOf(document, 'post:21').attrs.location).toBe('footer');
    // Other menus keep a location of their own.
    expect(navOf(document, 'post:22').attrs.location).toBe('alpha-menu');
    const locations = Object.fromEntries(document.menus!.map((m) => [m.name, m.location]));
    expect(locations).toEqual({ Zeta: 'primary', 'Footer links': 'footer', Alpha: 'alpha-menu' });
  });

  it("show Elementor's default menu (the first by name) when the widget has none set", () => {
    const { document } = wxrToDocument(wxr(template(20, 'header', {})), { locale: 'en' });
    expect(navOf(document, 'post:20').attrs.location).toBe('primary');
    const alpha = document.menus!.find((m) => m.name === 'Alpha');
    expect(alpha?.location).toBe('primary');
  });
});
