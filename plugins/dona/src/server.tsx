import {
  defineBlock,
  definePlugin,
  type FieldDefinition,
  type PluginContext,
} from '@cleitext/plugin-sdk';
import { CURRENCIES, DonationBox, EMPTY_CONFIG, type DonaConfig } from './render';
import { SERVICES } from './services';

/**
 * Dona: a box to collect donations with PayPal, Liberapay, Stripe, Ko-fi,
 * Buy Me a Coffee, Patreon, GitHub Sponsors, Open Collective and any other
 * link, plus bank transfer details, the 5×1000 tax code and a Bitcoin
 * address. As a block to place anywhere, and optionally under the posts.
 * No payment passes through the site and nothing is loaded from other
 * sites: the buttons are plain links to each service's own page.
 */

const SLUG = 'dona';
const BLOCK = `${SLUG}/box`;

const ONLINE = { en: 'Online donations', it: 'Donazioni online' };
const TRANSFER = { en: 'Bank transfer, 5×1000 and Bitcoin', it: 'Bonifico, 5×1000 e Bitcoin' };
const SHOW = { en: 'Where it shows', it: 'Dove compare' };

const HELP: Record<string, { en: string; it: string }> = {
  paypal: {
    en: 'The email of the PayPal account, a PayPal.me name or link, or the ID or link of a PayPal donate button.',
    it: 'L’email dell’account PayPal, un nome o link PayPal.me, oppure l’ID o il link di un pulsante Dona di PayPal.',
  },
  stripe: {
    en: 'A Stripe Payment Link (donate.stripe.com or buy.stripe.com), with “customers choose what to pay”.',
    it: 'Un Payment Link di Stripe (donate.stripe.com o buy.stripe.com), con «i clienti scelgono quanto pagare».',
  },
};

const serviceFields: FieldDefinition[] = SERVICES.map((s) => ({
  name: s.id,
  type: 'text',
  maxLength: 300,
  group: ONLINE,
  label: { en: s.label, it: s.label },
  help: HELP[s.id] ?? {
    en: `The username on ${s.label}, or the address of your page.`,
    it: `Il nome utente su ${s.label}, oppure l’indirizzo della tua pagina.`,
  },
  translation: 'copy',
}));

const FIELDS: FieldDefinition[] = [
  {
    name: 'title',
    type: 'text',
    maxLength: 120,
    label: { en: 'Title', it: 'Titolo' },
    help: { en: 'Empty: “Support us”.', it: 'Vuoto: «Sostienici».' },
    translation: 'translate',
  },
  {
    name: 'message',
    type: 'text',
    multiline: true,
    maxLength: 2000,
    label: { en: 'Message', it: 'Messaggio' },
    help: {
      en: 'Why to donate and what the money is for. A blank line starts a new paragraph.',
      it: 'Perché donare e a cosa servono i fondi. Una riga vuota inizia un nuovo paragrafo.',
    },
    translation: 'translate',
  },
  ...serviceFields,
  {
    name: 'amounts',
    type: 'text',
    maxLength: 100,
    group: ONLINE,
    label: { en: 'Suggested amounts for PayPal', it: 'Importi suggeriti per PayPal' },
    help: {
      en: 'Like 5, 10, 25: one button each, plus “Other amount”. With the email or PayPal.me; a donate button has its own amounts.',
      it: 'Ad esempio 5, 10, 25: un pulsante per ognuno, più «Altro importo». Con l’email o PayPal.me; un pulsante Dona ha i suoi importi.',
    },
    translation: 'copy',
  },
  {
    name: 'currency',
    type: 'select',
    group: ONLINE,
    label: { en: 'Currency', it: 'Valuta' },
    default: 'EUR',
    options: CURRENCIES.map((c) => ({ value: c, label: { en: c, it: c } })),
  },
  {
    name: 'links',
    type: 'list',
    group: ONLINE,
    label: { en: 'Other links', it: 'Altri link' },
    help: {
      en: 'Any other donation page (Satispay, a crowdfunding, your shop…).',
      it: 'Qualsiasi altra pagina per donare (Satispay, una raccolta fondi, il tuo negozio…).',
    },
    itemLabel: 'label',
    max: 10,
    fields: [
      { name: 'label', type: 'text', maxLength: 60, label: { en: 'Name', it: 'Nome' } },
      { name: 'url', type: 'url', label: { en: 'Address', it: 'Indirizzo' } },
    ],
  },
  {
    name: 'iban',
    type: 'text',
    maxLength: 50,
    group: TRANSFER,
    label: { en: 'IBAN', it: 'IBAN' },
    help: {
      en: 'Shown with a copy button when its check digits are right.',
      it: 'Compare con il pulsante Copia quando le cifre di controllo sono giuste.',
    },
    translation: 'copy',
  },
  {
    name: 'holder',
    type: 'text',
    maxLength: 120,
    group: TRANSFER,
    label: { en: 'Account holder', it: 'Intestatario' },
    translation: 'copy',
  },
  {
    name: 'bank',
    type: 'text',
    maxLength: 120,
    group: TRANSFER,
    label: { en: 'Bank', it: 'Banca' },
    translation: 'copy',
  },
  {
    name: 'reason',
    type: 'text',
    maxLength: 140,
    group: TRANSFER,
    label: { en: 'Reference', it: 'Causale' },
    help: { en: 'For example “Donation”.', it: 'Ad esempio «Donazione liberale».' },
    translation: 'translate',
  },
  {
    name: 'tax_code',
    type: 'text',
    maxLength: 20,
    group: TRANSFER,
    label: { en: 'Tax code for the 5×1000', it: 'Codice fiscale per il 5×1000' },
    help: {
      en: 'For bodies that can receive the 5×1000 in Italy (third sector, associations, research).',
      it: 'Per gli enti che possono ricevere il 5×1000 (terzo settore, associazioni, ricerca).',
    },
    translation: 'copy',
  },
  {
    name: 'bitcoin',
    type: 'text',
    maxLength: 100,
    group: TRANSFER,
    label: { en: 'Bitcoin address', it: 'Indirizzo Bitcoin' },
    translation: 'copy',
  },
  {
    name: 'look',
    type: 'select',
    group: SHOW,
    label: { en: 'Look of the buttons', it: 'Aspetto dei pulsanti' },
    default: 'labels',
    options: [
      { value: 'labels', label: { en: 'Icons and names', it: 'Icone e nomi' } },
      { value: 'icons', label: { en: 'Icons only', it: 'Solo icone' } },
    ],
  },
  {
    name: 'place',
    type: 'select',
    group: SHOW,
    label: { en: 'On posts', it: 'Negli articoli' },
    help: {
      en: 'Where the box goes by itself. The Donations block puts it anywhere else.',
      it: 'Dove compare da solo. Il blocco Donazioni lo mette in qualsiasi altro punto.',
    },
    default: 'none',
    options: [
      {
        value: 'none',
        label: { en: 'Only where the block is placed', it: 'Solo dove metti il blocco' },
      },
      { value: 'after', label: { en: 'After the content', it: 'Dopo il contenuto' } },
      { value: 'before', label: { en: 'Before the content', it: 'Prima del contenuto' } },
    ],
  },
  {
    name: 'pages',
    type: 'boolean',
    group: SHOW,
    label: { en: 'Also on pages', it: 'Anche nelle pagine' },
    default: false,
    showIf: { field: 'place', not: 'none' },
  },
];

const str = (value: unknown): string => (typeof value === 'string' ? value : '');

interface Settings extends DonaConfig {
  place: 'after' | 'before' | 'none';
  pages: boolean;
}

/** The settings as the box reads them, every value checked. */
export function configOf(s: Record<string, unknown>): Settings {
  const services: Record<string, string> = {};
  for (const service of SERVICES) services[service.id] = str(s[service.id]);
  const links = Array.isArray(s.links)
    ? s.links
        .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object')
        .map((row) => ({ label: str(row.label), url: str(row.url) }))
    : [];
  return {
    title: str(s.title),
    message: str(s.message),
    currency: (CURRENCIES as readonly string[]).includes(str(s.currency)) ? str(s.currency) : 'EUR',
    services,
    amounts: str(s.amounts),
    iban: str(s.iban),
    holder: str(s.holder),
    bank: str(s.bank),
    reason: str(s.reason),
    taxCode: str(s.tax_code),
    bitcoin: str(s.bitcoin),
    links,
    look: s.look === 'icons' ? 'icons' : 'labels',
    place: s.place === 'after' || s.place === 'before' ? s.place : 'none',
    pages: s.pages === true,
  };
}

export async function settingsOf(ctx: PluginContext, siteId: string): Promise<Settings> {
  return configOf(await ctx.settings.get(siteId));
}

const POSTS = ['article', 'post'];

interface BoxAttrs {
  title?: string;
  message?: string;
}

export default definePlugin({
  setup(ctx) {
    ctx.settings.define(FIELDS, { title: { en: 'Donations', it: 'Donazioni' } });

    ctx.blocks.register(
      defineBlock<BoxAttrs, DonaConfig>({
        type: BLOCK,
        title: { en: 'Donations', it: 'Donazioni' },
        description: {
          en: 'Buttons to donate with PayPal, Liberapay, Stripe, Ko-fi and more, bank transfer and 5×1000.',
          it: 'Pulsanti per donare con PayPal, Liberapay, Stripe, Ko-fi e altri, bonifico e 5×1000.',
        },
        icon: 'heart',
        category: 'widgets',
        attributes: [
          {
            name: 'title',
            type: 'text',
            maxLength: 120,
            label: { en: 'Title', it: 'Titolo' },
            help: {
              en: 'Empty: the one in Settings → Donations.',
              it: 'Vuoto: quello di Impostazioni → Donazioni.',
            },
          },
          {
            name: 'message',
            type: 'text',
            multiline: true,
            maxLength: 2000,
            label: { en: 'Message', it: 'Messaggio' },
            help: {
              en: 'Empty: the one in Settings → Donations.',
              it: 'Vuoto: quello di Impostazioni → Donazioni.',
            },
          },
        ],
        load: async (_attrs, context) => settingsOf(ctx, context.siteId),
        render({ data, attrs, context }) {
          const base = data ?? EMPTY_CONFIG;
          const config: DonaConfig = {
            ...base,
            title: attrs.title?.trim() || base.title,
            message: attrs.message?.trim() || base.message,
          };
          return <DonationBox config={config} locale={context.locale} />;
        },
      }),
    );

    // By itself, before or after the content of posts (and pages, when chosen).
    ctx.hooks.filter('render.blocks', async (blocks, context) => {
      const s = await settingsOf(ctx, context.siteId);
      if (s.place === 'none') return blocks;
      const types = s.pages ? [...POSTS, 'page'] : POSTS;
      if (!types.includes(context.entry.type) || context.isFrontPage) return blocks;
      const block = { id: `dn-${s.place}`, type: BLOCK, v: 1, attrs: {} };
      return s.place === 'before' ? [block, ...blocks] : [...blocks, block];
    });
  },
});
