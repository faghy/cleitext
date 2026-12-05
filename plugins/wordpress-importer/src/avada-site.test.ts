/**
 * Avada sites (1.43.0): pages built with Fusion Builder become Fresco pages,
 * the Theme Builder's sections and the Library's elements Fresco Pro
 * templates, Avada's global colors Fresco's kit.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '@cleitext/blocks';
import { REPORT_IT, translateReportText } from './report-i18n';
import { wxrToDocument } from './wxr';

const cdata = (v: string) => `<![CDATA[${v}]]>`;
const meta = (key: string, value: string) =>
  `<wp:postmeta><wp:meta_key>${key}</wp:meta_key><wp:meta_value>${cdata(value)}</wp:meta_value></wp:postmeta>`;
const item = (id: number, type: string, slug: string, body: string, extra = '') =>
  `<item><title>${slug}</title><link>https://club.example/${slug}/</link><dc:creator>ann</dc:creator><wp:post_id>${id}</wp:post_id><wp:post_name>${slug}</wp:post_name><wp:status>publish</wp:status><wp:post_type>${type}</wp:post_type><wp:post_date_gmt>2026-01-02 10:00:00</wp:post_date_gmt><content:encoded>${cdata(body)}</content:encoded>${extra}</item>`;
const term = (domain: string, slug: string) =>
  `<category domain="${domain}" nicename="${slug}">${cdata(slug)}</category>`;

const container = (inner: string, attrs = '') =>
  `[fusion_builder_container type="flex" ${attrs}][fusion_builder_row][fusion_builder_column type="1_1" layout="1_1"]${inner}[/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]`;

/** A synthetic club site built with Avada (no client content). */
const HOME =
  container(
    '[fusion_title size="1" text_color="var(--awb-color4)"]Welcome[/fusion_title][fusion_text]<p>Hello <strong>friends</strong></p>[/fusion_text][fusion_button link="https://club.example/join/"]Join[/fusion_button]',
    'background_color="var(--awb-custom_color_1)"',
  ) +
  container(
    '[fusion_mystery]Kept text[/fusion_mystery][fusion_post_cards post_card="50" number_posts="3" /]',
  );
const LAYOUT = JSON.stringify({
  conditions: {
    singular_post: {
      label: 'All Posts',
      type: 'singular',
      mode: 'include',
      singular: 'singular_post',
    },
    'specific_page|21': { label: 'About', type: 'singular', mode: 'exclude' },
  },
  template_terms: { content: 41, header: 40 },
}).replace(/"/g, '\\"');

const xml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:excerpt="http://wordpress.org/export/1.2/excerpt/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:wp="http://wordpress.org/export/1.2/">
<channel><title>Club</title><link>https://club.example</link><wp:wxr_version>1.2</wp:wxr_version><wp:base_blog_url>https://club.example</wp:base_blog_url>
<wp:author><wp:author_id>1</wp:author_id><wp:author_login>ann</wp:author_login><wp:author_email>ann@example.com</wp:author_email><wp:author_display_name>Ann</wp:author_display_name></wp:author>
${item(10, 'attachment', 'logo', '', '<wp:attachment_url>https://club.example/wp-content/uploads/logo.png</wp:attachment_url>')}
${item(20, 'page', 'home', HOME, meta('_wp_page_template', '100-width.php') + meta('_fusion', 'a:1:{s:14:"page_title_bar";s:2:"no";}') + meta('fusion_builder_status', 'active') + meta('_fusion_builder_custom_css', '.x{color:red}'))}
${item(21, 'page', 'about', container('[fusion_imageframe image_id="10|full"]https://club.example/wp-content/uploads/logo.png[/fusion_imageframe]'))}
${item(22, 'page', 'plain', '<p>No builder [fusion_text]</p>')}
${item(30, 'fusion_tb_layout', 'articles', LAYOUT)}
${item(40, 'fusion_tb_section', 'header', container('[fusion_menu menu="main" /]'), term('fusion_tb_category', 'header'))}
${item(41, 'fusion_tb_section', 'content-article', container('[fusion_tb_content /]'), term('fusion_tb_category', 'content'))}
${item(42, 'fusion_tb_section', 'footer', container('[fusion_text]© Club[/fusion_text]'), term('fusion_tb_category', 'footer'))}
${item(43, 'fusion_tb_section', 'old-header', '[my-header]', term('fusion_tb_category', 'header'))}
${item(50, 'fusion_element', 'post-card', '[fusion_builder_column type="1_1"][fusion_post_card_image /][fusion_tb_content excerpt="yes" /][/fusion_builder_column]', term('element_category', 'post_cards'))}
</channel></rss>`;

const find = (blocks: CxdBlock[], type: string): CxdBlock[] =>
  blocks.flatMap((b) => [...(b.type === type ? [b] : []), ...find(b.children ?? [], type)]);

/** The admin's `t` in Italian. */
const italian = (key: string, values: Record<string, string>) =>
  (REPORT_IT[key] ?? key).replace(/\{(\w+)\}/g, (m, name: string) => values[name] ?? m);

describe('an Avada site', () => {
  const { document, warnings } = wxrToDocument(xml, { locale: 'en' });
  const entry = (slug: string) => document.entries!.find((e) => e.slug === slug)!;

  it('imports pages built with Fusion Builder as Fresco pages, with their page options', () => {
    const home = entry('home');
    expect(home.document!.editor).toEqual({
      id: 'fresco',
      data: { layout: 'full', flush: true, hideTitle: true, customCss: '.x{color:red}' },
    });
    const blocks = home.document!.blocks as CxdBlock[];
    expect(blocks).toHaveLength(2);
    expect(blocks[0]!.attrs.background_color).toBe('var(--fr-c-awb-custom-color-1)');
    expect(find(blocks, 'fresco/heading')[0]!.attrs).toMatchObject({
      title: 'Welcome',
      tag: 'h1',
      title_color: 'var(--fr-c-awb-color4)',
    });
    expect(find(blocks, 'fresco/text')[0]!.attrs.content).toContain('<strong>friends</strong>');
    expect(find(blocks, 'fresco/button')[0]!.attrs.link).toEqual({ url: '/join/' });
    // Post cards show the Library's card, a Fresco Pro template.
    expect(find(blocks, 'fresco-pro/loop-grid')[0]!.attrs.template).toEqual({ $entry: 'post:50' });
    expect(JSON.stringify(blocks)).toContain('Kept text');
    expect(JSON.stringify(blocks)).not.toContain('[fusion_');
    expect(
      find(entry('about').document!.blocks as CxdBlock[], 'fresco/image')[0]!.attrs.image,
    ).toEqual({
      id: 'att:10',
      url: 'https://club.example/wp-content/uploads/logo.png',
    });
    expect(entry('about').document!.editor).toEqual({ id: 'fresco' });
    expect(entry('plain').document!.editor).toBeUndefined();
    expect(warnings).toContain(
      "2 page(s) built with Avada's Fusion Builder were imported as Fresco pages: activate the Fresco plugin to show and edit them.",
    );
    expect(warnings).toContain(
      'home: 1 Avada element(s) "fusion_mystery" have no Fresco counterpart yet: their text, if any, was kept.',
    );
  });

  it('imports the Theme Builder and the Library as Fresco Pro templates, with their conditions', () => {
    const template = (slug: string) => entry(slug).document!.editor!.data!.template;
    expect(entry('content-article').type).toBe('fresco_template');
    expect(template('content-article')).toEqual({
      kind: 'single',
      conditions: [
        { mode: 'include', rule: 'type:article' },
        { mode: 'exclude', rule: { $entry: 'post:21', prefix: 'entry:' } },
      ],
    });
    expect(
      find(entry('content-article').document!.blocks as CxdBlock[], 'cleitext/entry-content'),
    ).toHaveLength(1);
    expect(template('header')).toEqual({
      ...(template('content-article') as object),
      kind: 'header',
    });
    // The footer no layout chose is the global layout's: on every page.
    expect(template('footer')).toEqual({
      kind: 'footer',
      conditions: [{ mode: 'include', rule: 'all' }],
    });
    expect(template('post-card')).toEqual({ kind: 'loop-item', conditions: [] });
    expect(document.entries!.some((e) => e.slug === 'old-header' || e.slug === 'articles')).toBe(
      false,
    );
    expect(warnings).toContain(
      'The Avada Theme Builder section "old-header" is not made with Fusion Builder: it was left out.',
    );
    expect(warnings).toContain(
      '4 Avada Theme Builder section(s) and Library element(s) (1 header, 1 single, 1 footer, 1 loop-item) were imported as Fresco Pro templates: Fresco Pro must be active when importing to keep them. Without it, Fresco shows the header and footer in the theme’s place.',
    );
    expect(warnings).toContain(
      'Avada’s global layout is not in the export: the sections no layout chose (footer) were shown on every page; check them in Fresco Pro → Theme Builder.',
    );
    // Avada's records are not reported as unknown content.
    expect(warnings.some((w) => /fusion_tb|fusion_element/.test(w))).toBe(false);
  });

  it('makes Fresco’s kit of Avada’s colors, and the header and footer without Fresco Pro', () => {
    const fresco = (document.plugins as { fresco: Record<string, unknown> }).fresco;
    const colors = (fresco.kit as { colors: { id: string; value: string }[] }).colors;
    expect(colors.find((c) => c.id === 'awb-color4')!.value).toBe('#65bd7d');
    expect(colors.some((c) => c.id === 'awb-custom-color-1')).toBe(true);
    const locations = fresco.locations as Record<string, { ref: string; rules: unknown[] }>;
    expect(locations.footer).toMatchObject({
      ref: 'post:42',
      rules: [{ mode: 'include', rule: 'all' }],
    });
    expect(locations.header!.ref).toBe('post:40');
    expect(warnings).toContain(
      '1 Avada custom color(s) have no value (awb-custom-color-1): set them in Fresco’s site settings (Global colors).',
    );
  });

  it('takes the colors of Avada’s options when they are given', () => {
    const { document: withOptions, warnings: notes } = wxrToDocument(xml, {
      locale: 'en',
      avadaOptions: {
        color_palette: {
          color4: { color: '#e31e24', label: 'Red' },
          custom_color_1: { color: '#222222', label: 'Ink' },
        },
      },
    });
    const kit = (
      withOptions.plugins as { fresco: { kit: { colors: { id: string; value: string }[] } } }
    ).fresco.kit;
    expect(kit.colors.find((c) => c.id === 'awb-color4')!.value).toBe('#e31e24');
    expect(kit.colors.find((c) => c.id === 'awb-custom-color-1')!.value).toBe('#222222');
    expect(notes.some((w) => w.includes('Avada’s options were not uploaded'))).toBe(false);
  });

  it('has every report line in Italian', () => {
    const left = warnings.filter((line) => translateReportText(line, italian) === null);
    expect(left).toEqual([]);
  });
});

const SAVONA = join(
  import.meta.dirname,
  '../../../../SITI/savonanelcuoredellafrica.org/wxr/savona-all.wxr',
);

describe.skipIf(!existsSync(SAVONA))('a real Avada site (savonanelcuoredellafrica.org)', () => {
  // Read only when the file is there: a skipped describe still runs its body.
  const { document, warnings } = existsSync(SAVONA)
    ? wxrToDocument(readFileSync(SAVONA, 'utf8'), { locale: 'it' })
    : {
        document: { entries: [] } as Partial<ReturnType<typeof wxrToDocument>['document']>,
        warnings: [] as string[],
      };
  const entries = document.entries ?? [];

  it('converts every page, leaving no Fusion shortcode', () => {
    const pages = entries.filter((e) => e.type === 'page');
    expect(pages).toHaveLength(10);
    for (const page of pages) {
      expect(page.document.editor?.id, page.slug).toBe('fresco');
      expect((page.document.blocks as CxdBlock[]).length, page.slug).toBeGreaterThan(0);
    }
    for (const e of entries) expect(JSON.stringify(e.document), e.slug).not.toMatch(/\[\/?fusion_/);
    const blocks = pages.flatMap((p) => p.document.blocks as CxdBlock[]);
    // 50 containers, 134 titles, 15 buttons, 9 images in the export (some are templates').
    expect(find(blocks, 'fresco/heading').length).toBeGreaterThan(120);
    expect(find(blocks, 'fresco/button')).toHaveLength(15);
    expect(find(blocks, 'fresco/image').length).toBeGreaterThan(5);
    expect(find(blocks, 'fresco/html')).toHaveLength(6);
    expect(warnings).toContain(
      "10 page(s) built with Avada's Fusion Builder were imported as Fresco pages: activate the Fresco plugin to show and edit them.",
    );
  });

  it('imports the Theme Builder: the footer everywhere, the articles’ content, the post card', () => {
    const templates = entries.filter((e) => e.type === 'fresco_template');
    expect(templates.map((t) => [t.slug, t.document.editor!.data!.template])).toEqual([
      ['footer', { kind: 'footer', conditions: [{ mode: 'include', rule: 'all' }] }],
      [
        'content-article',
        { kind: 'single', conditions: [{ mode: 'include', rule: 'type:article' }] },
      ],
      ['post-card-1', { kind: 'loop-item', conditions: [] }],
    ]);
    expect(warnings).toContain(
      'The Avada Theme Builder section "Header" is not made with Fusion Builder: it was left out.',
    );
    expect(warnings).toContain(
      '3 Avada Theme Builder section(s) and Library element(s) (1 footer, 1 single, 1 loop-item) were imported as Fresco Pro templates: Fresco Pro must be active when importing to keep them. Without it, Fresco shows the header and footer in the theme’s place.',
    );
    // The report: every line in Italian, no element left unconverted.
    expect(warnings.filter((line) => translateReportText(line, italian) === null)).toEqual([]);
    expect(warnings.some((w) => /Avada element\(s\)/.test(w))).toBe(false);
  });
});
