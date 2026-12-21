import { describe, expect, it } from 'vitest';
import { billingEmails, billingReminder, endOfDay, toInvoice } from './billing';

const now = new Date('2026-12-21T10:00:00Z');
const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);

describe('licenses billed outside the store', () => {
  it('reads the billing addresses of the setting', () => {
    expect(billingEmails('a@x.it\nB@Y.com, a@x.it; nope')).toEqual(['a@x.it', 'b@y.com']);
    expect(billingEmails(undefined)).toEqual([]);
  });

  it('takes a typed date as the end of that day', () => {
    expect(endOfDay('2027-03-15')?.toISOString()).toBe('2027-03-15T22:59:59.000Z');
    expect(endOfDay('2027-02-30')).toBeNull();
    expect(endOfDay('15/03/2027')).toBeNull();
    expect(endOfDay(null)).toBeNull();
  });

  it('lists the active ones ending soon or ended, never the ones sold here', () => {
    const license = { billedBy: 'DNS Bazaar', status: 'active', updatesUntil: inDays(20) };
    expect(toInvoice(license, now, 60)).toBe(true);
    expect(toInvoice({ ...license, updatesUntil: inDays(-10) }, now, 60)).toBe(true);
    expect(toInvoice({ ...license, updatesUntil: inDays(90) }, now, 60)).toBe(false);
    expect(toInvoice({ ...license, billedBy: null }, now, 60)).toBe(false);
    expect(toInvoice({ ...license, status: 'revoked' }, now, 60)).toBe(false);
    expect(toInvoice({ ...license, updatesUntil: null }, now, 60)).toBe(false);
  });

  it('tells what to invoice, to whom and through whom, without a payment link', () => {
    const mail = billingReminder({
      product: 'Fulkro',
      keyHint: 'AB12C',
      billedBy: 'DNS Bazaar',
      client: 'heikoxplore.com',
      agency: 'agency@example.com',
      until: endOfDay('2027-03-15')!,
      days: 30,
    });
    expect(mail.subject).toBe('Da fatturare: heikoxplore.com, Fulkro (scade il 15/03/2027)');
    expect(mail.text).toContain('tramite DNS Bazaar');
    expect(mail.text).not.toMatch(/https?:/);
  });
});
