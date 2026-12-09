import {
  Alert,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
  TextField,
  type AdminPageProps,
} from '@cleitext/admin-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import type { AnalyticsConfig } from './config';

interface ConfigView {
  config: AnalyticsConfig;
  problems: string[];
}

type Tr = (en: string, it: string) => string;

function AnalyticsPage(props: AdminPageProps) {
  const it = props.user.locale.startsWith('it');
  const tr: Tr = (en, itText) => (it ? itText : en);
  const queryClient = useQueryClient();
  const saved = useQuery({
    queryKey: ['analytics', 'config'],
    queryFn: () => props.api<ConfigView>('GET', '/config'),
  });
  const save = useMutation({
    mutationFn: (config: AnalyticsConfig) => props.api<ConfigView>('PUT', '/config', config),
    onSuccess: (next) => queryClient.setQueryData(['analytics', 'config'], next),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{tr('Analytics', 'Statistiche')}</h1>
      <p className="max-w-3xl text-sm text-slate-600">
        {tr(
          'Turn on the services you use; you can turn on several. Services that need consent are loaded only after visitors accept them in the cookie banner of the Privacy & GDPR plugin, which also lists their cookies and describes them in the privacy policy.',
          'Attiva i servizi che usi; puoi attivarne più di uno. I servizi che richiedono il consenso vengono caricati solo dopo che i visitatori li accettano nel banner dei cookie del plugin Privacy e GDPR, che elenca anche i loro cookie e li descrive nella privacy policy.',
        )}
      </p>
      {saved.error && <Alert>{errorMessage(saved.error)}</Alert>}
      {saved.data && (
        <AnalyticsForm
          key={JSON.stringify(saved.data.config)}
          initial={saved.data}
          save={save.mutate}
          busy={save.isPending}
          saved={save.isSuccess}
          error={save.error}
          tr={tr}
        />
      )}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function Rule({ children, consent }: { children: ReactNode; consent: boolean }) {
  return (
    <p
      className={`rounded px-3 py-2 text-xs ${
        consent ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'
      }`}
    >
      {children}
    </p>
  );
}

function AnalyticsForm({
  initial,
  save,
  busy,
  saved,
  error,
  tr,
}: {
  initial: ConfigView;
  save: (config: AnalyticsConfig) => void;
  busy: boolean;
  saved: boolean;
  error: unknown;
  tr: Tr;
}) {
  const [cfg, setCfg] = useState(initial.config);
  const set = <K extends keyof AnalyticsConfig>(key: K, change: Partial<AnalyticsConfig[K]>) =>
    setCfg((c) => ({ ...c, [key]: { ...c[key], ...change } }));
  const wrong = (key: string) =>
    initial.problems.includes(key) ? (
      <Alert>
        {tr(
          'Check the code: this service stays off until it is valid.',
          'Controlla il codice: il servizio resta spento finché non è valido.',
        )}
      </Alert>
    ) : null;
  const sitemap = `${window.location.origin}/sitemap.xml`;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save(cfg);
      }}
    >
      <Card title="Matomo">
        <div className="space-y-3">
          <Toggle
            label={tr('Use Matomo', 'Usa Matomo')}
            checked={cfg.matomo.enabled}
            onChange={(v) => set('matomo', { enabled: v })}
          />
          {cfg.matomo.enabled && (
            <>
              {wrong('matomo')}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <TextField
                    label={tr('Matomo address', 'Indirizzo di Matomo')}
                    placeholder="https://stats.example.com/"
                    value={cfg.matomo.url}
                    onChange={(e) => set('matomo', { url: e.target.value })}
                  />
                </div>
                <TextField
                  label={tr('Site ID', 'ID del sito')}
                  value={cfg.matomo.siteId}
                  onChange={(e) => set('matomo', { siteId: e.target.value })}
                />
              </div>
              <fieldset className="space-y-2 text-sm">
                <legend className="font-medium text-slate-800">{tr('Mode', 'Modalità')}</legend>
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={cfg.matomo.mode === 'anonymous'}
                    onChange={() => set('matomo', { mode: 'anonymous' })}
                  />
                  <span>
                    {tr(
                      'Anonymous, without cookies (recommended)',
                      'Anonima, senza cookie (consigliata)',
                    )}
                  </span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={cfg.matomo.mode === 'consent'}
                    onChange={() => set('matomo', { mode: 'consent' })}
                  />
                  <span>{tr('With cookies, after consent', 'Con cookie, dopo il consenso')}</span>
                </label>
                <label className="flex items-start gap-2">
                  <input
                    type="radio"
                    className="mt-1"
                    checked={cfg.matomo.mode === 'hybrid'}
                    onChange={() => set('matomo', { mode: 'hybrid' })}
                  />
                  <span>
                    {tr(
                      'Hybrid: without cookies for everyone, with cookies too after consent',
                      'Ibrida: senza cookie per tutti, anche con cookie dopo il consenso',
                    )}
                  </span>
                </label>
              </fieldset>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={cfg.matomo.events === true}
                  onChange={(e) => set('matomo', { events: e.target.checked })}
                />
                <span>
                  {tr(
                    'Events: clicks on phone numbers and email addresses, how far each page is read (25, 50, 75, 100%) and the actions plugins mark (e.g. directions, a review sent). No new cookies.',
                    'Eventi: clic su numeri di telefono e indirizzi email, quanto viene letta ogni pagina (25, 50, 75, 100%) e le azioni segnate dai plugin (es. indicazioni stradali, recensione inviata). Nessun nuovo cookie.',
                  )}
                </span>
              </label>
              <div className="max-w-xs">
                <TextField
                  label={tr('Data retention (months)', 'Conservazione dei dati (mesi)')}
                  inputMode="numeric"
                  value={cfg.matomo.retentionMonths ? String(cfg.matomo.retentionMonths) : ''}
                  onChange={(e) =>
                    set('matomo', {
                      retentionMonths: Number(e.target.value.replace(/\D/g, '')) || 0,
                    })
                  }
                />
                <p className="mt-1 text-xs text-slate-500">
                  {tr(
                    'As set in Matomo (Privacy → Anonymize data → Delete old raw data). Empty: the privacy policy does not say it.',
                    'Come impostato in Matomo (Privacy → Anonimizza i dati → Elimina i vecchi dati grezzi). Vuoto: la privacy policy non lo indica.',
                  )}
                </p>
              </div>
              {cfg.matomo.mode === 'hybrid' ? (
                <Rule consent={false}>
                  {tr(
                    'GDPR: every visit is counted without cookies and without consent, as in the anonymous mode (anonymize IP addresses in Matomo: Privacy → Anonymize data, at least 2 bytes). Visitors who accept “Statistics” also get the cookies _pk_id and _pk_ses (returning visitors, visits), at once and without reloading; taking the consent back deletes them. The privacy policy and the cookie table describe both. Time on page and the searches of the site are measured too.',
                    'GDPR: ogni visita è contata senza cookie e senza consenso, come nella modalità anonima (anonimizza gli IP in Matomo: Privacy → Anonimizza i dati, almeno 2 byte). Chi accetta “Statistiche” riceve anche i cookie _pk_id e _pk_ses (visitatori di ritorno, visite), subito e senza ricaricare; revocando il consenso vengono cancellati. La privacy policy e la tabella dei cookie descrivono entrambe le cose. Vengono misurati anche il tempo sulla pagina e le ricerche nel sito.',
                  )}
                </Rule>
              ) : cfg.matomo.mode === 'anonymous' ? (
                <Rule consent={false}>
                  {tr(
                    'GDPR: no consent needed (Garante, 10 June 2021), as long as in Matomo you anonymize IP addresses (Privacy → Anonymize data: at least 2 bytes) and do not combine the data with other data. Described in the privacy policy as legitimate interest.',
                    'GDPR: nessun consenso necessario (Garante, 10 giugno 2021), a patto che in Matomo anonimizzi gli indirizzi IP (Privacy → Anonimizza i dati: almeno 2 byte) e non incroci i dati con altri. Descritto nella privacy policy come legittimo interesse.',
                  )}
                </Rule>
              ) : (
                <Rule consent>
                  {tr(
                    'GDPR: loaded only after consent to “Statistics”; cookies _pk_id and _pk_ses are added to the cookie table.',
                    'GDPR: caricato solo dopo il consenso a “Statistiche”; i cookie _pk_id e _pk_ses vengono aggiunti alla tabella dei cookie.',
                  )}
                </Rule>
              )}
            </>
          )}
        </div>
      </Card>

      <Card title="Google Analytics 4">
        <div className="space-y-3">
          <Toggle
            label={tr('Use Google Analytics 4', 'Usa Google Analytics 4')}
            checked={cfg.ga4.enabled}
            onChange={(v) => set('ga4', { enabled: v })}
          />
          {cfg.ga4.enabled && (
            <>
              {wrong('ga4')}
              <TextField
                label={tr('Measurement ID', 'ID di misurazione')}
                placeholder="G-XXXXXXXXXX"
                value={cfg.ga4.measurementId}
                onChange={(e) => set('ga4', { measurementId: e.target.value })}
              />
              <Rule consent>
                {tr(
                  'GDPR: loaded only after consent to “Statistics”, with Google Consent Mode v2; cookies _ga and _ga_… in the cookie table; the privacy policy mentions Google and the transfer of data to the USA (Data Privacy Framework).',
                  'GDPR: caricato solo dopo il consenso a “Statistiche”, con Google Consent Mode v2; cookie _ga e _ga_… nella tabella dei cookie; la privacy policy cita Google e il trasferimento dei dati negli USA (Data Privacy Framework).',
                )}
              </Rule>
            </>
          )}
        </div>
      </Card>

      <Card title="Google Tag Manager">
        <div className="space-y-3">
          <Toggle
            label={tr('Use Google Tag Manager', 'Usa Google Tag Manager')}
            checked={cfg.gtm.enabled}
            onChange={(v) => set('gtm', { enabled: v })}
          />
          {cfg.gtm.enabled && (
            <>
              {wrong('gtm')}
              <div className="grid gap-3 sm:grid-cols-2">
                <TextField
                  label={tr('Container ID', 'ID del contenitore')}
                  placeholder="GTM-XXXXXXX"
                  value={cfg.gtm.containerId}
                  onChange={(e) => set('gtm', { containerId: e.target.value })}
                />
                <label className="block space-y-1 text-sm">
                  <span className="block font-medium text-slate-800">
                    {tr('Consent category', 'Categoria di consenso')}
                  </span>
                  <select
                    className="w-full rounded border border-slate-300 bg-white px-2 py-2"
                    value={cfg.gtm.category}
                    onChange={(e) =>
                      set('gtm', { category: e.target.value as 'statistics' | 'marketing' })
                    }
                  >
                    <option value="statistics">{tr('Statistics', 'Statistiche')}</option>
                    <option value="marketing">Marketing</option>
                  </select>
                </label>
              </div>
              <Rule consent>
                {tr(
                  'GDPR: the container is loaded only after consent to its category, with Google Consent Mode v2. Add the cookies of the tags it loads in Privacy → Cookies.',
                  'GDPR: il contenitore viene caricato solo dopo il consenso alla sua categoria, con Google Consent Mode v2. Aggiungi i cookie dei tag che carica in Privacy → Cookie.',
                )}
              </Rule>
            </>
          )}
        </div>
      </Card>

      <Card title="Meta Pixel">
        <div className="space-y-3">
          <Toggle
            label={tr(
              'Use the Meta Pixel (Facebook, Instagram)',
              'Usa il Meta Pixel (Facebook, Instagram)',
            )}
            checked={cfg.metaPixel.enabled}
            onChange={(v) => set('metaPixel', { enabled: v })}
          />
          {cfg.metaPixel.enabled && (
            <>
              {wrong('metaPixel')}
              <TextField
                label={tr('Pixel ID', 'ID del pixel')}
                value={cfg.metaPixel.pixelId}
                onChange={(e) => set('metaPixel', { pixelId: e.target.value })}
              />
              <Rule consent>
                {tr(
                  'GDPR: loaded only after consent to “Marketing”; cookies _fbp and fr in the cookie table; the privacy policy mentions Meta and the transfer of data outside the EU.',
                  'GDPR: caricato solo dopo il consenso a “Marketing”; cookie _fbp e fr nella tabella dei cookie; la privacy policy cita Meta e il trasferimento dei dati fuori dall’UE.',
                )}
              </Rule>
            </>
          )}
        </div>
      </Card>

      <Card title="Google Ads">
        <div className="space-y-3">
          <Toggle
            label={tr('Use the Google Ads tag', 'Usa il tag di Google Ads')}
            checked={cfg.googleAds.enabled}
            onChange={(v) => set('googleAds', { enabled: v })}
          />
          {cfg.googleAds.enabled && (
            <>
              {wrong('googleAds')}
              <TextField
                label={tr('Conversion ID', 'ID di conversione')}
                placeholder="AW-123456789"
                value={cfg.googleAds.conversionId}
                onChange={(e) => set('googleAds', { conversionId: e.target.value })}
              />
              <p className="text-xs text-slate-600">
                {tr(
                  'Conversions (optional): the label of a conversion action of Google Ads (the part after the slash in send_to), sent when a visitor does this.',
                  'Conversioni (facoltative): l’etichetta di un’azione di conversione di Google Ads (la parte dopo la barra in send_to), inviata quando un visitatore fa questo.',
                )}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField
                  label={tr('Click on a phone number', 'Clic su un numero di telefono')}
                  value={cfg.googleAds.phoneLabel}
                  onChange={(e) => set('googleAds', { phoneLabel: e.target.value })}
                />
                <TextField
                  label={tr('Click on WhatsApp', 'Clic su WhatsApp')}
                  value={cfg.googleAds.whatsappLabel}
                  onChange={(e) => set('googleAds', { whatsappLabel: e.target.value })}
                />
                <TextField
                  label={tr('A form sent', 'Invio di un modulo')}
                  value={cfg.googleAds.formLabel}
                  onChange={(e) => set('googleAds', { formLabel: e.target.value })}
                />
              </div>
              <Rule consent>
                {tr(
                  'GDPR: loaded only after consent to “Marketing”, with Google Consent Mode v2 (ad_storage, ad_user_data, ad_personalization); cookie _gcl_au in the cookie table; the privacy policy mentions Google Ads and the transfer of data outside the EU.',
                  'GDPR: caricato solo dopo il consenso a “Marketing”, con il Consent Mode v2 di Google (ad_storage, ad_user_data, ad_personalization); cookie _gcl_au nella tabella dei cookie; la privacy policy cita Google Ads e il trasferimento dei dati fuori dall’UE.',
                )}
              </Rule>
            </>
          )}
        </div>
      </Card>

      <Card title={tr('Search engines', 'Motori di ricerca')}>
        <div className="space-y-3">
          <Toggle
            label="Google Search Console"
            checked={cfg.searchConsole.enabled}
            onChange={(v) => set('searchConsole', { enabled: v })}
          />
          {cfg.searchConsole.enabled && (
            <>
              {wrong('searchConsole')}
              <TextField
                label={tr('Verification code (HTML tag)', 'Codice di verifica (tag HTML)')}
                hint={tr(
                  'Paste the content of the google-site-verification tag, or the whole tag.',
                  'Incolla il contenuto del tag google-site-verification, o il tag intero.',
                )}
                value={cfg.searchConsole.token}
                onChange={(e) => set('searchConsole', { token: e.target.value })}
              />
            </>
          )}
          <Toggle
            label="Bing Webmaster Tools"
            checked={cfg.bing.enabled}
            onChange={(v) => set('bing', { enabled: v })}
          />
          {cfg.bing.enabled && (
            <>
              {wrong('bing')}
              <TextField
                label={tr(
                  'Verification code (msvalidate.01)',
                  'Codice di verifica (msvalidate.01)',
                )}
                value={cfg.bing.token}
                onChange={(e) => set('bing', { token: e.target.value })}
              />
            </>
          )}
          <Rule consent={false}>
            {tr(
              `GDPR: verification adds only a meta tag, with no cookies and no data about visitors. Then submit the sitemap: ${sitemap}`,
              `GDPR: la verifica aggiunge solo un meta tag, senza cookie né dati sui visitatori. Poi invia la sitemap: ${sitemap}`,
            )}
          </Rule>
        </div>
      </Card>

      {error ? <Alert>{errorMessage(error)}</Alert> : null}
      {saved && (
        <Alert kind="success">
          {tr(
            'Saved. If the privacy and cookie policies are already published, create them again in Privacy → Policies so they describe these services.',
            'Salvato. Se privacy e cookie policy sono già pubblicate, ricreale in Privacy → Policy perché descrivano questi servizi.',
          )}
        </Alert>
      )}
      <Button type="submit" disabled={busy}>
        {tr('Save', 'Salva')}
      </Button>
    </form>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: '',
      title: { en: 'Analytics', it: 'Statistiche' },
      capability: 'manage_analytics',
      component: AnalyticsPage,
      // A bar chart.
      icon: 'M4 20h16 M7 16.5V11 M12 16.5V5.5 M17 16.5V8.5',
    },
  ],
});
