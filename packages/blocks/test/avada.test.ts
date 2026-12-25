import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '../src/index.js';
import {
  fusionKit,
  fusionOptions,
  fusionToFresco,
  isFusionLayout,
  parseFusion,
  type FusionContext,
  type FusionNode,
} from '../src/elementor.js';

const b64 = (text: string) => Buffer.from(text, 'utf8').toString('base64');

const context = (warnings: string[] = [], extra: Partial<FusionContext> = {}): FusionContext => ({
  mediaRef: (n) => `att:${n}`,
  warn: (m) => warnings.push(m),
  attachmentUrl: (n) => `https://old.example/wp-content/uploads/${n}.jpg`,
  attachmentId: (url) => Number(/\/(\d+)\.jpg$/.exec(url)?.[1]) || undefined,
  menuLocation: (menu) => menu,
  origin: 'https://old.example',
  entryRef: (id) => (id === 572 ? 'post:572' : undefined),
  ...extra,
});

const find = (blocks: CxdBlock[], type: string): CxdBlock[] =>
  blocks.flatMap((b) => [...(b.type === type ? [b] : []), ...find(b.children ?? [], type)]);

/** A layout: one container, one full column, the elements inside. */
const page = (elements: string, column = 'type="1_1"', container = '') =>
  `[fusion_builder_container ${container}][fusion_builder_row][fusion_builder_column ${column}]${elements}[/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]`;

const convert = (layout: string, warnings: string[] = [], extra: Partial<FusionContext> = {}) =>
  fusionToFresco(layout, context(warnings, extra)) ?? [];

describe('Fusion Builder layouts', () => {
  it('reads containers, rows, columns and elements as a tree, text in order', () => {
    const tree = parseFusion(
      page(
        '<p>Before</p>[fusion_text]Hi [fusion_highlight]there[/fusion_highlight][/fusion_text][fusion_separator style_type="none" /]After',
      ),
    );
    expect(tree).toHaveLength(1);
    const column = (tree[0]!.parts[0] as FusionNode).parts[0] as FusionNode;
    expect(column.tag).toBe('fusion_builder_column');
    expect(column.parts.map((p) => (typeof p === 'string' ? p : p.tag))).toEqual([
      '<p>Before</p>',
      'fusion_text',
      'fusion_separator',
      'After',
    ]);
    // Shortcodes inside a text element are its text.
    expect((column.parts[1] as FusionNode).parts).toEqual([
      'Hi [fusion_highlight]there[/fusion_highlight]',
    ]);
    expect(isFusionLayout('[fusion_builder_container type="flex"]')).toBe(true);
    expect(isFusionLayout('<p>[fusion_text]x[/fusion_text]</p>')).toBe(false);
  });

  it('reads elements without an end of their own', () => {
    const tree = parseFusion(
      '[fusion_builder_column type="1_2"][fusion_menu menu="main"][fusion_text]A[/fusion_text][/fusion_builder_column]',
    );
    const parts = tree[0]!.parts as FusionNode[];
    expect(parts.map((p) => p.tag)).toEqual(['fusion_menu', 'fusion_text']);
    expect(parts[1]!.parts).toEqual(['A']);
  });
});

describe('Fusion Builder → Fresco: structure', () => {
  it('converts containers and columns: widths, spacing, padding, backgrounds, visibility', () => {
    const blocks = convert(
      '[fusion_builder_container type="flex" hundred_percent="no" flex_align_items="center" padding_top="60px" padding_bottom="40px" padding_top_small="20px" background_color="var(--awb-color4)" link_color="var(--awb-color1)" menu_anchor="online" class="band" z_index="9"][fusion_builder_row]' +
        '[fusion_builder_column type="1_3" first="true" last="false" hide_on_mobile="large-visibility"][fusion_text]A[/fusion_text][/fusion_builder_column]' +
        '[fusion_builder_column type="2_3" first="false" last="true" margin_bottom="0px" background_type="image" background_image="https://old.example/wp-content/uploads/7.jpg" background_size="contain" background_position="left top" padding_top="10px" padding_left="20%" padding_right="20%" link="https://old.example/a/" border_sizes_top="1px" border_color="#cccccc" border_radius_top_left="10px"][fusion_text]B[/fusion_text][/fusion_builder_column]' +
        '[/fusion_builder_row][/fusion_builder_container]',
    );
    expect(blocks).toHaveLength(1);
    const row = blocks[0]!;
    expect(row.attrs).toMatchObject({
      content_width: 'boxed',
      boxed_width: { size: 1200, unit: 'px' },
      flex_direction: 'row',
      flex_wrap: 'wrap',
      align_items: 'center',
      gap: { size: 0, unit: 'px' },
      _padding: { top: 60, right: 0, bottom: 40, left: 0, unit: 'px' },
      '_padding@mobile': { top: 20, bottom: 40 },
      background_color: 'var(--fr-c-awb-color4)',
      _css_id: 'online',
      _css_classes: 'band',
      _z_index: 9,
    });
    expect(String(row.attrs._custom_css)).toContain('selector a{color:var(--fr-c-awb-color1)}');
    const [first, second] = row.children!;
    // Half of Avada's 4% spacing between the columns, none at the edges.
    expect(first!.attrs).toMatchObject({
      width: { size: 33.333, unit: '%' },
      'width@mobile': { size: 100, unit: '%' },
      _padding: { left: 0, right: 2, unit: '%' },
      _margin: { bottom: 20 },
      _hide_tablet: true,
      _hide_mobile: true,
    });
    expect(first!.attrs._hide_desktop).toBeUndefined();
    // A column with a look of its own: the spacing outside, the look on the box inside.
    expect(second!.attrs).toMatchObject({
      width: { size: 66.667, unit: '%' },
      _padding: { left: 2, right: 0 },
    });
    const inner = second!.children![0]!;
    expect(inner.attrs).toMatchObject({
      background_image: { id: 'att:7' },
      background_size: 'contain',
      background_position: 'top left',
      // 20% of the column (800px), with the 10px above: pixels.
      _padding: { top: 10, left: 160, right: 160, unit: 'px' },
      html_tag: 'a',
      link: { url: '/a/' },
      border_style: 'solid',
      border_color: '#cccccc',
    });
    expect(find(blocks, 'fresco/text')).toHaveLength(2);
  });

  it('converts full-width containers, gradients, videos, heights, drafts, inner rows and loose columns', () => {
    const warnings: string[] = [];
    const blocks = convert(
      '[fusion_builder_container hundred_percent="yes" hundred_percent_height="min" min_height="500px" gradient_start_color="#ff0000" gradient_end_color="#0000ff" linear_angle="90"][fusion_builder_row][fusion_builder_column type="1_1"]' +
        '[fusion_builder_row_inner][fusion_builder_column_inner type="1_2"][fusion_text]A[/fusion_text][/fusion_builder_column_inner][fusion_builder_column_inner type="1_2"][fusion_text]B[/fusion_text][/fusion_builder_column_inner][/fusion_builder_row_inner]' +
        '[/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]' +
        '[fusion_builder_container status="draft"][fusion_builder_row][fusion_builder_column type="1_1"][fusion_text]Hidden[/fusion_text][/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]' +
        '[fusion_builder_container video_url="https://www.youtube.com/watch?v=abc" flex_column_spacing="0px"][fusion_builder_row][fusion_builder_column type="1_2"][fusion_text]V[/fusion_text][/fusion_builder_column][fusion_builder_column type="1_2"][fusion_text]W[/fusion_text][/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]' +
        '[fusion_builder_column type="1_2"][fusion_text]Loose[/fusion_text][/fusion_builder_column]',
      warnings,
    );
    expect(blocks).toHaveLength(3);
    expect(blocks[0]!.attrs).toMatchObject({
      content_width: 'full',
      _padding: { left: 30, right: 30 },
      min_height: { size: 500, unit: 'px' },
      background_type: 'gradient',
      background_color: '#ff0000',
      background_color_b: '#0000ff',
      background_angle: { size: 90, unit: 'deg' },
    });
    expect(find(blocks[0]!.children!, 'fresco/text')).toHaveLength(2);
    expect(JSON.stringify(blocks)).not.toContain('Hidden');
    expect(warnings).toContain('Avada containers saved as drafts were left out.');
    expect(blocks[1]!.attrs.background_video).toEqual({
      id: null,
      url: 'https://www.youtube.com/watch?v=abc',
    });
    // No spacing: no gutters.
    expect(blocks[1]!.children!.map((c) => c.attrs._padding)).toEqual([
      expect.objectContaining({ left: 0, right: 0 }),
      expect.objectContaining({ left: 0, right: 0 }),
    ]);
    expect(blocks[2]!.children![0]!.attrs.width).toEqual({ size: 50, unit: '%' });
  });
});

describe('Fusion Builder → Fresco: text', () => {
  it('converts texts and titles (global colors, fonts, margins, dynamic titles)', () => {
    const blocks = convert(
      page(
        '[fusion_text content_alignment="justify" content_alignment_small="center" text_color="var(--awb-color8)" font_size="16px" margin_bottom="40px"]Line one\n\nLine [fusion_dropcap]t[/fusion_dropcap]wo [fusion_fontawesome icon="fa-heart fas" /][fusion_unknown_inline]kept[/fusion_unknown_inline][/fusion_text]' +
          '[fusion_title size="2" content_align="left" font_size="48px" text_color="#5d5d5d" fusion_font_family_title_font="circe" fusion_font_variant_title_font="800" margin_top="0px"]<h2 class="x"><strong>WELCOME</strong> <strong>HOME</strong></h2>[/fusion_title]' +
          `[fusion_title size="1" dynamic_params="${b64(JSON.stringify({ element_content: { data: 'post_title' } }))}"]Your Content Goes Here[/fusion_title]` +
          `[fusion_title size="2" title_link="on" dynamic_params="${b64(JSON.stringify({ element_content: { data: 'post_title' }, link_url: { data: 'post_permalink' } }))}"]Your Content Goes Here[/fusion_title]` +
          '[fusion_table]<table><tr><td>1</td></tr></table>[/fusion_table]',
      ),
    );
    const text = find(blocks, 'fresco/text')[0]!;
    expect(text.attrs).toMatchObject({
      align: 'justify',
      'align@mobile': 'center',
      color: 'var(--fr-c-awb-color8)',
      typography_size: { size: 16, unit: 'px' },
      _margin: { bottom: 40 },
    });
    expect(text.attrs.content).toContain('<p>Line one</p>');
    expect(text.attrs.content).toContain(
      '<span style="float:left;font-size:3em;line-height:1;margin:0 0.1em 0 0">t</span>',
    );
    expect(text.attrs.content).toContain('<i class="fas fa-heart" aria-hidden="true"></i>');
    expect(text.attrs.content).toContain('kept');
    expect(JSON.stringify(blocks)).not.toContain('[fusion_');
    const heading = find(blocks, 'fresco/heading')[0]!;
    expect(heading.attrs).toMatchObject({
      title: 'WELCOME HOME',
      tag: 'h2',
      align: 'left',
      title_color: '#5d5d5d',
      title_typography_size: { size: 48, unit: 'px' },
      title_typography_family: 'circe',
      title_typography_weight: '800',
      title_typography_line: { size: 1.17, unit: 'em' },
      _margin: { top: 0, bottom: 15 },
    });
    expect(find(blocks, 'fresco-pro/post-title')[0]!.attrs.tag).toBe('h1');
    expect(find(blocks, 'fresco-pro/post-title')[0]!.attrs.link).toBeUndefined();
    // A title linked to its post (Avada's post cards) keeps the link.
    expect(find(blocks, 'fresco-pro/post-title')[1]!.attrs).toMatchObject({
      tag: 'h2',
      link: true,
    });
    expect(find(blocks, 'fresco/text')[1]!.attrs.content).toContain('<table>');
  });
});

describe('Fusion Builder → Fresco: media', () => {
  it('converts images, galleries, logo carousels, sliders and videos', () => {
    const warnings: string[] = [];
    const blocks = convert(
      page(
        '[fusion_imageframe image_id="886|full" max_width="150px" align="center" link="https://old.example/" linktarget="_blank" bordersize="1" bordercolor="#c8c8c8" borderradius="16px" alt="Logo"]https://old.example/wp-content/uploads/logo.png[/fusion_imageframe]' +
          '[fusion_imageframe lightbox="yes"]https://old.example/wp-content/uploads/12.jpg[/fusion_imageframe]' +
          '[fusion_imageframe][/fusion_imageframe]' +
          '[fusion_gallery layout="masonry" columns="4" column_spacing="10px"][fusion_gallery_image image="https://old.example/wp-content/uploads/1.jpg" image_id="1|full" /][fusion_gallery_image image_id="2" /][/fusion_gallery]' +
          '[fusion_images columns="3" autoplay="yes"][fusion_image image="https://old.example/wp-content/uploads/3.jpg" link="https://partner.example/" linktarget="_blank" /][/fusion_images]' +
          '[fusion_slider][fusion_slide type="image" link="https://old.example/x/"]https://old.example/wp-content/uploads/4.jpg[/fusion_slide][fusion_slide type="video"]v[/fusion_slide][/fusion_slider]' +
          '[fusion_youtube id="dQw4w9WgXcQ" autoplay="yes" /][fusion_vimeo id="https://vimeo.com/1" /][fusion_video video="https://old.example/v.mp4" loop="yes" /]',
      ),
      warnings,
    );
    const [logo, lightbox] = find(blocks, 'fresco/image');
    expect(logo!.attrs).toMatchObject({
      image: { id: 'att:886', url: 'https://old.example/wp-content/uploads/logo.png', alt: 'Logo' },
      image_size: 'full',
      align: 'center',
      max_width: { size: 150, unit: 'px' },
      link_to: 'custom',
      link: { url: '/', newTab: true },
      image_border_style: 'solid',
      image_border_color: '#c8c8c8',
    });
    expect(lightbox!.attrs).toMatchObject({ image: { id: 'att:12' }, link_to: 'file' });
    expect(warnings).toContain('Avada images without a picture in the export were left out.');
    const gallery = find(blocks, 'fresco/gallery')[0]!;
    expect(gallery.attrs).toMatchObject({ columns: 4, gap: { size: 10, unit: 'px' } });
    expect(gallery.attrs.images).toEqual([
      { id: 'att:1', url: 'https://old.example/wp-content/uploads/1.jpg' },
      { id: 'att:2', url: 'https://old.example/wp-content/uploads/2.jpg' },
    ]);
    expect(warnings).toContain('Avada masonry galleries became grids.');
    const [logos, slider] = find(blocks, 'fresco/image-carousel');
    expect(logos!.attrs).toMatchObject({ per_view: 3 });
    expect((logos!.attrs.images as { link?: { url: string } }[])[0]!.link?.url).toBe(
      'https://partner.example/',
    );
    expect(slider!.attrs).toMatchObject({ per_view: 1, effect: 'fade' });
    expect(slider!.attrs.images).toHaveLength(1);
    expect(warnings).toContain('videos of Avada sliders were left out.');
    const videos = find(blocks, 'fresco/video');
    expect(videos.map((v) => v.attrs.source)).toEqual(['youtube', 'vimeo', 'hosted']);
    expect(videos[0]!.attrs).toMatchObject({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      autoplay: true,
    });
    expect(videos[2]!.attrs).toMatchObject({
      external: true,
      external_url: 'https://old.example/v.mp4',
      loop: true,
    });
  });
});

describe('Fusion Builder → Fresco: actions and boxes', () => {
  it('converts buttons, separators, section separators, content boxes, tagline boxes and alerts', () => {
    const warnings: string[] = [];
    const blocks = convert(
      page(
        '[fusion_button link="https://old.example/contact/" target="_blank" alignment="right" color="custom" accent_color="var(--awb-color4)" accent_hover_color="var(--awb-color1)" border_top="2px" border_right="2px" border_bottom="2px" border_left="2px" border_color="var(--awb-custom_color_1)" border_radius_top_left="25px" border_radius_top_right="25px" border_radius_bottom_right="25px" border_radius_bottom_left="25px" icon="fa-envelope far" icon_position="right" size="medium"]WRITE US[/fusion_button]' +
          '[fusion_separator style_type="default" top_margin="20px" bottom_margin="40px" width="40px" alignment="left" sep_color="#333333" /]' +
          '[fusion_separator style_type="single dashed" border_size="2" /]' +
          '[fusion_separator style_type="none" top_margin="30px" bottom_margin="20px" /]' +
          '[fusion_section_separator divider_type="bigtriangle" divider_candy="bottom" backgroundcolor="#eeeeee" /]' +
          '[fusion_content_boxes columns="2" layout="icon-on-top" iconcolor="#ffffff" circlecolor="#ff0000" title_color="#111111"][fusion_content_box title="Fast" icon="fa-bolt fas" link="https://old.example/fast/"]Very <strong>fast</strong>.[/fusion_content_box][fusion_content_box title="Pictured" image="https://old.example/wp-content/uploads/5.jpg"]With a picture.[/fusion_content_box][/fusion_content_boxes]' +
          '[fusion_tagline_box title="Join us" description="Be part of it" button="Sign up" link="https://old.example/join/" backgroundcolor="#f6f6f6" border="1px" bordercolor="#dddddd" content_alignment="center"]More text.[/fusion_tagline_box]' +
          '[fusion_alert type="error" dismissable="no"]Something went wrong.[/fusion_alert]',
      ),
      warnings,
    );
    const [button] = find(blocks, 'fresco/button');
    expect(button!.attrs).toMatchObject({
      text: 'WRITE US',
      link: { url: '/contact/', newTab: true },
      align: 'right',
      size: 'md',
      text_color: 'var(--fr-c-awb-color4)',
      'text_color:hover': 'var(--fr-c-awb-color1)',
      // No background of its own: Avada's default button color.
      background_color: 'var(--fr-c-awb-color5)',
      border_style: 'solid',
      border_width: { top: 2, right: 2, bottom: 2, left: 2, unit: 'px' },
      border_color: 'var(--fr-c-awb-custom-color-1)',
      border_radius: { top: 25, right: 25, bottom: 25, left: 25, unit: 'px' },
      icon: { set: 'regular', name: 'envelope' },
      icon_position: 'after',
      padding: { top: 11, right: 23, bottom: 11, left: 23, unit: 'px' },
    });
    const [line, dashed] = find(blocks, 'fresco/divider');
    // Avada's default separator: a double line.
    expect(line!.attrs).toMatchObject({
      style: 'double',
      color: '#333333',
      width: { size: 40, unit: 'px' },
      align: 'left',
      _margin: { top: 20, bottom: 40 },
    });
    expect(dashed!.attrs).toMatchObject({
      style: 'dashed',
      weight: { size: 2, unit: 'px' },
      color: 'var(--fr-c-awb-color3)',
    });
    expect(find(blocks, 'fresco/spacer')[0]!.attrs.space).toEqual({ size: 50, unit: 'px' });
    const shape = blocks[0]!
      .children!.flatMap((c) => c.children ?? [])
      .find((c) => c.attrs.shape_bottom);
    expect(shape!.attrs).toMatchObject({ shape_bottom: 'triangle', shape_bottom_color: '#eeeeee' });
    const iconBox = find(blocks, 'fresco/icon-box')[0]!;
    expect(iconBox.attrs).toMatchObject({
      title: 'Fast',
      description: 'Very fast.',
      position: 'top',
      icon: { set: 'solid', name: 'bolt' },
      view: 'stacked',
      icon_primary_color: '#ff0000',
      icon_secondary_color: '#ffffff',
      title_color: '#111111',
      link: { url: '/fast/' },
    });
    expect(find(blocks, 'fresco/image-box')[0]!.attrs.image).toEqual({
      id: 'att:5',
      url: 'https://old.example/wp-content/uploads/5.jpg',
    });
    const tagline = find(blocks, 'fresco/button').find((b) => b.attrs.text === 'Sign up');
    expect(tagline!.attrs.link).toEqual({ url: '/join/' });
    expect(find(blocks, 'fresco/heading').map((h) => h.attrs.title)).toContain('Join us');
    expect(find(blocks, 'fresco/alert')[0]!.attrs).toMatchObject({
      kind: 'danger',
      description: 'Something went wrong.',
      dismiss: false,
    });
    expect(warnings).toContain(
      'Avada section separators became shape dividers: check their position.',
    );
  });
});

describe('Fusion Builder → Fresco: lists, icons and interactive elements', () => {
  it('converts checklists, icons, tabs, accordions, counters and progress bars', () => {
    const warnings: string[] = [];
    const blocks = convert(
      page(
        '[fusion_checklist icon="fa-check fas" iconcolor="#00aa00" size="18px"][fusion_li_item]<p>One</p>[/fusion_li_item][fusion_li_item icon="fa-star far"]Two [fusion_highlight color="#ffff00"]!![/fusion_highlight][/fusion_li_item][/fusion_checklist]' +
          '[fusion_fontawesome icon="fa-leaf fas" size="40px" iconcolor="#ffffff" circle="yes" circlecolor="#00aa00" alignment="center" /]' +
          '[fusion_tabs layout="vertical"][fusion_tab title="First"]Tab text[fusion_imageframe]https://old.example/wp-content/uploads/9.jpg[/fusion_imageframe][/fusion_tab][fusion_tab title="Second"]More[/fusion_tab][/fusion_tabs]' +
          '[fusion_accordion type="toggles"][fusion_toggle title="Q1" open="yes"]A1[/fusion_toggle][fusion_toggle title="Q2"]A2[/fusion_toggle][/fusion_accordion]' +
          '[fusion_counters_box columns="2" color="#ff0000"][fusion_counter_box value="1500" unit="+" delimiter="."]Volunteers[/fusion_counter_box][fusion_counter_box value="20" unit="€" unit_pos="prefix" direction="down"]Euros[/fusion_counter_box][/fusion_counters_box]' +
          '[fusion_counters_circle][fusion_counter_circle value="75" filledcolor="#00ff00"]Done[/fusion_counter_circle][/fusion_counters_circle]' +
          '[fusion_progress percentage="60" filledcolor="var(--awb-color5)" unfilledcolor="#eeeeee" height="20px" show_percentage="no"]Funds[/fusion_progress]',
      ),
      warnings,
    );
    const list = find(blocks, 'fresco/icon-list')[0]!;
    expect(list.attrs.items).toEqual([
      expect.objectContaining({ text: 'One', icon: { set: 'solid', name: 'check' } }),
      expect.objectContaining({
        text: 'Two <mark style="background-color:#ffff00">!!</mark>',
        icon: { set: 'regular', name: 'star' },
      }),
    ]);
    expect(list.attrs).toMatchObject({
      icon_color: '#00aa00',
      icon_size: { size: 18, unit: 'px' },
    });
    expect(find(blocks, 'fresco/icon')[0]!.attrs).toMatchObject({
      icon: { set: 'solid', name: 'leaf' },
      view: 'stacked',
      shape: 'circle',
      primary_color: '#00aa00',
      secondary_color: '#ffffff',
      size: { size: 40, unit: 'px' },
      align: 'center',
    });
    const tabs = find(blocks, 'fresco/tabs')[0]!;
    expect(tabs.children!.map((c) => c.attrs._title)).toEqual(['First', 'Second']);
    expect(tabs.attrs.tabs_direction).toBe('left');
    expect(find(tabs.children!, 'fresco/image')).toHaveLength(1);
    const accordion = find(blocks, 'fresco/accordion')[0]!;
    expect(accordion.children!.map((c) => c.attrs._title)).toEqual(['Q1', 'Q2']);
    expect(accordion.attrs.multiple).toBe(true);
    expect(accordion.attrs.open).toBeUndefined();
    const counters = find(blocks, 'fresco/counter');
    expect(counters[0]!.attrs).toMatchObject({
      start: 0,
      end: 1500,
      suffix: '+',
      title: 'Volunteers',
      number_color: '#ff0000',
      separator_char: '.',
    });
    expect(counters[1]!.attrs).toMatchObject({ start: 20, end: 0, prefix: '€' });
    expect(counters[2]!.attrs).toMatchObject({ end: 75, suffix: '%', number_color: '#00ff00' });
    expect(warnings).toContain('Avada circle counters became number counters.');
    expect(find(blocks, 'fresco/progress')[0]!.attrs).toMatchObject({
      title: 'Funds',
      percent: { size: 60, unit: '%' },
      show_percent: false,
      bar_color: 'var(--fr-c-awb-color5)',
      track_color: '#eeeeee',
      height: { size: 20, unit: 'px' },
    });
  });
});

describe('Fusion Builder → Fresco: people, quotes and other elements', () => {
  it('converts people, testimonials, maps, code, social links, menus and the rest', () => {
    const warnings: string[] = [];
    const blocks = convert(
      page(
        '[fusion_person name="Ann" title="Chair" picture="https://old.example/wp-content/uploads/6.jpg" facebook="https://facebook.com/ann" email="ann@example.com"]Her story.[/fusion_person]' +
          '[fusion_testimonials][fusion_testimonial name="Bob" company="ACME" image="https://old.example/wp-content/uploads/8.jpg"]Great work.[/fusion_testimonial][fusion_testimonial name="Eve"]Thanks.[/fusion_testimonial][/fusion_testimonials]' +
          '[fusion_map address="Via Roma 1, Savona|Via Po 2" zoom="12" height="400px" /]' +
          `[fusion_code]${b64('<div class="x">Ciao è</div>')}[/fusion_code]` +
          '[fusion_social_links facebook="https://www.facebook.com/x" instagram="https://www.instagram.com/x/" twitter="https://twitter.com/x" icon_colors="var(--awb-color1)" alignment="center" /]' +
          '[fusion_menu menu="main-menu" direction="column" color="var(--awb-color1)" active_color="var(--awb-color8)" breakpoint="never" /]' +
          '[fusion_modal name="info" title="Info"]Hidden text[/fusion_modal]' +
          '[fusion_widget_area name="sidebar-1" /]' +
          '[fusion_countdown countdown_end="2030-01-01"]Soon[/fusion_countdown]',
      ),
      warnings,
    );
    expect(find(blocks, 'fresco/heading').map((h) => h.attrs.title)).toContain('Ann');
    const social = find(blocks, 'fresco/social-icons');
    expect((social[0]!.attrs.items as { link: { url: string } }[]).map((i) => i.link.url)).toEqual([
      'https://facebook.com/ann',
      'mailto:ann@example.com',
    ]);
    const testimonials = find(blocks, 'fresco/testimonial');
    expect(testimonials.map((t) => t.attrs.name)).toEqual(['Bob', 'Eve']);
    expect(testimonials[0]!.attrs).toMatchObject({
      content: 'Great work.',
      job: 'ACME',
      image: { id: 'att:8' },
    });
    expect(warnings).toContain('Avada testimonial sliders became a list of testimonials.');
    expect(find(blocks, 'fresco/google-maps')[0]!.attrs).toMatchObject({
      address: 'Via Roma 1, Savona',
      zoom: 12,
      height: { size: 400, unit: 'px' },
    });
    expect(find(blocks, 'fresco/html')[0]!.attrs.code).toBe('<div class="x">Ciao è</div>');
    expect(social[1]!.attrs).toMatchObject({
      look: 'custom',
      secondary: 'var(--fr-c-awb-color1)',
      align: 'center',
    });
    expect(
      (social[1]!.attrs.items as { icon: { name: string } }[]).map((i) => i.icon.name),
    ).toEqual(['facebook-f', 'instagram', 'x-twitter']);
    expect(find(blocks, 'fresco/nav-menu')[0]!.attrs).toMatchObject({
      location: 'main-menu',
      layout: 'vertical',
      toggle: 'none',
      link_color: 'var(--fr-c-awb-color1)',
      current_color: 'var(--fr-c-awb-color8)',
    });
    const modal = find(blocks, 'fresco/container').find((c) => c.attrs._css_id === 'info');
    expect(modal!.attrs).toMatchObject({
      _css_classes: 'fusion-modal',
      _hide_desktop: true,
      _hide_tablet: true,
      _hide_mobile: true,
    });
    expect(find(modal!.children!, 'fresco/heading')[0]!.attrs.title).toBe('Info');
    expect(warnings).toContain(
      'Avada widget areas were left out (their widgets are not in the export).',
    );
    expect(warnings).toContain(
      '1 Avada element(s) "fusion_countdown" have no Fresco counterpart yet: their text, if any, was kept.',
    );
    expect(JSON.stringify(blocks)).toContain('Soon');
  });

  it('converts posts, post cards, sharing, forms, global elements and Theme Builder elements', () => {
    const warnings: string[] = [];
    const form =
      '[fusion_form_text label="Name" name="name" required="yes" /][fusion_form_email label="Email" name="email" /]' +
      `[fusion_form_select label="Topic" name="topic" options="${b64(
        JSON.stringify([
          [0, 'Help', 'help'],
          [0, 'Other', 'other'],
        ]),
      )}" /]` +
      '[fusion_form_notice /][fusion_form_submit]Send it[/fusion_form_submit]';
    const blocks = convert(
      page(
        '[fusion_blog layout="grid" blog_grid_columns="2" number_posts="4" excerpt="no" cat_slug="news" /]' +
          '[fusion_post_cards post_card="572" number_posts="6" columns="2" column_spacing="40" post_type="post" scrolling="pagination" /]' +
          '[fusion_sharing tagline="Share" social_share_links="facebook,twitter,email" /]' +
          '[fusion_form form_post_id="900" /][fusion_global id="901" /]' +
          '[fusion_tb_content excerpt="yes" /][fusion_tb_content /][fusion_post_card_image /][fusion_tb_meta meta="author,published_date" /][fusion_breadcrumbs /]',
      ),
      warnings,
      {
        form: (n) => (n === 900 ? { title: 'Contact', content: form } : undefined),
        library: (n) => (n === 901 ? '[fusion_text]From the library[/fusion_text]' : undefined),
      },
    );
    expect(find(blocks, 'fresco-pro/posts')[0]!.attrs).toMatchObject({
      columns: 2,
      per_page: 4,
      show_excerpt: false,
      source: 'article',
    });
    expect(warnings).toContain(
      'the categories chosen by Avada’s blog elements were left out: choose them in Fresco.',
    );
    expect(find(blocks, 'fresco-pro/loop-grid')[0]!.attrs).toMatchObject({
      template: { $entry: 'post:572' },
      per_page: 6,
      columns: 2,
      column_gap: { size: 40, unit: 'px' },
      pagination: 'numbers',
    });
    expect(
      (find(blocks, 'fresco-pro/share-buttons')[0]!.attrs.networks as { network: string }[]).map(
        (n) => n.network,
      ),
    ).toEqual(['facebook', 'x', 'email']);
    const fields = find(blocks, 'fresco-pro/form')[0]!.attrs;
    expect(fields).toMatchObject({ form_name: 'Contact', button_text: 'Send it' });
    expect(fields.fields).toEqual([
      expect.objectContaining({ type: 'text', label: 'Name', field_id: 'name', required: true }),
      expect.objectContaining({ type: 'email', label: 'Email' }),
      expect.objectContaining({ type: 'select', options: 'Help\nOther' }),
    ]);
    expect(warnings).toContain(
      'some fields of Avada forms (notices, ratings, images…) were left out.',
    );
    expect(JSON.stringify(blocks)).toContain('From the library');
    expect(find(blocks, 'fresco-pro/post-excerpt')).toHaveLength(1);
    expect(find(blocks, 'cleitext/entry-content')).toHaveLength(1);
    expect(find(blocks, 'fresco-pro/featured-image')).toHaveLength(1);
    expect(find(blocks, 'fresco-pro/post-info')[0]!.attrs).toMatchObject({
      show_date: true,
      show_author: true,
      show_terms: false,
    });
    expect(find(blocks, 'fresco-pro/breadcrumbs')).toHaveLength(1);
  });
});

describe('Avada options', () => {
  it('reads the options file and makes the kit of global colors', () => {
    const file = {
      fusion_options: {
        site_width: '1170px',
        color_palette: {
          color1: { color: '#ffffff', label: 'White' },
          color4: { color: '#e31e24', label: 'Brand red' },
          custom_color_1: { color: '#333333', label: 'Ink' },
        },
      },
    };
    const options = fusionOptions(file);
    expect(options?.site_width).toBe('1170px');
    expect(fusionOptions({ et_divi: { accent_color: '#000' } })).toBeNull();
    const { kit, missing } = fusionKit(options, [
      'awb-color4',
      'awb-custom-color-1',
      'awb-custom-color-2',
    ]);
    const colors = kit.colors as { id: string; title: string; value: string }[];
    expect(colors.find((c) => c.id === 'awb-color4')).toEqual({
      id: 'awb-color4',
      title: 'Brand red',
      value: '#e31e24',
    });
    expect(colors.find((c) => c.id === 'awb-color5')!.value).toBe('#198fd9');
    expect(colors.find((c) => c.id === 'awb-custom-color-1')!.value).toBe('#333333');
    expect(missing).toEqual(['awb-custom-color-2']);
    expect(kit.containerWidth).toEqual({ size: 1170, unit: 'px' });
    // The options' own button colors and site width are used by the pages.
    const blocks = convert(page('[fusion_button]Go[/fusion_button]'), [], {
      options: { ...options, button_gradient_top_color: '#123456', site_width: '1170px' },
    });
    expect(find(blocks, 'fresco/button')[0]!.attrs.background_color).toBe('#123456');
    expect(blocks[0]!.attrs.boxed_width).toEqual({ size: 1170, unit: 'px' });
  });
});

describe('Fusion Builder → Fresco: dynamic images', () => {
  it('turns the featured image of a layout into the Featured image element', () => {
    const blocks = convert(
      page(
        `[fusion_imageframe dynamic_params="${b64(JSON.stringify({ element_content: { data: 'post_featured_image' } }))}"][/fusion_imageframe]`,
      ),
    );
    expect(find(blocks, 'fresco-pro/featured-image')).toHaveLength(1);
  });
});

describe('Fusion Builder → Fresco: post cards', () => {
  it('a column linked to its post links the title and the image', () => {
    const blocks = convert(
      page(
        `[fusion_builder_container][fusion_builder_row][fusion_builder_column type="1_1" dynamic_params="${b64(JSON.stringify({ link: { data: 'post_permalink' } }))}"]` +
          '[fusion_post_card_image /]' +
          `[fusion_title size="1" dynamic_params="${b64(JSON.stringify({ element_content: { data: 'post_title' } }))}"]x[/fusion_title]` +
          '[/fusion_builder_column][/fusion_builder_row][/fusion_builder_container]' +
          '[fusion_post_card_image image_link="yes" /][fusion_post_card_image /]',
      ),
    );
    expect(find(blocks, 'fresco-pro/post-title')[0]!.attrs.link).toBe(true);
    expect(find(blocks, 'fresco-pro/featured-image').map((b) => b.attrs.link)).toEqual([
      true,
      true,
      undefined,
    ]);
  });
});
