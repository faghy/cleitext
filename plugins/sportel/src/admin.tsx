import {
  type AdminPageProps,
  adminUrl,
  Alert,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
} from '@cleitext/admin-sdk';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Turn } from './answer';
import type { Conversation, ConversationSummary } from './server';

const CAPABILITY = 'manage_settings';
const CHAT_ICON =
  'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M8 11h.01 M12 11h.01 M16 11h.01';

interface Overview {
  retentionDays: number;
  pro: boolean;
  indexed: number;
  today: { conversations: number; questions: number; unanswered: number };
  conversations: ConversationSummary[];
}

function SportelPage(props: AdminPageProps) {
  const it = props.user.locale.startsWith('it');
  const tr = (en: string, itText: string) => (it ? itText : en);
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const overview = useQuery({
    queryKey: ['sportel', 'overview'],
    queryFn: () => props.api<Overview>('GET', '/conversations'),
  });
  const detail = useQuery({
    queryKey: ['sportel', 'conversation', open],
    queryFn: () => props.api<Conversation>('GET', `/conversations/${open}`),
    enabled: open !== null,
  });
  const when = (iso: string) =>
    new Date(iso).toLocaleString(it ? 'it-IT' : 'en-GB', {
      dateStyle: 'short',
      timeStyle: 'short',
    });

  const remove = async (id: string) => {
    if (!window.confirm(tr('Delete this conversation?', 'Eliminare questa conversazione?'))) return;
    try {
      await props.api('DELETE', `/conversations/${id}`);
      setOpen(null);
      await queryClient.invalidateQueries({ queryKey: ['sportel'] });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (overview.isLoading) return <p className="text-sm text-slate-600">…</p>;
  if (overview.error) return <Alert kind="error">{errorMessage(overview.error)}</Alert>;
  const data = overview.data!;

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {tr(
          'Sportel answers your visitors only from your published pages, posts and products and the notes in the settings, with links to the pages. When the site does not say, it tells them to contact you.',
          'Sportel risponde ai visitatori solo con le pagine, gli articoli e i prodotti pubblicati e con le note delle impostazioni, con i link alle pagine. Quando il sito non lo dice, invita a contattarvi.',
        )}{' '}
        <a className="font-medium underline" href={adminUrl('/settings#sportel')}>
          {tr('Settings', 'Impostazioni')}
        </a>
      </p>
      {error && <Alert kind="error">{error}</Alert>}

      <Card title={tr('Which AI answers', 'Quale IA risponde')}>
        <div className="space-y-2 text-sm">
          <p>
            {tr(
              'Sportel uses the AI set in Admin → Chriss. For your visitors we recommend, in this order:',
              'Sportel usa l’IA impostata in Admin → Chriss. Per i tuoi visitatori ti consigliamo, in quest’ordine:',
            )}
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              <strong>{tr('A paid AI service', 'Un servizio IA a pagamento')}</strong>{' '}
              {tr(
                '(OpenAI, Anthropic, Mistral and the like): fast answers, no limits from us, clear terms for your visitors’ data. A small model costs a fraction of a cent per conversation.',
                '(OpenAI, Anthropic, Mistral e simili): risposte veloci, nessun limite nostro, condizioni chiare per i dati dei visitatori. Un modello piccolo costa una frazione di centesimo a conversazione.',
              )}
            </li>
            <li>
              <strong>{tr('Mistral’s free plan', 'Il piano gratuito di Mistral')}</strong>{' '}
              {tr(
                'if you want to start without paying: sign up at console.mistral.ai, create a key and set address https://api.mistral.ai/v1 and model mistral-small-latest in Admin → Chriss. It has lower limits; check in Mistral’s terms how it may use the texts of the free plan.',
                'se vuoi partire senza spendere: registrati su console.mistral.ai, crea una chiave e imposta l’indirizzo https://api.mistral.ai/v1 e il modello mistral-small-latest in Admin → Chriss. Ha limiti più bassi; verifica nelle condizioni di Mistral come può usare i testi del piano gratuito.',
              )}
            </li>
            <li>
              <strong>Chriss base</strong>{' '}
              {tr(
                'is included and free, but it is a small shared model: few questions a day and answers that can take a while. Fine to try Sportel.',
                'è incluso e gratuito, ma è un modello piccolo e condiviso: poche domande al giorno e risposte che possono richiedere un po’ di tempo. Va bene per provare Sportel.',
              )}
            </li>
          </ol>
          <a className="font-medium underline" href={adminUrl('/assistants')}>
            {tr('Set the AI in Admin → Chriss', 'Imposta l’IA in Admin → Chriss')}
          </a>
        </div>
      </Card>

      <Card title={tr('Today', 'Oggi')}>
        <div className="grid gap-3 text-sm sm:grid-cols-4">
          <Stat label={tr('Conversations', 'Conversazioni')} value={data.today.conversations} />
          <Stat label={tr('Questions', 'Domande')} value={data.today.questions} />
          <Stat label={tr('Without an answer', 'Senza risposta')} value={data.today.unanswered} />
          <Stat label={tr('Passages read', 'Brani letti')} value={data.indexed} />
        </div>
        <p className="mt-3 text-xs text-slate-500">
          {tr(
            `Conversations are deleted after ${data.retentionDays} days.`,
            `Le conversazioni vengono cancellate dopo ${data.retentionDays} giorni.`,
          )}
          {!data.pro &&
            ` ${tr(
              'Sportel Pro keeps them 60 days and adds a hand-over to a form or WhatsApp, order status, bookings and the weekly list of unanswered questions.',
              'Sportel Pro le conserva 60 giorni e aggiunge il passaggio a un modulo o a WhatsApp, lo stato degli ordini, le prenotazioni e l’elenco settimanale delle domande senza risposta.',
            )}`}
        </p>
      </Card>

      <Card title={tr('Conversations', 'Conversazioni')}>
        {data.conversations.length === 0 ? (
          <p className="text-sm text-slate-600">
            {tr('No conversation yet.', 'Ancora nessuna conversazione.')}
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {data.conversations.map((c) => (
              <li key={c.id} className="py-2">
                <button
                  type="button"
                  className="w-full text-left"
                  onClick={() => setOpen(open === c.id ? null : c.id)}
                >
                  <span className="font-medium">{c.first || '—'}</span>
                  <span className="ml-2 text-xs text-slate-500">
                    {when(c.updatedAt)} · {c.questions} {tr('questions', 'domande')}
                    {c.unanswered > 0 &&
                      ` · ${c.unanswered} ${tr('without an answer', 'senza risposta')}`}
                  </span>
                </button>
                {open === c.id && detail.data && (
                  <div className="mt-2 space-y-2 rounded bg-slate-50 p-3">
                    {detail.data.turns.map((turn: Turn, i: number) => (
                      <div key={i}>
                        <span className="text-xs font-semibold text-slate-500">
                          {turn.role === 'visitor'
                            ? tr('Visitor', 'Visitatore')
                            : tr('Assistant', 'Assistente')}
                          {turn.unanswered && ` · ${tr('no answer', 'senza risposta')}`}
                        </span>
                        <p className="whitespace-pre-wrap">{turn.text}</p>
                      </div>
                    ))}
                    <p className="text-xs text-slate-500">
                      {tr('Started on', 'Iniziata su')} {detail.data.page || '/'}
                    </p>
                    <Button type="button" variant="danger" onClick={() => void remove(c.id)}>
                      {tr('Delete', 'Elimina')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded border border-slate-200 p-3">
      <div className="text-2xl font-semibold">{value}</div>
      <div className="text-slate-600">{label}</div>
    </div>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: '',
      title: { en: 'Sportel', it: 'Sportel' },
      capability: CAPABILITY,
      icon: CHAT_ICON,
      after: '/comments',
      component: SportelPage,
    },
  ],
});
