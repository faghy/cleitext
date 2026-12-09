import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ICONS } from './icons';
import { DonationBox, donationLinks, EMPTY_CONFIG, type DonaConfig } from './render';
import { configOf } from './server';
import { amounts, bitcoin, iban, paypalUrl, SERVICES, serviceUrl, taxCode } from './services';

const html = (config: Partial<DonaConfig>, locale = 'it') =>
  renderToStaticMarkup(<DonationBox config={{ ...EMPTY_CONFIG, ...config }} locale={locale} />);

describe('donation links', () => {
  it('take a username or the service address', () => {
    expect(serviceUrl('liberapay', '@cleitext')).toBe('https://liberapay.com/cleitext/donate');
    expect(serviceUrl('liberapay', 'https://liberapay.com/cleitext/')).toBe(
      'https://liberapay.com/cleitext/',
    );
    expect(serviceUrl('kofi', 'ko-fi.com/abc')).toBe('https://ko-fi.com/abc');
    expect(serviceUrl('github', 'faghy')).toBe('https://github.com/sponsors/faghy');
    expect(serviceUrl('opencollective', 'webpack')).toBe(
      'https://opencollective.com/webpack/donate',
    );
    expect(serviceUrl('stripe', 'https://donate.stripe.com/test_abc')).toBe(
      'https://donate.stripe.com/test_abc',
    );
    // Not the service's site, a bad name, a script address.
    expect(serviceUrl('kofi', 'https://evil.example/ko-fi.com')).toBeNull();
    expect(serviceUrl('stripe', 'abc')).toBeNull();
    expect(serviceUrl('patreon', 'a b')).toBeNull();
    expect(serviceUrl('liberapay', 'javascript:alert(1)')).toBeNull();
    expect(serviceUrl('nope', 'x')).toBeNull();
    for (const s of SERVICES) expect(ICONS[s.id], s.id).toBeTruthy();
  });

  it('give PayPal from an email, PayPal.me or a donate button', () => {
    expect(paypalUrl('info@example.org', 'EUR', 10)).toBe(
      'https://www.paypal.com/donate/?business=info%40example.org&currency_code=EUR&amount=10',
    );
    expect(paypalUrl('paypal.me/Mario', 'EUR', 5)).toBe('https://www.paypal.me/Mario/5EUR');
    expect(paypalUrl('https://www.paypal.me/Mario/', 'USD')).toBe('https://www.paypal.me/Mario');
    expect(paypalUrl('ABCDEF1234567')).toBe(
      'https://www.paypal.com/donate/?hosted_button_id=ABCDEF1234567',
    );
    expect(paypalUrl('https://www.paypal.com/donate/?hosted_button_id=X1')).toBe(
      'https://www.paypal.com/donate/?hosted_button_id=X1',
    );
    expect(paypalUrl('nothing')).toBeNull();
  });

  it('read amounts, IBAN, tax code and Bitcoin', () => {
    expect(amounts('5, 10,50; 25 €, 5, -3')).toEqual([5, 10.5, 25]);
    expect(amounts('1 2 3 4 5 6 7')).toHaveLength(6);
    expect(iban('it60 x054 2811 1010 0000 0123 456')).toBe('IT60X0542811101000000123456');
    expect(iban('IT61X0542811101000000123456')).toBeNull();
    expect(taxCode('80012345678')).toBe('80012345678');
    expect(taxCode('123')).toBeNull();
    expect(bitcoin('bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq')).toBe(
      'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
    );
    expect(bitcoin('nope')).toBeNull();
  });
});

describe('donation box', () => {
  it('shows nothing until something is set', () => {
    expect(html({})).toBe('');
    expect(html({ iban: 'IT00 wrong' })).toBe('');
  });

  it('shows the services, the PayPal amounts, transfer, 5×1000 and Bitcoin', () => {
    const out = html({
      title: '',
      message: 'Aiutaci.\n\nGrazie!',
      services: { paypal: 'info@example.org', liberapay: 'cleitext', kofi: '' },
      amounts: '5, 10',
      iban: 'IT60X0542811101000000123456',
      holder: 'Associazione Esempio',
      reason: 'Donazione liberale',
      taxCode: '80012345678',
      bitcoin: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
      links: [
        { label: 'Satispay', url: 'https://www.satispay.com/app/pay/x' },
        { label: 'Bad', url: 'javascript:alert(1)' },
      ],
    });
    expect(out).toContain('<span>Sostienici</span>');
    expect(out).toContain('<p>Aiutaci.</p><p>Grazie!</p>');
    expect(out).toContain('Dona con PayPal:');
    expect(out).toMatch(/amount=5"[^>]*>5\s?€<\/a>/);
    expect(out).toContain('>Altro importo</a>');
    expect(out).not.toContain('class="dn-link dn-paypal"');
    expect(out).toContain(
      'class="dn-link dn-liberapay" href="https://liberapay.com/cleitext/donate"',
    );
    expect(out).not.toContain('class="dn-link dn-kofi');
    expect(out).toContain('>Satispay</span>');
    expect(out).not.toContain('javascript:');
    expect(out).toContain('IT60 X054 2811 1010 0000 0123 456');
    expect(out).toContain('data-dn-copy="IT60X0542811101000000123456"');
    expect(out).toContain('Associazione Esempio');
    expect(out).toContain('5×1000');
    expect(out).toContain('href="bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"');
    expect(html({ services: { paypal: 'info@example.org' } }, 'en')).toContain('Support us');
  });

  it('has no amounts for a PayPal donate button, and can show icons only', () => {
    const out = html({ services: { paypal: 'ABCDEF1234567' }, amounts: '5', look: 'icons' });
    expect(out).not.toContain('class="dn-link dn-amount');
    expect(out).toContain('aria-label="PayPal"');
    expect(out).not.toContain('<span>PayPal</span>');
  });
});

describe('settings', () => {
  it('are read safely, with defaults', () => {
    const c = configOf({
      paypal: 'a@b.it',
      currency: 'XXX',
      links: [{ label: 'L', url: 'https://x.org' }, null],
      place: 'after',
      tax_code: '80012345678',
    });
    expect(c.currency).toBe('EUR');
    expect(c.place).toBe('after');
    expect(c.taxCode).toBe('80012345678');
    expect(donationLinks(c).map((l) => l.id)).toEqual(['paypal', 'link']);
    expect(configOf({}).place).toBe('none');
  });
});
