import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '../src/index.js';
import {
  customCss,
  isWpBakeryLayout,
  parseWpBakery,
  salientColor,
  salientKit,
  salientOptions,
  salientHeadings,
  salientPalette,
  vcEncoded,
  wpbakeryToFresco,
} from '../src/elementor.js';

describe('WPBakery layouts', () => {
  it('reads rows, columns and elements as a tree', () => {
    const tree = parseWpBakery(
      '[vc_row el_id="top"][vc_column width="1/2"][vc_column_text]<p>Hi [b]there[/b]</p>[/vc_column_text][vc_empty_space height="10px"][/vc_column][/vc_row]',
    );
    expect(tree).toHaveLength(1);
    const column = tree[0]!.children[0]!;
    expect(tree[0]!.attrs).toEqual({ el_id: 'top' });
    expect(column.attrs.width).toBe('1/2');
    expect(column.children.map((c) => c.tag)).toEqual(['vc_column_text', 'vc_empty_space']);
    expect(column.children[0]!.content).toBe('<p>Hi [b]there[/b]</p>');
    expect(isWpBakeryLayout('[vc_row]')).toBe(true);
    expect(isWpBakeryLayout('<p>[vc_column_text]</p>')).toBe(false);
  });

  it('reads custom CSS rules and encoded attributes', () => {
    expect(
      customCss(
        '.vc_custom_1{margin-top: 10px !important;background: #fff url(a.jpg?id=3) !important;}',
      ).get('vc_custom_1'),
    ).toEqual({ 'margin-top': '10px', background: '#fff url(a.jpg?id=3)' });
    const text = 'https://example.com/a/?x=1,https://example.com/b/';
    expect(vcEncoded(`#E-8_${Buffer.from(encodeURIComponent(text)).toString('base64')}`)).toBe(
      text,
    );
    expect(vcEncoded('plain')).toBe('plain');
  });
});

describe('WPBakery → Fresco', () => {
  const MEDIA: Record<number, string> = {
    1: 'https://old.example/wp-content/uploads/logo.png',
    2: 'https://old.example/wp-content/uploads/town.jpg',
  };
  const convert = (content: string, css = '', warnings: string[] = []) =>
    wpbakeryToFresco(content, css, {
      mediaRef: (n) => (MEDIA[n] ? `m${n}` : undefined),
      attachmentUrl: (n) => MEDIA[n],
      warn: (w) => warnings.push(w),
    }) ?? [];
  const walk = (blocks: CxdBlock[]): CxdBlock[] =>
    blocks.flatMap((b) => [b, ...walk(b.children ?? [])]);
  const of = (blocks: CxdBlock[], type: string) =>
    walk(blocks).filter((b) => b.type === `fresco/${type}`);

  it('keeps stretched rows with their background and spacing', () => {
    const out = convert(
      '[vc_row full_width="stretch_row_content_no_spaces" css=".vc_custom_1{margin-bottom: 75px !important;background-image: url(https://old.example/wp-content/uploads/town.jpg?id=2) !important;background-size: cover !important;}"][vc_column][vc_empty_space height="132px"][vc_single_image image="1" img_size="large" alignment="center"][/vc_column][/vc_row]',
    );
    const row = out[0]!;
    expect(row.attrs).toMatchObject({ content_width: 'full', background_size: 'cover' });
    expect(row.attrs._margin).toMatchObject({ bottom: 75 });
    const column = row.children![0]!;
    expect(column.attrs._padding).toMatchObject({ top: 35, right: 0, bottom: 0, left: 0 });
    expect(column.children!.map((b) => b.type)).toEqual(['fresco/spacer', 'fresco/image']);
    expect(column.children![1]!.attrs).toMatchObject({ align: 'center' });
    // WPBakery's 35px under elements, none under spacers.
    expect(column.children![1]!.attrs._margin).toMatchObject({ bottom: 35 });
    expect(column.children![0]!.attrs._margin).toBeUndefined();
  });

  it('gives columns WPBakery gutters and inner rows their widths', () => {
    const out = convert(
      '[vc_row][vc_column width="1/2"][vc_column_text]<p>A</p>[/vc_column_text][/vc_column][vc_column width="1/2"][vc_row_inner][vc_column_inner width="1/3"][vc_column_text]B[/vc_column_text][/vc_column_inner][vc_column_inner width="2/3"][/vc_column_inner][/vc_row_inner][/vc_column][/vc_row]',
    );
    const row = out[0]!;
    expect(row.attrs).toMatchObject({ flex_direction: 'row', 'flex_direction@mobile': 'column' });
    const [left, right] = row.children!;
    expect([left!.attrs.width, right!.attrs.width]).toEqual([
      { size: 50, unit: '%' },
      { size: 50, unit: '%' },
    ]);
    expect(left!.attrs._padding).toMatchObject({ left: 0, right: 15 });
    expect(right!.attrs._padding).toMatchObject({ left: 15, right: 0 });
    expect(left!.attrs['_padding@mobile']).toMatchObject({ left: 15, right: 15 });
    const inner = of(row.children![1]!.children!, 'container')[0]!;
    expect(inner.children!.map((c) => (c.attrs.width as { size: number }).size)).toEqual([
      33.333, 66.667,
    ]);
  });

  it('makes a text that is one heading a heading, and keeps paragraphs', () => {
    const out = convert(
      '[vc_row][vc_column][vc_column_text]</p>\n<h2 style="color: #94694e; text-align: center;"><strong>OUR TOWN</strong></h2>\n<p>[/vc_column_text][vc_column_text]First line.</p>\n<p>Second.[/vc_column_text][/vc_column][/vc_row]',
    );
    expect(of(out, 'heading')[0]!.attrs).toMatchObject({
      tag: 'h2',
      title: 'OUR TOWN',
      title_color: '#94694e',
      align: 'center',
    });
    expect(of(out, 'text')[0]!.attrs.content).toBe('<p>First line.</p>\n<p>Second.</p>');
  });

  it('converts buttons with their link, icon and outline', () => {
    const out = convert(
      '[vc_row][vc_column][vc_btn title="Gift" style="outline" align="center" i_icon_fontawesome="fa fa-gift" add_icon="true" link="url:%2Fgift%2F|||"][/vc_column][/vc_row]',
    );
    expect(of(out, 'button')[0]!.attrs).toMatchObject({
      text: 'Gift',
      link: { url: '/gift/' },
      align: 'center',
      icon: { set: 'solid', name: 'gift' },
      border_style: 'solid',
    });
  });

  it('crops images to their WPBakery size, and converts carousels and slideshows', () => {
    const out = convert(
      '[vc_row][vc_column][vc_single_image image="2" img_size="600x700" onclick="custom_link" link="/shop/"][vc_images_carousel images="1,2" autoplay="yes" slides_per_view="2"][vc_gallery interval="3" images="1,2" img_size="full"][/vc_column][/vc_row]',
    );
    const picture = of(out, 'image')[0]!.attrs;
    expect(picture.link).toEqual({ url: '/shop/' });
    expect(JSON.stringify(picture)).toMatch(/600/);
    const carousels = of(out, 'image-carousel');
    expect(carousels[0]!.attrs.per_view).toBe(2);
    expect(carousels[1]!.attrs).toMatchObject({ effect: 'fade', interval: 3000 });
  });

  it('links each image of a carousel to its own custom link', () => {
    const warnings: string[] = [];
    const links = 'https://old.example/a/,,/c/';
    const out = convert(
      `[vc_row][vc_column][vc_images_carousel images="1,2,1" onclick="custom_link" custom_links_target="_blank" custom_links="#E-8_${Buffer.from(encodeURIComponent(links)).toString('base64')}"][/vc_column][/vc_row]`,
      '',
      warnings,
    );
    const carousel = of(out, 'image-carousel')[0]!.attrs;
    const images = carousel.images as { url: string; link?: unknown }[];
    expect(images).toHaveLength(3);
    expect(images[0]!.link).toEqual({ url: 'https://old.example/a/', newTab: true });
    expect(images[1]!.link).toBeUndefined();
    expect(images[2]!.link).toEqual({ url: '/c/', newTab: true });
    expect(carousel.link_to).toBeUndefined();
    expect(warnings).toEqual([]);
  });

  it('offers other plugins’ shortcodes and reports elements without a counterpart', () => {
    const warnings: string[] = [];
    const out = convert(
      '[vc_row][vc_column][recent_products per_page="4"][vc_widget_sidebar sidebar_id="x"][/vc_column][/vc_row]',
      '',
      warnings,
    );
    expect(JSON.stringify(out)).toContain('recent_products');
    expect(warnings).toEqual([
      '1 WPBakery element(s) "vc_widget_sidebar" have no Fresco counterpart yet: their text, if any, was kept.',
    ]);
  });

  it('puts a column outside a row in a row', () => {
    const out = convert('[vc_column][vc_column_text]Lost[/vc_column_text][/vc_column]');
    expect(of(out, 'text')[0]!.attrs.content).toBe('<p>Lost</p>');
  });

  it('places maps of embeds by their coordinates, and icons with WPBakery’s defaults', () => {
    const frame =
      '<iframe src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d8407.67!2d-73.988!3d40.744!2m3"></iframe>';
    const link = `#E-8_${Buffer.from(encodeURIComponent(frame)).toString('base64')}`;
    const out = convert(
      `[vc_row][vc_column][vc_gmaps link="${link}"][vc_icon][/vc_column][/vc_row]`,
    );
    expect(of(out, 'google-maps')[0]!.attrs.address).toBe('40.744,-73.988');
    expect(of(out, 'icon')[0]!.attrs).toMatchObject({
      icon: { set: 'solid', name: 'circle-half-stroke' },
      primary_color: '#5472d2',
    });
  });

  it('turns percentages of padding into pixels of the column on each device', () => {
    const out = convert(
      '[vc_row][vc_column width="1/2" css=".vc_custom_9{padding-top: 75px !important;padding-right: 10% !important;padding-left: 10% !important;}"][vc_column_text]A[/vc_column_text][/vc_column][vc_column width="1/2"][/vc_column][/vc_row]',
    );
    const column = out[0]!.children![0]!;
    expect(column.attrs._padding).toMatchObject({ top: 75, right: 59, left: 59 });
    expect(column.attrs['_padding@tablet']).toMatchObject({ right: 51, left: 51 });
    expect(column.attrs['_padding@mobile']).toMatchObject({ right: 39, left: 39 });
  });

  it('centres the content of equal columns, and wraps rows wider than a line', () => {
    const out = convert(
      '[vc_row equal_height="yes" content_placement="middle"][vc_column width="1/2"][/vc_column][vc_column width="1/2"][/vc_column][/vc_row][vc_row][vc_column width="2/3"][/vc_column][vc_column width="2/3"][/vc_column][/vc_row]',
    );
    expect(out[0]!.children![0]!.attrs.justify_content).toBe('center');
    expect(out[1]!.attrs.flex_wrap).toBe('wrap');
    expect(out[0]!.attrs.flex_wrap).toBeUndefined();
  });

  it('reads sizes written with more after them, and keeps the space of missing pictures', () => {
    const warnings: string[] = [];
    const out = convert(
      '[vc_row][vc_column][vc_single_image image="2" img_size="400x557,91"][vc_single_image image="99"][/vc_column][/vc_row]',
      '',
      warnings,
    );
    expect(JSON.stringify(of(out, 'image')[0]!.attrs)).toMatch(/400/);
    expect(of(out, 'spacer')[0]!.attrs.space).toEqual({ size: 24, unit: 'px' });
    expect(warnings).toContain(
      '1 WPBakery image(s) have no picture in the export: their space was kept.',
    );
  });

  it('makes shortcodes inside a text elements of their own', () => {
    const out = convert(
      '[vc_row][vc_column][vc_column_text]<h3>Stay in touch</h3>\n<div id="news">[mc4wp_form id="5"]</div>\n<p>No spam.</p>[/vc_column_text][/vc_column][/vc_row]',
    );
    const column = out[0]!.children![0]!;
    expect(column.children!.map((b) => b.type)).toEqual([
      'fresco/heading',
      'core/imported',
      'fresco/text',
    ]);
    expect(JSON.stringify(column.children![1])).toContain('mc4wp_form');
  });

  it('shows Linecons icons as the closest Font Awesome ones', () => {
    const out = convert(
      '[vc_row][vc_column][vc_icon type="linecons" icon_linecons="vc_li vc_li-location"][/vc_column][/vc_row]',
    );
    expect(of(out, 'icon')[0]!.attrs.icon).toEqual({ set: 'solid', name: 'location-dot' });
  });

  it('follows the rules measured on WordPress', () => {
    const out = convert(
      '[vc_row][vc_column width="1/2" offset="vc_hidden-xs" css=".vc_custom_7{padding-top: 10px !important;}"][vc_column_text][/vc_column_text][vc_btn title="Go" shape="square" size="lg"][vc_separator][vc_single_image image="1" img_size="" style="vc_box_shadow_3d"][vc_icon type="linecons" icon_linecons="vc_li vc_li-heart" background_style="rounded-outline"][/vc_column][vc_column width="1/2"][/vc_column][/vc_row]',
    );
    const column = out[0]!.children![0]!;
    expect(column.attrs._css_classes).toContain('vc_custom_7');
    expect(column.attrs._css_classes).toContain('vc_col-sm-6');
    expect(column.attrs._hide_mobile).toBe(true);
    // An empty text keeps its 35px.
    expect(of([column], 'spacer')[0]!.attrs.space).toEqual({ size: 35, unit: 'px' });
    expect(of(out, 'button')[0]!.attrs).toMatchObject({
      background_color: '#ebebeb',
      padding: { top: 18, right: 25 },
    });
    expect(of(out, 'divider')[0]!.attrs.gap).toEqual({ size: 0, unit: 'px' });
    expect(of(out, 'image')[0]!.attrs).toMatchObject({ image_size: 'medium' });
    expect(of(out, 'image')[0]!.attrs._margin).toMatchObject({ bottom: 50 });
    expect(of(out, 'icon')[0]!.attrs).toMatchObject({ view: 'framed', shape: 'circle' });
  });
});

describe('Salient (a WPBakery theme) → Fresco', () => {
  const MEDIA: Record<number, string> = {
    1: 'https://old.example/a.jpg',
    2: 'https://old.example/b.jpg',
  };
  const palette = salientPalette({ 'accent-color': '#D00D00', 'extra-color-1': '#ff1000' });
  const convert = (content: string, warnings: string[] = []) =>
    wpbakeryToFresco(content, '', {
      mediaRef: (n) => (MEDIA[n] ? `m${n}` : undefined),
      attachmentUrl: (n) => MEDIA[n],
      warn: (w) => warnings.push(w),
      salient: palette,
      salientHeadings: salientHeadings({
        'accent-color': '#D00D00',
        'extra-color-1': '#ff1000',
        h2_font_family: { 'font-weight': '900', 'text-transform': '' },
        h3_font_family: { 'font-weight': '300', 'text-transform': 'uppercase' },
      }),
    }) ?? [];
  const walk = (blocks: CxdBlock[]): CxdBlock[] =>
    blocks.flatMap((b) => [b, ...walk(b.children ?? [])]);
  const of = (blocks: CxdBlock[], type: string) => walk(blocks).filter((b) => b.type === type);
  const row = (inside: string, attrs = '') =>
    `[vc_row type="in_container"${attrs}][vc_column width="1/1"]${inside}[/vc_column][/vc_row]`;

  it('reads its options, named colors and kit', () => {
    expect(
      salientOptions({ salient_redux: { 'accent-color': '#111', 'theme-skin': 'material' } }),
    ).toMatchObject({ 'accent-color': '#111' });
    expect(salientOptions({ primary_color: '#111' })).toBeNull();
    expect(salientColor('Default-Accent-Color', palette)).toBe('#d00d00');
    expect(salientColor('Extra-Color-1', palette)).toBe('#ff1000');
    expect(salientColor('extra-color-3', palette)).toBe('#333333');
    expect(salientColor('white', palette)).toBe('#ffffff');
    const fonts: string[] = [];
    const kit = salientKit(
      {
        'accent-color': '#d00d00',
        max_container_width: '1425',
        body_font_family: { 'font-family': 'Lato', 'font-size': '16px', 'line-height': '25px' },
        h1_font_family: {
          'font-family': 'Roboto',
          'font-weight': '900',
          'font-size': '50px',
          'text-transform': 'uppercase',
        },
      },
      (f) => fonts.push(f),
    );
    expect(fonts).toEqual(['Lato', 'Roboto']);
    expect(kit.containerWidth).toEqual({ size: 1425, unit: 'px' });
    expect(
      (kit.colors as { id: string; value: string }[]).find((c) => c.id === 'accent'),
    ).toMatchObject({ value: '#d00d00' });
    const texts = (kit.theme as { texts: Record<string, Record<string, unknown>> }).texts;
    expect(texts.body).toMatchObject({ family: 'Lato', line: { size: 1.56, unit: 'em' } });
    expect(texts.h1).toMatchObject({ family: 'Roboto', weight: '900', transform: 'uppercase' });
  });

  it('keeps its rows: background, overlay, light text, padding and id', () => {
    const out = convert(
      '[vc_row type="full_width_background" bg_image="2" color_overlay="#000000" overlay_strength="0.3" text_color="light" top_padding="4%" bottom_padding="4%" id="01"][vc_column column_padding="padding-2-percent" column_padding_position="all" width="1/2" centered_text="true"][divider line_type="No Line" custom_height="30"][/vc_column][/vc_row]',
    );
    const section = out[0]!;
    expect(section.attrs).toMatchObject({
      __stretched: true,
      _css_id: '01',
      background_image: { id: 'm2' },
      overlay_bg_color: '#000000',
      overlay_opacity: { size: 0.3 },
      _padding: { top: 57, bottom: 57 },
    });
    expect(section.attrs._custom_css).toContain('color:#ffffff');
    const column = section.children![0]!;
    expect(column.attrs._padding).toMatchObject({ top: 14, left: 14 });
    expect(column.attrs._custom_css).toContain('text-align:center');
    // Salient's rows set their own space: no WPBakery 35px above the content.
    expect(column.attrs._padding).not.toMatchObject({ top: 35 });
  });

  it('keeps the content in the container, each heading level and quotes', () => {
    const out = convert(
      '[vc_row type="full_width_background"][vc_column width="1/1"]' +
        '[vc_custom_heading text="La nostra ``via``" font_container="tag:h3|text_align:left" use_theme_fonts="yes"]' +
        '[vc_column_text]<h2>Uno</h2><p>Testo</p>[/vc_column_text][/vc_column][/vc_row]',
    );
    expect(out[0]!.attrs._padding).toMatchObject({ left: 90, right: 90 });
    // A row in the container: as wide as the container, its background too.
    const boxed = convert(row('[divider line_type="No Line"]', ' bg_color="#000000"'))[0]!;
    expect(boxed.attrs._custom_css).toContain('width:min(1425px');
    expect(boxed.attrs._padding).not.toMatchObject({ left: 90 });
    const heading = of(out, 'fresco/heading')[0]!.attrs;
    expect(heading.title).toBe('La nostra "via"');
    expect(heading).toMatchObject({
      title_typography_weight: '300',
      title_typography_transform: 'uppercase',
    });
    expect(of(out, 'fresco/text')[0]!.attrs._custom_css).toContain(
      'h2{font-weight:900;text-transform:none}',
    );
  });

  it('converts its elements', () => {
    const warnings: string[] = [];
    const out = convert(
      row(
        '[divider line_type="Small Line" line_thickness="5" divider_color="accent-color" custom_height="50" custom_line_width="100"]' +
          '[image_with_animation image_url="1" alignment="center" animation="Fade In" border_radius="5px" max_width="75%"]' +
          '[nectar_icon icon_family="linea" icon_color="Accent-Color" icon_linea="icon-basic-heart" icon_size="80"]' +
          '[nectar_icon icon_family="fontawesome" icon_fontawesome="fa fa-instagram" url="http://instagram.com/x" icon_color="white"]' +
          '[nectar_icon icon_family="linea" icon_linea="icon-weird-thing"]' +
          '[nectar_video_lightbox link_style="play_button" video_url="https://www.youtube.com/watch?v=tK_vZ7Gw77E"]' +
          '[fancy_box image_url="2" link_url="https://old.example/chi/" link_text="SCOPRI" min_height="200"]</p><h3>Chi siamo</h3><p>Testo[/fancy_box]' +
          '[nectar_btn size="medium" button_color_2="Accent-Color" url="https://old.example/x/" text="ATTIVITÀ"]' +
          '[fancy-ul icon="icon-ok" color="Accent-Color"]<ul><li>Uno</li><li>Due</li></ul>[/fancy-ul]' +
          '[toggles style="default"][toggle title="Perché?"][vc_column_text]<p>Risposta</p>[/vc_column_text][/toggle][/toggles]' +
          '[nectar_single_testimonial image="1" color="Extra-Color-1" quote="Citazione" name="Walt Disney"]' +
          '[nectar_blog layout="masonry-blog-fullwidth" posts_per_page="50" enable_pagination="true" pagination_type="infinite_scroll"]' +
          '[page_submenu sticky="true"][page_link link_url="#01" title="A BEAUTIFUL MIND"][vc_column_text][/vc_column_text][/page_link][/page_submenu]',
      ),
      warnings,
    );
    expect(of(out, 'fresco/divider')[0]!.attrs).toMatchObject({
      color: '#d00d00',
      weight: { size: 5 },
      width: { size: 100, unit: 'px' },
      gap: { size: 25 },
    });
    expect(of(out, 'fresco/image')[0]!.attrs).toMatchObject({
      image: { id: 'm1' },
      align: 'center',
      width: { size: 75, unit: '%' },
    });
    const icons = of(out, 'fresco/icon');
    expect(icons[0]!.attrs).toMatchObject({ icon: { name: 'heart' }, primary_color: '#d00d00' });
    expect(icons[1]!.attrs).toMatchObject({
      icon: { set: 'brands', name: 'instagram' },
      link: { url: 'http://instagram.com/x' },
    });
    expect(warnings.some((w) => w.includes('icon-weird-thing'))).toBe(true);
    // Salient's play button: only the round button, the video in a lightbox.
    const video = of(out, 'fresco/video')[0]!.attrs;
    expect(video).toMatchObject({ source: 'youtube', play_button: true });
    expect(video.poster).toBeUndefined();
    const box = of(out, 'fresco/container').find((c) => c.attrs.min_height)!;
    expect(box.attrs).toMatchObject({ min_height: { size: 200 }, background_image: { id: 'm2' } });
    expect(box.attrs._custom_css).toContain('aspect-ratio:6/5');
    const boxText = of([box], 'fresco/text')[0]!.attrs;
    expect(boxText.content).toContain('<h3>Chi siamo</h3>');
    expect(boxText._custom_css).toContain('color:#ffffff');
    expect(of([box], 'fresco/button')[0]!.attrs.icon).toMatchObject({
      set: 'regular',
      name: 'circle-right',
    });
    const buttons = of(out, 'fresco/button');
    expect(buttons.map((b) => b.attrs.text)).toEqual(['SCOPRI', 'ATTIVITÀ']);
    expect(buttons[1]!.attrs).toMatchObject({ background_color: '#d00d00' });
    const lists = of(out, 'fresco/icon-list');
    expect(lists[0]!.attrs).toMatchObject({
      items: [{ text: 'Uno', icon: { name: 'check' } }, { text: 'Due' }],
      icon_color: '#d00d00',
    });
    expect(lists[1]!.attrs).toMatchObject({
      layout: 'inline',
      items: [{ text: 'A BEAUTIFUL MIND', link: { url: '#01' } }],
      text_color: '#333333',
    });
    const toggle = of(out, 'fresco/accordion')[0]!;
    expect(toggle.children![0]!.attrs._title).toBe('Perché?');
    expect(JSON.stringify(toggle)).not.toContain('vc_column_text');
    expect(of(out, 'fresco/testimonial')[0]!.attrs).toMatchObject({
      content: 'Citazione',
      name: 'Walt Disney',
      align: 'left',
    });
    expect(of(out, 'fresco/testimonial')[0]!.attrs._custom_css).toContain('color:#ff1000');
    expect(of(out, 'fresco-pro/posts')[0]!.attrs).toMatchObject({
      columns: 3,
      per_page: 50,
      pagination: 'more',
      skin: 'cards',
      show_avatar: false,
      badge_bg: '#d00d00',
    });
    // Nothing of Salient is left as text.
    expect(JSON.stringify(out)).not.toMatch(/\[(nectar_|divider|fancy|toggle|page_)/);
  });
});
