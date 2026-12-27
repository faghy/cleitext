import {
  blockStyleCss,
  hasFlowGap,
  hasSpacing,
  layoutCss,
  embedProviderName,
  embedAspectClass,
  embedAspectOf,
  resolveEmbed,
  withoutPlaceholderSources,
  type CxdBlock,
  type EmbedInfo,
  type CxdDocument,
  type CxdInline,
} from '@cleitext/blocks';
import type { CSSProperties, ReactNode } from 'react';
import {
  RenderContextReact,
  useRenderContext,
  type RenderContext,
  type RenderMedia,
} from './context.js';
import { hasText, Inline } from './inline.js';
import { safeUrl } from './url.js';

/**
 * Server rendering of CXD blocks (docs/ARCHITECTURE.md §12.3). The markup
 * follows Gutenberg's front-end output (`wp-block-*` classes) so that block
 * styles and existing theme CSS work unchanged.
 */
export type BlockRenderer = (props: { block: CxdBlock; children: ReactNode }) => ReactNode;

const renderers = new Map<string, BlockRenderer>();

/** Registers (or replaces) the server renderer of a block type. */
export function registerBlockRenderer(type: string, renderer: BlockRenderer): void {
  renderers.set(type, renderer);
}

export function Blocks({
  document,
  context,
}: {
  document: CxdDocument | null | undefined;
  context?: RenderContext;
}): ReactNode {
  const inherited = useRenderContext();
  if (!document) return null;
  return (
    <RenderContextReact.Provider value={{ ...(context ?? inherited), imageCounter: { n: 0 } }}>
      <BlockList blocks={document.blocks} />
    </RenderContextReact.Provider>
  );
}

function BlockList({ blocks }: { blocks: CxdBlock[] }): ReactNode {
  return blocks.map((block) => <Block key={block.id} block={block} />);
}

/** One block (with its children), in the current render context. */
export function Block({ block }: { block: CxdBlock }): ReactNode {
  const context = useRenderContext();
  const renderer = context.renderers?.get(block.type) ?? renderers.get(block.type);
  // Unknown blocks (e.g. from a disabled plugin) render nothing.
  if (!renderer) return null;
  const children = block.children ? <BlockList blocks={block.children} /> : null;
  return renderer({ block, children });
}

// ---- Helpers ---------------------------------------------------------------------

const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/** The block's spacing, custom colors and text size (WordPress's `style`), as inline style. */
function blockStyle(block: CxdBlock, flex = false): CSSProperties | undefined {
  return blockStyleCss(block.attrs.style, { flex }) as CSSProperties | undefined;
}

function classes(...names: (string | false | null | undefined)[]): string | undefined {
  const value = names.filter(Boolean).join(' ');
  return value || undefined;
}

function alignClass(block: CxdBlock): string | undefined {
  const align = str(block.attrs.align);
  return align ? `align${align}` : undefined;
}

function textAlignClass(block: CxdBlock, key = 'textAlign'): string | undefined {
  const align = str(block.attrs[key]);
  return align ? `has-text-align-${align}` : undefined;
}

const anchor = (block: CxdBlock) => str(block.attrs.anchor);
const extraClass = (block: CxdBlock) => str(block.attrs.className);
const rich = (block: CxdBlock, key: string) => block.attrs[key] as CxdInline[] | undefined;

function cssLength(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return `${value}px`;
  if (typeof value === 'string' && /^\d+(\.\d+)?(px|%|em|rem|vh|vw)?$/.test(value.trim())) {
    return /\d$/.test(value.trim()) ? `${value.trim()}px` : value.trim();
  }
  return undefined;
}

// ---- Core block renderers ------------------------------------------------------------

registerBlockRenderer('core/paragraph', ({ block }) => {
  // Empty: kept only as the room its margin or padding leaves (WordPress pages).
  if (!hasText(block.content) && !hasSpacing(block.attrs.style)) return null;
  return (
    <p
      id={anchor(block)}
      className={classes(
        textAlignClass(block, 'align'),
        block.attrs.dropCap === true && 'has-drop-cap',
        extraClass(block),
      )}
      style={blockStyle(block)}
    >
      <Inline nodes={block.content} />
    </p>
  );
});

registerBlockRenderer('core/heading', ({ block }) => {
  const level = Number(block.attrs.level);
  const Tag = `h${level >= 1 && level <= 6 ? level : 2}` as 'h2';
  return (
    <Tag
      id={anchor(block)}
      className={classes('wp-block-heading', textAlignClass(block), extraClass(block))}
      style={blockStyle(block)}
    >
      <Inline nodes={block.content} />
    </Tag>
  );
});

registerBlockRenderer('core/list', ({ block, children }) => {
  const ordered = block.attrs.ordered === true;
  const start = typeof block.attrs.start === 'number' ? block.attrs.start : undefined;
  const className = classes('wp-block-list', extraClass(block));
  return ordered ? (
    <ol
      id={anchor(block)}
      className={className}
      style={blockStyle(block)}
      start={start}
      reversed={block.attrs.reversed === true || undefined}
    >
      {children}
    </ol>
  ) : (
    <ul id={anchor(block)} className={className} style={blockStyle(block)}>
      {children}
    </ul>
  );
});

registerBlockRenderer('core/list-item', ({ block, children }) => (
  <li className={extraClass(block)} style={blockStyle(block)}>
    <Inline nodes={block.content} />
    {children}
  </li>
));

registerBlockRenderer('core/quote', ({ block, children }) => (
  <blockquote
    id={anchor(block)}
    className={classes('wp-block-quote', extraClass(block))}
    style={blockStyle(block)}
  >
    {children}
    {hasText(rich(block, 'citation')) && (
      <cite>
        <Inline nodes={rich(block, 'citation')} />
      </cite>
    )}
  </blockquote>
));

registerBlockRenderer('core/code', ({ block }) => (
  <pre
    id={anchor(block)}
    className={classes('wp-block-code', extraClass(block))}
    style={blockStyle(block)}
  >
    <code>
      <Inline nodes={block.content} />
    </code>
  </pre>
));

/**
 * Raw HTML, as saved: it was sanitized on save unless its author could
 * publish unfiltered HTML.
 */
registerBlockRenderer('core/html', ({ block }) => {
  // Placeholders left for addresses (`<img src="INSERISCI_URL_FOTO_1">`) are not fetched.
  const html = withoutPlaceholderSources(str(block.attrs.content) ?? '');
  return html ? <div className="wp-block-html" dangerouslySetInnerHTML={{ __html: html }} /> : null;
});

/**
 * Known providers become a lazy iframe, sized without layout shift: videos
 * keep their ratio, social posts and profiles get a fixed height (as wide as
 * the column, up to their width). What has no frame (profiles of Instagram
 * and X, other sites) becomes a link card: no request to the other site.
 */
registerBlockRenderer('core/embed', ({ block }) => {
  const url = safeUrl(str(block.attrs.url));
  if (!url) return null;
  const embed = resolveEmbed(url);
  const caption = rich(block, 'caption');
  const frame = embed && embed.layout !== 'card' ? embed : null;
  // Gutenberg's ratio classes: those saved with the block win (WordPress's
  // 9:16 of a Short), else the player's own ratio; a fixed-height frame or a
  // card gets none (they would give it a ratio box).
  const saved = extraClass(block);
  const extra = saved
    ?.split(/\s+/)
    .filter((name) => !/^wp-(embed-aspect-|has-aspect-ratio$)/.test(name))
    .join(' ');
  const aspect =
    frame?.layout === 'aspect'
      ? (embedAspectOf(saved) ?? embedAspectClass(frame.width, frame.height))
      : null;
  // The frame's own size in the saved ratio, for pages without the ratio styles.
  const ratio = /(\d+)-(\d+)$/.exec(aspect ?? '');
  const size =
    frame && ratio
      ? Number(ratio[1]) < Number(ratio[2])
        ? { width: 360, height: Math.round((360 * Number(ratio[2])) / Number(ratio[1])) }
        : { width: 640, height: Math.round((640 * Number(ratio[2])) / Number(ratio[1])) }
      : frame;
  return (
    <figure
      id={anchor(block)}
      className={classes(
        'wp-block-embed',
        alignClass(block),
        embed && `is-type-${embed.type}`,
        embed && `is-provider-${embed.provider}`,
        embed && `wp-block-embed-${embed.provider}`,
        aspect && `${aspect} wp-has-aspect-ratio`,
        extra,
      )}
      style={blockStyle(block)}
    >
      <div className="wp-block-embed__wrapper">
        {frame ? (
          <iframe
            src={frame.src}
            title={frame.title}
            width={size?.width}
            height={size?.height}
            loading="lazy"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            style={
              frame.layout === 'fixed'
                ? {
                    border: 0,
                    display: 'block',
                    width: '100%',
                    maxWidth: `${frame.width}px`,
                    height: `${frame.height}px`,
                  }
                : { border: 0 }
            }
          />
        ) : (
          <EmbedCard url={embed?.src ?? url} embed={embed} />
        )}
      </div>
      {hasText(caption) && (
        <figcaption className="wp-element-caption">
          <Inline nodes={caption} />
        </figcaption>
      )}
    </figure>
  );
});

/** A link card: the provider (or site), the account when known, the address. */
function EmbedCard({ url, embed }: { url: string; embed: EmbedInfo | null }): ReactNode {
  const name = embed?.providerName ?? embedProviderName(url) ?? hostOf(url);
  const shown = url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  return (
    <a
      className={classes('cx-embed-card', embed && `cx-embed-card--${embed.provider}`)}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={embed ? `${embed.title} (${name})` : undefined}
    >
      <span className="cx-embed-card__provider">{name}</span>
      {embed?.handle && <span className="cx-embed-card__title">{embed.handle}</span>}
      <span className="cx-embed-card__url">{shown}</span>
    </a>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** A synced pattern: its blocks, from the pattern itself (one level deep). */
registerBlockRenderer('cleitext/pattern', ({ block }) => <PatternBlock block={block} />);

/** The content of the entry shown, inside a theme builder's template. */
registerBlockRenderer('cleitext/entry-content', () => <EntryContentBlock />);

function EntryContentBlock(): ReactNode {
  const context = useRenderContext();
  if (context.editorFrame && context.entry) return <div data-cx-editor-canvas="" />;
  const document = context.entry?.document;
  if (!document) return null;
  // Without `entry`, so an entry-content block inside the entry renders nothing.
  const rest = { ...context };
  delete rest.entry;
  return (
    <RenderContextReact.Provider value={{ ...rest, imageCounter: { n: 0 } }}>
      <BlockList blocks={document.blocks.filter((b) => b.type !== 'cleitext/entry-content')} />
      {context.afterEntryContent}
    </RenderContextReact.Provider>
  );
}

function PatternBlock({ block }: { block: CxdBlock }): ReactNode {
  const context = useRenderContext();
  const document =
    typeof block.attrs.ref === 'string' ? context.patterns?.get(block.attrs.ref) : undefined;
  if (!document) return null;
  // Patterns inside a pattern are not expanded again.
  const blocks = document.blocks.filter((b) => b.type !== 'cleitext/pattern');
  return (
    <RenderContextReact.Provider value={context}>
      <BlockList blocks={blocks} />
    </RenderContextReact.Provider>
  );
}

registerBlockRenderer('core/image', ({ block }) => <ImageBlock block={block} />);

// ---- Tables and galleries -------------------------------------------------------------

interface TableCell {
  content?: CxdInline[];
  tag?: string;
  scope?: string;
  align?: string;
  colspan?: number;
  rowspan?: number;
}

const SCOPES = new Set(['row', 'col', 'rowgroup', 'colgroup']);
const ALIGNS = new Set(['left', 'center', 'right']);

function tableRows(block: CxdBlock, section: 'head' | 'body' | 'foot'): ReactNode[] {
  const rows = block.attrs[section];
  if (!Array.isArray(rows)) return [];
  return rows.map((row, r) => (
    <tr key={r}>
      {((row as { cells?: TableCell[] }).cells ?? []).map((cell, c) => {
        const Tag = cell.tag === 'th' ? 'th' : 'td';
        return (
          <Tag
            key={c}
            scope={Tag === 'th' && cell.scope && SCOPES.has(cell.scope) ? cell.scope : undefined}
            colSpan={Number.isInteger(cell.colspan) && cell.colspan! > 1 ? cell.colspan : undefined}
            rowSpan={Number.isInteger(cell.rowspan) && cell.rowspan! > 1 ? cell.rowspan : undefined}
            className={
              cell.align && ALIGNS.has(cell.align) ? `has-text-align-${cell.align}` : undefined
            }
          >
            <Inline nodes={Array.isArray(cell.content) ? cell.content : []} />
          </Tag>
        );
      })}
    </tr>
  ));
}

registerBlockRenderer('core/table', ({ block }) => {
  const head = tableRows(block, 'head');
  const body = tableRows(block, 'body');
  const foot = tableRows(block, 'foot');
  if (head.length + body.length + foot.length === 0) return null;
  const caption = rich(block, 'caption');
  return (
    <figure
      id={anchor(block)}
      className={classes('wp-block-table', alignClass(block), extraClass(block))}
      style={blockStyle(block)}
    >
      <table className={block.attrs.hasFixedLayout !== false ? 'has-fixed-layout' : undefined}>
        {head.length > 0 && <thead>{head}</thead>}
        {body.length > 0 && <tbody>{body}</tbody>}
        {foot.length > 0 && <tfoot>{foot}</tfoot>}
      </table>
      {hasText(caption) && (
        <figcaption className="wp-element-caption">
          <Inline nodes={caption} />
        </figcaption>
      )}
    </figure>
  );
});

/** A gallery: its images (core/image children) in a grid. */
registerBlockRenderer('core/gallery', ({ block, children }) => {
  if (!block.children?.length) return null;
  const columns = Number(block.attrs.columns);
  const caption = rich(block, 'caption');
  return (
    <figure
      id={anchor(block)}
      className={classes(
        'wp-block-gallery',
        'has-nested-images',
        columns >= 1 && columns <= 8 ? `columns-${columns}` : 'columns-default',
        block.attrs.imageCrop !== false && 'is-cropped',
        alignClass(block),
        extraClass(block),
      )}
      style={blockStyle(block)}
    >
      {children}
      {hasText(caption) && (
        <figcaption className="blocks-gallery-caption wp-element-caption">
          <Inline nodes={caption} />
        </figcaption>
      )}
    </figure>
  );
});

/**
 * Base styles of tables and galleries, added to pages that have one (themes
 * may restyle them): borders and room in tables, a grid in galleries; the
 * ratio of embedded players; WordPress's Media & Text.
 */
export const CORE_BLOCK_CSS = [
  // Rows and grids of groups: the theme's gap, else WordPress's default.
  ':where(.wp-block-group.is-layout-flex,.wp-block-group.is-layout-grid){gap:0.5em}',
  // Columns aligned vertically (WordPress's verticalAlignment).
  ...(['top', 'center', 'bottom'] as const).map(
    (v, i) =>
      `.wp-block-columns.are-vertically-aligned-${v}{align-items:${['flex-start', 'center', 'flex-end'][i]}}.wp-block-column.is-vertically-aligned-${v}{align-self:${['flex-start', 'center', 'flex-end'][i]}}`,
  ),
  '.wp-block-column.is-vertically-aligned-stretch{align-self:stretch}',
  '.wp-block-table{overflow-x:auto;margin:1.5em 0}',
  '.wp-block-table table{border-collapse:collapse;width:100%}',
  '.wp-block-table .has-fixed-layout{table-layout:fixed}',
  // Aligned tables take only the width they need, as in WordPress.
  '.wp-block-table:is(.aligncenter,.alignleft,.alignright){display:table;width:auto}',
  '.wp-block-table:is(.aligncenter,.alignleft,.alignright) table{width:auto}',
  '.wp-block-table.aligncenter{margin-left:auto;margin-right:auto}',
  '.wp-block-table.alignleft{float:left;margin:.5em 1.5em 1em 0}',
  '.wp-block-table.alignright{float:right;margin:.5em 0 1em 1.5em}',
  '.wp-block-table th,.wp-block-table td{border:1px solid rgb(127 127 127/.35);padding:.5em .75em;text-align:left;vertical-align:top}',
  '.wp-block-table thead{border-bottom:2px solid rgb(127 127 127/.6)}',
  '.wp-block-table .has-text-align-center{text-align:center}.wp-block-table .has-text-align-right{text-align:right}',
  '.wp-block-table figcaption,.wp-block-gallery>figcaption{font-size:.875em;opacity:.8;margin-top:.5em;text-align:center}',
  '.wp-block-gallery{--cx-gallery-columns:3;display:grid;gap:.75em;grid-template-columns:repeat(var(--cx-gallery-columns),minmax(0,1fr));margin:1.5em 0;padding:0}',
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(
    (n) => `.wp-block-gallery.columns-${n}{--cx-gallery-columns:${n}}`,
  ),
  '@media (max-width:600px){.wp-block-gallery:not(.columns-1){--cx-gallery-columns:2}}',
  '.wp-block-gallery>.wp-block-image{margin:0}',
  '.wp-block-gallery>.wp-block-image img{width:100%;height:auto;display:block}',
  '.wp-block-gallery.is-cropped>.wp-block-image img{aspect-ratio:1;height:100%;object-fit:cover}',
  '.wp-block-gallery>figcaption{grid-column:1/-1}',
  // Media & Text (WordPress's styles of the block).
  '.wp-block-media-text{direction:ltr;display:grid;grid-template-columns:50% 1fr;grid-template-rows:auto;box-sizing:border-box}',
  '.wp-block-media-text.has-media-on-the-right{grid-template-columns:1fr 50%}',
  '.wp-block-media-text>.wp-block-media-text__content,.wp-block-media-text>.wp-block-media-text__media{align-self:center}',
  '.wp-block-media-text.is-vertically-aligned-top>.wp-block-media-text__content,.wp-block-media-text.is-vertically-aligned-top>.wp-block-media-text__media{align-self:start}',
  '.wp-block-media-text.is-vertically-aligned-bottom>.wp-block-media-text__content,.wp-block-media-text.is-vertically-aligned-bottom>.wp-block-media-text__media{align-self:end}',
  '.wp-block-media-text>.wp-block-media-text__media{grid-column:1;grid-row:1;margin:0}',
  '.wp-block-media-text>.wp-block-media-text__content{direction:ltr;grid-column:2;grid-row:1;word-break:break-word}',
  ':where(.wp-block-media-text>.wp-block-media-text__content){padding:0 8%}',
  '.wp-block-media-text.has-media-on-the-right>.wp-block-media-text__media{grid-column:2;grid-row:1}',
  '.wp-block-media-text.has-media-on-the-right>.wp-block-media-text__content{grid-column:1;grid-row:1}',
  '.wp-block-media-text__media a{display:block}',
  '.wp-block-media-text__media img,.wp-block-media-text__media video{height:auto;max-width:unset;width:100%;vertical-align:middle}',
  '.wp-block-media-text__media picture{display:block}',
  '.wp-block-media-text.is-image-fill-element>.wp-block-media-text__media{position:relative;height:100%;min-height:250px}',
  '.wp-block-media-text.is-image-fill-element>.wp-block-media-text__media>a,.wp-block-media-text.is-image-fill-element>.wp-block-media-text__media picture{display:block;height:100%}',
  '.wp-block-media-text.is-image-fill-element>.wp-block-media-text__media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
  '@media (max-width:600px){.wp-block-media-text.is-stacked-on-mobile{grid-template-columns:100%!important}.wp-block-media-text.is-stacked-on-mobile>.wp-block-media-text__media{grid-column:1;grid-row:1}.wp-block-media-text.is-stacked-on-mobile>.wp-block-media-text__content{grid-column:1;grid-row:2}}',
  // Players with a ratio (WordPress's "responsive embeds"): as wide as the
  // column, the height from the ratio; vertical ones (Shorts) at most 360px wide.
  '.wp-block-embed.wp-has-aspect-ratio .wp-block-embed__wrapper{position:relative}',
  '.wp-block-embed.wp-has-aspect-ratio .wp-block-embed__wrapper::before{content:"";display:block;padding-top:50%}',
  '.wp-block-embed.wp-has-aspect-ratio iframe{position:absolute;inset:0;width:100%;height:100%;max-width:none}',
  ...(
    [
      ['21-9', '42.85%'],
      ['18-9', '50%'],
      ['16-9', '56.25%'],
      ['4-3', '75%'],
      ['1-1', '100%'],
      ['9-16', '177.77%'],
      ['1-2', '200%'],
    ] as const
  ).map(
    ([name, pad]) =>
      `.wp-block-embed.wp-embed-aspect-${name} .wp-block-embed__wrapper::before{padding-top:${pad}}`,
  ),
  ':is(.wp-embed-aspect-9-16,.wp-embed-aspect-1-2).wp-block-embed:not(.alignwide,.alignfull){max-width:min(100%,360px)}',
  ':is(.wp-embed-aspect-9-16,.wp-embed-aspect-1-2).wp-block-embed.aligncenter{margin-left:auto;margin-right:auto}',
  // Link cards of embeds without a frame (Instagram and X profiles, other sites).
  '.cx-embed-card{display:flex;flex-direction:column;gap:.15em;max-width:32rem;padding:1em 1.25em;border:1px solid rgb(127 127 127/.35);border-left:4px solid var(--cx-embed-accent,currentColor);border-radius:.5em;text-decoration:none;color:inherit;overflow-wrap:anywhere}',
  '.cx-embed-card:hover,.cx-embed-card:focus-visible{border-color:var(--cx-embed-accent,currentColor)}',
  '.cx-embed-card__provider{font-size:.8em;font-weight:600;text-transform:uppercase;letter-spacing:.05em;opacity:.75}',
  '.cx-embed-card__title{font-size:1.15em;font-weight:600}',
  '.cx-embed-card__url{font-size:.875em;opacity:.8;text-decoration:underline}',
  '.cx-embed-card--instagram{--cx-embed-accent:#d62976}.cx-embed-card--twitter{--cx-embed-accent:#536471}.cx-embed-card--tiktok{--cx-embed-accent:#fe2c55}.cx-embed-card--facebook{--cx-embed-accent:#1877f2}',
].join('');

/**
 * The block gap of stacked blocks (WordPress's flow layout). As in WordPress,
 * after the theme's styles, so that it wins over the theme's margins of the
 * same weight.
 */
export const BLOCK_SUPPORTS_CSS =
  '.cx-flow-gap>*{margin-block-start:0;margin-block-end:0}' +
  '.cx-flow-gap>*+*{margin-block-start:var(--cx-block-gap);margin-block-end:0}';

/**
 * WordPress's default spacing sizes (`var(--wp--preset--spacing--20)` …
 * `--80`), which blocks of WordPress pages name in their margins, paddings
 * and gaps. A theme may define its own after them.
 */
export const SPACING_PRESETS_CSS =
  ':root{' +
  (
    [
      [20, '0.44rem'],
      [30, '0.67rem'],
      [40, '1rem'],
      [50, '1.5rem'],
      [60, '2.25rem'],
      [70, '3.38rem'],
      [80, '5.06rem'],
    ] as const
  )
    .map(([n, size]) => `--wp--preset--spacing--${n}:${size};`)
    .join('') +
  '}';

/** Puts a style before the theme's styles (which may restyle what it sets). */
function beforeThemeStyles(html: string, style: string): string {
  const head = html.indexOf('</head>');
  const first = html.search(/<style|<link[^>]+rel="stylesheet"/);
  const at = first !== -1 && (head === -1 || first < head) ? first : head;
  return at === -1 ? style + html : html.slice(0, at) + style + html.slice(at);
}

/**
 * Adds the base styles of tables and galleries to a page that has one, and
 * WordPress's spacing sizes to a page that names them, before the theme's;
 * the block gap of stacked blocks at the end of the page.
 */
export function withCoreBlockCss(html: string): string {
  if (/\bcx-flow-gap\b/.test(html)) {
    const style = `<style data-cx-block-supports>${BLOCK_SUPPORTS_CSS}</style>`;
    const end = html.lastIndexOf('</body>');
    html = end === -1 ? html + style : html.slice(0, end) + style + html.slice(end);
  }
  if (/var\(--wp--preset--spacing--/.test(html))
    html = beforeThemeStyles(html, `<style data-cx-spacing>${SPACING_PRESETS_CSS}</style>`);
  if (
    !/class="wp-block-(table|gallery)\b|-vertically-aligned-|\bis-layout-(flex|grid)\b|class="cx-embed-card\b|\bwp-has-aspect-ratio\b|class="wp-block-media-text\b/.test(
      html,
    )
  )
    return html;
  return beforeThemeStyles(html, `<style data-cx-core-blocks>${CORE_BLOCK_CSS}</style>`);
}

function ImageBlock({ block }: { block: CxdBlock }): ReactNode {
  const context = useRenderContext();
  const media = typeof block.attrs.id === 'string' ? context.media.get(block.attrs.id) : undefined;
  const src = media?.url ?? safeUrl(block.attrs.url);
  if (!src) return null;

  const counter = context.imageCounter ?? { n: 0 };
  const eager = counter.n === 0 && context.eagerFirstImage !== false;
  counter.n++;

  const alt = str(block.attrs.alt) ?? media?.alt ?? '';
  const href = safeUrl(block.attrs.href);
  const sizeSlug = str(block.attrs.sizeSlug);
  const image = (
    <ResponsiveImage
      media={media}
      src={src}
      alt={alt}
      title={str(block.attrs.title)}
      eager={eager}
      width={block.attrs.width}
      height={block.attrs.height}
    />
  );
  const caption = rich(block, 'caption');
  return (
    <figure
      id={anchor(block)}
      className={classes(
        'wp-block-image',
        alignClass(block),
        sizeSlug && `size-${sizeSlug}`,
        extraClass(block),
      )}
      style={blockStyle(block)}
    >
      {href ? <a href={href}>{image}</a> : image}
      {hasText(caption) && (
        <figcaption className="wp-element-caption">
          <Inline nodes={caption} />
        </figcaption>
      )}
    </figure>
  );
}

/** `<picture>` with AVIF and WebP variants and the original as fallback. */
export function ResponsiveImage({
  media,
  src,
  alt,
  eager,
  width,
  height,
  sizes = '(max-width: 800px) 100vw, 800px',
  objectPosition,
  title,
}: {
  media: RenderMedia | undefined;
  src: string;
  alt: string;
  /** The `title` attribute; the media item's title in the page's language when left out. */
  title?: string | undefined;
  eager: boolean;
  width?: unknown;
  height?: unknown;
  sizes?: string;
  /** The point kept in view when the image is cropped (overrides the media's own). */
  objectPosition?: string | undefined;
}): ReactNode {
  const style: CSSProperties = {};
  const w = cssLength(width);
  const h = cssLength(height);
  if (w) style.width = w;
  if (h) style.height = h;
  // Crops made by the theme keep the chosen point in view (RF-MED-05).
  if (objectPosition) style.objectPosition = objectPosition;
  else if (media?.focalPoint) {
    style.objectPosition = `${Math.round(media.focalPoint.x * 100)}% ${Math.round(media.focalPoint.y * 100)}%`;
  }
  const loading = eager ? undefined : 'lazy';
  const tooltip = title || media?.title || undefined;
  const img = (
    <img
      src={src}
      alt={alt}
      title={tooltip}
      width={media?.width ?? undefined}
      height={media?.height ?? undefined}
      loading={loading}
      decoding={eager ? undefined : 'async'}
      fetchPriority={eager ? 'high' : undefined}
      style={Object.keys(style).length ? style : undefined}
    />
  );
  if (!media || media.variants.length === 0) return img;
  const srcset = (format: string) =>
    media.variants
      .filter((v) => v.format === format)
      .sort((a, b) => a.width - b.width)
      .map((v) => `${v.url} ${v.width}w`)
      .join(', ');
  const avif = srcset('avif');
  const webp = srcset('webp');
  return (
    <picture>
      {avif && <source type="image/avif" srcSet={avif} sizes={sizes} />}
      {webp && <source type="image/webp" srcSet={webp} sizes={sizes} />}
      {img}
    </picture>
  );
}

registerBlockRenderer('core/buttons', ({ block, children }) => (
  <div
    id={anchor(block)}
    className={classes('wp-block-buttons', extraClass(block))}
    style={blockStyle(block, true)}
  >
    {children}
  </div>
));

registerBlockRenderer('core/button', ({ block }) => {
  const href = safeUrl(block.attrs.url);
  const newTab = block.attrs.linkTarget === '_blank';
  const rel = [str(block.attrs.rel), newTab ? 'noopener noreferrer' : undefined]
    .filter(Boolean)
    .join(' ');
  const content = <Inline nodes={block.content} />;
  return (
    <div className={classes('wp-block-button', extraClass(block))}>
      {href ? (
        <a
          className="wp-block-button__link wp-element-button"
          style={blockStyle(block)}
          href={href}
          target={newTab ? '_blank' : undefined}
          rel={rel || undefined}
        >
          {content}
        </a>
      ) : (
        <span className="wp-block-button__link wp-element-button">{content}</span>
      )}
    </div>
  );
});

/** Vertical alignment of columns (`verticalAlignment`), as WordPress names it. */
const verticalAlign = (block: CxdBlock): string | undefined => {
  const v = str(block.attrs.verticalAlignment);
  return v && ['top', 'center', 'bottom', 'stretch'].includes(v) ? v : undefined;
};

registerBlockRenderer('core/columns', ({ block, children }) => (
  <div
    id={anchor(block)}
    className={classes(
      'wp-block-columns',
      alignClass(block),
      verticalAlign(block) && `are-vertically-aligned-${verticalAlign(block)}`,
      block.attrs.isStackedOnMobile !== false ? 'is-stacked-on-mobile' : 'is-not-stacked-on-mobile',
      // As WordPress marks them: themes give rows their gap through this class.
      'is-layout-flex',
      extraClass(block),
    )}
    style={blockStyle(block, true)}
  >
    {children}
  </div>
));

registerBlockRenderer('core/column', ({ block, children }) => {
  const basis = cssLength(block.attrs.width);
  return (
    <div
      className={classes(
        'wp-block-column',
        verticalAlign(block) && `is-vertically-aligned-${verticalAlign(block)}`,
        hasFlowGap(block.attrs.style) && 'cx-flow-gap',
        extraClass(block),
      )}
      style={basis ? { ...blockStyle(block), flexBasis: basis } : blockStyle(block)}
    >
      {children}
    </div>
  );
});

/**
 * Media & Text, with WordPress's markup and classes: the media and the text
 * side by side in a grid (the media's share from `mediaWidth`), the media
 * first or second as saved, stacked on phones unless turned off.
 */
registerBlockRenderer('core/media-text', ({ block, children }) => (
  <MediaTextBlock block={block}>{children}</MediaTextBlock>
));

function MediaTextBlock({ block, children }: { block: CxdBlock; children: ReactNode }): ReactNode {
  const context = useRenderContext();
  const a = block.attrs;
  const media = typeof a.mediaId === 'string' ? context.media.get(a.mediaId) : undefined;
  const src = media?.url ?? safeUrl(a.mediaUrl);
  const right = a.mediaPosition === 'right';
  const width =
    typeof a.mediaWidth === 'number' && a.mediaWidth > 0 && a.mediaWidth <= 100 ? a.mediaWidth : 50;
  const vertical = str(a.verticalAlignment);
  const fill = a.imageFill === true;
  const focal = a.focalPoint as { x?: unknown; y?: unknown } | undefined;
  const position =
    fill && typeof focal?.x === 'number' && typeof focal.y === 'number'
      ? `${Math.round(focal.x * 100)}% ${Math.round(focal.y * 100)}%`
      : undefined;
  const align = str(a.align);
  let mediaNode: ReactNode = null;
  if (src && a.mediaType === 'video') {
    mediaNode = <video controls src={src} />;
  } else if (src) {
    const counter = context.imageCounter ?? { n: 0 };
    const eager = counter.n === 0 && context.eagerFirstImage !== false;
    counter.n++;
    const image = (
      <ResponsiveImage
        media={media}
        src={src}
        alt={str(a.mediaAlt) ?? media?.alt ?? ''}
        eager={eager}
        sizes={`(max-width: 600px) 100vw, ${Math.round(width * 8)}px`}
        objectPosition={position}
      />
    );
    const href = safeUrl(a.href);
    const newTab = a.linkTarget === '_blank';
    const rel = [str(a.rel), newTab ? 'noopener noreferrer' : undefined].filter(Boolean).join(' ');
    mediaNode = href ? (
      <a
        className={str(a.linkClass)}
        href={href}
        target={newTab ? '_blank' : undefined}
        rel={rel ? [...new Set(rel.split(/\s+/))].join(' ') : undefined}
      >
        {image}
      </a>
    ) : (
      image
    );
  }
  const figure = <figure className="wp-block-media-text__media">{mediaNode}</figure>;
  const content = (
    <div
      className={classes(
        'wp-block-media-text__content',
        hasFlowGap(block.attrs.style) && 'cx-flow-gap',
      )}
    >
      {children}
    </div>
  );
  const style = blockStyle(block);
  return (
    <div
      id={anchor(block)}
      className={classes(
        'wp-block-media-text',
        align && align !== 'none' && `align${align}`,
        right && 'has-media-on-the-right',
        a.isStackedOnMobile !== false && 'is-stacked-on-mobile',
        vertical && `is-vertically-aligned-${vertical}`,
        fill && 'is-image-fill-element',
        extraClass(block),
      )}
      style={
        width !== 50
          ? { ...style, gridTemplateColumns: right ? `auto ${width}%` : `${width}% auto` }
          : style
      }
    >
      {right ? (
        <>
          {content}
          {figure}
        </>
      ) : (
        <>
          {figure}
          {content}
        </>
      )}
    </div>
  );
}

const GROUP_TAGS = new Set(['div', 'section', 'article', 'aside', 'header', 'footer', 'main']);

registerBlockRenderer('core/group', ({ block, children }) => {
  const tag = str(block.attrs.tagName);
  const Tag = (tag && GROUP_TAGS.has(tag) ? tag : 'div') as 'div';
  // A row or a grid (WordPress's layout support); its gap is the block gap.
  const layout = layoutCss(block.attrs.layout);
  return (
    <Tag
      id={anchor(block)}
      className={classes(
        'wp-block-group',
        alignClass(block),
        layout?.className,
        !layout && hasFlowGap(block.attrs.style) && 'cx-flow-gap',
        extraClass(block),
      )}
      style={
        layout
          ? ({ ...layout.css, ...blockStyle(block, true) } as CSSProperties)
          : blockStyle(block)
      }
    >
      {children}
    </Tag>
  );
});

registerBlockRenderer('core/separator', ({ block }) => (
  <hr
    className={classes('wp-block-separator', 'has-alpha-channel-opacity', extraClass(block))}
    style={blockStyle(block)}
  />
));

registerBlockRenderer('core/spacer', ({ block }) => (
  <div
    className={classes('wp-block-spacer', extraClass(block))}
    style={{ ...blockStyle(block), height: cssLength(block.attrs.height) ?? '100px' }}
    aria-hidden="true"
  />
));
