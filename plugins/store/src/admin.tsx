import {
  Alert,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
  TextField,
  uploadFile,
  type AdminPageProps,
} from '@cleitext/admin-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { InstallationsPage } from './installations-page';
import { PartnersPage } from './partners-page';

interface Product {
  slug: string;
  name: string;
  updatesMonths: number;
  demo: boolean;
  renewUrl: string | null;
  bundle: boolean;
  covers: string[] | null;
  free: boolean;
  priceCents: number | null;
  currency: string;
}
interface Variant {
  provider: string;
  variantId: string;
  productSlug: string;
  seats: number;
  kind: 'new' | 'renewal';
}
interface Download {
  id: string;
  productSlug: string;
  version: string;
  licenseId: string | null;
  siteOrigin: string | null;
  createdAt: string;
}
interface Overview {
  products: Product[];
  variants: Variant[];
  downloads: Download[];
  repo: string;
  secrets: Record<'githubToken' | 'lemonSqueezySecret', boolean>;
}
/** The product of the owner's license (1.8): a bundle of every product, never sold. */
const OWNER_SLUG = 'owner';

interface LicenseRow {
  id: string;
  keyHint: string;
  productSlug: string;
  email: string;
  seats: number;
  used: number;
  updatesUntil: string | null;
  status: 'active' | 'revoked';
  source: string;
  orderRef: string | null;
  note: string | null;
  ownerEmail: string | null;
  billedBy: string | null;
  client: string | null;
  listPriceCents: number | null;
  discountPercent: number | null;
  priceCents: number | null;
  currency: string | null;
  createdAt: string;
  sites?: { internal: number; external: number };
  links?: OrderLinkRow[];
}
interface OrderLinkRow {
  id: string;
  orderNumber: number | null;
  orderId: string | null;
  orderRef: string | null;
  status: 'pending' | 'linked' | 'refused';
  previousSource: string | null;
  note: string | null;
  createdAt: string;
  linkedAt: string | null;
}
interface ActivationRow {
  id: string;
  siteOrigin: string;
  productSlug: string;
  createdAt: string;
  lastSeenAt: string;
  deactivatedAt: string | null;
  internal?: boolean;
}

/** A badge: internal (our servers), external, or to check (Store 1.6.2). */
function Scope({
  internal,
  unknown = false,
  label,
}: {
  internal: boolean;
  unknown?: boolean;
  label: string;
}) {
  const look = internal
    ? 'bg-slate-200 text-slate-700'
    : unknown
      ? 'bg-amber-100 text-amber-800'
      : 'bg-emerald-100 text-emerald-800';
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${look}`}>{label}</span>;
}

const T = {
  en: {
    title: 'Store',
    intro:
      'The license server of paid catalog themes. Buyers get a key by email; each site activates it once, then downloads the theme and its updates. Installed themes never stop working.',
    setup: 'Setup',
    server: 'License server (paid.licenseServer in catalog.config.json)',
    webhook: 'Lemon Squeezy webhook (events order_created and order_refunded)',
    repo: 'Private repository of the packages',
    repoMissing: 'Not set: Settings → Store.',
    githubToken: 'GitHub token (read access to the private repository)',
    lemonSqueezySecret: 'Lemon Squeezy signing secret',
    isSet: 'Set, kept encrypted.',
    notSet: 'Not set.',
    save: 'Save',
    remove: 'Remove',
    products: 'Products',
    productsHint: 'One per paid theme, with the slug of the theme.',
    slug: 'Slug',
    name: 'Name',
    months: 'Months of updates (0: no end)',
    demo: 'Demo downloadable without a license',
    renewUrl: 'Renewal checkout (https, optional)',
    saveProduct: 'Save product',
    variants: 'Lemon Squeezy variants',
    variantsHint:
      'What each variant sells: a new license for some sites (0: no limit), or a renewal of the updates. For Cleishop, the id is the product’s (or its variation’s): a paid order (processing or completed) makes the license, a refunded or cancelled one revokes it. Renewals find the license through the renewal link (for Cleishop, the product’s “Renewal link” is its add-to-cart address, /cart/add?product=…).',
    variantId: 'Variant id',
    provider: 'Sold by',
    product: 'Product',
    seats: 'Sites',
    kind: 'Kind',
    newLicense: 'new license',
    renewal: 'renewal',
    saveVariant: 'Save variant',
    licenses: 'Licenses',
    ownerRole: 'Owner',
    groupCount: '{n} licenses · {sites} sites',
    showRevoked: 'Show the revoked licenses ({n})',
    mergeOwner: 'Merge into the owner’s license',
    confirmMerge:
      'Move this license’s sites to the owner’s license ({email}) and delete this one? The sites keep working, with no new key.',
    search: 'Search by email, last characters of the key or order',
    create: 'New license by hand',
    email: 'Email',
    note: 'Note',
    send: 'Email the key to the buyer',
    createButton: 'Create license',
    created: 'License created. The key is shown only now:',
    mailed: 'It was emailed.',
    until: 'updates until {date}',
    forever: 'updates with no end',
    sitesUsed: '{used} of {total} seats taken',
    sitesUsedAny: '{used} seats taken (no limit)',
    sitesActive: 'active on {n} sites',
    seatsHint: 'Our own sites and test copies take no seat.',
    revoke: 'Revoke',
    restore: 'Restore',
    extend: '+12 months',
    billing: 'To invoice',
    billingHint:
      'Licenses billed outside the store (e.g. by DNS Bazaar with the domain and the hosting), ending in the next 60 days or already ended. Once invoiced, renew them here: nobody pays them in the store.',
    billingNone: 'Nothing to invoice in the next 60 days.',
    invoiced: 'Invoiced, renew (+12 months)',
    billedBy: 'Billed by (e.g. DNS Bazaar; empty: sold here)',
    client: 'Customer invoiced (name or site)',
    endsOn: 'Ends on (optional, e.g. the domain’s expiry)',
    billedLabel: 'billed by {by}',
    editBilling: 'Billing',
    ended: 'ended',
    makeForever: 'For life',
    confirmForever: 'Updates for this license with no end? (e.g. an internal license)',
    changeSeats: 'Number of sites',
    askSeats: 'How many sites for this license? (0: no limit)',
    showSites: 'Sites',
    deactivate: 'Free this seat',
    noSites: 'No site has activated it.',
    revoked: 'revoked',
    none: 'None yet.',
    downloads: 'Latest downloads',
    demoDownload: 'demo',
    confirmRevoke: 'Revoke this license? Sites keep the theme but get no more downloads.',
    bundle: 'Bundle (agency license): valid for other products',
    coversAll: 'Every paid product (not free, not a bundle), now and later',
    free: 'Free: public downloads only, never in bundles',
    coversSome: 'Only these products:',
    covers: 'covers {list}',
    coversEvery: 'covers every product',
    price: 'List price (optional, for the record)',
    currency: 'Currency',
    ownerEmail: 'Agency managing it (optional)',
    listPrice: 'List price (empty: the product’s)',
    priceRecord: 'Price for the record: {price}',
    partnerPrice: 'Partner {name}: −{discount}%, {price} instead of {list}',
    managedBy: 'managed by {email}',
    editPeople: 'Customer and agency',
    customerEmail: 'Customer email',
    portal: 'Customer portal',
    portalHint:
      'Customers and agencies sign in with the email of their licenses (a link by email) and see their keys, sites and downloads; they can free a seat.',
    internal: 'internal',
    external: 'external',
    sitesScope: '{internal} internal, {external} external',
    linkOrder: 'Link to a Cleishop order',
    linkHint:
      'For a license made by hand whose order is entered in Cleishop afterwards: the order takes this license, without a new key, an email or an invoice. Give the order number (or the address of its page), or make the order here: it is imported in Cleishop as completed, with no email, stock movement, payment or invoice.',
    orderField: 'Order number or address of its page',
    linkButton: 'Link',
    createOrder: 'Make the order in Cleishop from this license',
    firstName: 'First name',
    lastName: 'Last name',
    company: 'Company',
    vatNumber: 'VAT number',
    taxCode: 'Tax code',
    country: 'Country (IT, DE…)',
    total: 'Total paid, tax included (empty: the license’s price)',
    tax: 'Tax in it',
    date: 'Date (empty: the license’s)',
    orderNumber: 'Order number (optional)',
    createButton2: 'Make and link the order',
    linked: 'Cleishop order {number}',
    pending: 'waiting for Cleishop order {number}',
    refused: 'order {number} not linked: {note}',
    cancelLink: 'Cancel',
  },
  it: {
    title: 'Store',
    intro:
      'Il server delle licenze dei temi a pagamento del catalogo. Chi compra riceve una chiave per email; ogni sito la attiva una volta, poi scarica il tema e i suoi aggiornamenti. I temi installati non smettono mai di funzionare.',
    setup: 'Configurazione',
    server: 'Server delle licenze (paid.licenseServer in catalog.config.json)',
    webhook: 'Webhook di Lemon Squeezy (eventi order_created e order_refunded)',
    repo: 'Repository privato dei pacchetti',
    repoMissing: 'Non impostato: Impostazioni → Store.',
    githubToken: 'Token di GitHub (lettura del repository privato)',
    lemonSqueezySecret: 'Segreto di firma di Lemon Squeezy',
    isSet: 'Impostato, conservato cifrato.',
    notSet: 'Non impostato.',
    save: 'Salva',
    remove: 'Rimuovi',
    products: 'Prodotti',
    productsHint: 'Uno per tema a pagamento, con lo slug del tema.',
    slug: 'Slug',
    name: 'Nome',
    months: 'Mesi di aggiornamenti (0: senza fine)',
    demo: 'Demo scaricabile senza licenza',
    renewUrl: 'Checkout del rinnovo (https, facoltativo)',
    saveProduct: 'Salva il prodotto',
    variants: 'Varianti di Lemon Squeezy',
    variantsHint:
      'Cosa vende ogni variante: una nuova licenza per un certo numero di siti (0: senza limite), o il rinnovo degli aggiornamenti. Per Cleishop l’id è quello del prodotto (o della sua variante): un ordine pagato (in lavorazione o completato) crea la licenza, uno rimborsato o annullato la revoca. I rinnovi trovano la licenza dal link di rinnovo (per Cleishop il «Link di rinnovo» del prodotto è il suo indirizzo di aggiunta al carrello, /cart/add?product=…).',
    variantId: 'Id della variante',
    provider: 'Venduto con',
    product: 'Prodotto',
    seats: 'Siti',
    kind: 'Tipo',
    newLicense: 'nuova licenza',
    renewal: 'rinnovo',
    saveVariant: 'Salva la variante',
    licenses: 'Licenze',
    ownerRole: 'Proprietario',
    groupCount: '{n} licenze · {sites} siti',
    showRevoked: 'Mostra le licenze revocate ({n})',
    mergeOwner: 'Unisci nella licenza proprietario',
    confirmMerge:
      'Spostare i siti di questa licenza nella licenza proprietario ({email}) e cancellare questa? I siti continuano a funzionare, senza una chiave nuova.',
    search: 'Cerca per email, ultimi caratteri della chiave o ordine',
    create: 'Nuova licenza a mano',
    email: 'Email',
    note: 'Nota',
    send: 'Invia la chiave per email all’acquirente',
    createButton: 'Crea la licenza',
    created: 'Licenza creata. La chiave si vede solo adesso:',
    mailed: 'È stata inviata per email.',
    until: 'aggiornamenti fino al {date}',
    forever: 'aggiornamenti senza scadenza',
    sitesUsed: '{used} posti occupati su {total}',
    sitesUsedAny: '{used} posti occupati (senza limite)',
    sitesActive: 'attiva su {n} siti',
    seatsHint: 'I nostri siti e le copie di prova non occupano posti.',
    revoke: 'Revoca',
    restore: 'Ripristina',
    extend: '+12 mesi',
    billing: 'Da fatturare',
    billingHint:
      'Licenze fatturate fuori dallo Store (es. da DNS Bazaar insieme al dominio e all’hosting) che scadono nei prossimi 60 giorni o sono già scadute. Quando sono fatturate, rinnovale da qui: nello Store nessuno le paga.',
    billingNone: 'Niente da fatturare nei prossimi 60 giorni.',
    invoiced: 'Fatturato, rinnova (+12 mesi)',
    billedBy: 'Fatturata da (es. DNS Bazaar; vuoto: venduta qui)',
    client: 'Cliente a cui si fattura (nome o sito)',
    endsOn: 'Scade il (facoltativo, es. la scadenza del dominio)',
    billedLabel: 'fatturata da {by}',
    editBilling: 'Fatturazione',
    ended: 'scaduta',
    makeForever: 'A vita',
    confirmForever:
      'Aggiornamenti senza scadenza per questa licenza? (per esempio una licenza interna)',
    changeSeats: 'Numero di siti',
    askSeats: 'Per quanti siti vale questa licenza? (0: senza limite)',
    showSites: 'Siti',
    deactivate: 'Libera il posto',
    noSites: 'Nessun sito l’ha attivata.',
    revoked: 'revocata',
    none: 'Ancora nessuno.',
    downloads: 'Ultimi download',
    demoDownload: 'demo',
    confirmRevoke:
      'Revocare la licenza? I siti tengono il tema ma non possono più scaricare nulla.',
    bundle: 'Pacchetto (licenza agenzia): vale per altri prodotti',
    coversAll: 'Tutti i prodotti a pagamento (non gratuiti, non pacchetti), ora e in futuro',
    free: 'Gratuito: solo download pubblici, mai nei pacchetti',
    coversSome: 'Solo questi prodotti:',
    covers: 'vale per {list}',
    coversEvery: 'vale per tutti i prodotti',
    price: 'Prezzo di listino (facoltativo, per memoria)',
    currency: 'Valuta',
    ownerEmail: 'Agenzia che la gestisce (facoltativa)',
    listPrice: 'Prezzo di listino (vuoto: quello del prodotto)',
    priceRecord: 'Prezzo registrato: {price}',
    partnerPrice: 'Partner {name}: −{discount}%, {price} invece di {list}',
    managedBy: 'gestita da {email}',
    editPeople: 'Cliente e agenzia',
    customerEmail: 'Email del cliente',
    portal: 'Portale clienti',
    portalHint:
      'Clienti e agenzie accedono con l’email delle loro licenze (un link per email) e vedono chiavi, siti e download; possono liberare un posto.',
    internal: 'interno',
    external: 'esterno',
    sitesScope: '{internal} interni, {external} esterni',
    linkOrder: 'Collega a un ordine Cleishop',
    linkHint:
      'Per una licenza fatta a mano il cui ordine viene inserito dopo in Cleishop: l’ordine prende questa licenza, senza nuova chiave, email né fattura. Indica il numero dell’ordine (o l’indirizzo della sua pagina), oppure crea qui l’ordine: viene importato in Cleishop come completato, senza email, movimenti di magazzino, pagamento né fattura.',
    orderField: 'Numero dell’ordine o indirizzo della sua pagina',
    linkButton: 'Collega',
    createOrder: 'Crea l’ordine in Cleishop da questa licenza',
    firstName: 'Nome',
    lastName: 'Cognome',
    company: 'Azienda',
    vatNumber: 'Partita IVA',
    taxCode: 'Codice fiscale',
    country: 'Paese (IT, DE…)',
    total: 'Totale pagato, IVA inclusa (vuoto: il prezzo della licenza)',
    tax: 'Di cui IVA',
    date: 'Data (vuota: quella della licenza)',
    orderNumber: 'Numero dell’ordine (facoltativo)',
    createButton2: 'Crea e collega l’ordine',
    linked: 'ordine Cleishop {number}',
    pending: 'in attesa dell’ordine Cleishop {number}',
    refused: 'ordine {number} non collegato: {note}',
    cancelLink: 'Annulla',
  },
};
type Strings = (typeof T)['en'];

const fill = (s: string, values: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
/** Cents as an amount for people, e.g. 5900 EUR → €59.00. */
const money = (cents: number | null, currency: string | null, locale: string) => {
  if (cents === null) return '';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency || 'EUR' }).format(
      cents / 100,
    );
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency ?? ''}`;
  }
};
/** An amount typed by people (59, 59.00, 59,90) in cents; null when empty. */
const toCents = (value: string): number | null => {
  const v = value.trim().replace(',', '.');
  return v === '' ? null : Math.round(Number(v) * 100);
};
const input =
  'rounded border border-slate-300 px-2 py-1.5 text-sm focus:border-sky-600 focus:outline-none';

function Secret({
  name,
  label,
  set,
  t,
  api,
  onChange,
}: {
  name: string;
  label: string;
  set: boolean;
  t: Strings;
  api: AdminPageProps['api'];
  onChange: () => void;
}) {
  const [value, setValue] = useState('');
  const save = useMutation({
    mutationFn: () => api('PUT', `/admin/secrets/${name}`, { value }),
    onSuccess: () => {
      setValue('');
      onChange();
    },
  });
  const remove = useMutation({
    mutationFn: () => api('DELETE', `/admin/secrets/${name}`),
    onSuccess: onChange,
  });
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <TextField
        label={label}
        type="password"
        autoComplete="off"
        value={value}
        hint={set ? t.isSet : t.notSet}
        onChange={(e) => setValue(e.target.value)}
      />
      {(save.error ?? remove.error) && <Alert>{errorMessage(save.error ?? remove.error)}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" disabled={!value || save.isPending}>
          {t.save}
        </Button>
        {set && (
          <Button type="button" variant="danger" onClick={() => remove.mutate()}>
            {t.remove}
          </Button>
        )}
      </div>
    </form>
  );
}

function Activations({
  id,
  api,
  t,
  locale,
}: {
  id: string;
  api: AdminPageProps['api'];
  t: Strings;
  locale: string;
}) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['store', 'activations', id],
    queryFn: () => api<ActivationRow[]>('GET', `/admin/licenses/${id}/activations`),
  });
  const deactivate = useMutation({
    mutationFn: (activation: string) => api('POST', `/admin/activations/${activation}/deactivate`),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store'] }),
  });
  if (list.data?.length === 0) return <p className="text-sm text-slate-600">{t.noSites}</p>;
  return (
    <ul className="space-y-1 text-sm">
      {list.data?.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center gap-2">
          <span className={a.deactivatedAt ? 'text-slate-400 line-through' : ''}>
            {a.siteOrigin}
          </span>
          <code className="text-xs">{a.productSlug}</code>
          {a.internal !== undefined && (
            <Scope internal={a.internal} label={a.internal ? t.internal : t.external} />
          )}
          <span className="text-xs text-slate-500">
            {new Date(a.createdAt).toLocaleDateString(locale)} –{' '}
            {new Date(a.deactivatedAt ?? a.lastSeenAt).toLocaleDateString(locale)}
          </span>
          {!a.deactivatedAt && (
            <Button variant="secondary" onClick={() => deactivate.mutate(a.id)}>
              {t.deactivate}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** «Link to a Cleishop order» of a license (Store 1.6). */
function LinkOrder({
  id,
  api,
  t,
  onDone,
}: {
  id: string;
  api: AdminPageProps['api'];
  t: Strings;
  onDone: () => void;
}) {
  const [order, setOrder] = useState('');
  const [create, setCreate] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    company: '',
    vatNumber: '',
    taxCode: '',
    country: 'IT',
    total: '',
    tax: '',
    date: '',
    number: '',
  });
  const link = useMutation({
    mutationFn: () =>
      api('POST', `/admin/licenses/${id}/cleishop-order`, create ? { create: form } : { order }),
    onSuccess: onDone,
  });
  const field = (name: keyof typeof form, label: string) => (
    <TextField
      key={name}
      label={label}
      value={form[name]}
      onChange={(e) => setForm({ ...form, [name]: e.target.value })}
    />
  );
  return (
    <form
      className="space-y-2 rounded border border-slate-200 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        link.mutate();
      }}
    >
      <p className="text-xs text-slate-600">{t.linkHint}</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
        {t.createOrder}
      </label>
      {create ? (
        <div className="grid gap-2 md:grid-cols-3">
          {field('firstName', t.firstName)}
          {field('lastName', t.lastName)}
          {field('company', t.company)}
          {field('vatNumber', t.vatNumber)}
          {field('taxCode', t.taxCode)}
          {field('country', t.country)}
          {field('total', t.total)}
          {field('tax', t.tax)}
          {field('date', t.date)}
          {field('number', t.orderNumber)}
        </div>
      ) : (
        <TextField label={t.orderField} value={order} onChange={(e) => setOrder(e.target.value)} />
      )}
      {link.error && <Alert>{errorMessage(link.error)}</Alert>}
      <Button type="submit" disabled={link.isPending || (!create && !order.trim())}>
        {create ? t.createButton2 : t.linkButton}
      </Button>
    </form>
  );
}

interface PublicFile {
  productSlug: string;
  version: string;
  filename: string;
  sha256: string;
  size: number;
  downloads: number;
  createdAt: string;
}

const D = {
  en: {
    title: 'Public downloads',
    hint: 'Free files anyone can download, such as the Cleitext Toolkit for Plesk. Each version is published once and never changes; /downloads/<product>/latest.json always describes the highest version.',
    product: 'Product',
    version: 'Version (e.g. 0.6.0-1)',
    file: 'File (.zip)',
    upload: 'Publish',
    uploading: 'Publishing…',
    published: 'Published.',
    latest: 'Latest (manifest)',
    downloads: 'downloads',
    remove: 'Delete',
    confirmRemove: 'Delete this version? Its address stops working.',
    none: 'No public files yet.',
  },
  it: {
    title: 'Download pubblici',
    hint: 'File gratuiti che chiunque può scaricare, come il Cleitext Toolkit per Plesk. Ogni versione si pubblica una volta e non cambia più; /downloads/<prodotto>/latest.json descrive sempre la versione più alta.',
    product: 'Prodotto',
    version: 'Versione (es. 0.6.0-1)',
    file: 'File (.zip)',
    upload: 'Pubblica',
    uploading: 'Pubblicazione…',
    published: 'Pubblicato.',
    latest: 'Ultima (manifest)',
    downloads: 'download',
    remove: 'Elimina',
    confirmRemove: 'Eliminare questa versione? Il suo indirizzo smette di funzionare.',
    none: 'Ancora nessun file pubblico.',
  },
};

const sizeOf = (bytes: number) =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

function PublicDownloads({
  api,
  locale,
  products,
}: {
  api: AdminPageProps['api'];
  locale: string;
  products: Product[];
}) {
  const t = locale.startsWith('it') ? D.it : D.en;
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ['store', 'files'],
    queryFn: () => api<PublicFile[]>('GET', '/admin/files'),
  });
  const [slug, setSlug] = useState('');
  const [version, setVersion] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const publish = useMutation({
    mutationFn: () =>
      uploadFile(file!, {
        path: `/ext/store/admin/products/${encodeURIComponent(slug)}/files?version=${encodeURIComponent(version.trim())}`,
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'files'] }),
  });
  const remove = useMutation({
    mutationFn: (f: PublicFile) =>
      api(
        'DELETE',
        `/admin/products/${encodeURIComponent(f.productSlug)}/files/${encodeURIComponent(f.version)}`,
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: ['store', 'files'] }),
  });
  const origin = window.location.origin;
  const slugs = [...new Set((list.data ?? []).map((f) => f.productSlug))];
  return (
    <Card title={t.title}>
      <p className="mb-3 text-sm text-slate-600">{t.hint}</p>
      {(list.error ?? publish.error ?? remove.error) && (
        <Alert>{errorMessage(list.error ?? publish.error ?? remove.error)}</Alert>
      )}
      {publish.isSuccess && <p className="mb-2 text-sm text-emerald-700">{t.published}</p>}
      <form
        className="mb-4 grid gap-3 md:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (slug && version.trim() && file) publish.mutate();
        }}
      >
        <label className="space-y-1 text-sm">
          <span className="block font-medium">{t.product}</span>
          <select
            className={`${input} w-full`}
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          >
            <option value="" />
            {products.map((p) => (
              <option key={p.slug} value={p.slug}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <TextField label={t.version} value={version} onChange={(e) => setVersion(e.target.value)} />
        <label className="space-y-1 text-sm">
          <span className="block font-medium">{t.file}</span>
          <input
            type="file"
            accept=".zip,application/zip"
            className="block w-full text-sm"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
        <div className="flex items-end">
          <Button type="submit" disabled={publish.isPending || !slug || !version.trim() || !file}>
            {publish.isPending ? t.uploading : t.upload}
          </Button>
        </div>
      </form>
      {list.data?.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
      {slugs.map((s) => (
        <p key={s} className="mb-2 text-sm">
          {t.latest}:{' '}
          <a
            className="break-all text-sky-700 underline"
            href={`${origin}/downloads/${s}/latest.json`}
          >
            {origin}/downloads/{s}/latest.json
          </a>
        </p>
      ))}
      <ul className="space-y-3 text-sm">
        {list.data?.map((f) => (
          <li key={`${f.productSlug}:${f.version}`} className="rounded border border-slate-200 p-2">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{f.productSlug}</strong> <code>{f.version}</code> · {sizeOf(f.size)} ·{' '}
              {f.downloads} {t.downloads} · {new Date(f.createdAt).toLocaleDateString(locale)}
              <Button
                variant="danger"
                onClick={() => {
                  if (window.confirm(t.confirmRemove)) remove.mutate(f);
                }}
              >
                {t.remove}
              </Button>
            </div>
            <a
              className="block break-all text-sky-700 underline"
              href={`${origin}/downloads/${f.productSlug}/${f.filename}`}
            >
              {origin}/downloads/{f.productSlug}/{f.filename}
            </a>
            <code className="block break-all text-xs text-slate-600">SHA-256 {f.sha256}</code>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function StorePage({ api, user }: AdminPageProps) {
  const t = user.locale.startsWith('it') ? T.it : T.en;
  const locale = user.locale;
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ['store'] });
  const overview = useQuery({
    queryKey: ['store', 'overview'],
    queryFn: () => api<Overview>('GET', '/admin/overview'),
  });
  const [q, setQ] = useState('');
  const list = useQuery({
    queryKey: ['store', 'licenses', q],
    queryFn: () => api<LicenseRow[]>('GET', `/admin/licenses?q=${encodeURIComponent(q)}`),
  });
  const [open, setOpen] = useState<string | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);
  // The owner's license (1.8): every product, every site, no end.
  const owner = list.data?.find((l) => l.productSlug === OWNER_SLUG && l.status === 'active');
  const merge = useMutation({
    mutationFn: (v: { id: string; to: string }) =>
      api('POST', `/admin/licenses/${v.id}/merge`, { to: v.to }),
    onSuccess: refresh,
  });
  // By customer, the owner first, then by email; revoked licenses on request.
  const groups = [
    ...(list.data ?? [])
      .filter((l) => showRevoked || l.status !== 'revoked')
      .reduce(
        (map, l) => map.set(l.email, [...(map.get(l.email) ?? []), l]),
        new Map<string, LicenseRow[]>(),
      ),
  ].sort(
    ([a, la], [b, lb]) =>
      Number(lb.some((l) => l.productSlug === OWNER_SLUG)) -
        Number(la.some((l) => l.productSlug === OWNER_SLUG)) || a.localeCompare(b),
  );

  const [product, setProduct] = useState({
    slug: '',
    name: '',
    updatesMonths: 12,
    demo: true,
    renewUrl: '',
    bundle: false,
    free: false,
    coversAll: true,
    covers: [] as string[],
    price: '',
    currency: 'EUR',
  });
  const saveProduct = useMutation({
    mutationFn: () =>
      api('PUT', `/admin/products/${product.slug}`, {
        name: product.name,
        updatesMonths: product.updatesMonths,
        demo: product.demo,
        renewUrl: product.renewUrl,
        bundle: product.bundle,
        free: product.free,
        covers: product.coversAll ? 'all' : product.covers,
        priceCents: toCents(product.price),
        currency: product.currency,
      }),
    onSuccess: refresh,
  });
  const [variant, setVariant] = useState({
    provider: 'cleishop',
    variantId: '',
    productSlug: '',
    seats: 1,
    kind: 'new',
  });
  const saveVariant = useMutation({
    mutationFn: () => api('PUT', '/admin/variants', variant),
    onSuccess: refresh,
  });
  const removeVariant = useMutation({
    mutationFn: (v: Variant) => api('DELETE', `/admin/variants/${v.provider}/${v.variantId}`),
    onSuccess: refresh,
  });
  const [draft, setDraft] = useState({
    productSlug: '',
    email: '',
    ownerEmail: '',
    seats: 1,
    listPrice: '',
    note: '',
    send: true,
    billedBy: '',
    client: '',
    until: '',
  });
  const create = useMutation({
    mutationFn: () =>
      api<{
        id: string;
        key: string;
        mailed: boolean;
        partner: { name: string; discountPercent: number } | null;
        listPriceCents: number | null;
        priceCents: number | null;
        currency: string | null;
      }>('POST', '/admin/licenses', {
        productSlug: draft.productSlug,
        email: draft.email,
        ownerEmail: draft.ownerEmail,
        seats: draft.seats,
        listPriceCents: toCents(draft.listPrice),
        note: draft.note,
        send: draft.send,
        billedBy: draft.billedBy,
        client: draft.client,
        until: draft.until,
      }),
    onSuccess: refresh,
  });
  const [people, setPeople] = useState<{ id: string; email: string; ownerEmail: string } | null>(
    null,
  );
  const savePeople = useMutation({
    mutationFn: () =>
      api('PUT', `/admin/licenses/${people!.id}/people`, {
        email: people!.email,
        ownerEmail: people!.ownerEmail,
      }),
    onSuccess: () => {
      setPeople(null);
      return refresh();
    },
  });
  const setStatus = useMutation({
    mutationFn: (v: { id: string; status: string }) =>
      api('POST', `/admin/licenses/${v.id}/status`, { status: v.status }),
    onSuccess: refresh,
  });
  const extend = useMutation({
    mutationFn: (v: { id: string; months: number }) =>
      api('POST', `/admin/licenses/${v.id}/extend`, { months: v.months }),
    onSuccess: refresh,
  });
  // Billed outside the store (1.10).
  const toInvoice = useQuery({
    queryKey: ['store', 'billing'],
    queryFn: () => api<LicenseRow[]>('GET', '/admin/billing?days=60'),
  });
  const [billing, setBilling] = useState<{
    id: string;
    billedBy: string;
    client: string;
    until: string;
  } | null>(null);
  const saveBilling = useMutation({
    mutationFn: () =>
      api('PUT', `/admin/licenses/${billing!.id}/billing`, {
        billedBy: billing!.billedBy,
        client: billing!.client,
        until: billing!.until,
      }),
    onSuccess: () => {
      setBilling(null);
      return refresh();
    },
  });
  const [linking, setLinking] = useState<string | null>(null);
  const cancelLink = useMutation({
    mutationFn: (link: string) => api('DELETE', `/admin/order-links/${link}`),
    onSuccess: refresh,
  });
  const changeSeats = useMutation({
    mutationFn: (v: { id: string; seats: number }) =>
      api('POST', `/admin/licenses/${v.id}/seats`, { seats: v.seats }),
    onSuccess: refresh,
  });

  const base = `${window.location.origin}/api/v1/ext/store/v1`;
  const data = overview.data;
  const submit = (fn: () => void) => (e: FormEvent) => {
    e.preventDefault();
    fn();
  };
  const actionError =
    saveProduct.error ??
    saveVariant.error ??
    removeVariant.error ??
    setStatus.error ??
    extend.error ??
    changeSeats.error ??
    cancelLink.error ??
    savePeople.error ??
    saveBilling.error ??
    merge.error;
  const nameOf = (slug: string) => data?.products.find((p) => p.slug === slug)?.name ?? slug;

  return (
    <div className="max-w-5xl space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">{t.title}</h1>
        <p className="text-sm text-slate-600">{t.intro}</p>
      </div>
      {overview.error && <Alert>{errorMessage(overview.error)}</Alert>}
      {actionError && <Alert>{errorMessage(actionError)}</Alert>}

      <Card title={t.setup}>
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="font-medium">{t.server}</dt>
            <dd>
              <code className="break-all">{base}</code>
            </dd>
          </div>
          <div>
            <dt className="font-medium">{t.webhook}</dt>
            <dd>
              <code className="break-all">{base}/webhooks/lemonsqueezy</code>
            </dd>
          </div>
          <div>
            <dt className="font-medium">{t.portal}</dt>
            <dd>
              <code className="break-all">{window.location.origin}/my-licenses</code>
              <p className="text-xs text-slate-600">{t.portalHint}</p>
            </dd>
          </div>
          <div>
            <dt className="font-medium">{t.repo}</dt>
            <dd>{data?.repo ? <code>{data.repo}</code> : t.repoMissing}</dd>
          </div>
        </dl>
        {data && (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <Secret
              name="githubToken"
              label={t.githubToken}
              set={data.secrets.githubToken}
              t={t}
              api={api}
              onChange={refresh}
            />
            <Secret
              name="lemonSqueezySecret"
              label={t.lemonSqueezySecret}
              set={data.secrets.lemonSqueezySecret}
              t={t}
              api={api}
              onChange={refresh}
            />
          </div>
        )}
      </Card>

      <Card title={t.products}>
        <p className="mb-3 text-sm text-slate-600">{t.productsHint}</p>
        {data?.products.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
        <ul className="mb-4 space-y-1 text-sm">
          {data?.products.map((p) => (
            <li key={p.slug}>
              <button
                type="button"
                className="text-sky-700 underline"
                onClick={() =>
                  setProduct({
                    slug: p.slug,
                    name: p.name,
                    updatesMonths: p.updatesMonths,
                    demo: p.demo,
                    renewUrl: p.renewUrl ?? '',
                    bundle: p.bundle,
                    free: p.free,
                    coversAll: p.covers === null,
                    covers: p.covers ?? [],
                    price: p.priceCents === null ? '' : (p.priceCents / 100).toFixed(2),
                    currency: p.currency,
                  })
                }
              >
                {p.name}
              </button>{' '}
              <code>{p.slug}</code> · {p.updatesMonths || '∞'}
              {p.priceCents !== null && ` · ${money(p.priceCents, p.currency, locale)}`}
              {p.demo ? ` · ${t.demo}` : ''}
              {p.free ? ` · ${t.free}` : ''}
              {p.bundle &&
                ` · ${
                  p.covers === null
                    ? t.coversEvery
                    : fill(t.covers, { list: p.covers.map(nameOf).join(', ') })
                }`}
            </li>
          ))}
        </ul>
        <form className="grid gap-3 md:grid-cols-2" onSubmit={submit(() => saveProduct.mutate())}>
          <TextField
            label={t.slug}
            value={product.slug}
            onChange={(e) => setProduct({ ...product, slug: e.target.value })}
          />
          <TextField
            label={t.name}
            value={product.name}
            onChange={(e) => setProduct({ ...product, name: e.target.value })}
          />
          <TextField
            label={t.months}
            type="number"
            min={0}
            max={120}
            value={product.updatesMonths}
            onChange={(e) => setProduct({ ...product, updatesMonths: Number(e.target.value) })}
          />
          <TextField
            label={t.renewUrl}
            value={product.renewUrl}
            onChange={(e) => setProduct({ ...product, renewUrl: e.target.value })}
          />
          <TextField
            label={t.price}
            inputMode="decimal"
            value={product.price}
            onChange={(e) => setProduct({ ...product, price: e.target.value })}
          />
          <TextField
            label={t.currency}
            maxLength={3}
            value={product.currency}
            onChange={(e) => setProduct({ ...product, currency: e.target.value.toUpperCase() })}
          />
          {!product.bundle && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={product.demo}
                onChange={(e) => setProduct({ ...product, demo: e.target.checked })}
              />
              {t.demo}
            </label>
          )}
          {!product.bundle && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={product.free}
                onChange={(e) => setProduct({ ...product, free: e.target.checked })}
              />
              {t.free}
            </label>
          )}
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={product.bundle}
              onChange={(e) => setProduct({ ...product, bundle: e.target.checked })}
            />
            {t.bundle}
          </label>
          {product.bundle && (
            <fieldset className="space-y-1 text-sm md:col-span-2">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={product.coversAll}
                  onChange={() => setProduct({ ...product, coversAll: true })}
                />
                {t.coversAll}
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={!product.coversAll}
                  onChange={() => setProduct({ ...product, coversAll: false })}
                />
                {t.coversSome}
              </label>
              {!product.coversAll && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 pl-6">
                  {data?.products
                    .filter((p) => !p.bundle && !p.free && p.slug !== product.slug)
                    .map((p) => (
                      <label key={p.slug} className="flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={product.covers.includes(p.slug)}
                          onChange={(e) =>
                            setProduct({
                              ...product,
                              covers: e.target.checked
                                ? [...product.covers, p.slug]
                                : product.covers.filter((c) => c !== p.slug),
                            })
                          }
                        />
                        {p.name}
                      </label>
                    ))}
                </div>
              )}
            </fieldset>
          )}
          <div>
            <Button type="submit" disabled={saveProduct.isPending}>
              {t.saveProduct}
            </Button>
          </div>
        </form>
      </Card>

      {(toInvoice.data?.length ?? 0) > 0 || (list.data ?? []).some((l) => l.billedBy) ? (
        <Card title={t.billing}>
          <p className="mb-3 text-sm text-slate-600">{t.billingHint}</p>
          {toInvoice.data?.length === 0 && (
            <p className="text-sm text-slate-600">{t.billingNone}</p>
          )}
          <ul className="divide-y divide-slate-100">
            {toInvoice.data?.map((l) => {
              const until = l.updatesUntil ? new Date(l.updatesUntil) : null;
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
                  <strong>{l.client || l.ownerEmail || l.email}</strong>
                  <span>{nameOf(l.productSlug)}</span>
                  <code>…{l.keyHint}</code>
                  <span className={until && until < new Date() ? 'text-red-700' : ''}>
                    {until && fill(t.until, { date: until.toLocaleDateString(locale) })}
                    {until && until < new Date() && ` (${t.ended})`}
                  </span>
                  <span className="text-xs text-slate-500">
                    {fill(t.billedLabel, { by: l.billedBy ?? '' })} · {l.ownerEmail ?? l.email}
                  </span>
                  <Button
                    variant="secondary"
                    onClick={() => extend.mutate({ id: l.id, months: 12 })}
                  >
                    {t.invoiced}
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <Card title={t.licenses}>
        <form
          className="mb-4 space-y-3 rounded border border-slate-200 p-3"
          onSubmit={submit(() => create.mutate())}
        >
          <h3 className="text-sm font-semibold">{t.create}</h3>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="space-y-1 text-sm">
              <span className="block font-medium">{t.product}</span>
              <select
                className={`${input} w-full`}
                value={draft.productSlug}
                onChange={(e) => setDraft({ ...draft, productSlug: e.target.value })}
              >
                <option value="" />
                {data?.products.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <TextField
              label={t.email}
              type="email"
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            />
            <TextField
              label={t.ownerEmail}
              type="email"
              value={draft.ownerEmail}
              onChange={(e) => setDraft({ ...draft, ownerEmail: e.target.value })}
            />
            <TextField
              label={t.listPrice}
              inputMode="decimal"
              value={draft.listPrice}
              onChange={(e) => setDraft({ ...draft, listPrice: e.target.value })}
            />
            <TextField
              label={t.seats}
              type="number"
              min={0}
              value={draft.seats}
              onChange={(e) => setDraft({ ...draft, seats: Number(e.target.value) })}
            />
            <TextField
              label={t.note}
              value={draft.note}
              onChange={(e) => setDraft({ ...draft, note: e.target.value })}
            />
            <TextField
              label={t.billedBy}
              value={draft.billedBy}
              onChange={(e) => setDraft({ ...draft, billedBy: e.target.value })}
            />
            {draft.billedBy.trim() && (
              <TextField
                label={t.client}
                value={draft.client}
                onChange={(e) => setDraft({ ...draft, client: e.target.value })}
              />
            )}
            <TextField
              label={t.endsOn}
              type="date"
              value={draft.until}
              onChange={(e) => setDraft({ ...draft, until: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.send}
              onChange={(e) => setDraft({ ...draft, send: e.target.checked })}
            />
            {t.send}
          </label>
          {create.error && <Alert>{errorMessage(create.error)}</Alert>}
          {create.data && (
            <Alert kind="success">
              {t.created} <code className="select-all font-semibold">{create.data.key}</code>
              {create.data.mailed && ` ${t.mailed}`}
              {create.data.partner && create.data.listPriceCents !== null
                ? ` ${fill(t.partnerPrice, {
                    name: create.data.partner.name,
                    discount: create.data.partner.discountPercent,
                    price: money(create.data.priceCents, create.data.currency, locale),
                    list: money(create.data.listPriceCents, create.data.currency, locale),
                  })}`
                : create.data.priceCents !== null &&
                  ` ${fill(t.priceRecord, {
                    price: money(create.data.priceCents, create.data.currency, locale),
                  })}`}
            </Alert>
          )}
          <Button type="submit" disabled={create.isPending}>
            {t.createButton}
          </Button>
        </form>

        <input
          className={`${input} mb-3 w-full`}
          aria-label={t.search}
          placeholder={t.search}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {list.error && <Alert>{errorMessage(list.error)}</Alert>}
        {list.data?.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
        <label className="mb-3 flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={showRevoked}
            onChange={(e) => setShowRevoked(e.target.checked)}
          />
          {fill(t.showRevoked, { n: list.data?.filter((l) => l.status === 'revoked').length ?? 0 })}
        </label>
        <div className="space-y-4">
          {groups.map(([email, group]) => (
            <section key={email} className="rounded border border-slate-200 p-3">
              <h3 className="flex flex-wrap items-baseline gap-2 text-sm font-semibold">
                {group.some((l) => l.productSlug === OWNER_SLUG) && (
                  <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs text-sky-800">
                    {t.ownerRole}
                  </span>
                )}
                <span>{email}</span>
                <span className="text-xs font-normal text-slate-500">
                  {fill(t.groupCount, {
                    n: group.length,
                    sites: group.reduce(
                      (n, l) => n + (l.sites ? l.sites.internal + l.sites.external : 0),
                      0,
                    ),
                  })}
                </span>
              </h3>
              <ul className="divide-y divide-slate-100">
                {group.map((l) => (
                  <li key={l.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <code>…{l.keyHint}</code>
                      <strong>{l.productSlug}</strong>
                      <a className="text-sky-700" href={`mailto:${l.email}`}>
                        {l.email}
                      </a>
                      {l.ownerEmail && (
                        <span className="text-xs">
                          {fill(t.managedBy, { email: l.ownerEmail })}
                        </span>
                      )}
                      {l.billedBy && (
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-amber-900">
                          {fill(t.billedLabel, { by: l.billedBy })}
                          {l.client && ` · ${l.client}`}
                        </span>
                      )}
                      <span>
                        {l.seats === 0
                          ? fill(t.sitesUsedAny, { used: l.used })
                          : fill(t.sitesUsed, { used: l.used, total: l.seats })}
                        {l.sites && (
                          <>
                            {' · '}
                            <strong>
                              {fill(t.sitesActive, { n: l.sites.internal + l.sites.external })}
                            </strong>
                          </>
                        )}
                      </span>
                      <span>
                        {l.updatesUntil
                          ? fill(t.until, {
                              date: new Date(l.updatesUntil).toLocaleDateString(locale),
                            })
                          : t.forever}
                      </span>
                      <span className="text-xs text-slate-500">
                        {l.source}
                        {l.orderRef && ` #${l.orderRef}`} ·{' '}
                        {new Date(l.createdAt).toLocaleDateString(locale)}
                        {l.note && ` · ${l.note}`}
                        {l.priceCents !== null &&
                          ` · ${money(l.priceCents, l.currency, locale)}${
                            l.discountPercent ? ` (−${l.discountPercent}%)` : ''
                          }`}
                      </span>
                      {l.status === 'revoked' && (
                        <span className="font-medium text-red-700">{t.revoked}</span>
                      )}
                      {l.sites && l.sites.internal + l.sites.external > 0 && (
                        <>
                          {l.sites.external === 0 ? (
                            <Scope internal label={t.internal} />
                          ) : l.sites.internal === 0 ? (
                            <Scope internal={false} label={t.external} />
                          ) : (
                            <span className="text-xs">{fill(t.sitesScope, l.sites)}</span>
                          )}
                        </>
                      )}
                    </div>
                    {l.links?.map((link) => (
                      <p key={link.id} className="text-xs text-slate-600">
                        {fill(
                          link.status === 'linked'
                            ? t.linked
                            : link.status === 'pending'
                              ? t.pending
                              : t.refused,
                          { number: link.orderNumber ?? '', note: link.note ?? '' },
                        )}
                        {link.status === 'pending' && (
                          <button
                            type="button"
                            className="ml-2 text-sky-700 hover:underline"
                            onClick={() => cancelLink.mutate(link.id)}
                          >
                            {t.cancelLink}
                          </button>
                        )}
                      </p>
                    ))}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => setOpen(open === l.id ? null : l.id)}
                        aria-expanded={open === l.id}
                      >
                        {t.showSites}
                      </Button>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setPeople(
                            people?.id === l.id
                              ? null
                              : { id: l.id, email: l.email, ownerEmail: l.ownerEmail ?? '' },
                          )
                        }
                      >
                        {t.editPeople}
                      </Button>
                      {l.source === 'manual' && (
                        <Button
                          variant="secondary"
                          aria-expanded={linking === l.id}
                          onClick={() => setLinking(linking === l.id ? null : l.id)}
                        >
                          {t.linkOrder}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        onClick={() => {
                          const answer = window.prompt(t.askSeats, String(l.seats));
                          const seats = answer === null ? NaN : Number(answer.trim());
                          if (Number.isInteger(seats) && seats >= 0)
                            changeSeats.mutate({ id: l.id, seats });
                        }}
                      >
                        {t.changeSeats}
                      </Button>
                      {l.updatesUntil && (
                        <Button
                          variant="secondary"
                          onClick={() => extend.mutate({ id: l.id, months: 12 })}
                        >
                          {l.billedBy ? t.invoiced : t.extend}
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        aria-expanded={billing?.id === l.id}
                        onClick={() =>
                          setBilling(
                            billing?.id === l.id
                              ? null
                              : {
                                  id: l.id,
                                  billedBy: l.billedBy ?? '',
                                  client: l.client ?? '',
                                  until: l.updatesUntil ? l.updatesUntil.slice(0, 10) : '',
                                },
                          )
                        }
                      >
                        {t.editBilling}
                      </Button>
                      {l.updatesUntil && (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            if (window.confirm(t.confirmForever))
                              extend.mutate({ id: l.id, months: 0 });
                          }}
                        >
                          {t.makeForever}
                        </Button>
                      )}
                      {owner &&
                        l.id !== owner.id &&
                        l.status === 'active' &&
                        l.source === 'manual' &&
                        !l.priceCents && (
                          <Button
                            variant="secondary"
                            onClick={() => {
                              if (window.confirm(fill(t.confirmMerge, { email: owner.email })))
                                merge.mutate({ id: l.id, to: owner.id });
                            }}
                          >
                            {t.mergeOwner}
                          </Button>
                        )}
                      {l.status === 'active' ? (
                        <Button
                          variant="danger"
                          onClick={() => {
                            if (window.confirm(t.confirmRevoke))
                              setStatus.mutate({ id: l.id, status: 'revoked' });
                          }}
                        >
                          {t.revoke}
                        </Button>
                      ) : (
                        <Button
                          variant="secondary"
                          onClick={() => setStatus.mutate({ id: l.id, status: 'active' })}
                        >
                          {t.restore}
                        </Button>
                      )}
                    </div>
                    {people?.id === l.id && (
                      <form
                        className="grid gap-2 md:grid-cols-3"
                        onSubmit={submit(() => savePeople.mutate())}
                      >
                        <TextField
                          label={t.customerEmail}
                          type="email"
                          value={people.email}
                          onChange={(e) => setPeople({ ...people, email: e.target.value })}
                        />
                        <TextField
                          label={t.ownerEmail}
                          type="email"
                          value={people.ownerEmail}
                          onChange={(e) => setPeople({ ...people, ownerEmail: e.target.value })}
                        />
                        <div className="self-end">
                          <Button type="submit" disabled={savePeople.isPending}>
                            {t.save}
                          </Button>
                        </div>
                      </form>
                    )}
                    {billing?.id === l.id && (
                      <form
                        className="grid gap-2 md:grid-cols-4"
                        onSubmit={submit(() => saveBilling.mutate())}
                      >
                        <TextField
                          label={t.billedBy}
                          value={billing.billedBy}
                          onChange={(e) => setBilling({ ...billing, billedBy: e.target.value })}
                        />
                        <TextField
                          label={t.client}
                          value={billing.client}
                          onChange={(e) => setBilling({ ...billing, client: e.target.value })}
                        />
                        <TextField
                          label={t.endsOn}
                          type="date"
                          value={billing.until}
                          onChange={(e) => setBilling({ ...billing, until: e.target.value })}
                        />
                        <div className="self-end">
                          <Button type="submit" disabled={saveBilling.isPending}>
                            {t.save}
                          </Button>
                        </div>
                      </form>
                    )}
                    {linking === l.id && (
                      <LinkOrder
                        id={l.id}
                        api={api}
                        t={t}
                        onDone={() => {
                          setLinking(null);
                          return refresh();
                        }}
                      />
                    )}
                    {open === l.id && <Activations id={l.id} api={api} t={t} locale={locale} />}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </Card>

      <Card title={t.downloads}>
        {data?.downloads.length === 0 && <p className="text-sm text-slate-600">{t.none}</p>}
        <ul className="space-y-1 text-sm">
          {data?.downloads.map((d) => (
            <li key={d.id}>
              {new Date(d.createdAt).toLocaleString(locale)} · {d.productSlug} {d.version} ·{' '}
              {d.licenseId ? '' : `${t.demoDownload} · `}
              {d.siteOrigin ?? ''}
            </li>
          ))}
        </ul>
      </Card>

      <PublicDownloads api={api} locale={locale} products={data?.products ?? []} />

      <Card title={t.variants}>
        <p className="mb-3 text-sm text-slate-600">{t.variantsHint}</p>
        <ul className="mb-4 space-y-1 text-sm">
          {data?.variants.map((v) => (
            <li key={`${v.provider}:${v.variantId}`} className="flex flex-wrap items-center gap-2">
              {v.provider === 'cleishop' ? 'Cleishop' : 'Lemon Squeezy'} <code>{v.variantId}</code>{' '}
              → {v.productSlug} ·{' '}
              {v.kind === 'renewal'
                ? t.renewal
                : `${t.newLicense}, ${v.seats || '∞'} ${t.seats.toLowerCase()}`}
              <Button variant="danger" onClick={() => removeVariant.mutate(v)}>
                {t.remove}
              </Button>
            </li>
          ))}
        </ul>
        <form className="grid gap-3 md:grid-cols-5" onSubmit={submit(() => saveVariant.mutate())}>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{t.provider}</span>
            <select
              className={`${input} w-full`}
              value={variant.provider}
              onChange={(e) => setVariant({ ...variant, provider: e.target.value })}
            >
              <option value="cleishop">Cleishop</option>
              <option value="lemonsqueezy">Lemon Squeezy</option>
            </select>
          </label>
          <TextField
            label={t.variantId}
            value={variant.variantId}
            onChange={(e) => setVariant({ ...variant, variantId: e.target.value })}
          />
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{t.product}</span>
            <select
              className={`${input} w-full`}
              value={variant.productSlug}
              onChange={(e) => setVariant({ ...variant, productSlug: e.target.value })}
            >
              <option value="" />
              {data?.products.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="block font-medium">{t.kind}</span>
            <select
              className={`${input} w-full`}
              value={variant.kind}
              onChange={(e) => setVariant({ ...variant, kind: e.target.value })}
            >
              <option value="new">{t.newLicense}</option>
              <option value="renewal">{t.renewal}</option>
            </select>
          </label>
          <TextField
            label={t.seats}
            type="number"
            min={0}
            value={variant.seats}
            onChange={(e) => setVariant({ ...variant, seats: Number(e.target.value) })}
          />
          <div>
            <Button type="submit" disabled={saveVariant.isPending}>
              {t.saveVariant}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: '',
      title: { en: 'Store', it: 'Store' },
      capability: 'manage_store',
      component: StorePage,
      // A shopping bag.
      icon: 'M5.5 8h13l-1 12.5h-11z M9 10.5V7a3 3 0 0 1 6 0v3.5',
    },
    {
      path: 'installations',
      title: { en: 'Installations', it: 'Installazioni' },
      parent: '',
      capability: 'manage_store',
      component: InstallationsPage,
    },
    {
      path: 'partners',
      title: { en: 'Partners', it: 'Partner' },
      parent: '',
      capability: 'manage_store',
      component: PartnersPage,
    },
  ],
});
