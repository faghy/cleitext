import {
  Alert,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
  FieldsForm,
  TextField,
  type AdminPageProps,
  type FieldDefinition,
  type FieldValues,
} from '@cleitext/admin-sdk';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

/**
 * Spazho's page in the admin: the environment of the site (its catalog),
 * what each point opens, the pictures of the environment, and whether the
 * 3D opens by itself.
 * © Serafino Christian. GPL-2.0-or-later.
 */

const CAPABILITY = 'manage_spazho';
const CUBE_ICON = 'M12 3l8 4.5v9L12 21l-8-4.5v-9z M12 12l8-4.5 M12 12v9 M12 12L4 7.5';

type Text = Record<string, string>;

interface PackView {
  id: string;
  version: string;
  tier: 'free' | 'pro';
  name: Text;
  description: Text;
  fields: FieldDefinition[];
  places: { id: string; label: Text }[];
  points: { id: string; label: Text }[];
}

/** The visitors' paths counted by Spazho Pro (0.5.0). */
interface Stats {
  days: number;
  places: Record<string, number>;
  points: Record<string, number>;
  actions: Record<string, number>;
  paths: Record<string, number>;
  plays: number;
}

interface Config {
  pack: string;
  auto: boolean;
  title: string;
  intro?: string;
  packs: Record<string, FieldValues>;
}

interface Overview {
  config: Config;
  packs: PackView[];
  address: string;
  upgradeUrl: string;
  pro?: boolean;
  stats?: Stats;
}

/** The form's values with the fields' defaults where nothing was chosen yet (e.g. «Nothing» for a point). */
const withDefaults = (fields: FieldDefinition[], values: FieldValues | undefined): FieldValues => {
  const out: FieldValues = { ...values };
  for (const field of fields) {
    const fallback = (field as { default?: unknown }).default;
    if (out[field.name] === undefined && fallback !== undefined)
      out[field.name] = fallback as FieldValues[string];
  }
  return out;
};

const textIn = (text: Text, locale: string) =>
  text[locale] ?? text.en ?? Object.values(text)[0] ?? '';

function SpazhoPage(props: AdminPageProps) {
  const locale = props.user.locale.startsWith('it') ? 'it' : 'en';
  const tr = (en: string, it: string) => (locale === 'it' ? it : en);
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ['spazho', 'config'],
    queryFn: () => props.api<Overview>('GET', '/config'),
  });
  const [draft, setDraft] = useState<Config | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (overview.data && !draft) setDraft(overview.data.config);
  }, [overview.data, draft]);

  if (overview.isLoading || (overview.data && !draft))
    return <p className="text-sm text-slate-600">…</p>;
  if (overview.error || !overview.data || !draft)
    return <Alert kind="error">{errorMessage(overview.error)}</Alert>;

  const { packs, address, upgradeUrl, stats } = overview.data;
  const pack = packs.find((p) => p.id === draft.pack) ?? packs[0];

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const saved = await props.api<{ config: Config }>('PUT', '/config', draft);
      setDraft(saved.config);
      await queryClient.invalidateQueries({ queryKey: ['spazho'] });
      setMessage({ kind: 'success', text: tr('Saved.', 'Salvato.') });
    } catch (e) {
      setMessage({ kind: 'error', text: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">Spazho</h1>
        <a className="text-sm underline" href={address} target="_blank" rel="noopener">
          {tr('View the space', 'Vedi lo spazio')} ({address})
        </a>
      </div>
      <p className="text-sm text-slate-600">
        {tr(
          'Your site as a place to explore in 3D. Each point opens a page of the site or an address; the same places and links are always on the page as a list, for every visitor.',
          'Il tuo sito come un luogo da esplorare in 3D. Ogni punto apre una pagina del sito o un indirizzo; gli stessi luoghi e collegamenti sono sempre nella pagina anche come elenco, per tutti i visitatori.',
        )}
      </p>

      <Card>
        <h2 className="text-lg font-semibold mb-3">{tr('Environment', 'Ambiente')}</h2>
        <div
          className="grid gap-3 sm:grid-cols-2"
          role="radiogroup"
          aria-label={tr('Environment', 'Ambiente')}
        >
          {packs.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={p.id === draft.pack}
              onClick={() => setDraft({ ...draft, pack: p.id })}
              className={`text-left rounded-lg border p-3 ${p.id === draft.pack ? 'border-teal-700 ring-2 ring-teal-700' : 'border-slate-300'}`}
            >
              <span className="font-semibold">{textIn(p.name, locale)}</span>
              {p.tier === 'pro' && (
                <span className="ml-2 text-xs rounded bg-slate-200 px-1.5 py-0.5">Pro</span>
              )}
              <span className="block text-sm text-slate-600 mt-1">
                {textIn(p.description, locale)}
              </span>
            </button>
          ))}
        </div>
        {!packs.some((p) => p.tier === 'pro') && (
          <p className="text-sm text-slate-600 mt-3">
            {tr('More environments come with ', 'Altri ambienti arrivano con ')}
            <a className="underline" href={upgradeUrl} target="_blank" rel="noopener">
              Spazho Pro
            </a>
            .
          </p>
        )}
      </Card>

      {pack && (
        <Card>
          <h2 className="text-lg font-semibold mb-3">
            {tr('Points and pictures', 'Punti e immagini')}
          </h2>
          <FieldsForm
            fields={pack.fields}
            values={withDefaults(pack.fields, draft.packs[pack.id])}
            defaults={withDefaults(pack.fields, {})}
            locale={locale}
            onChange={(values) =>
              setDraft({ ...draft, packs: { ...draft.packs, [pack.id]: values } })
            }
          />
        </Card>
      )}

      <Card>
        <h2 className="text-lg font-semibold mb-3">{tr('Page', 'Pagina')}</h2>
        <div className="space-y-4">
          <TextField
            label={tr('Heading', 'Titolo')}
            value={draft.title}
            placeholder={pack ? textIn(pack.name, locale) : ''}
            maxLength={120}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
          />
          <div>
            <label htmlFor="spazho-intro" className="block text-sm font-medium mb-1">
              {tr('What the site is', 'Che cos’è il sito')}
            </label>
            <textarea
              id="spazho-intro"
              className="w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
              rows={3}
              maxLength={400}
              value={draft.intro ?? ''}
              aria-describedby="spazho-intro-help"
              onChange={(e) => setDraft({ ...draft, intro: e.target.value })}
            />
            <p id="spazho-intro-help" className="text-xs text-slate-600 mt-1">
              {tr(
                'Two or three lines for those who arrive without knowing you: on the screen of the place, read to screen readers when the 3D opens, and at the top of the page.',
                'Due o tre righe per chi arriva senza conoscerti: sullo schermo del luogo, lette ai lettori di schermo quando si apre il 3D, e in cima alla pagina.',
              )}
            </p>
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={draft.auto}
              onChange={(e) => setDraft({ ...draft, auto: e.target.checked })}
            />
            <span>
              {tr('Open the 3D by itself', 'Apri il 3D da solo')}
              <span className="block text-slate-600">
                {tr(
                  'Only when the device can, the visitor has not turned on «reduce motion» or the data saver, and has not chosen the classic site before. Otherwise a button.',
                  'Solo se il dispositivo lo permette, il visitatore non ha attivato «riduci movimento» o il risparmio dati e non ha già scelto il sito classico. Altrimenti un pulsante.',
                )}
              </span>
            </span>
          </label>
          <p className="text-sm text-slate-600">
            {tr(
              'To show the space on the home page, add the «Space in 3D (Spazho)» block to it.',
              'Per mostrare lo spazio nella home, aggiungi il blocco «Spazio in 3D (Spazho)».',
            )}
          </p>
        </div>
      </Card>

      {stats && pack && pack.id === overview.data.config.pack && (
        <PathsCard stats={stats} pack={pack} locale={locale} />
      )}

      {message && <Alert kind={message.kind}>{message.text}</Alert>}
      <Button onClick={() => void save()} disabled={saving}>
        {saving ? tr('Saving…', 'Salvataggio…') : tr('Save', 'Salva')}
      </Button>
    </div>
  );
}

/** What visitors did in the space, from Spazho Pro (0.5.0): counts only, no visitor is known. */
function PathsCard({ stats, pack, locale }: { stats: Stats; pack: PackView; locale: 'it' | 'en' }) {
  const tr = (en: string, it: string) => (locale === 'it' ? it : en);
  const place = (id: string) => {
    const p = pack.places.find((x) => x.id === id);
    return p ? textIn(p.label, locale) : id;
  };
  const point = (id: string) => {
    const p = pack.points.find((x) => x.id === id);
    return p ? textIn(p.label, locale) : id;
  };
  const top = (counts: Record<string, number>, name: (id: string) => string) =>
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([id, n]) => ({ id, name: name(id), n }));
  const paths = top(stats.paths, (id) => {
    const [from = '', to = ''] = id.split('>');
    return `${place(from)} → ${place(to)}`;
  });
  const sections = [
    { title: tr('Places reached', 'Luoghi raggiunti'), rows: top(stats.places, place) },
    { title: tr('Points opened', 'Punti aperti'), rows: top(stats.points, point) },
    { title: tr('Buttons pressed', 'Pulsanti premuti'), rows: top(stats.actions, point) },
    { title: tr('Most taken paths', 'Percorsi più fatti'), rows: paths },
  ];
  const empty = sections.every((s) => !s.rows.length) && !stats.plays;
  return (
    <Card>
      <h2 className="text-lg font-semibold mb-1">
        {tr('Visitors’ paths', 'Percorsi dei visitatori')}
      </h2>
      <p className="text-sm text-slate-600 mb-3">
        {tr(
          `Last ${stats.days} days. Only counts: no cookie, no visitor is recognised.`,
          `Ultimi ${stats.days} giorni. Solo conteggi: nessun cookie, nessun visitatore riconosciuto.`,
        )}
      </p>
      {empty ? (
        <p className="text-sm text-slate-600">{tr('Nothing yet.', 'Ancora niente.')}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {sections.map((section) => (
            <div key={section.title}>
              <h3 className="text-sm font-semibold mb-1">{section.title}</h3>
              {section.rows.length ? (
                <table className="w-full text-sm">
                  <tbody>
                    {section.rows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-0.5 pr-2">{row.name}</td>
                        <td className="py-0.5 text-right tabular-nums">{row.n}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-slate-600">—</p>
              )}
            </div>
          ))}
          <p className="text-sm">
            {tr('Videos played', 'Video avviati')}: <strong>{stats.plays}</strong>
          </p>
        </div>
      )}
    </Card>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: '',
      title: { en: '3D space', it: 'Spazio 3D' },
      capability: CAPABILITY,
      component: SpazhoPage,
      icon: CUBE_ICON,
      after: '/appearance',
    },
  ],
});
