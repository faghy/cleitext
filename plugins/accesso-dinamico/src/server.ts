import { randomBytes } from 'node:crypto';
import { definePlugin, type PluginContext } from '@cleitext/plugin-sdk';
import { checkPass, FIELD, makePass, normalizeHours, normalizeWord } from './token';

/**
 * Accesso dinamico (official plugin, shipped on its own): the admin's
 * sign-in works only for those who opened the site's secret address first,
 * through the core's `form.challenge` and `form.verify` filters (plugin API
 * 1.38). Bots that try passwords on `/cl-admin` are refused before the
 * password is even checked. Passkeys and sessions already open are not
 * touched; without a secret word set, nothing changes.
 */

const ADMIN = '/cl-admin/';
const KEY = 'key';
const LOGIN = 'core/admin-login';
const LOST = 'core/admin-lost-password';

interface SiteState {
  word: string | null;
  hours: number;
  lostPassword: boolean;
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function message(locale: string): string {
  return locale.startsWith('it')
    ? "Accesso non riuscito. Apri prima l'indirizzo di accesso riservato del sito, poi riprova."
    : "Sign-in failed. Open the site's private sign-in address first, then try again.";
}

/**
 * Settings of a site, read each time: they are saved with the page cache
 * emptied, and an answer from older settings would be cached as a 404.
 */
function siteStates(ctx: PluginContext) {
  return async (siteId: string): Promise<SiteState> => {
    const values = await ctx.settings.get(siteId);
    return {
      word: normalizeWord(values.word),
      hours: normalizeHours(values.hours),
      lostPassword: values.lost_password !== false,
    };
  };
}

export default definePlugin({
  setup(ctx) {
    const states = siteStates(ctx);

    /** The site's signing key, made the first time it is needed. */
    async function keyOf(siteId: string): Promise<string> {
      const known = await ctx.secrets.get(siteId, KEY);
      if (known) return known;
      const key = randomBytes(32).toString('base64url');
      await ctx.secrets.set(siteId, KEY, key);
      return key;
    }

    const guards = (state: SiteState, form: string) =>
      Boolean(state.word) && (form === LOGIN || (form === LOST && state.lostPassword));

    ctx.settings.define(
      [
        {
          name: 'word',
          type: 'text',
          maxLength: 64,
          label: { en: 'Secret sign-in address', it: 'Indirizzo di accesso riservato' },
          help: {
            en: 'A word only you know, at least 8 letters, digits or hyphens, e.g. door-7k2q9: then open https://your-site/door-7k2q9 to sign in. Empty: the plugin does nothing. Keep it with your passwords.',
            it: 'Una parola che conosci solo tu, di almeno 8 lettere, cifre o trattini, es. porta-7k2q9: per accedere aprirai https://tuo-sito/porta-7k2q9. Vuota: il plugin non fa nulla. Conservala insieme alle password.',
          },
        },
        {
          name: 'hours',
          type: 'number',
          min: 1,
          max: 720,
          default: 24,
          label: {
            en: 'The address opens the sign-in for (hours)',
            it: "L'indirizzo apre l'accesso per (ore)",
          },
          help: {
            en: 'In the browser that opened it. Then open it again.',
            it: "Nel browser che l'ha aperto. Poi va riaperto.",
          },
        },
        {
          name: 'lost_password',
          type: 'boolean',
          default: true,
          label: {
            en: 'Also protect "Lost password"',
            it: 'Proteggi anche «Password dimenticata»',
          },
        },
      ],
      { title: { en: 'Accesso dinamico', it: 'Accesso dinamico' } },
    );

    // The secret address: keeps the pass in the browser and opens the admin.
    // Any other one-word address is left to the site.
    ctx.routes.public({
      method: 'GET',
      path: '/:word',
      async handler(request) {
        const state = await states(request.siteId);
        if (!state.word || request.params.word?.toLowerCase() !== state.word) return null;
        const pass = makePass(await keyOf(request.siteId), state.word, state.hours);
        const script = ctx.assets.url('accesso.js');
        const html =
          '<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex">' +
          '<meta name="viewport" content="width=device-width,initial-scale=1"><title>…</title>' +
          `<script src="${escapeAttr(script)}" data-pass="${escapeAttr(pass)}" data-to="${ADMIN}"></script>` +
          `</head><body><noscript><a href="${ADMIN}">${ADMIN}</a></noscript></body></html>`;
        return {
          body: html,
          contentType: 'text/html; charset=utf-8',
          headers: {
            'cache-control': 'no-store, private',
            'x-robots-tag': 'noindex, nofollow',
            'referrer-policy': 'no-referrer',
          },
        };
      },
    });

    // The admin's sign-in form gets a hidden field, filled with the pass by the script.
    ctx.hooks.filter('form.challenge', async (html, context) => {
      const state = await states(context.siteId);
      if (!guards(state, context.form)) return html;
      return (
        html +
        `<input type="hidden" name="${FIELD}" value="">` +
        `<script src="${escapeAttr(ctx.assets.url('accesso.js'))}"></script>`
      );
    });

    ctx.hooks.filter('form.verify', async (result, context) => {
      if (result && !result.ok) return result;
      const state = await states(context.siteId);
      if (!guards(state, context.form)) return result;
      if (checkPass(await keyOf(context.siteId), state.word!, context.fields[FIELD])) return result;
      ctx.log.info('Sign-in refused without the pass of the secret address', {
        form: context.form,
      });
      return { ok: false, message: message(context.locale) };
    });
  },
});
