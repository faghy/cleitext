import {
  type AdminPageProps,
  adminUrl,
  Alert,
  api as coreApi,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
} from '@cleitext/admin-sdk';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import {
  buildCsv,
  buildEml,
  chooseContacts,
  type Contact,
  countByRole,
  DEFAULT_SUBJECT,
  DEFAULT_TEXT,
  fillIn,
} from './contacts';

const CAPABILITY = 'promote_users';
const input = 'w-full rounded border border-slate-300 bg-white px-3 py-2 text-sm';

interface LogEntry {
  at: string;
  kind: 'eml' | 'csv' | 'send';
  userName: string;
  count: number;
  roles: string[];
  failed?: number;
}

interface State {
  sendFromSite: boolean;
  log: LogEntry[];
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function UserlistPage(props: AdminPageProps) {
  const it = props.user.locale.startsWith('it');
  const tr = (en: string, itText: string) => (it ? itText : en);
  const queryClient = useQueryClient();

  const people = useQuery({
    queryKey: ['userlist', 'users'],
    queryFn: () => coreApi<Contact[]>('GET', '/users'),
  });
  const state = useQuery({
    queryKey: ['userlist', 'state'],
    queryFn: () => props.api<State>('GET', '/state'),
  });
  const mail = useQuery({
    queryKey: ['userlist', 'mail'],
    queryFn: () => coreApi<{ configured: boolean }>('GET', '/settings/mail'),
    enabled: state.data?.sendFromSite === true,
    retry: false,
  });

  const roles = useMemo(() => countByRole(people.data ?? []), [people.data]);
  const [chosenRoles, setChosenRoles] = useState<Set<string> | null>(null);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [text, setText] = useState(DEFAULT_TEXT);
  const [notice, setNotice] = useState<string | null>(null);

  // Every role chosen at the start.
  useEffect(() => {
    if (people.data && !chosenRoles) setChosenRoles(new Set(roles.keys()));
  }, [people.data, chosenRoles, roles]);

  const inRoles = useMemo(
    () => chooseContacts(people.data ?? [], chosenRoles ?? new Set()),
    [people.data, chosenRoles],
  );
  const chosen = inRoles.filter((p) => !left.has(p.id));
  const site = props.site.name;
  const login = new URL(adminUrl('/'), window.location.origin).href;
  const roleNames = [...(chosenRoles ?? [])];
  const stamp = new Date().toISOString().slice(0, 10);

  const log = useMutation({
    mutationFn: (kind: 'eml' | 'csv') =>
      props.api('POST', '/log', { kind, count: chosen.length, roles: roleNames }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['userlist', 'state'] }),
  });
  const send = useMutation({
    mutationFn: () =>
      props.api<{ sent: number; failed: string[] }>('POST', '/send', {
        subject,
        text,
        site,
        login,
        roles: roleNames,
        recipients: chosen.map((p) => ({ email: p.email, name: p.displayName })),
      }),
    onSuccess: (result) => {
      setNotice(
        result.failed.length
          ? tr(
              `Sent to ${result.sent}; not sent to: ${result.failed.join(', ')}.`,
              `Inviato a ${result.sent}; non inviato a: ${result.failed.join(', ')}.`,
            )
          : tr(`Sent to ${result.sent} people.`, `Inviato a ${result.sent} persone.`),
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['userlist', 'state'] }),
  });

  if (people.isError) return <Alert>{errorMessage(people.error)}</Alert>;
  if (!people.data || !chosenRoles) return <p className="text-sm text-slate-500">…</p>;

  const toggleRole = (slug: string) => {
    const next = new Set(chosenRoles);
    if (next.has(slug)) next.delete(slug);
    else next.add(slug);
    setChosenRoles(next);
  };
  const togglePerson = (id: string) => {
    const next = new Set(left);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setLeft(next);
  };
  // For the message to everyone the name is left out ("Ciao ,").
  const everyone = { site, login };
  const emlText = fillIn(text, everyone).replace(/^(Ciao|Hi) ,/gm, '$1,');

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Userlist</h1>
      <p className="text-sm text-slate-600">
        {tr(
          'Choose the roles, take people out if needed, then download the email draft (everyone in Bcc: no one sees the others’ addresses) or the CSV file. Nothing leaves the site: the files are made in your browser.',
          'Scegli i ruoli, togli le persone che non servono, poi scarica la bozza email (tutti in Ccn: nessuno vede gli indirizzi degli altri) o il file CSV. Nessun dato esce dal sito: i file vengono creati nel tuo browser.',
        )}
      </p>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={tr('Who', 'Chi')}>
          <fieldset className="mb-3 flex flex-wrap gap-x-4 gap-y-1">
            <legend className="mb-1 text-sm font-medium text-slate-800">
              {tr('Roles', 'Ruoli')}
            </legend>
            {[...roles.entries()].map(([slug, role]) => (
              <label key={slug} className="flex items-center gap-1.5 text-sm">
                <input
                  type="checkbox"
                  checked={chosenRoles.has(slug)}
                  onChange={() => toggleRole(slug)}
                />
                {role.name} <span className="text-slate-500">({role.count})</span>
              </label>
            ))}
          </fieldset>
          <p className="mb-2 text-sm font-medium">
            {tr(`${chosen.length} people chosen`, `${chosen.length} persone scelte`)}
          </p>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-auto rounded border border-slate-200">
            {inRoles.map((p) => (
              <li key={p.id}>
                <label className="flex items-center gap-2 px-2 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={!left.has(p.id)}
                    onChange={() => togglePerson(p.id)}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {p.displayName} <span className="text-slate-500">&lt;{p.email}&gt;</span>
                  </span>
                  <span className="text-xs text-slate-500">{p.role.name}</span>
                </label>
              </li>
            ))}
          </ul>
        </Card>

        <Card title={tr('Message', 'Messaggio')}>
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="font-medium">{tr('Subject', 'Oggetto')}</span>
              <input
                className={input}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </label>
            <label className="block text-sm">
              <span className="font-medium">{tr('Text', 'Testo')}</span>
              <textarea
                className={`${input} font-mono`}
                rows={14}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </label>
            <p className="text-xs text-slate-500">
              {tr(
                `{site} becomes “${site}”, {login} the sign-in address ${login}, {name} the person’s name (only when sent from the site; in the draft it is left out).`,
                `{site} diventa «${site}», {login} l’indirizzo di accesso ${login}, {name} il nome della persona (solo nell’invio dal sito; nella bozza viene tolto).`,
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={chosen.length === 0}
                onClick={() => {
                  download(
                    `userlist-${stamp}.eml`,
                    buildEml({
                      subject: fillIn(subject, everyone),
                      text: emlText,
                      bcc: chosen.map((p) => p.email),
                    }),
                    'message/rfc822',
                  );
                  log.mutate('eml');
                }}
              >
                {tr('Download .eml', 'Scarica .eml')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={chosen.length === 0}
                onClick={() => {
                  download(`userlist-${stamp}.csv`, buildCsv(chosen, it), 'text/csv;charset=utf-8');
                  log.mutate('csv');
                }}
              >
                {tr('Download CSV', 'Scarica CSV')}
              </Button>
              {state.data?.sendFromSite && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={
                    chosen.length === 0 || send.isPending || mail.data?.configured === false
                  }
                  onClick={() => {
                    setNotice(null);
                    if (
                      window.confirm(
                        tr(
                          `Send this message from the site to ${chosen.length} people, one email each?`,
                          `Inviare questo messaggio dal sito a ${chosen.length} persone, un'email ciascuna?`,
                        ),
                      )
                    ) {
                      send.mutate();
                    }
                  }}
                >
                  {send.isPending
                    ? tr('Sending…', 'Invio in corso…')
                    : tr('Send from the site', 'Invia dal sito')}
                </Button>
              )}
            </div>
            <p className="text-xs text-slate-500">
              {tr(
                'Open the .eml with Outlook, Thunderbird or Apple Mail: it is a draft to send (in Thunderbird and Apple Mail choose “Edit as new”). Check the sender before sending.',
                'Apri il file .eml con Outlook, Thunderbird o Apple Mail: è una bozza da inviare (in Thunderbird e Apple Mail scegli «Modifica come nuovo»). Controlla il mittente prima di inviare.',
              )}
            </p>
            {state.data?.sendFromSite && mail.data?.configured === false && (
              <Alert>
                {tr(
                  'The site’s mail is not set up: set it in Settings → Email to send from the site.',
                  'La posta del sito non è configurata: impostala in Impostazioni → Email per inviare dal sito.',
                )}
              </Alert>
            )}
            {send.isError && <Alert>{errorMessage(send.error)}</Alert>}
            {notice && <Alert kind="success">{notice}</Alert>}
          </div>
        </Card>
      </div>

      <Card title={tr('Record of exports', 'Registro delle esportazioni')}>
        {state.data?.log.length ? (
          <ul className="space-y-1 text-sm">
            {state.data.log.map((entry) => (
              <li key={`${entry.at}-${entry.kind}`}>
                {new Date(entry.at).toLocaleString(props.user.locale)} · {entry.userName} ·{' '}
                {entry.kind === 'send'
                  ? tr('sent from the site', 'inviato dal sito')
                  : entry.kind.toUpperCase()}{' '}
                · {entry.count} {tr('people', 'persone')}
                {entry.failed ? ` (${entry.failed} ${tr('failed', 'non riusciti')})` : ''}
                {entry.roles.length ? ` · ${entry.roles.join(', ')}` : ''}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">
            {tr('No exports yet.', 'Nessuna esportazione finora.')}
          </p>
        )}
      </Card>
    </div>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: '',
      title: { en: 'Userlist', it: 'Userlist' },
      parent: '/users',
      capability: CAPABILITY,
      component: UserlistPage,
    },
  ],
});
