/**
 * Licenses billed outside the store (1.10): an agency's sites whose customer
 * gets one invoice from the hosting provider (e.g. DNS Bazaar) with the
 * domain and the hosting. Nobody pays them in the store; their end date is
 * the domain's, and the reminders tell the billing people what to invoice,
 * to whom, instead of sending a renewal link to the customer.
 */

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The addresses of the setting (one per line, or separated by commas or spaces). */
export function billingEmails(value: unknown): string[] {
  if (typeof value !== 'string') return [];
  const all = value
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => EMAIL_RE.test(e));
  return [...new Set(all)];
}

/** A date typed in the admin (YYYY-MM-DD) as the end of that day in Rome, or null. */
export function endOfDay(value: unknown): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T22:59:59Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  return date;
}

/** Whether a license is to invoice: billed outside, active, ending within `days` (or ended). */
export function toInvoice(
  license: { billedBy: string | null; status: string; updatesUntil: Date | null },
  now: Date,
  days: number,
): boolean {
  if (!license.billedBy || license.status !== 'active' || !license.updatesUntil) return false;
  return license.updatesUntil.getTime() < now.getTime() + days * 86_400_000;
}

/** The reminder to the billing people: what to invoice, to whom, by when. */
export function billingReminder(input: {
  product: string;
  keyHint: string;
  billedBy: string;
  client: string | null;
  agency: string;
  until: Date;
  days: number;
}): { subject: string; text: string } {
  const date = input.until.toISOString().slice(0, 10).split('-').reverse().join('/');
  const who = input.client || input.agency;
  return {
    subject: `Da fatturare: ${who}, ${input.product} (scade il ${date})`,
    text: [
      `La licenza ${input.product} (…${input.keyHint}) di ${who} scade il ${date}, tra ${input.days} giorni.`,
      `Va fatturata al cliente tramite ${input.billedBy}, insieme al dominio e all'hosting.`,
      `Agenzia: ${input.agency}.`,
      '',
      'Quando è fatturata, rinnovala nello Store: Store → Da fatturare → «Fatturato, rinnova».',
      'Se non viene rinnovata il sito continua a funzionare: si fermano solo gli aggiornamenti.',
    ].join('\n'),
  };
}
