/**
 * What an Avada site keeps outside its pages, read from the export: the
 * Theme Builder's layouts (`fusion_tb_layout`, with their conditions) and
 * sections (`fusion_tb_section`: header, footer, content, page title bar),
 * the Library's elements (`fusion_element`: post cards, sections, columns,
 * global elements), Avada's forms, and, when they come with the import,
 * Avada's options (global colors, site width). They become Fresco's kit,
 * Fresco Pro's templates (`fresco_template` entries) and, for sites without
 * Fresco Pro, the header and footer Fresco shows in the theme's place.
 * Avada's option and meta names are a data format: they appear here only to
 * be read.
 */
import {
  fusionKit,
  fusionToFresco,
  isFusionLayout,
  type FusionContext,
} from '@cleitext/blocks/elementor';
import type { CxdBlock } from '@cleitext/blocks';
import type { TransferDocumentInput } from '@cleitext/blocks/transfer';
import type { DiviItem } from './divi-site.js';
import { unserialize } from './php.js';

type TransferEntryInput = NonNullable<TransferDocumentInput['entries']>[number];

/** WordPress's own records of Avada: not content. */
export const AVADA_TYPES = [
  'fusion_tb_layout',
  'fusion_tb_section',
  'fusion_element',
  'fusion_template',
  'fusion_form',
  'fusion_icons',
];
export const AVADA_TAXONOMIES = [
  'fusion_tb_category',
  'element_category',
  'template_category',
  'fusion_form_category',
];

export interface AvadaRule {
  mode: 'include' | 'exclude';
  rule: string | { $entry: string; prefix: string };
}

export interface AvadaSiteInput {
  items: DiviItem[];
  locale: string;
  /** Avada's options (`fusion_options`), when uploaded with the export. */
  options: Record<string, unknown> | null;
  /** The conversion context of a page (Elementor's lookups, media). */
  context(warn: (message: string) => void): FusionContext;
  /** Entries, terms, taxonomies and types by their WordPress names (conditions). */
  lookups: {
    entryRef(post: number): string | undefined;
    term(taxonomy: string, id: number): { taxonomy: string; slug: string } | undefined;
    taxonomySlug(taxonomy: string): string | undefined;
    typeSlug(type: string): string | undefined;
  };
  warnings: string[];
}

export interface ImportedLocation {
  ref: string;
  title: string;
  blocks: CxdBlock[];
  rules: AvadaRule[];
}

export interface AvadaSite {
  /** Whether an item's content is a Fusion Builder layout (it is converted). */
  isFusionPage(item: DiviItem): boolean;
  /** A page's Fresco page and the page's data (layout, title, CSS), or null. */
  convertPage(
    item: DiviItem,
    warn: (message: string) => void,
  ): {
    blocks: CxdBlock[];
    data: Record<string, unknown>;
  } | null;
  /** Theme Builder sections and Library elements, as Fresco Pro templates. */
  templates(): TransferEntryInput[];
  /** Data for Fresco (the kit, and the header and footer without Fresco Pro). */
  fresco(): Record<string, unknown> | null;
  /** Whether the site was built with Avada (pages, Theme Builder or Library). */
  used: boolean;
}

const first = (item: DiviItem, key: string) => item.meta.get(key)?.[0] ?? '';
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Reads an Avada site's parts and returns what the import of its pages and templates needs. */
export function prepareAvada(input: AvadaSiteInput): AvadaSite {
  const { items, options, warnings } = input;
  const isFusionPage = (item: DiviItem) =>
    !AVADA_TYPES.includes(item.type) && isFusionLayout(item.content);
  const sections = items.filter((item) => item.type === 'fusion_tb_section' && item.status);
  const layouts = items.filter((item) => item.type === 'fusion_tb_layout' && item.status);
  const elements = items.filter((item) => item.type === 'fusion_element' && item.status);
  const forms = new Map(
    items
      .filter((item) => item.type === 'fusion_form')
      .map((item) => [item.id, { title: item.title, content: item.content }]),
  );
  const library = new Map(elements.map((item) => [item.id, item.content]));
  const used =
    items.some(isFusionPage) ||
    sections.some((item) => isFusionLayout(item.content)) ||
    elements.length > 0;
  const colors = new Set<string>();

  // Templates the import makes: references to them (post cards) stay.
  const templateIds = new Set<number>([
    ...sections.filter((item) => isFusionLayout(item.content)).map((item) => item.id),
    ...elements.map((item) => item.id),
  ]);
  const context = (warn: (message: string) => void): FusionContext => {
    const base = input.context(warn);
    return {
      ...base,
      entryRef: (post) =>
        templateIds.has(post) ? `post:${post}` : (base.entryRef?.(post) ?? undefined),
      library: (id) => library.get(id),
      form: (id) => forms.get(id),
      options,
      usedColor: (id) => colors.add(id),
    };
  };

  const convertPage = (item: DiviItem, warn: (message: string) => void) => {
    const blocks = fusionToFresco(item.content, context(warn));
    if (!blocks || blocks.length === 0) return null;
    // Avada's page options: the 100% width template, the page title bar, the page's CSS.
    const page = record(unserialize(first(item, '_fusion')));
    const full = /100-width/.test(first(item, '_wp_page_template'));
    const titleBar = str(page.page_title_bar);
    const css = first(item, '_fusion_builder_custom_css').trim();
    const data: Record<string, unknown> = {
      ...(full ? { layout: 'full', flush: true } : {}),
      ...(titleBar === 'no' || titleBar === 'hide' ? { hideTitle: true } : {}),
      ...(css ? { customCss: css } : {}),
    };
    return { blocks, data };
  };

  // ---- Theme Builder: which sections show where -------------------------------------------
  const notes = new Map<string, number>();
  const note = (text: string) => notes.set(text, (notes.get(text) ?? 0) + 1);
  const ruleOf = (key: string, condition: Record<string, unknown>): AvadaRule['rule'] | null => {
    const { lookups } = input;
    const type = str(condition.type);
    const own = (wp: string) =>
      wp === 'post' ? 'article' : wp === 'page' ? 'page' : lookups.typeSlug(wp);
    const [name = '', rawId] = key.split('|');
    const id = Number(rawId);
    if (rawId !== undefined) {
      if (!Number.isInteger(id) || id <= 0) return null;
      if (name.startsWith('specific_')) {
        const ref = lookups.entryRef(id);
        return ref ? { $entry: ref, prefix: 'entry:' } : null;
      }
      const taxonomy = name.replace(/^(specific_|categories_of_|taxonomy_)/, '');
      const term = lookups.term(taxonomy, id);
      if (!term) return null;
      return type === 'archives'
        ? `term:${term.taxonomy}:${term.slug}`
        : `in-term:${term.taxonomy}:${term.slug}`;
    }
    if (name === 'all' || type === 'global') return 'all';
    if (name === 'front_page' || name === 'home_page') return 'front';
    if (name === 'search_results') return 'search';
    if (name === 'not_found' || name === '404_page' || name === '404') return '404';
    if (name === 'all_archives' || name === 'archives') return 'archive';
    if (name.startsWith('singular_')) {
      const slug = own(name.slice('singular_'.length));
      return slug ? `type:${slug}` : null;
    }
    if (name === 'all_singulars' || name === 'singular') return 'singular';
    if (name.startsWith('archive_of_')) {
      const slug = own(name.slice('archive_of_'.length));
      return slug ? `archive-type:${slug}` : null;
    }
    if (type === 'archives') {
      const taxonomy = lookups.taxonomySlug(name);
      return taxonomy ? `taxonomy:${taxonomy}` : null;
    }
    return null;
  };

  /** Each section's rules, from the layouts that use it. */
  const sectionRules = new Map<number, AvadaRule[]>();
  const sectionKinds = new Map<number, Set<string>>();
  for (const layout of layouts) {
    const data = layoutData(layout.content);
    if (!data) {
      note(`the conditions of the layout "${layout.title}" could not be read`);
      continue;
    }
    const rules: AvadaRule[] = [];
    for (const [key, value] of Object.entries(record(data.conditions))) {
      const condition = record(value);
      const rule = ruleOf(key, condition);
      if (rule)
        rules.push({ mode: str(condition.mode) === 'exclude' ? 'exclude' : 'include', rule });
      else
        note(
          `the layout condition "${str(condition.label) || key}" has no counterpart and was left out`,
        );
    }
    // Layouts without conditions are shown nowhere (Avada's global layout is not a post).
    if (!rules.some((r) => r.mode === 'include')) continue;
    for (const [part, value] of Object.entries(record(data.template_terms))) {
      const id = Number(value);
      if (!Number.isInteger(id) || id <= 0) continue;
      sectionRules.set(id, [...(sectionRules.get(id) ?? []), ...rules]);
      sectionKinds.set(id, new Set([...(sectionKinds.get(id) ?? []), part]));
    }
  }
  const sectionKind = (item: DiviItem): string =>
    item.terms.get('fusion_tb_category')?.[0] ??
    [...(sectionKinds.get(item.id) ?? [])][0] ??
    'content';

  // Sections no layout uses: the global layout's (it is an option, not in the export).
  const unused = new Map<string, DiviItem[]>();
  for (const item of sections) {
    if (sectionRules.has(item.id) || !isFusionLayout(item.content)) continue;
    const kind = sectionKind(item);
    unused.set(kind, [...(unused.get(kind) ?? []), item]);
  }
  const globalKinds: string[] = [];
  for (const [kind, list] of unused) {
    if (kind === 'content' || list.length !== 1) continue;
    sectionRules.set(list[0]!.id, [{ mode: 'include', rule: 'all' }]);
    globalKinds.push(kind);
  }

  const kindOf = (item: DiviItem): string => {
    if (item.type === 'fusion_element') {
      const category = item.terms.get('element_category')?.[0] ?? '';
      return category === 'post_cards' ? 'loop-item' : 'section';
    }
    const kind = sectionKind(item);
    if (kind === 'header' || kind === 'footer') return kind;
    if (kind === 'content') {
      const rules = sectionRules.get(item.id) ?? [];
      const archive = rules.some(
        (r) => typeof r.rule === 'string' && /^(archive|taxonomy|term:|search)/.test(r.rule),
      );
      const single = rules.some(
        (r) => typeof r.rule !== 'string' || /^(type:|singular|in-term|front|404|all)/.test(r.rule),
      );
      return archive && !single ? 'archive' : 'single';
    }
    return 'section';
  };

  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const converted = new Map<number, CxdBlock[]>();
  const convert = (item: DiviItem, warn: (message: string) => void) => {
    const done = converted.get(item.id);
    if (done) return done;
    const blocks = fusionToFresco(item.content, context(warn)) ?? [];
    converted.set(item.id, blocks);
    return blocks;
  };

  const templates = (): TransferEntryInput[] => {
    const out: TransferEntryInput[] = [];
    const counts = new Map<string, number>();
    for (const item of [...sections, ...elements]) {
      if (!isFusionLayout(item.content) && !/\[fusion_/.test(item.content)) {
        if (item.type === 'fusion_tb_section' && item.content.trim()) {
          warnings.push(
            `The Avada Theme Builder section "${item.title}" is not made with Fusion Builder: it was left out.`,
          );
        }
        continue;
      }
      const kind = kindOf(item);
      const title = item.title || `Template ${item.id}`;
      const blocks = convert(item, (message) => warnings.push(`Template "${title}": ${message}`));
      if (blocks.length === 0) continue;
      if (sectionKind(item) === 'page_title_bar' && item.type === 'fusion_tb_section')
        note('page title bars became section templates: place them where they showed');
      out.push({
        ref: `post:${item.id}`,
        type: 'fresco_template',
        locale: input.locale,
        slug: item.slug || `template-${item.id}`,
        title,
        status: item.status ?? 'published',
        authorRef: `user:${item.author}`,
        ...(item.date ? { publishedAt: item.date, createdAt: item.date } : {}),
        document: {
          schema: 1,
          blocks,
          editor: {
            id: 'fresco',
            data: { template: { kind, conditions: sectionRules.get(item.id) ?? [] } },
          },
        },
      });
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
    }
    if (out.length) {
      const list = [...counts].map(([kind, n]) => `${n} ${kind}`).join(', ');
      warnings.push(
        `${out.length} Avada Theme Builder section(s) and Library element(s) (${list}) were imported as Fresco Pro templates: Fresco Pro must be active when importing to keep them.${counts.has('header') || counts.has('footer') ? ' Without it, Fresco shows the header and footer in the theme’s place.' : ''}`,
      );
    }
    if (globalKinds.length) {
      warnings.push(
        `Avada’s global layout is not in the export: the sections no layout chose (${globalKinds.join(', ')}) were shown on every page; check them in Fresco Pro → Theme Builder.`,
      );
    }
    for (const [text, n] of notes)
      warnings.push(`Avada Theme Builder: ${text}${n > 1 ? ` (${n}×)` : ''}.`);
    return out;
  };

  /** The header and footer, for Fresco without Fresco Pro. */
  const locations = (): Record<string, ImportedLocation> => {
    const out: Record<string, ImportedLocation> = {};
    for (const item of sections) {
      const kind = sectionKind(item);
      if ((kind !== 'header' && kind !== 'footer') || out[kind]) continue;
      const rules = sectionRules.get(item.id) ?? [];
      if (rules.length === 0 || !isFusionLayout(item.content)) continue;
      out[kind] = {
        ref: `post:${item.id}`,
        title: `${capital(kind)} (Avada)`,
        blocks: convert(item, () => undefined),
        rules,
      };
    }
    return out;
  };

  const fresco = (): Record<string, unknown> | null => {
    if (!used) return null;
    const found = locations();
    const { kit, missing } = fusionKit(options, colors);
    if (!options && colors.size) {
      warnings.push(
        'The Avada pages use global colors, but Avada’s options were not uploaded with the export: Avada’s default colors were used. Upload Avada’s options too (Avada → Options → Import/Export) to bring their values, or set them in Fresco’s site settings.',
      );
    }
    if (missing.length) {
      warnings.push(
        `${missing.length} Avada custom color(s) have no value (${missing.join(', ')}): set them in Fresco’s site settings (Global colors).`,
      );
    }
    return { kit, ...(Object.keys(found).length ? { locations: found } : {}) };
  };

  return { isFusionPage, convertPage, templates, fresco, used };
}

/** A layout's data (JSON, as written or with WordPress's slashes). */
function layoutData(content: string): Record<string, unknown> | null {
  for (const text of [content, content.replace(/\\(["\\/])/g, '$1')]) {
    try {
      const parsed = JSON.parse(text) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
        return parsed as Record<string, unknown>;
    } catch {
      // The other form.
    }
  }
  return null;
}
