import type { PluginBlockDefinition, PluginContext } from '@cleitext/plugin-sdk';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import fixture from './hotel.fixture.json';
import plugin from './server';

/**
 * The acceptance case: a hotel's booking request rebuilt from Contact Form 7
 * (six fields on one row on desktop, the requests below, the consent and the
 * button on one row).
 */
const HOTEL_ATTRS = fixture.attrs;
const HOTEL_REQUEST: Record<string, string> = fixture.request;

type Data = { challenge: string; spec?: string; to?: string };
type Route = {
  method: string;
  path: string;
  handler: (request: unknown) => Promise<{
    status?: number;
    headers?: Record<string, string>;
    body?: unknown;
  }>;
};

/** Every request from another address: the rate limit is per address. */
let ip = 0;

/** The plugin set up against a fake context: what it registered and did. */
function setUp(
  options: {
    challenge?: string;
    refuse?: boolean;
    verdict?: Record<string, unknown>;
    /** Plugins offering `forms.delivered` (1.9.0). */
    providers?: { plugin: string; service: Record<string, unknown> }[];
    settings?: Record<string, unknown>;
  } = {},
) {
  const actions = new Map<string, (payload: never, context: { siteId: string }) => unknown>();
  const blocks: PluginBlockDefinition<Record<string, unknown>, Data>[] = [];
  const routes: Route[] = [];
  const secrets = new Map<string, string>();
  const inserted: Record<string, unknown>[] = [];
  const mails: Record<string, unknown>[] = [];
  const verified: unknown[] = [];
  const conversions: Record<string, unknown>[] = [];
  const warnings: string[] = [];
  const pushes: Record<string, unknown>[] = [];
  const ctx = {
    push: { notify: (_siteId: string, n: Record<string, unknown>) => void pushes.push(n) },
    services: {
      provide: () => undefined,
      all: async (_siteId: string, name: string) =>
        name === 'forms.delivered' ? (options.providers ?? []) : [],
    },
    conversions: { paid: (_siteId: string, c: Record<string, unknown>) => conversions.push(c) },
    access: { defineCapability: () => undefined },
    settings: {
      define: () => undefined,
      get: async () => ({ recipient: 'hotel@example.com', ...options.settings }),
    },
    secrets: {
      get: async (_siteId: string, key: string) => secrets.get(key) ?? null,
      set: async (_siteId: string, key: string, value: string) => void secrets.set(key, value),
    },
    blocks: { register: (definition: never) => blocks.push(definition) },
    routes: {
      public: (route: Route) => routes.push(route),
      api: (route: Route) => routes.push(route),
    },
    privacy: { registerExporter: () => undefined, registerEraser: () => undefined },
    forms: {
      challenge: async () => options.challenge ?? '',
      verify: async (context: unknown) => {
        verified.push(context);
        if (options.verdict) return options.verdict;
        return options.refuse ? { ok: false, message: 'No' } : { ok: true };
      },
    },
    hooks: {
      on: (name: string, handler: (payload: never, context: { siteId: string }) => unknown) =>
        void actions.set(name, handler),
    },
    db: {
      transaction: async (_siteId: string, fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          insert: () => ({
            values: (row: Record<string, unknown>) => ({
              returning: async () => {
                inserted.push(row);
                return [{ id: `m${inserted.length}` }];
              },
            }),
          }),
        }),
    },
    mail: { send: async (message: Record<string, unknown>) => void mails.push(message) },
    log: { error: () => undefined, warn: (text: string) => void warnings.push(text) },
  } as unknown as PluginContext;
  void plugin.setup(ctx);
  const block = blocks[0]!;
  const submit = routes.find((r) => r.method === 'POST' && r.path === '/_forms/submit')!;

  async function render(attrs: Record<string, unknown>, locale = 'it-IT') {
    const all = {
      formName: 'Contact',
      buttonLabel: 'Send',
      successMessage: 'Thank you, we will reply soon.',
      ...attrs,
    };
    const context = {
      siteId: 's',
      locale,
      page: { route: 'entry', site: { title: '', tagline: '', home: '/' } },
      media: new Map(),
      menus: {},
    };
    const data = await block.load!(all, { ...context, tag: () => undefined } as never);
    const node = block.render({
      attrs: all,
      data,
      block: { id: 'b1', type: block.type, v: 1, attrs: all },
      context: context as never,
    });
    return { html: renderToStaticMarkup(createElement(Fragment, null, node)), data };
  }

  const send = (body: Record<string, unknown>, referrals?: Record<string, string>) =>
    submit.handler({
      siteId: 's',
      locale: 'it',
      ...(referrals ? { referrals } : {}),
      body: { _block: 'b1', ...body },
      ip: `10.0.${Math.floor(++ip / 250)}.${ip % 250}`,
      user: null,
      origin: 'https://hotel.test',
      headers: {
        host: 'hotel.test',
        referer: 'http://hotel.test/prenota',
        'user-agent': 'Browser/1.0',
      },
    });

  const emit = (name: string, payload: unknown) =>
    actions.get(name)!(payload as never, { siteId: 's' });

  return { block, render, send, inserted, mails, verified, emit, conversions, warnings, pushes };
}

/** The classic form's markup before 1.3.0, which must not change. */
// 1.12.0: the sent message carries the Matomo event of Analytics 1.3.0 (the form's name only).
const CLASSIC_IT =
  '<section class="contact-form" id="form-b1"><style>#form-b1-sent:not(:target),#form-b1-error:not(:target),#form-b1-check:not(:target){display:none}.contact-form form{display:grid;gap:.75rem;max-width:36rem}.contact-form label{display:grid;gap:.25rem}.contact-form .form-privacy{font-size:.875em;margin:0}.contact-form .hp{position:absolute;left:-10000px}</style><p id="form-b1-sent" role="status" data-cx-event-view="Moduli|Inviato|Contact">Thank you, we will reply soon.</p><p id="form-b1-error" role="alert">Il messaggio non è stato inviato. Controlla i campi e riprova.</p><p id="form-b1-check" role="alert">Il controllo anti-spam non è riuscito: riprova.</p><form action="/_forms/submit" method="post"><input type="hidden" name="_form" value="Contact"/><input type="hidden" name="_block" value="b1"/><label>Nome<input required="" maxLength="120" autoComplete="name" name="name"/></label><label>Email<input type="email" required="" maxLength="200" autoComplete="email" name="email"/></label><label>Telefono<input type="tel" maxLength="40" autoComplete="tel" name="phone"/></label><label>Messaggio<textarea name="message" required="" maxLength="5000" rows="6"></textarea></label><label class="hp" aria-hidden="true">Website<input tabindex="-1" autoComplete="off" name="website"/></label><p class="form-privacy">Inviando il messaggio, i tuoi dati saranno trattati per risponderti, come descritto nella <a href="/privacy">privacy policy</a>.</p><div class="form-challenge"><i>captcha</i></div><button type="submit">Send</button></form></section>';

describe('the classic form', () => {
  it('renders exactly as before', async () => {
    const { render } = setUp({ challenge: '<i>captcha</i>' });
    const { html, data } = await render({ askPhone: true, privacyUrl: '/privacy', fields: [] });
    expect(html).toBe(CLASSIC_IT);
    expect(data.spec).toBe('');
    expect((await render({ askPhone: true, privacyUrl: '/privacy' })).html).toBe(CLASSIC_IT);
  });

  it('stores and emails a message as before', async () => {
    const { send, inserted, mails } = setUp();
    const response = await send({
      _form: 'Contact us',
      name: 'Ada',
      email: 'ADA@example.com',
      phone: '123',
      message: 'Hello!',
    });
    expect(response).toEqual({ status: 303, headers: { location: '/prenota#form-b1-sent' } });
    expect(inserted[0]).toEqual({
      siteId: 's',
      formName: 'Contact us',
      pagePath: '/prenota',
      name: 'Ada',
      email: 'ada@example.com',
      phone: '123',
      message: 'Hello!',
      data: null,
    });
    expect(mails[0]).toEqual({
      siteId: 's',
      to: 'hotel@example.com',
      notification: true,
      replyTo: 'ada@example.com',
      subject: '[Contact us] Ada',
      text: 'Ada <ada@example.com>\nPhone: 123\nPage: /prenota\n\nHello!',
    });
  });
});

describe('the hotel booking form', () => {
  it('renders the fields in a grid, the consent beside the button', async () => {
    const { render } = setUp({ challenge: '<i>captcha</i>' });
    const { html, data } = await render(HOTEL_ATTRS);
    expect(data.spec).toMatch(/^[\w-]+\.[\w-]{43}$/);
    expect(html).toContain('<form class="cf-grid" action="/_forms/submit" method="post">');
    expect(html).toContain(`<input type="hidden" name="_spec" value="${data.spec}"/>`);
    expect(html).toContain('grid-template-columns:repeat(12,minmax(0,1fr))');
    expect(html).toContain('.contact-form .cf-grid>.cf-w-1-6{grid-column:span 2}');
    expect(html).toContain(
      '<label class="cf-field cf-text cf-w-1-6"><input type="text" required="" maxLength="200" placeholder="Nome*" aria-label="Nome*" name="your-name"/></label>',
    );
    expect(html).toContain(
      '<input type="email" required="" maxLength="200" placeholder="Email*" aria-label="Email*" autoComplete="email" name="your-email"/>',
    );
    expect(html).toContain(
      '<input type="number" min="1" max="20" placeholder="Numero ospiti" aria-label="Numero ospiti" name="guests"/>',
    );
    expect(html).toContain(
      '<label class="cf-field cf-date cf-w-1-6"><span class="cf-label">Arrivo*</span><input type="date" required="" name="arrival"/></label>',
    );
    expect(html).toContain(
      '<label class="cf-field cf-textarea cf-w-full"><textarea name="requests" required="" maxLength="5000" rows="6" placeholder="Richieste particolari*" aria-label="Richieste particolari*"></textarea></label>',
    );
    expect(html).toContain(
      '<div class="form-challenge"><i>captcha</i></div><div class="cf-submit-row"><label class="cf-field cf-acceptance cf-w-full"><input type="checkbox" required="" name="privacy" value="1"/><span>Ho letto e accetto la <a href="/privacy-policy">privacy policy</a></span></label><button type="submit">INVIA LA RICHIESTA</button></div></form>',
    );
    // In field order: the six fields, then the requests.
    const order = [...html.matchAll(/name="([\w-]+)"/g)].map((m) => m[1]);
    expect(order).toEqual([
      '_form',
      '_block',
      '_spec',
      'website',
      'your-name',
      'your-email',
      'your-tel',
      'guests',
      'arrival',
      'departure',
      'requests',
      'privacy',
    ]);
  });

  it('puts the consent with the other fields without submitInline', async () => {
    const { render } = setUp();
    const { html } = await render({ ...HOTEL_ATTRS, submitInline: false });
    expect(html).not.toContain('class="cf-submit-row"');
    expect(html).toContain('</label><button type="submit">INVIA LA RICHIESTA</button></form>');
  });

  it('stores every field and emails the hotel with the visitor as Reply-To', async () => {
    const { render, send, inserted, mails, verified } = setUp();
    const { data } = await render(HOTEL_ATTRS);
    const response = await send({ _form: 'Prenotazione', _spec: data.spec, ...HOTEL_REQUEST });
    expect(response.headers!.location).toBe('/prenota#form-b1-sent');
    expect(verified).toHaveLength(1);
    expect(inserted[0]).toMatchObject({
      formName: 'Prenotazione',
      name: 'Mario Rossi',
      email: 'mario@example.com',
      phone: '+39 019 123456',
      message: 'Camera vista mare,\nse possibile.',
    });
    expect((inserted[0]!.data as { label: string; value: string }[]).map((f) => f.label)).toEqual([
      'Nome*',
      'Email*',
      'Telefono',
      'Numero ospiti',
      'Arrivo*',
      'Partenza*',
      'Richieste particolari*',
      'Ho letto e accetto la privacy policy',
    ]);
    expect(mails[0]).toMatchObject({
      to: 'hotel@example.com',
      replyTo: 'mario@example.com',
      subject: 'Sito Hotel aurora Varazze',
    });
    expect(mails[0]!.text).toContain('Arrivo*: 2027-07-10\nPartenza*: 2027-07-17\n');
  });

  it('refuses invalid, forged and unprotected messages', async () => {
    const { render, send, inserted, mails } = setUp({ refuse: true });
    const { data } = await render(HOTEL_ATTRS);
    const location = async (body: Record<string, unknown>) =>
      (await send({ _spec: data.spec, ...HOTEL_REQUEST, ...body })).headers!.location;
    expect(await location({ privacy: '' })).toBe('/prenota#form-b1-error');
    expect(await location({ guests: '99' })).toBe('/prenota#form-b1-error');
    expect(await location({ _spec: `${data.spec!.slice(0, -3)}abc` })).toBe(
      '/prenota#form-b1-error',
    );
    expect(await location({ _spec: '' })).toBe('/prenota#form-b1-error');
    // The honeypot: bots are told it worked.
    expect(await location({ website: 'spam.test' })).toBe('/prenota#form-b1-sent');
    // The captcha plugin refuses.
    expect(await location({})).toBe('/prenota#form-b1-check');
    expect(inserted).toHaveLength(0);
    expect(mails).toHaveLength(0);
  });

  it('keeps spam aside and delivers it when it is released (plugin API 1.45)', async () => {
    const { render, send, inserted, mails, verified, emit } = setUp({
      verdict: { ok: true, spam: true },
    });
    const { data } = await render(HOTEL_ATTRS);
    const response = await send({ _form: 'Prenotazione', _spec: data.spec, ...HOTEL_REQUEST });
    // The visitor reads the usual thanks; nothing is stored or sent yet.
    expect(response.headers!.location).toBe('/prenota#form-b1-sent');
    expect(inserted).toHaveLength(0);
    expect(mails).toHaveLength(0);
    const asked = verified[0] as { hold: boolean; fields: Record<string, unknown> };
    expect(asked.hold).toBe(true);
    expect(asked.fields._back).toBe('/prenota');

    // Another plugin's form is not ours.
    await emit('form.released', { form: 'prisma/form', locale: 'it', fields: asked.fields });
    expect(inserted).toHaveLength(0);
    await emit('form.released', { form: 'forms/contact', locale: 'it', fields: asked.fields });
    expect(inserted[0]).toMatchObject({ formName: 'Prenotazione', pagePath: '/prenota' });
    expect(mails[0]).toMatchObject({ to: 'hotel@example.com', replyTo: 'mario@example.com' });
  });

  it('drops silently, or asks for the captcha on the page', async () => {
    const silent = setUp({ verdict: { ok: false, silent: true } });
    const { data } = await silent.render(HOTEL_ATTRS);
    expect((await silent.send({ _spec: data.spec, ...HOTEL_REQUEST })).headers!.location).toBe(
      '/prenota#form-b1-sent',
    );
    expect(silent.inserted).toHaveLength(0);

    const challenge = setUp({ verdict: { ok: false, challenge: true, message: 'Solve it' } });
    expect((await challenge.send({ _spec: data.spec, ...HOTEL_REQUEST })).headers!.location).toBe(
      '/prenota?cl-challenge=forms%2Fcontact#form-b1-check',
    );
  });
});

describe('addresses of single forms (1.13.0)', () => {
  const settings = {
    allowedRecipients: 'Segreteria@example.com\nshop@example.com\nnot an address',
  };

  it('sends a form to its own addresses when the site allows them', async () => {
    const { render, send, mails } = setUp({ settings });
    const { html, data } = await render({
      ...HOTEL_ATTRS,
      recipient: 'segreteria@example.com, other@example.net',
    });
    expect(html).toContain(`<input type="hidden" name="_to" value="${data.to}"/>`);
    await send({ _form: 'Prenotazione', _spec: data.spec, _to: data.to, ...HOTEL_REQUEST });
    // other@example.net is not allowed: left out.
    expect(mails[0]).toMatchObject({ to: 'segreteria@example.com', replyTo: 'mario@example.com' });
  });

  it('sends to several allowed addresses, also from a classic form', async () => {
    const { render, send, mails } = setUp({ settings });
    const { data } = await render({ recipient: 'shop@example.com;segreteria@example.com' });
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Hi', _to: data.to });
    expect(mails[0]!.to).toEqual(['shop@example.com', 'segreteria@example.com']);
  });

  it('falls back to the site’s address: not allowed, forged or missing', async () => {
    const { render, send, mails } = setUp({ settings });
    const other = await render({ ...HOTEL_ATTRS, recipient: 'other@example.net' });
    await send({ _spec: other.data.spec, _to: other.data.to, ...HOTEL_REQUEST });
    const own = await render({ ...HOTEL_ATTRS, recipient: 'shop@example.com' });
    await send({ _spec: own.data.spec, _to: `${own.data.to!.slice(0, -3)}abc`, ...HOTEL_REQUEST });
    // A form's spec is not an address list.
    await send({ _spec: own.data.spec, _to: own.data.spec, ...HOTEL_REQUEST });
    const plain = await render(HOTEL_ATTRS);
    expect(plain.data.to).toBeUndefined();
    expect(plain.html).not.toContain('_to');
    await send({ _spec: plain.data.spec, ...HOTEL_REQUEST });
    expect(mails.map((m) => m.to)).toEqual([
      'hotel@example.com',
      'hotel@example.com',
      'hotel@example.com',
      'hotel@example.com',
    ]);
    // Without allowed addresses, a form's own address is ignored.
    const bare = setUp();
    const shop = await bare.render({ ...HOTEL_ATTRS, recipient: 'shop@example.com' });
    await bare.send({ _spec: shop.data.spec, _to: shop.data.to, ...HOTEL_REQUEST });
    expect(bare.mails[0]!.to).toBe('hotel@example.com');
  });

  it('keeps the address of a message held as spam until it is released', async () => {
    const { render, send, mails, verified, emit } = setUp({
      settings,
      verdict: { ok: true, spam: true },
    });
    const { data } = await render({ ...HOTEL_ATTRS, recipient: 'shop@example.com' });
    await send({ _spec: data.spec, _to: data.to, ...HOTEL_REQUEST });
    const asked = verified[0] as { fields: Record<string, unknown> };
    await emit('form.released', { form: 'forms/contact', locale: 'it', fields: asked.fields });
    expect(mails[0]!.to).toBe('shop@example.com');
  });
});

describe('default values and web addresses (1.5.0)', () => {
  it('render as the fields’ starting values', async () => {
    const { render } = setUp({});
    const { html } = await render({
      fields: [
        { name: 'site', type: 'url', label: 'Site', value: 'https://example.com' },
        { name: 'subject', type: 'text', label: 'Subject', value: 'Booking' },
        { name: 'room', type: 'select', label: 'Room', options: 'single\ndouble', value: 'double' },
        { name: 'extras', type: 'checkbox', label: 'Extras', options: 'a\nb', value: 'b' },
        { name: 'note', type: 'textarea', label: 'Note', value: 'Hi' },
      ],
    });
    expect(html).toContain(
      '<input type="url" maxLength="500" autoComplete="url" name="site" value="https://example.com"/>',
    );
    expect(html).toContain('value="Booking"');
    expect(html).toMatch(/<option value="double" selected="">double<\/option>/);
    expect(html).toContain('<input type="checkbox" name="extras" checked="" value="b"/>');
    expect(html).toContain('>Hi</textarea>');
  });
});

describe('the newsletter opt-in', () => {
  const KEY = Symbol.for('cleitext.newsletter.optIn');
  const holder = globalThis as unknown as Record<symbol, unknown>;
  afterEach(() => {
    delete holder[KEY];
  });

  function registry(box: { name: string; label: string } | null) {
    const subscribed: Record<string, unknown>[] = [];
    const asked: Record<string, unknown>[] = [];
    holder[KEY] = {
      version: 1,
      checkbox: async (input: Record<string, unknown>) => {
        asked.push(input);
        return box;
      },
      subscribe: async (input: Record<string, unknown>) => void subscribed.push(input),
    };
    return { subscribed, asked };
  }

  const message = { name: 'Ada', email: 'Ada@Example.com', message: 'Hello!' };

  it('shows no box without the Newsletter plugin, or when it offers none', async () => {
    const { render } = setUp();
    expect((await render({})).html).not.toContain('cx_newsletter');
    const { asked } = registry(null);
    expect((await render({})).html).not.toContain('cx_newsletter');
    expect(asked[0]).toEqual({ siteId: 's', locale: 'it-IT', source: 'forms' });
  });

  it('shows an unchecked box in classic and custom forms', async () => {
    registry({ name: 'cx_newsletter', label: 'Iscrivimi alla newsletter' });
    const { render } = setUp();
    const classic = (await render({ privacyUrl: '/privacy' })).html;
    expect(classic).toContain(
      '<input type="checkbox" name="cx_newsletter" value="1"/><span>Iscrivimi alla newsletter</span></label><p class="form-privacy">',
    );
    expect(classic).not.toMatch(/name="cx_newsletter"[^>]*checked/);
    const custom = (await render(HOTEL_ATTRS)).html;
    expect(custom).toContain('class="cf-field cf-w-full form-newsletter"');
    expect(custom).toContain('name="cx_newsletter" value="1"');
  });

  it('subscribes only when ticked and the message is delivered', async () => {
    const { subscribed } = registry({ name: 'cx_newsletter', label: 'Subscribe' });
    const { send } = setUp();
    await send(message);
    expect(subscribed).toEqual([]);
    await send({ ...message, cx_newsletter: '1' });
    expect(subscribed).toEqual([
      {
        siteId: 's',
        source: 'forms',
        email: 'ada@example.com',
        name: 'Ada',
        locale: 'it',
        ip: expect.stringMatching(/^10\.0\.\d+\.\d+$/),
      },
    ]);
  });

  it('does not subscribe refused or held messages, but does when one is released', async () => {
    const { subscribed } = registry({ name: 'cx_newsletter', label: 'Subscribe' });
    await setUp({ refuse: true }).send({ ...message, cx_newsletter: '1' });
    await setUp({ verdict: { ok: false, silent: true } }).send({ ...message, cx_newsletter: '1' });
    const held = setUp({ verdict: { ok: true, spam: true } });
    await held.send({ ...message, cx_newsletter: '1' });
    expect(subscribed).toEqual([]);
    const fields = (held.verified[0] as { fields: Record<string, unknown> }).fields;
    await held.emit('form.released', { form: 'forms/contact', locale: 'en', fields });
    expect(subscribed).toEqual([
      { siteId: 's', source: 'forms', email: 'ada@example.com', name: 'Ada', locale: 'en' },
    ]);
  });

  it('never fails the form when the Newsletter plugin fails', async () => {
    holder[KEY] = {
      version: 1,
      checkbox: async () => {
        throw new Error('down');
      },
      subscribe: async () => {
        throw new Error('down');
      },
    };
    const { render, send } = setUp();
    expect((await render({})).html).not.toContain('cx_newsletter');
    expect(await send({ ...message, cx_newsletter: '1' })).toEqual({
      status: 303,
      headers: { location: '/prenota#form-b1-sent' },
    });
  });
});

describe('leads (plugin API 1.58)', () => {
  it('announces each delivered message as a lead with the visitor’s referral codes', async () => {
    const { send, conversions } = setUp();
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Hello' }, { tandem: 'anna' });
    expect(conversions).toEqual([
      {
        kind: 'lead',
        id: 'm1',
        amount: '0',
        currency: '',
        customer: { email: 'ada@example.com' },
        label: 'Contact',
        referrals: { tandem: 'anna' },
      },
    ]);
  });

  it('keeps the codes of a message held as spam until it is released', async () => {
    const { send, emit, verified, conversions } = setUp({
      verdict: { ok: true, spam: true },
    });
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Hello' }, { tandem: 'x' });
    expect(conversions).toHaveLength(0);
    const held = verified[0] as { form: string; fields: Record<string, unknown>; locale: string };
    await emit('form.released', { form: held.form, fields: held.fields, locale: 'it' });
    expect(conversions).toHaveLength(1);
    expect(conversions[0]!.referrals).toEqual({ tandem: 'x' });
  });
});

describe('add-ons: forms.delivered (1.9.0)', () => {
  /** A provider that keeps what it is given and answers `answer`. */
  const provider = (answer?: unknown) => {
    const given: Record<string, unknown>[] = [];
    return {
      given,
      entry: {
        plugin: 'zaphook',
        service: {
          delivered: async (siteId: string, message: Record<string, unknown>) => {
            given.push({ siteId, ...message });
            return answer;
          },
        },
      },
    };
  };

  it('gives every provider the stored message, its fields by name and the page', async () => {
    const one = provider();
    const { render, send, inserted, mails } = setUp({ providers: [one.entry] });
    const { data } = await render(HOTEL_ATTRS);
    await send({
      _form: 'Prenotazione',
      _spec: data.spec,
      website: '',
      'cf-turnstile-response': 'token',
      _back: '/x',
      ...HOTEL_REQUEST,
    });
    expect(inserted).toHaveLength(1);
    expect(mails).toHaveLength(1);
    expect(one.given).toHaveLength(1);
    const given = one.given[0]!;
    expect(given).toMatchObject({
      siteId: 's',
      messageId: 'm1',
      form: 'Prenotazione',
      page: { path: '/prenota', url: 'https://hotel.test/prenota' },
      locale: 'it',
      userAgent: 'Browser/1.0',
    });
    expect(typeof given.ip).toBe('string');
    expect(Number.isNaN(Date.parse(given.submittedAt as string))).toBe(false);
    // The checked values (the email in lowercase), no internal field.
    expect(given.fields).toEqual({
      'your-name': 'Mario Rossi',
      'your-email': 'mario@example.com',
      'your-tel': '+39 019 123456',
      guests: '2',
      arrival: '2027-07-10',
      departure: '2027-07-17',
      requests: 'Camera vista mare,\nse possibile.',
      privacy: 'Sì',
    });
  });

  it('sends hidden values and Italian municipalities (1.11.0)', async () => {
    const one = provider();
    const { render, send, mails, inserted } = setUp({ providers: [one.entry] });
    const { html, data } = await render({
      formName: 'Preventivo',
      fields: [
        { name: 'email', type: 'email', required: true },
        { name: 'product-id', type: 'hidden', value: '1234' },
        { name: 'a_comune', type: 'comune', send: 'code', required: true },
        { name: 'comune', type: 'comune', province: '028' },
      ],
    });
    // The hidden value is not in the page; the province's towns are a menu,
    // Italy is searched with the list loaded by a script.
    expect(html).not.toContain('1234');
    expect(html).toContain('<option value="028001">Abano Terme</option>');
    expect(html).toContain('list="cf-comuni-a_comune"');
    expect(html).toContain('src="/_forms/comuni.js?v=2025"');
    await send({
      _form: 'Preventivo',
      _spec: data.spec,
      website: '',
      email: 'a@example.com',
      'product-id': 'forged',
      a_comune: 'Abano Terme',
      comune: '028002',
    });
    expect(one.given[0]!.fields).toEqual({
      email: 'a@example.com',
      'product-id': '1234',
      a_comune: '28001',
      comune: 'Agna',
    });
    expect(mails[0]!.text).toContain('Abano Terme (28001)');
    expect(mails[0]!.text).toContain('1234');
    expect(JSON.stringify(inserted[0])).toContain('Abano Terme (28001)');
  });

  it('keeps the email back when a provider asks, the message stays stored', async () => {
    const keep = provider({ skipMail: true });
    const other = provider(undefined);
    const { send, inserted, mails } = setUp({ providers: [other.entry, keep.entry] });
    await send({ name: 'Ada', email: 'Ada@Example.com', message: 'Hello', phone: '' });
    expect(inserted).toHaveLength(1);
    expect(mails).toHaveLength(0);
    expect(other.given[0]!.fields).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      message: 'Hello',
      phone: '',
    });
  });

  it('delivers anyway when a provider fails', async () => {
    const after = provider();
    const { send, inserted, mails, warnings } = setUp({
      providers: [
        {
          plugin: 'broken',
          service: {
            delivered: async () => {
              throw new Error('down');
            },
          },
        },
        after.entry,
      ],
    });
    const response = await send({ name: 'Ada', email: 'ada@example.com', message: 'Hello' });
    expect(response.headers!.location).toBe('/prenota#form-b1-sent');
    expect(inserted).toHaveLength(1);
    expect(mails).toHaveLength(1);
    expect(after.given).toHaveLength(1);
    expect(warnings.join('\n')).toContain('forms.delivered of broken');
  });

  it('is not told about spam until it is released, then with who sent it', async () => {
    const one = provider();
    const { send, emit, verified } = setUp({
      providers: [one.entry],
      verdict: { ok: true, spam: true },
    });
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Hello' });
    expect(one.given).toHaveLength(0);
    const held = verified[0] as { form: string; fields: Record<string, unknown>; locale: string };
    expect(held.fields._ua).toBe('Browser/1.0');
    await emit('form.released', { form: held.form, fields: held.fields, locale: 'it' });
    expect(one.given).toHaveLength(1);
    expect(one.given[0]).toMatchObject({
      form: 'Contact',
      page: { path: '/prenota', url: 'https://hotel.test/prenota' },
      userAgent: 'Browser/1.0',
      submittedAt: held.fields._at,
      fields: { name: 'Ada', email: 'ada@example.com', message: 'Hello' },
    });
    expect(one.given[0]!.ip).toBe(held.fields._ip);
  });
});

describe('app notifications (1.10.0)', () => {
  it('tell the people who manage forms about each message', async () => {
    const { send, pushes } = setUp();
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Is the room\nfree?' });
    expect(pushes).toEqual([
      {
        event: 'form.message',
        id: 'm1',
        title: { en: 'New message — Contact', it: 'Nuovo messaggio — Contact' },
        body: 'Ada: Is the room free?',
        adminPath: '/cl-admin/ext/forms/messages',
      },
    ]);
  });

  it('wait for spam to be released', async () => {
    const { send, emit, verified, pushes } = setUp({ verdict: { ok: true, spam: true } });
    await send({ name: 'Ada', email: 'ada@example.com', message: 'Hello' });
    expect(pushes).toHaveLength(0);
    const held = verified[0] as { form: string; fields: Record<string, unknown> };
    await emit('form.released', { form: held.form, fields: held.fields, locale: 'it' });
    expect(pushes).toHaveLength(1);
  });
});
