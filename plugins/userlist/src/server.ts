import { definePlugin, type PluginContext } from '@cleitext/plugin-sdk';
import { EMAIL_RE, fillIn } from './contacts';

/**
 * Userlist (official plugin, free): the site's users chosen by role, as an
 * email draft (.eml, everyone in Bcc) or a CSV file, built in the
 * administrator's browser from the users list. The server keeps the record
 * of the exports and, only when the setting is on, sends the message from
 * the site, one email per person.
 */

/** Only administrators (by default the only role that may change roles). */
const CAPABILITY = 'promote_users';
const LOG_KEY = 'log';
const LOG_SIZE = 200;
/** People per sending from the site. */
export const SEND_MAX = 500;

export interface LogEntry {
  at: string;
  kind: 'eml' | 'csv' | 'send';
  userId: string;
  userName: string;
  count: number;
  roles: string[];
  /** Sending from the site: how many failed. */
  failed?: number;
}

async function readLog(ctx: PluginContext, siteId: string): Promise<LogEntry[]> {
  const log = await ctx.storage.get<LogEntry[]>(siteId, LOG_KEY);
  return Array.isArray(log) ? log : [];
}

async function record(ctx: PluginContext, siteId: string, entry: LogEntry): Promise<void> {
  const log = await readLog(ctx, siteId);
  await ctx.storage.set(siteId, LOG_KEY, [entry, ...log].slice(0, LOG_SIZE));
  ctx.log.info(
    `Userlist: ${entry.kind} of ${entry.count} people (${entry.roles.join(', ')}) by ${entry.userName}`,
  );
}

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : '';

const roleList = (value: unknown) =>
  Array.isArray(value)
    ? value
        .filter((r): r is string => typeof r === 'string')
        .map((r) => r.slice(0, 60))
        .slice(0, 50)
    : [];

export default definePlugin({
  setup(ctx) {
    ctx.settings.define(
      [
        {
          name: 'send_from_site',
          type: 'boolean',
          default: false,
          label: {
            en: 'Allow sending the message from the site',
            it: 'Consenti di inviare il messaggio dal sito',
          },
          help: {
            en: "One email per person, from the site's address. It needs the site's mail (Settings → Email). Off, only the .eml draft and the CSV file are there.",
            it: "Un'email per ogni persona, dall'indirizzo del sito. Serve la posta del sito configurata (Impostazioni → Email). Se è spento, ci sono solo la bozza .eml e il file CSV.",
          },
        },
      ],
      { title: { en: 'Userlist', it: 'Userlist' }, capability: CAPABILITY },
    );

    ctx.routes.api({
      method: 'GET',
      path: '/state',
      capability: CAPABILITY,
      async handler(request) {
        const settings = await ctx.settings.get(request.siteId);
        return {
          body: {
            sendFromSite: settings.send_from_site === true,
            log: (await readLog(ctx, request.siteId)).slice(0, 30),
          },
        };
      },
    });

    // The browser built the file: the export is recorded here.
    ctx.routes.api({
      method: 'POST',
      path: '/log',
      capability: CAPABILITY,
      async handler(request) {
        const body = (request.body ?? {}) as Record<string, unknown>;
        const kind = body.kind === 'csv' ? 'csv' : body.kind === 'eml' ? 'eml' : null;
        const count = Number(body.count);
        if (!kind || !Number.isInteger(count) || count < 0) {
          return { status: 400, body: { error: 'kind (eml or csv) and count are needed.' } };
        }
        await record(ctx, request.siteId, {
          at: new Date().toISOString(),
          kind,
          userId: request.user!.id,
          userName: request.user!.displayName,
          count,
          roles: roleList(body.roles),
        });
        return { status: 204 };
      },
    });

    ctx.routes.api({
      method: 'POST',
      path: '/send',
      capability: CAPABILITY,
      timeout: 'job',
      async handler(request) {
        const settings = await ctx.settings.get(request.siteId);
        if (settings.send_from_site !== true) {
          return {
            status: 403,
            body: { error: 'Sending from the site is off: turn it on in the Userlist settings.' },
          };
        }
        const body = (request.body ?? {}) as Record<string, unknown>;
        const subject = text(body.subject, 300).trim();
        const message = text(body.text, 20_000);
        const site = text(body.site, 200);
        const login = text(body.login, 500);
        const recipients = Array.isArray(body.recipients) ? body.recipients : [];
        if (!subject || !message.trim()) {
          return { status: 400, body: { error: 'Subject and text are needed.' } };
        }
        if (recipients.length === 0 || recipients.length > SEND_MAX) {
          return { status: 400, body: { error: `From 1 to ${SEND_MAX} people at a time.` } };
        }
        const people = recipients
          .map((r) => r as Record<string, unknown>)
          .map((r) => ({ email: text(r.email, 320).trim(), name: text(r.name, 200).trim() }))
          .filter((r) => EMAIL_RE.test(r.email));
        let sent = 0;
        const failed: string[] = [];
        for (const person of people) {
          const values = { site, login, name: person.name };
          try {
            await ctx.mail.send({
              siteId: request.siteId,
              to: person.email,
              subject: fillIn(subject, values),
              text: fillIn(message, values),
            });
            sent += 1;
          } catch {
            failed.push(person.email);
          }
        }
        await record(ctx, request.siteId, {
          at: new Date().toISOString(),
          kind: 'send',
          userId: request.user!.id,
          userName: request.user!.displayName,
          count: sent,
          roles: roleList(body.roles),
          failed: failed.length + (recipients.length - people.length),
        });
        return { body: { sent, failed } };
      },
    });
  },
});
