import { pushNewOrder } from './push';
import { definePlugin, type PluginContext, type RouteRequest } from '@cleitext/plugin-sdk';
import { conversions } from './conversions';
import { z } from 'zod';
import { registerAi } from './ai';
import { EXAMPLE_RULES, pricingRulesSchema, quickEditSchema, type PricingRules } from './catalog';
import { exportProducts, matchProducts } from './export';
import { listProducts, listQuerySchema } from './list';
import {
  attributeSchema,
  getProduct,
  InputError,
  listAttributes,
  quickEdit,
  saveAttribute,
  saveProduct,
  saveProductSchema,
} from './products';
import { attributes, customers, products as productsTable, type OrderStatus } from './schema';
import { backfill, BRAND, CATEGORY, PRODUCT, safeExcerpt, syncProduct, watchEntries } from './sync';
import { and, eq } from 'drizzle-orm';
import { orderDetail } from './order-admin';
import { orderMail, registerOrderRoutes } from './orders-routes';
import { productTags, registerBuyBox } from './buy-box';
import { registerPublicApi } from './public-api';
import { registerStorefront, type StoreSettings } from './storefront';
import { COUNTRIES } from './address';
import { registerAccount } from './account';
import { registerOrderTracking } from './order-tracking';
import { registerCatalog } from './catalog-routes';
import { registerWooImport } from './import-woocommerce';
import { productsFromShortcode } from './import-shortcodes';
import { provideShopService } from './services';
import { registerReviews } from './reviews';
import { registerPrivacy } from './privacy';
import { groupTranslations } from './translations';
import { emailsForStatus } from './emails';
import { onlinePayments } from './online-payments';
import { registerStorefrontBlocks } from './storefront-blocks';
import { withoutProductParts, withProductParts } from './product-layout';
import { registerCartBlocks } from './cart-blocks';
import { loadPayments } from './rules-routes';
import { expressAt } from './payments';
import { registerRulesRoutes, TAXES_STORAGE, taxSettingsSchema } from './rules-routes';
import { registerReportRoutes } from './reports-routes';
import { registerTransactions } from './transactions';

/**
 * Shop (official plugin): products are entries of type `product`, with
 * categories and brands as taxonomies; their commercial data lives in the
 * plugin's tables. Admin pages under Shop; the API is `/api/v1/ext/shop/…`.
 */

declare module '@cleitext/plugin-sdk' {
  interface Actions {
    /** An order was placed at the checkout. */
    'shop.order.created': { orderId: string; number: number };
  }
}

/** Storage key: the products translated before 1.1 were grouped. */
const GROUPED = 'translations-grouped';
const CAPABILITY = 'manage_shop';

const PRICING = 'pricing';

/** Errors as problem details (RFC 9457), as the admin reads them. */
const fail = (status: number, message: string, errors: unknown[] = []) => ({
  status,
  body: {
    title: status === 404 ? 'Not Found' : 'Bad Request',
    status,
    detail: message,
    ...(errors.length > 0 ? { errors } : {}),
  },
});

/** Validation errors as the admin shows them. */
function invalid(error: z.ZodError) {
  return fail(
    400,
    'Some values are not valid.',
    error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
  );
}

async function guard<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof InputError) return fail(400, error.message, error.errors);
    if (error instanceof z.ZodError) return invalid(error);
    throw error;
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default definePlugin({
  setup(ctx: PluginContext) {
    ctx.content.registerType({
      slug: PRODUCT,
      name: { en: 'Products', it: 'Prodotti' },
      permalink: '/product/{slug}',
    });
    ctx.content.registerTaxonomy({
      slug: CATEGORY,
      name: { en: 'Product categories', it: 'Categorie prodotto' },
      hierarchical: true,
      types: [PRODUCT],
      fields: [
        { name: 'image', type: 'media', label: { en: 'Image', it: 'Immagine' } },
        // WooCommerce's "Display type" (1.21): the category page may list its subcategories only.
        {
          name: 'display',
          type: 'select',
          label: { en: 'Display type', it: 'Tipo di visualizzazione' },
          options: [
            { value: 'products', label: { en: 'Products', it: 'Prodotti' } },
            {
              value: 'subcategories',
              label: { en: 'Subcategories only', it: 'Solo le sottocategorie' },
            },
          ],
          default: 'products',
        },
      ],
    });
    ctx.content.registerTaxonomy({
      slug: BRAND,
      name: { en: 'Brands', it: 'Marchi' },
      types: [PRODUCT],
      fields: [
        { name: 'logo', type: 'media', label: { en: 'Logo', it: 'Logo' } },
        { name: 'website', type: 'url', label: { en: 'Website', it: 'Sito web' } },
      ],
    });
    ctx.access.defineCapability(CAPABILITY, {
      label: { en: 'Manage the shop', it: 'Gestire il negozio' },
      roles: ['administrator', 'editor'],
    });
    ctx.settings.define(
      [
        {
          name: 'currency',
          type: 'select',
          label: { en: 'Currency', it: 'Valuta' },
          options: [
            'EUR',
            'USD',
            'GBP',
            'CHF',
            'JPY',
            'CAD',
            'AUD',
            'SEK',
            'NOK',
            'DKK',
            'PLN',
            'CZK',
          ].map((code) => ({ value: code, label: code })),
          default: 'EUR',
        },
        {
          name: 'baseCountry',
          type: 'select',
          label: { en: 'Shop country', it: 'Paese del negozio' },
          help: {
            en: 'Taxes are worked out for it until the customer gives an address.',
            it: 'Le tasse si calcolano per questo paese finché il cliente non dà un indirizzo.',
          },
          options: COUNTRIES.map((code) => ({ value: code, label: code })),
          default: 'IT',
        },
        {
          name: 'pricesIncludeTax',
          type: 'boolean',
          label: {
            en: 'Prices are entered with taxes',
            it: 'I prezzi si inseriscono con le tasse',
          },
          default: true,
        },
        {
          name: 'weightUnit',
          type: 'select',
          label: { en: 'Weight unit', it: 'Unità di peso' },
          options: ['kg', 'g', 'lb', 'oz'].map((u) => ({ value: u, label: u })),
          default: 'kg',
        },
        {
          name: 'dimensionUnit',
          type: 'select',
          label: { en: 'Dimension unit', it: 'Unità delle dimensioni' },
          options: ['cm', 'mm', 'm', 'in'].map((u) => ({ value: u, label: u })),
          default: 'cm',
        },
        {
          name: 'perPage',
          type: 'number',
          label: { en: 'Products per page', it: 'Prodotti per pagina' },
          help: {
            en: 'In the shop, categories and brands.',
            it: 'Nel negozio, nelle categorie e nei marchi.',
          },
          default: 24,
          min: 1,
          max: 100,
        },
        {
          name: 'catalogSort',
          type: 'select',
          label: { en: 'Default order of products', it: 'Ordine predefinito dei prodotti' },
          options: [
            {
              value: 'latest',
              label: { en: 'Featured, then newest', it: 'In evidenza, poi i più recenti' },
            },
            {
              value: 'position',
              label: { en: 'Manual order (position)', it: 'Ordine manuale (posizione)' },
            },
          ],
          default: 'latest',
        },
        {
          name: 'catalogLoadMore',
          type: 'boolean',
          label: {
            en: '“Load more” button instead of numbered pages',
            it: 'Pulsante «Carica altri» invece delle pagine numerate',
          },
          help: {
            en: 'In the shop, categories and brands: the next products appear under the others.',
            it: 'Nel negozio, nelle categorie e nei marchi: i prodotti successivi compaiono sotto gli altri.',
          },
          default: false,
        },
        {
          name: 'cardExcerpt',
          type: 'boolean',
          label: {
            en: 'Short description on product cards',
            it: 'Descrizione breve nelle schede dei prodotti',
          },
          default: false,
        },
        {
          name: 'cardExcerptHtml',
          type: 'boolean',
          label: {
            en: 'With its formatting (headings, bold, lists)',
            it: 'Con la sua formattazione (titoli, grassetti, elenchi)',
          },
          default: false,
        },
        {
          name: 'summaryExcerpt',
          type: 'boolean',
          label: {
            en: 'Short description in the product summary',
            it: 'Descrizione breve nel riepilogo del prodotto',
          },
          help: {
            en: 'Under the price, with its formatting. The Short description block places it anywhere instead.',
            it: 'Sotto il prezzo, con la sua formattazione. Il blocco Descrizione breve la mette dove vuoi.',
          },
          default: false,
        },
        {
          name: 'shippingInCart',
          type: 'boolean',
          label: { en: 'Shipping in the cart', it: 'Spedizione nel carrello' },
          help: {
            en: 'The cart shows the shipping methods and their price for a country and postcode, as WooCommerce does.',
            it: 'Il carrello mostra i metodi di spedizione e il loro prezzo per un paese e un CAP, come WooCommerce.',
          },
          default: true,
        },
        {
          name: 'lowStock',
          type: 'number',
          label: { en: 'Low stock below', it: 'Scorta bassa sotto' },
          default: 2,
          min: 0,
        },
        {
          name: 'wizard',
          type: 'boolean',
          label: {
            en: 'New products step by step',
            it: 'Nuovi prodotti passo per passo',
          },
          help: {
            en: 'The product form as a wizard (category and brand, description, prices and stock, images…) instead of one page.',
            it: 'La scheda prodotto come procedura guidata (categoria e marchio, descrizione, prezzi e magazzino, immagini…) invece che in una sola pagina.',
          },
          default: false,
        },
        {
          name: 'newProductPattern',
          type: 'text',
          label: {
            en: 'Pattern of new products',
            it: 'Pattern dei prodotti nuovi',
          },
          help: {
            en: 'The name of a synced pattern (Appearance → Patterns) that every new product starts with, e.g. a quote request form. Empty: new products start blank.',
            it: 'Il nome di un pattern sincronizzato (Aspetto → Pattern) con cui comincia ogni prodotto nuovo, per esempio un modulo di richiesta preventivo. Vuoto: i prodotti nuovi partono vuoti.',
          },
          maxLength: 200,
        },
        {
          name: 'notifyEmail',
          type: 'text',
          label: { en: 'Emails for new orders', it: 'Email per i nuovi ordini' },
          help: {
            en: 'Where the shop’s emails go (new, cancelled and failed orders); several separated by commas. Empty: none.',
            it: 'Dove arrivano le email del negozio (ordini nuovi, annullati e non riusciti); più indirizzi separati da virgole. Vuoto: nessuna.',
          },
          maxLength: 500,
        },
        {
          name: 'phoneRequired',
          type: 'boolean',
          label: {
            en: 'Phone number required at checkout',
            it: 'Telefono obbligatorio alla cassa',
          },
          default: true,
        },
        {
          name: 'reviewsEnabled',
          type: 'boolean',
          label: { en: 'Product reviews', it: 'Recensioni dei prodotti' },
          help: {
            en: 'Customers rate products from 1 to 5 stars and write a review; you approve them in Cleishop → Reviews.',
            it: 'I clienti valutano i prodotti da 1 a 5 stelle e scrivono una recensione; le approvi in Cleishop → Recensioni.',
          },
          default: true,
        },
        {
          name: 'reviewsVerifiedOnly',
          type: 'boolean',
          label: {
            en: 'Reviews only from customers who bought the product',
            it: 'Recensioni solo da chi ha acquistato il prodotto',
          },
          default: false,
        },
        {
          name: 'reviewsRatingRequired',
          type: 'boolean',
          label: { en: 'The star rating is required', it: 'Il voto in stelle è obbligatorio' },
          default: true,
        },
        {
          name: 'termsUrl',
          type: 'url',
          label: { en: 'Terms and conditions page', it: 'Pagina dei termini e condizioni' },
          help: {
            en: 'Its address: customers accept it before ordering. Empty: no checkbox.',
            it: 'Il suo indirizzo: i clienti li accettano prima di ordinare. Vuoto: nessuna casella.',
          },
        },
        {
          name: 'termsUrls',
          type: 'text',
          multiline: true,
          maxLength: 2000,
          label: {
            en: 'Terms page in other languages',
            it: 'Pagina dei termini nelle altre lingue',
          },
          help: {
            en: 'One per line: the language code, then the address, e.g. «en https://example.com/terms». Languages not listed get the page above.',
            it: 'Una per riga: il codice della lingua, poi l’indirizzo, per esempio «en https://esempio.it/terms». Le lingue non elencate hanno la pagina qui sopra.',
          },
        },
        {
          name: 'checkoutNote',
          type: 'text',
          multiline: true,
          maxLength: 3000,
          label: { en: 'Note under the payment', it: 'Nota sotto il pagamento' },
          help: {
            en: 'Shown at checkout under the ways to pay, e.g. how personal data are used or the return policy. In other languages: a line with [en] starts the English text, [de] the German one, and so on; the text before them is for the other languages.',
            it: 'Mostrata alla cassa sotto i metodi di pagamento, per esempio come usate i dati personali o le condizioni di reso. Per le altre lingue: una riga con [en] inizia il testo in inglese, [de] quello in tedesco e così via; il testo prima vale per le altre lingue.',
          },
        },
        {
          name: 'showSku',
          type: 'boolean',
          label: {
            en: 'Show the SKU in cart and checkout',
            it: 'Mostra lo SKU nel carrello e alla cassa',
          },
          help: {
            en: 'Off: the short description of the product is shown under its name.',
            it: 'Spento: sotto il nome si vede la descrizione breve del prodotto.',
          },
          default: false,
        },
      ],
      { title: { en: 'Cleishop', it: 'Cleishop' }, capability: CAPABILITY },
    );

    watchEntries(ctx);

    // Stripe and PayPal: emails go out once the provider confirms the payment.
    const online = onlinePayments(ctx, {
      payments: (siteId) => loadPayments(ctx, siteId),
      siteName: async (siteId) => (await ctx.site(siteId)).name,
      paid: async (siteId, origin, orderId, from) => {
        const detail = await ctx.db.transaction(siteId, (tx) => orderDetail(tx, orderId));
        if (!detail) return;
        pushNewOrder(ctx, siteId, detail);
        await mail.send(siteId, origin, 'new_order', detail);
        for (const email of emailsForStatus(from, detail.order.status))
          await mail.send(siteId, origin, email, detail);
        await ctx.hooks.emit(
          'shop.order.status',
          { orderId, number: detail.order.number, from, to: detail.order.status },
          { siteId },
        );
        await conversions(ctx).changed(siteId, orderId, from as OrderStatus, detail.order.status);
      },
    });
    online.register();
    online.registerAdmin(CAPABILITY);
    // Shop → Transactions (1.32): payments, refunds and disputes with fees and payouts.
    registerTransactions(ctx, CAPABILITY, { ...online.clients, ready: online.ready });
    const taxSettings = async (siteId: string) =>
      taxSettingsSchema.parse((await ctx.storage.get(siteId, TAXES_STORAGE)) ?? {});
    const store = async (siteId: string): Promise<StoreSettings> => {
      const values = await ctx.settings.get(siteId);
      const str = (name: string) =>
        typeof values[name] === 'string' ? (values[name] as string) : '';
      return {
        currency: str('currency') || 'EUR',
        pricesIncludeTax: values.pricesIncludeTax !== false,
        phoneRequired: values.phoneRequired !== false,
        termsUrl: str('termsUrl'),
        termsUrls: str('termsUrls'),
        checkoutNote: str('checkoutNote').trim(),
        showSku: values.showSku === true,
        baseCountry: str('baseCountry') || 'IT',
        shippingInCart: values.shippingInCart !== false,
        taxesEnabled: (await taxSettings(siteId)).enabled,
        payments: await loadPayments(ctx, siteId),
        ready: await online.ready(siteId),
      };
    };
    // Cleishop's service for its add-ons (plugin API 1.73; missing on older cores).
    provideShopService(ctx, async (siteId) => {
      const settings = await store(siteId);
      return { currency: settings.currency, pricesIncludeTax: settings.pricesIncludeTax };
    });
    const storeWithNotify = async (siteId: string) => {
      const values = await ctx.settings.get(siteId);
      const notifyEmails = String(values.notifyEmail ?? '')
        .split(/[,;\s]+/)
        .map((e) => e.trim())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
      return { ...(await store(siteId)), notifyEmails };
    };
    const mail = orderMail(ctx, storeWithNotify);
    registerStorefront(
      ctx,
      store,
      async (siteId, orderId, origin) => {
        const detail = await ctx.db.transaction(siteId, (tx) => orderDetail(tx, orderId));
        // Online payments: nothing is sent before the provider confirms.
        if (!detail || detail.order.status === 'pending') return;
        pushNewOrder(ctx, siteId, detail);
        await mail.send(siteId, origin, 'new_order', detail);
        // A free order of digital products is complete when placed (1.26).
        await mail.send(
          siteId,
          origin,
          detail.order.status === 'completed'
            ? 'customer_completed'
            : detail.order.status === 'processing'
              ? 'customer_processing'
              : 'customer_on_hold',
          detail,
        );
      },
      online,
    );
    registerOrderRoutes(ctx, CAPABILITY, storeWithNotify, online);
    registerRulesRoutes(ctx, CAPABILITY);
    registerReportRoutes(ctx, CAPABILITY, async (siteId) => {
      const { currency, notifyEmails } = await storeWithNotify(siteId);
      return {
        currency,
        notifyEmails,
        lowStock: Number((await ctx.settings.get(siteId)).lowStock ?? 2),
      };
    });
    // People who sign up are customers from then on (Shop → Customers shows the day).
    ctx.hooks.on('user.registered', async ({ user }, { siteId }) => {
      await ctx.db.transaction(siteId, (tx) =>
        tx
          .insert(customers)
          .values({ siteId, userId: user.id, email: user.email })
          .onConflictDoNothing(),
      );
    });
    // The buy box, with the express buttons ("buy now") when Shop → Payments shows them there.
    const buyBoxSettings = async (siteId: string) => {
      const values = await ctx.settings.get(siteId);
      return {
        currency: String(values.currency ?? 'EUR'),
        lowStock: Number(values.lowStock ?? 2),
        express: expressAt(await loadPayments(ctx, siteId), await online.ready(siteId), 'product'),
      };
    };
    registerBuyBox(ctx, buyBoxSettings);
    const currency = async (siteId: string) => ({
      currency: String((await ctx.settings.get(siteId)).currency ?? 'EUR'),
    });
    registerCatalog(ctx, async (siteId) => {
      const values = await ctx.settings.get(siteId);
      const perPage = Math.trunc(Number(values.perPage ?? 24));
      return {
        currency: String(values.currency ?? 'EUR'),
        perPage: perPage >= 1 && perPage <= 100 ? perPage : 24,
        defaultSort:
          values.catalogSort === 'position' ? ('position' as const) : ('latest' as const),
        loadMore: values.catalogLoadMore === true,
        excerpt:
          values.cardExcerpt === true
            ? values.cardExcerptHtml === true
              ? ('html' as const)
              : ('text' as const)
            : (false as const),
      };
    });
    // WooCommerce products from the WordPress importer.
    registerWooImport(ctx);
    // WooCommerce's product shortcodes of imported pages become Products blocks.
    ctx.hooks.filter(
      'import.shortcode',
      (blocks, { tag, attrs }) => blocks ?? productsFromShortcode(tag, attrs),
    );
    registerAccount(ctx, store);
    // Order tracking by number and billing email (1.21), as a page and a block.
    registerOrderTracking(ctx);
    registerStorefrontBlocks(ctx, currency, buyBoxSettings);
    // The cart and the checkout as blocks, for page builders.
    registerCartBlocks(ctx);
    registerPrivacy(ctx);
    // Products' data for other plugins (page builders' product widgets and tags).
    registerPublicApi(ctx, async (siteId) => {
      const values = await ctx.settings.get(siteId);
      return {
        currency: String(values.currency ?? 'EUR'),
        lowStock: Number(values.lowStock ?? 2),
        weightUnit: String(values.weightUnit ?? 'kg'),
        dimensionUnit: String(values.dimensionUnit ?? 'cm'),
      };
    });
    // Once per site: products translated before the shop kept groups share their data.
    ctx.schedule.every('group-translations', 5, async (siteId) => {
      if (await ctx.storage.get(siteId, GROUPED)) return;
      const entries = await ctx.content.find(siteId, { type: PRODUCT, status: 'any', limit: 200 });
      await groupTranslations(
        ctx,
        siteId,
        entries.map((e) => e.id),
      );
      await ctx.storage.set(siteId, GROUPED, true);
    });
    // Once per site (Cleishop 1.17): products' order and short description from their entries.
    ctx.schedule.every('position-excerpt', 5, async (siteId) => {
      if (await ctx.storage.get(siteId, 'position-excerpt-2')) return;
      const ids = (
        await ctx.db.transaction(siteId, (tx) =>
          tx.select({ id: productsTable.entryId }).from(productsTable),
        )
      ).map((r) => r.id);
      for (let i = 0; i < ids.length; i += 200) {
        const entries = await ctx.content.find(siteId, {
          ids: ids.slice(i, i + 200),
          status: 'any',
          limit: 200,
        });
        for (const entry of entries) await syncProduct(ctx, siteId, entry);
      }
      await ctx.storage.set(siteId, 'position-excerpt-2', true);
    });
    registerAi(ctx);
    registerReviews(ctx, async (siteId) => {
      const values = await ctx.settings.get(siteId);
      return {
        enabled: values.reviewsEnabled !== false,
        verifiedOnly: values.reviewsVerifiedOnly === true,
        ratingRequired: values.reviewsRatingRequired !== false,
      };
    });
    // Product pages: the path to them, the pictures beside the buy box, the
    // description, reviews and related products (those the content does not show already).
    ctx.hooks.filter('render.blocks', (blocks, context) =>
      context.entry.type === PRODUCT ? withProductParts(blocks) : blocks,
    );
    // A theme builder's template laying the product out (pictures, buy box…) as the page's
    // `single` location: the parts above would show twice, so the product's content keeps
    // only its description. Last, once every builder has given its templates.
    ctx.hooks.filter(
      'render.locations',
      (locations, context) => {
        const entry = context.entry;
        if (entry?.type !== PRODUCT || context.editorFrame) return locations;
        const blocks = withoutProductParts(entry.document.blocks, locations?.single);
        if (blocks !== entry.document.blocks) entry.document = { ...entry.document, blocks };
        return locations;
      },
      { priority: 1000 },
    );
    /** Product pages show prices and stock: they refresh when those change. */
    const refresh = (siteId: string, ids: string[]) =>
      ctx.cache.invalidate(siteId, productTags(ids));

    const api = (
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      path: string,
      handler: (request: RouteRequest) => Promise<{ status?: number; body?: unknown }>,
    ) => ctx.routes.api({ method, path, capability: CAPABILITY, handler });

    const settings = async (siteId: string) => {
      const values = await ctx.settings.get(siteId);
      return {
        currency: String(values.currency ?? 'EUR'),
        pricesIncludeTax: values.pricesIncludeTax !== false,
        weightUnit: String(values.weightUnit ?? 'kg'),
        dimensionUnit: String(values.dimensionUnit ?? 'cm'),
        lowStock: Number(values.lowStock ?? 2),
        wizard: values.wizard === true,
        newProductPattern: String(values.newProductPattern ?? '').trim(),
      };
    };
    const pricing = async (siteId: string): Promise<PricingRules> => {
      const stored = pricingRulesSchema.safeParse(await ctx.storage.get(siteId, PRICING));
      return stored.success
        ? stored.data
        : { ...EXAMPLE_RULES, surcharge: 0, tiers: [], discount: 0 };
    };

    /** What every admin page needs: settings, categories, brands, attributes. */
    api('GET', '/setup', async (request) => {
      const site = request.siteId;
      const [values, rules, categories, brands, shared] = await Promise.all([
        settings(site),
        pricing(site),
        ctx.terms.find(site, { taxonomy: CATEGORY, limit: 500 }),
        ctx.terms.find(site, { taxonomy: BRAND, limit: 500 }),
        ctx.db.transaction(site, (tx) => listAttributes(tx)),
      ]);
      return { body: { settings: values, pricing: rules, categories, brands, attributes: shared } };
    });

    api('GET', '/products', async (request) => {
      const query = listQuerySchema.safeParse(request.query);
      if (!query.success) return invalid(query.error);
      const site = request.siteId;
      const locale = query.data.locale;
      const [categories, brands, values] = await Promise.all([
        ctx.terms.find(site, { taxonomy: CATEGORY, limit: 500, ...(locale ? { locale } : {}) }),
        ctx.terms.find(site, { taxonomy: BRAND, limit: 500, ...(locale ? { locale } : {}) }),
        settings(site),
      ]);
      const list = await ctx.db.transaction(site, (tx) =>
        listProducts(tx, query.data, { categories, brands, lowStock: values.lowStock }),
      );
      return { body: list };
    });

    /** The products matching the list's filters, as CSV. */
    ctx.routes.api({
      method: 'GET',
      path: '/export.csv',
      capability: CAPABILITY,
      handler: async (request) => {
        const query = listQuerySchema.safeParse(request.query);
        if (!query.success) return invalid(query.error);
        const site = request.siteId;
        const locale = query.data.locale;
        const [categories, brands, values] = await Promise.all([
          ctx.terms.find(site, { taxonomy: CATEGORY, limit: 500, ...(locale ? { locale } : {}) }),
          ctx.terms.find(site, { taxonomy: BRAND, limit: 500, ...(locale ? { locale } : {}) }),
          settings(site),
        ]);
        const csv = await ctx.db.transaction(site, (tx) =>
          exportProducts(tx, query.data, { categories, brands, lowStock: values.lowStock }),
        );
        return {
          body: `\uFEFF${csv}`,
          contentType: 'text/csv; charset=utf-8',
          headers: { 'content-disposition': 'attachment; filename="products.csv"' },
        };
      },
    });

    /** Which rows of an import are products already in the shop (by id or code). */
    api('POST', '/import/match', async (request) => {
      const input = z
        .object({
          ids: z.array(z.uuid()).max(5000).default([]),
          skus: z.array(z.string().trim().min(1).max(100)).max(5000).default([]),
        })
        .safeParse(request.body ?? {});
      if (!input.success) return invalid(input.error);
      return {
        body: await ctx.db.transaction(request.siteId, (tx) =>
          matchProducts(tx, input.data.ids, input.data.skus),
        ),
      };
    });

    /** Pictures of an import, downloaded from their addresses into the library (in order). */
    api('POST', '/import/images', async (request) => {
      const input = z
        .object({
          urls: z
            .array(z.url({ protocol: /^https?$/ }))
            .min(1)
            .max(20),
        })
        .safeParse(request.body ?? {});
      if (!input.success) return invalid(input.error);
      const images: ({ id: string; url: string } | { error: string; source: string })[] = [];
      for (const url of input.data.urls) {
        try {
          const item = await ctx.media.fromUrl(request.siteId, url, { userId: request.user!.id });
          images.push({ id: item.id, url: item.url });
        } catch (error) {
          images.push({
            source: url,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return { body: { images } };
    });

    /**
     * Short descriptions with their formatting (1.19.1), for products already
     * there (e.g. imported before 1.18): by id, code or address name. The
     * entry's own excerpt stays plain text (pages use it as their description);
     * the cards show these when "With its formatting" is on.
     */
    api('POST', '/products/excerpts', async (request) => {
      const input = z
        .object({
          locale: z.string().max(20).optional(),
          items: z
            .array(
              z
                .object({
                  id: z.string().regex(UUID_RE).optional(),
                  sku: z.string().trim().min(1).max(100).optional(),
                  slug: z.string().trim().min(1).max(200).optional(),
                  html: z.string().max(20_000),
                })
                .refine((i) => i.id || i.sku || i.slug, 'id, sku or slug'),
            )
            .min(1)
            .max(500),
        })
        .safeParse(request.body ?? {});
      if (!input.success) return invalid(input.error);
      const { locale, items } = input.data;
      return {
        body: await ctx.db.transaction(request.siteId, async (tx) => {
          let updated = 0;
          const missing: string[] = [];
          const ids: string[] = [];
          for (const item of items) {
            const where = and(
              item.id
                ? eq(productsTable.entryId, item.id)
                : item.sku
                  ? eq(productsTable.sku, item.sku)
                  : eq(productsTable.slug, item.slug!),
              ...(locale ? [eq(productsTable.locale, locale)] : []),
            );
            const rows = await tx
              .update(productsTable)
              .set({ excerpt: safeExcerpt(item.html), updatedAt: new Date() })
              .where(where)
              .returning({ id: productsTable.entryId });
            if (rows.length) {
              updated += rows.length;
              ids.push(...rows.map((r) => r.id));
            } else missing.push(item.id ?? item.sku ?? item.slug!);
          }
          await refresh(request.siteId, ids);
          return { updated, missing };
        }),
      };
    });

    api('GET', '/products/:id', async (request) => {
      const id = request.params.id!;
      if (!UUID_RE.test(id)) return fail(404, 'Not found.');
      let product = await ctx.db.transaction(request.siteId, (tx) => getProduct(tx, id));
      if (!product) {
        // A product made before the shop was active: its row is made now.
        const entry = await ctx.content.get(request.siteId, id);
        if (!entry || entry.type !== PRODUCT) return fail(404, 'Not found.');
        await syncProduct(ctx, request.siteId, entry);
        product = await ctx.db.transaction(request.siteId, (tx) => getProduct(tx, id));
      }
      return { body: product };
    });

    api('PUT', '/products/:id', (request) =>
      guard(async () => {
        const id = request.params.id!;
        if (!UUID_RE.test(id)) return fail(404, 'Not found.');
        const input = saveProductSchema.safeParse(request.body ?? {});
        if (!input.success) return invalid(input.error);
        const exists = await ctx.db.transaction(request.siteId, (tx) => getProduct(tx, id));
        if (!exists) {
          const entry = await ctx.content.get(request.siteId, id);
          if (!entry || entry.type !== PRODUCT) return fail(404, 'Not found.');
          await syncProduct(ctx, request.siteId, entry);
        }
        await saveProduct(ctx, request.siteId, id, input.data);
        await refresh(request.siteId, [id]);
        return { body: await ctx.db.transaction(request.siteId, (tx) => getProduct(tx, id)) };
      }),
    );

    api('PATCH', '/products/:id/quick', async (request) => {
      const id = request.params.id!;
      const input = quickEditSchema.safeParse(request.body ?? {});
      if (!input.success) return invalid(input.error);
      const done = UUID_RE.test(id)
        ? await ctx.db.transaction(request.siteId, (tx) => quickEdit(tx, id, input.data))
        : false;
      if (done) await refresh(request.siteId, [id]);
      return done ? { status: 204 } : fail(404, 'Not found.');
    });

    /** Duplicate: a draft copy of the entry (core) with the same commercial data. */
    api('POST', '/products/:id/duplicate', async (request) => {
      const id = request.params.id!;
      if (!UUID_RE.test(id) || !request.user) return fail(404, 'Not found.');
      // The shop copies its data when the core says the entry was copied (entry.copied).
      const copy = await ctx.content.copy(request.siteId, id, { userId: request.user.id });
      return { status: 201, body: { id: copy.id } };
    });

    api('GET', '/pricing', async (request) => ({ body: await pricing(request.siteId) }));
    api('PUT', '/pricing', async (request) => {
      const input = pricingRulesSchema.safeParse(request.body ?? {});
      if (!input.success) return invalid(input.error);
      await ctx.storage.set(request.siteId, PRICING, input.data);
      return { body: input.data };
    });

    api('GET', '/attributes', async (request) => ({
      body: await ctx.db.transaction(request.siteId, (tx) => listAttributes(tx)),
    }));
    api('POST', '/attributes', (request) =>
      guard(async () => {
        const input = attributeSchema.parse(request.body ?? {});
        const id = await ctx.db.transaction(request.siteId, (tx) =>
          saveAttribute(tx, request.siteId, null, input),
        );
        return { status: 201, body: { id } };
      }),
    );
    api('PUT', '/attributes/:id', (request) =>
      guard(async () => {
        const id = request.params.id!;
        if (!UUID_RE.test(id)) return fail(404, 'Not found.');
        const input = attributeSchema.parse(request.body ?? {});
        await ctx.db.transaction(request.siteId, (tx) =>
          saveAttribute(tx, request.siteId, id, input),
        );
        return { body: { id } };
      }),
    );
    api('DELETE', '/attributes/:id', async (request) => {
      const id = request.params.id!;
      if (!UUID_RE.test(id)) return fail(404, 'Not found.');
      await ctx.db.transaction(request.siteId, (tx) =>
        tx.delete(attributes).where(eq(attributes.id, id)),
      );
      return { status: 204 };
    });
  },

  async onActivate(site, ctx) {
    await backfill(ctx, site.id);
  },
});
