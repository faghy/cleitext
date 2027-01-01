/**
 * Vetta SEO in the admin: the settings page (one tab per subject), the log
 * of pages not found, IndexNow, and the analysis in the editor.
 */
import {
  Alert,
  api as coreApi,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
  FieldsForm,
  labelText,
  type AdminPageProps,
  type ListCellProps,
  type ListRow,
} from '@cleitext/admin-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { DEFAULTS, MODULES, moduleOn, type Config, type SeoStatus } from './config.js';
import { isProModule, type Limits } from './pro.js';
import { boxFieldType } from './box.js';
import { AnalysisPanel } from './panel.js';
import {
  breadcrumbFields,
  filesFields,
  generalFields,
  indexnowFields,
  knowledgeFields,
  linkFields,
  moduleFields,
  monitorFields,
  pagesFields,
  sitemapFields,
  socialFields,
  taxonomyFields,
  typeFields,
  webmasterFields,
  type Field,
} from './settings-fields.js';

type Label = string | Record<string, string>;
interface TypeView {
  slug: string;
  name?: Label;
  labels?: { plural?: Label; singular?: Label };
  /** Taxonomies: the content types they are used by. */
  contentTypes?: string[];
}

type Tab =
  | 'modules'
  | 'general'
  | 'pages'
  | 'types'
  | 'taxonomies'
  | 'social'
  | 'knowledge'
  | 'webmaster'
  | 'breadcrumbs'
  | 'sitemap'
  | 'links'
  | 'files'
  | 'notfound'
  | 'indexnow';

const TABS: { id: Tab; en: string; it: string; module?: (typeof MODULES)[number] }[] = [
  { id: 'modules', en: 'Modules', it: 'Moduli' },
  { id: 'general', en: 'General', it: 'Generale' },
  { id: 'pages', en: 'Home and other pages', it: 'Home e altre pagine' },
  { id: 'types', en: 'Content types', it: 'Tipi di contenuto' },
  { id: 'taxonomies', en: 'Categories and tags', it: 'Categorie e tag' },
  { id: 'social', en: 'Social networks', it: 'Social network', module: 'social' },
  {
    id: 'knowledge',
    en: 'Organization and local business',
    it: 'Organizzazione e attività locale',
  },
  { id: 'webmaster', en: 'Webmaster tools', it: 'Strumenti per webmaster' },
  { id: 'breadcrumbs', en: 'Breadcrumbs', it: 'Briciole di pane', module: 'breadcrumbs' },
  { id: 'sitemap', en: 'Sitemap', it: 'Sitemap', module: 'sitemap' },
  { id: 'links', en: 'Links and images', it: 'Link e immagini' },
  { id: 'files', en: 'llms.txt and robots.txt', it: 'llms.txt e robots.txt' },
  { id: 'notfound', en: 'Pages not found', it: 'Pagine non trovate', module: 'monitor404' },
  { id: 'indexnow', en: 'IndexNow', it: 'IndexNow', module: 'indexNow' },
];

const nameOf = (t: TypeView, locale: string) =>
  labelText((t.labels?.plural ?? t.name ?? t.slug) as never, locale) || t.slug;

/** Defaults of the fields, for what the form shows before anything is saved. */
function defaultsOf(fields: Field[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    const own = (f as { default?: unknown }).default;
    out[f.name] = own !== undefined ? own : DEFAULTS[f.name];
  }
  return out;
}

function SettingsPage(props: AdminPageProps) {
  const locale = props.user.locale;
  const it = locale.startsWith('it');
  const tr = (en: string, itText: string) => (it ? itText : en);
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('modules');
  const saved = useQuery({
    queryKey: ['vetta', 'config'],
    queryFn: () =>
      props.api<{
        config: Config;
        origin: string;
        replaced?: Record<string, string>;
        limits?: Limits;
      }>('GET', '/config'),
  });
  const types = useQuery({
    queryKey: ['content-types'],
    queryFn: () => coreApi<TypeView[]>('GET', '/content-types'),
  });
  const taxonomies = useQuery({
    queryKey: ['taxonomies'],
    queryFn: () => coreApi<TypeView[]>('GET', '/taxonomies'),
  });
  const [draft, setDraft] = useState<Config | null>(null);
  const config = draft ?? saved.data?.config ?? null;
  const limits = saved.data?.limits;
  /** A module of Vetta SEO Pro this site may not switch on. */
  const locked = (m: string) => Boolean(limits && isProModule(m) && !limits.modules[m]);
  /** Fields of modules this site may not use, left out of their tabs. */
  const usable = (list: Field[]) =>
    list.filter(
      (f) =>
        !(f.name.startsWith('module_') && locked(f.name.slice(7))) &&
        !(f.name.startsWith('local_') && locked('localSeo')) &&
        !(f.name.startsWith('llms_') && locked('llms')),
    );
  const save = useMutation({
    mutationFn: (next: Config) => props.api<{ config: Config }>('PUT', '/config', { config: next }),
    onSuccess: (result) => {
      queryClient.setQueryData(['vetta', 'config'], (old: { origin: string } | undefined) => ({
        ...old,
        config: result.config,
      }));
      setDraft(null);
    },
  });

  const fields = useMemo(
    (): Field[] => usable(tabFields()),
    [tab, types.data, taxonomies.data, locale, limits],
  );
  function tabFields(): Field[] {
    switch (tab) {
      case 'modules':
        return moduleFields();
      case 'general':
        return generalFields();
      case 'pages':
        return pagesFields();
      case 'types':
        return (types.data ?? []).flatMap((t) => typeFields(t.slug, nameOf(t, locale)));
      case 'taxonomies':
        return (taxonomies.data ?? []).flatMap((t) => taxonomyFields(t.slug, nameOf(t, locale)));
      case 'social':
        return socialFields();
      case 'knowledge':
        return knowledgeFields();
      case 'webmaster':
        return webmasterFields();
      case 'breadcrumbs':
        return breadcrumbFields();
      case 'sitemap':
        return sitemapFields();
      case 'links':
        return linkFields();
      case 'files':
        return filesFields();
      case 'notfound':
        return monitorFields();
      case 'indexnow':
        return indexnowFields();
    }
  }
  const defaults = useMemo(() => {
    const d = defaultsOf(fields);
    for (const m of MODULES) d[`module_${m}`] = moduleOn({}, m);
    return d;
  }, [fields]);

  if (saved.error) return <Alert>{errorMessage(saved.error)}</Alert>;
  if (!config) return <p className="text-sm text-slate-600">{tr('Loading…', 'Caricamento…')}</p>;
  const origin = saved.data?.origin ?? window.location.origin;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-2xl font-semibold">Vetta SEO</h1>
        {draft && (
          <span className="text-sm text-slate-600">
            {tr('Not saved yet', 'Non ancora salvato')}
          </span>
        )}
        <Button onClick={() => save.mutate(config)} disabled={!draft || save.isPending}>
          {save.isPending ? tr('Saving…', 'Salvataggio…') : tr('Save', 'Salva')}
        </Button>
      </div>
      {save.error && <Alert>{errorMessage(save.error)}</Alert>}
      {save.isSuccess && !draft && <Alert kind="success">{tr('Saved.', 'Salvato.')}</Alert>}
      <div className="grid gap-4 md:grid-cols-[13rem_minmax(0,46rem)]">
        <nav aria-label={tr('Sections', 'Sezioni')} className="space-y-0.5">
          {TABS.filter((t) => !(t.module && locked(t.module))).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-current={t.id === tab ? 'page' : undefined}
              onClick={() => setTab(t.id)}
              className={`flex w-full items-center justify-between rounded px-3 py-2 text-left text-sm ${
                t.id === tab
                  ? 'bg-slate-900 font-medium text-white'
                  : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <span>{it ? t.it : t.en}</span>
              {t.module && !moduleOn(config, t.module) && (
                <span className="text-xs opacity-70">{tr('off', 'spento')}</span>
              )}
            </button>
          ))}
        </nav>
        <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
          <TabIntro tab={tab} tr={tr} origin={origin} config={config} />
          {limits &&
            !limits.pro &&
            (tab === 'modules' || tab === 'knowledge' || tab === 'files') && (
              <ProNote limits={limits} tr={tr} />
            )}
          <ReplacedNote
            replaced={saved.data?.replaced ?? {}}
            only={
              tab === 'modules'
                ? null
                : tab === 'files'
                  ? 'llms'
                  : (TABS.find((x) => x.id === tab)?.module ?? null)
            }
            tr={tr}
          />
          {tab === 'taxonomies'
            ? // One box per taxonomy, with the content it is used by (issue #48).
              (taxonomies.data ?? []).map((t) => {
                const own = taxonomyFields(t.slug, nameOf(t, locale)).map(
                  (f) => ({ ...f, group: undefined }) as Field,
                );
                const usedBy = (t.contentTypes ?? [])
                  .map((slug) => {
                    const type = types.data?.find((x) => x.slug === slug);
                    return type ? nameOf(type, locale) : slug;
                  })
                  .join(', ');
                return (
                  <div key={t.slug} className="space-y-2 rounded-lg border border-slate-300 p-4">
                    <div>
                      <h2 className="text-base font-semibold">{nameOf(t, locale)}</h2>
                      <p className="text-xs text-slate-500">
                        {usedBy
                          ? tr(
                              `Taxonomy “${t.slug}”, used by: ${usedBy}`,
                              `Tassonomia «${t.slug}», usata da: ${usedBy}`,
                            )
                          : tr(`Taxonomy “${t.slug}”`, `Tassonomia «${t.slug}»`)}
                      </p>
                    </div>
                    <FieldsForm
                      fields={own}
                      values={config}
                      defaults={defaults}
                      locale={locale}
                      onChange={(values) => setDraft({ ...config, ...values })}
                    />
                  </div>
                );
              })
            : fields.length > 0 && (
                <FieldsForm
                  fields={fields}
                  values={config}
                  defaults={defaults}
                  locale={locale}
                  onChange={(values) => setDraft({ ...config, ...values })}
                />
              )}
          {tab === 'notfound' && <NotFoundLog {...props} tr={tr} />}
          {tab === 'indexnow' && <IndexNowBox {...props} tr={tr} />}
        </section>
      </div>
    </div>
  );
}

function TabIntro({
  tab,
  tr,
  origin,
  config,
}: {
  tab: Tab;
  tr: (en: string, it: string) => string;
  origin: string;
  config: Config;
}) {
  const p = (en: string, it: string) => <p className="text-sm text-slate-600">{tr(en, it)}</p>;
  switch (tab) {
    case 'modules':
      return p(
        'Switch on what the site needs. Each module has its tab.',
        'Accendi ciò che serve al sito. Ogni modulo ha la sua scheda.',
      );
    case 'types':
      return p(
        'Search titles and descriptions of each content type, when an entry has none of its own.',
        'Titoli e descrizioni per i motori di ogni tipo di contenuto, quando una voce non ne ha di propri.',
      );
    case 'taxonomies':
      return p(
        'Archives of categories, tags and other taxonomies. Tags stay out of search by default, as thin pages.',
        'Archivi di categorie, tag e altre tassonomie. I tag restano fuori dalla ricerca per default, perché pagine povere.',
      );
    case 'knowledge':
      return p(
        'Who is behind the site, in the structured data search engines read for their knowledge panel and maps.',
        'Chi c’è dietro il sito, nei dati strutturati che i motori leggono per il pannello informativo e le mappe.',
      );
    case 'breadcrumbs':
      return p(
        'Add the “Breadcrumbs” block where the path should show (or in a theme area).',
        'Aggiungi il blocco “Briciole di pane” dove deve comparire il percorso (o in un’area del tema).',
      );
    case 'sitemap':
      return (
        <p className="text-sm text-slate-600">
          {tr('The sitemap is at', 'La sitemap è in')}{' '}
          <a
            className="text-sky-700 underline"
            href={`${origin}/sitemap.xml`}
            target="_blank"
            rel="noreferrer"
          >
            {origin}/sitemap.xml
          </a>
          .{' '}
          {tr(
            'Content types and taxonomies are switched on and off in their tabs.',
            'Tipi di contenuto e tassonomie si includono o escludono nelle loro schede.',
          )}
        </p>
      );
    case 'files':
      return (
        <p className="text-sm text-slate-600">
          <a
            className="text-sky-700 underline"
            href={`${origin}/llms.txt`}
            target="_blank"
            rel="noreferrer"
          >
            /llms.txt
          </a>{' '}
          {moduleOn(config, 'llms') ? '' : tr('(module off)', '(modulo spento)')} ·{' '}
          <a
            className="text-sky-700 underline"
            href={`${origin}/robots.txt`}
            target="_blank"
            rel="noreferrer"
          >
            /robots.txt
          </a>{' '}
          {moduleOn(config, 'robotsTxt')
            ? ''
            : tr('(editor off: Cleitext’s rules)', '(editor spento: regole di Cleitext)')}
        </p>
      );
    default:
      return null;
  }
}

interface NotFoundRow {
  id: string;
  path: string;
  hits: number;
  referrer: string | null;
  userAgent: string | null;
  lastSeen: string;
}

function NotFoundLog(props: AdminPageProps & { tr: (en: string, it: string) => string }) {
  const { tr } = props;
  const queryClient = useQueryClient();
  const rows = useQuery({
    queryKey: ['vetta', 'not-found'],
    queryFn: () => props.api<NotFoundRow[]>('GET', '/not-found'),
  });
  const clear = useMutation({
    mutationFn: (ids?: string[]) => props.api('DELETE', '/not-found', ids ? { ids } : {}),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['vetta', 'not-found'] }),
  });
  return (
    <Card title={tr('Addresses not found', 'Indirizzi non trovati')}>
      {rows.error && <Alert>{errorMessage(rows.error)}</Alert>}
      {rows.data?.length === 0 && (
        <p className="text-sm text-slate-600">{tr('Nothing yet.', 'Ancora niente.')}</p>
      )}
      {rows.data && rows.data.length > 0 && (
        <>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="py-1 pr-2">{tr('Address', 'Indirizzo')}</th>
                <th className="py-1 pr-2">{tr('Visits', 'Visite')}</th>
                <th className="py-1 pr-2">{tr('Last', 'Ultima')}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody>
              {rows.data.map((row) => (
                <tr key={row.id} className="border-b border-slate-100 align-top">
                  <td className="py-1 pr-2 break-all">
                    <code>{row.path}</code>
                    {row.referrer && (
                      <div className="text-xs text-slate-500">
                        {tr('from', 'da')} {row.referrer}
                      </div>
                    )}
                  </td>
                  <td className="py-1 pr-2">{row.hits}</td>
                  <td className="py-1 pr-2 whitespace-nowrap">
                    {new Date(row.lastSeen).toLocaleString()}
                  </td>
                  <td className="py-1 whitespace-nowrap">
                    <a
                      className="mr-2 text-sky-700 underline"
                      href={`/cl-admin/redirects?from=${encodeURIComponent(row.path)}`}
                    >
                      {tr('Redirect', 'Reindirizza')}
                    </a>
                    <button
                      type="button"
                      className="text-red-700 underline"
                      onClick={() => clear.mutate([row.id])}
                    >
                      {tr('Remove', 'Togli')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3">
            <Button variant="secondary" onClick={() => clear.mutate(undefined)}>
              {tr('Clear the log', 'Svuota il registro')}
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}

interface LogRow {
  id: string;
  urls: string[];
  status: number;
  manual: boolean;
  message: string;
  createdAt: string;
}

/** The server's IndexNow answers, in the admin's language. */
/** What Vetta SEO Pro adds and this site does not have yet. */
function ProNote({ limits, tr }: { limits: Limits; tr: (en: string, it: string) => string }) {
  const missing = [
    ...(limits.keywords < 5
      ? [tr('up to five keywords per page', 'fino a cinque parole chiave per pagina')]
      : []),
    ...(!limits.terms ? [tr('SEO on each category and tag', 'SEO di ogni categoria e tag')] : []),
    ...(!limits.modules.localSeo ? [tr('local business data', 'dati dell’attività locale')] : []),
    ...(!limits.modules.monitor404
      ? [tr('the log of pages not found', 'il registro delle pagine non trovate')]
      : []),
    ...(!limits.modules.indexNow ? ['IndexNow'] : []),
    ...(!limits.modules.llms ? ['llms.txt'] : []),
  ];
  if (missing.length === 0) return null;
  return (
    <div className="rounded border border-sky-200 bg-sky-50 p-3 text-sm text-slate-700">
      {tr('With Vetta SEO Pro: ', 'Con Vetta SEO Pro: ')}
      {missing.join(', ')}.{' '}
      <a className="font-medium underline" href={limits.upgradeUrl} target="_blank" rel="noopener">
        {tr('Get Vetta SEO Pro', 'Scopri Vetta SEO Pro')}
      </a>
    </div>
  );
}

const INDEXNOW_IT: Record<string, string> = {
  'IndexNow is off.': 'IndexNow è spento.',
  'The site address is not known yet: open a page of the site, then try again.':
    'L’indirizzo del sito non è ancora noto: apri una pagina del sito, poi riprova.',
  'No address of this site.': 'Nessun indirizzo di questo sito.',
  'Submitted.': 'Inviato.',
  'Received: the key is being checked.': 'Ricevuto: la chiave è in verifica.',
  'Bad request.': 'Richiesta non valida.',
  'The key was not accepted: check that the key address opens.':
    'La chiave non è stata accettata: controlla che l’indirizzo della chiave si apra.',
  'Addresses of another site, or a key that does not match.':
    'Indirizzi di un altro sito, o una chiave che non corrisponde.',
  'Too many requests: try again later.': 'Troppe richieste: riprova più tardi.',
};

function indexNowMessage(message: string, tr: (en: string, it: string) => string): string {
  return INDEXNOW_IT[message] ? tr(message, INDEXNOW_IT[message]) : message;
}

const MODULE_NAMES: Record<string, [string, string]> = {
  schema: ['Structured data (schema.org)', 'Dati strutturati (schema.org)'],
  llms: ['llms.txt', 'llms.txt'],
  sitemap: ['Sitemap', 'Sitemap'],
  breadcrumbs: ['Breadcrumbs', 'Briciole di pane'],
  social: ['Social networks', 'Social network'],
  robotsTxt: ['robots.txt', 'robots.txt'],
};

const PLUGIN_NAMES: Record<string, string> = { 'json-seo': 'J-Son SEO', 'llms-seo': 'LLMS SEO' };

/** The modules another active plugin does instead: Vetta leaves them out. */
function ReplacedNote({
  replaced,
  only,
  tr,
}: {
  replaced: Record<string, string>;
  only: string | null;
  tr: (en: string, it: string) => string;
}) {
  const list = Object.entries(replaced).filter(([m]) => only === null || m === only);
  if (list.length === 0) return null;
  return (
    <div className="rounded border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
      {list.map(([module, plugin]) => {
        const [en, it] = MODULE_NAMES[module] ?? [module, module];
        const name = PLUGIN_NAMES[plugin] ?? plugin;
        return (
          <span key={module} className="block">
            {tr(
              `${en}: done by the plugin “${name}”, so Vetta leaves it out, even when switched on.`,
              `${it}: se ne occupa il plugin «${name}», quindi Vetta lo lascia fuori, anche se acceso.`,
            )}
          </span>
        );
      })}
    </div>
  );
}

function IndexNowBox(props: AdminPageProps & { tr: (en: string, it: string) => string }) {
  const { tr } = props;
  const queryClient = useQueryClient();
  const [urls, setUrls] = useState('');
  const log = useQuery({
    queryKey: ['vetta', 'indexnow'],
    queryFn: () => props.api<LogRow[]>('GET', '/indexnow'),
  });
  const send = useMutation({
    mutationFn: () => props.api<{ status: number; message: string }>('POST', '/indexnow', { urls }),
    onSuccess: () => {
      setUrls('');
      void queryClient.invalidateQueries({ queryKey: ['vetta', 'indexnow'] });
    },
  });
  return (
    <Card title={tr('Send addresses now', 'Invia indirizzi ora')}>
      <label className="block text-sm">
        <span className="mb-1 block font-medium">
          {tr('Addresses of this site, one per line', 'Indirizzi di questo sito, uno per riga')}
        </span>
        <textarea
          className="h-24 w-full rounded border border-slate-300 p-2 font-mono text-sm"
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
        />
      </label>
      <div className="mt-2">
        <Button onClick={() => send.mutate()} disabled={!urls.trim() || send.isPending}>
          {tr('Send', 'Invia')}
        </Button>
      </div>
      {send.error && <Alert>{errorMessage(send.error)}</Alert>}
      {send.data && (
        <Alert kind={send.data.status >= 200 && send.data.status < 300 ? 'success' : 'error'}>
          {indexNowMessage(send.data.message, tr)}
        </Alert>
      )}
      <h3 className="mt-4 mb-1 text-sm font-semibold">{tr('Last sent', 'Ultimi invii')}</h3>
      {log.data?.length === 0 && (
        <p className="text-sm text-slate-600">{tr('Nothing sent yet.', 'Ancora nessun invio.')}</p>
      )}
      <ul className="space-y-1 text-sm">
        {log.data?.map((row) => (
          <li key={row.id}>
            <span
              className={
                row.status >= 200 && row.status < 300 ? 'text-emerald-700' : 'text-red-700'
              }
            >
              {row.status || '—'}
            </span>{' '}
            {new Date(row.createdAt).toLocaleString()} ·{' '}
            {row.manual ? tr('by hand', 'a mano') : tr('automatic', 'automatico')} ·{' '}
            {row.urls.join(', ')}{' '}
            <span className="text-slate-500">{indexNowMessage(row.message, tr)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const SEO_PARTS: {
  key: keyof SeoStatus;
  en: string;
  it: string;
  short: { en: string; it: string };
}[] = [
  { key: 'title', en: 'Search title', it: 'Titolo SEO', short: { en: 'T', it: 'T' } },
  {
    key: 'description',
    en: 'Search description',
    it: 'Descrizione SEO',
    short: { en: 'D', it: 'D' },
  },
  { key: 'keyword', en: 'Focus keyword', it: 'Parola chiave', short: { en: 'K', it: 'P' } },
];

async function loadSeoStatus(
  rows: ListRow[],
  props: AdminPageProps,
): Promise<Record<string, SeoStatus>> {
  const result: Record<string, SeoStatus> = {};
  for (let i = 0; i < rows.length; i += 200) {
    const ids = rows.slice(i, i + 200).map((r) => r.id);
    Object.assign(
      result,
      await props.api<Record<string, SeoStatus>>('GET', `/seo-status?ids=${ids.join(',')}`),
    );
  }
  return result;
}

/** Title, description and keyword of an entry: set (green) or not (grey), #80. */
function SeoStatusCell({ data, user }: ListCellProps<SeoStatus>) {
  if (!data) return null;
  const it = user.locale === 'it';
  return (
    <span style={{ display: 'inline-flex', gap: 3 }}>
      {SEO_PARTS.map((part) => {
        const on = data[part.key];
        const label = `${it ? part.it : part.en}: ${on ? (it ? 'impostato' : 'set') : it ? 'mancante' : 'missing'}`;
        return (
          <span
            key={part.key}
            title={label}
            aria-label={label}
            role="img"
            style={{
              display: 'inline-block',
              minWidth: 18,
              padding: '0 4px',
              borderRadius: 3,
              fontSize: 11,
              fontWeight: 700,
              lineHeight: '18px',
              textAlign: 'center',
              color: on ? '#fff' : '#475569',
              background: on ? '#15803d' : '#e2e8f0',
            }}
          >
            {it ? part.short.it : part.short.en}
          </span>
        );
      })}
    </span>
  );
}

export default defineAdminPlugin({
  // What each entry sets of its search snippet, in the lists (#80).
  entryColumns: [
    {
      id: 'seo',
      title: { en: 'SEO', it: 'SEO' },
      capability: 'edit_entries',
      load: loadSeoStatus,
      cell: SeoStatusCell,
    },
  ],
  // Vetta's box in the editor and on the term screens (plugin API 1.49).
  fieldTypes: [boxFieldType],
  editorPanels: [
    {
      id: 'vetta-analysis',
      title: { en: 'SEO analysis', it: 'Analisi SEO' },
      capability: 'edit_entries',
      component: AnalysisPanel,
    },
  ],
  pages: [
    {
      path: '',
      title: 'Vetta SEO',
      capability: 'manage_vetta',
      component: SettingsPage,
      // A peak with a flag.
      icon: 'M3 20l6.5-11 4 6.5L16 12l5 8z M13 4v5 M13 4h4l-1 1.5 1 1.5h-4',
    },
  ],
});
