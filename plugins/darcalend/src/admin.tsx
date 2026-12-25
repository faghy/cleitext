/**
 * DarCalend in the admin: a Tools page to rebuild the events' dates, Fresco's
 * elements and the Italian texts. The settings themselves are the form of
 * Settings → DarCalend, and the event fields show in the entry editor.
 */
import {
  addMessages,
  adminUrl,
  Alert,
  Button,
  Card,
  defineAdminPlugin,
  errorMessage,
  pluginApi,
  useT,
} from '@cleitext/admin-sdk';
import { useCallback, useEffect, useState } from 'react';
import { NAME, SLUG } from './config';
import { CALENDAR_ICON, registerFrescoElements } from './admin/fresco';
import { IT } from './admin/it';

addMessages('it', IT);
registerFrescoElements();

const call = pluginApi(SLUG);

interface Status {
  events: number;
  published: number;
  types: string[];
}

function ToolsPage() {
  const { t } = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState('');

  const refresh = useCallback(() => {
    call<Status>('GET', '/status')
      .then(setStatus)
      .catch((e: unknown) => setError(errorMessage(e)));
  }, []);
  useEffect(refresh, [refresh]);

  const rebuild = () => {
    setBusy(true);
    setDone('');
    setError('');
    call<{ events: number }>('POST', '/rebuild')
      .then((r) => {
        setDone(t('Done: {events} events.', { events: r.events }));
        refresh();
      })
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">{NAME}</h1>
      {error ? <Alert>{error}</Alert> : null}
      {done ? <Alert kind="success">{done}</Alert> : null}
      <Card>
        <div className="space-y-3">
          <p>
            {t(
              'The dates of the events, and the order of lists and calendars, come from a copy that DarCalend keeps up to date by itself. If an event is missing from a list (for example after changing the content types in the settings), rebuild it.',
            )}
          </p>
          {status ? (
            <>
              <p>
                {t('Events with a date: {events} ({published} published).', {
                  events: status.events,
                  published: status.published,
                })}
              </p>
              <p className="text-sm text-slate-600">
                {t('Content types read as events: {types}.', { types: status.types.join(', ') })}
              </p>
            </>
          ) : (
            <p className="text-sm text-slate-600">{t('Loading…')}</p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={rebuild} disabled={busy}>
              {busy ? t('Rebuilding…') : t('Rebuild')}
            </Button>
            <a className="text-sky-700 underline" href={adminUrl(`/settings#plugin-${SLUG}`)}>
              {t('Settings of DarCalend')}
            </a>
          </div>
        </div>
      </Card>
    </div>
  );
}

export default defineAdminPlugin({
  pages: [
    {
      path: 'tools',
      title: { en: 'Events calendar', it: 'Calendario eventi' },
      parent: '/tools',
      description: {
        en: 'Dates, lists and calendars of events: rebuild their order after changing the settings.',
        it: 'Date, elenchi e calendari degli eventi: ricostruiscine l’ordine dopo aver cambiato le impostazioni.',
      },
      capability: 'manage_settings',
      icon: CALENDAR_ICON,
      component: ToolsPage,
    },
  ],
});
