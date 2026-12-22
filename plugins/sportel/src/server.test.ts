import type { AiChatInput, PluginContext } from '@cleitext/plugin-sdk';
import { describe, expect, it } from 'vitest';
import { NO_ANSWER } from './answer';
import { setupSportel } from './server';

type Handler = (request: Record<string, unknown>) => Promise<{
  status?: number;
  body?: Record<string, unknown>;
}>;

function setUp(
  answer: (input: AiChatInput) => string | Error | { tool: string; args: string } = () =>
    'Il lunedì siamo chiusi, vedi [Orari](/orari).',
) {
  const storage = new Map<string, unknown>();
  const routes = new Map<string, Handler>();
  const filters = new Map<
    string,
    (html: string, context: Record<string, unknown>) => Promise<string>
  >();
  const jobs = new Map<string, (siteId: string) => Promise<void>>();
  const asked: AiChatInput[] = [];
  let settings: Record<string, unknown> = {};
  let pro: Record<string, unknown> | null = null;
  let clock = Date.UTC(2026, 11, 20, 10, 0, 0);
  const entries = [
    {
      id: 'e1',
      type: 'page',
      locale: 'it',
      title: 'Orari',
      url: '/orari',
      excerpt: null,
      document: {
        blocks: [{ type: 'core/paragraph', content: [{ text: 'Siamo chiusi il lunedì.' }] }],
      },
    },
    {
      id: 'e2',
      type: 'page',
      locale: 'it',
      title: 'Menù',
      url: '/menu',
      excerpt: null,
      document: {
        blocks: [
          { type: 'core/paragraph', content: [{ text: 'Linguine allo scoglio e tiramisù.' }] },
        ],
      },
    },
  ];
  const ctx = {
    settings: { define: () => undefined, get: async () => settings },
    storage: {
      get: async (_s: string, key: string) => structuredClone(storage.get(key) ?? null),
      set: async (_s: string, key: string, value: unknown) =>
        void storage.set(key, structuredClone(value)),
      delete: async (_s: string, key: string) => void storage.delete(key),
    },
    content: {
      find: async (_s: string, query: { type: string }) =>
        entries.filter((e) => e.type === query.type),
    },
    services: {
      use: async (_s: string, name: string) =>
        name === 'sportel.pro' && pro
          ? {
              options: async () => pro,
              runTool: async (_site: string, name: string, args: string) =>
                `${name} ${args}: spedito`,
            }
          : null,
    },
    ai: {
      chat: async (_s: string, input: AiChatInput) => {
        asked.push(input);
        const out = answer(input);
        if (out instanceof Error) throw out;
        if (typeof out === 'object')
          return {
            message: {
              role: 'assistant',
              content: null,
              tool_calls: [
                { id: 't1', type: 'function', function: { name: out.tool, arguments: out.args } },
              ],
            },
            model: 'm',
            usage: null,
          };
        return { message: { role: 'assistant', content: out }, model: 'm', usage: null };
      },
    },
    hooks: {
      on: () => undefined,
      filter: (name: string, fn: (html: string, c: Record<string, unknown>) => Promise<string>) =>
        void filters.set(name, fn),
    },
    schedule: {
      every: (name: string, _m: number, fn: (s: string) => Promise<void>) =>
        void jobs.set(name, fn),
    },
    routes: {
      api: (route: { method: string; path: string; handler: Handler }) =>
        void routes.set(`${route.method} ${route.path}`, route.handler),
      public: () => undefined,
    },
    log: { warn: () => undefined, info: () => undefined, error: () => undefined },
  } as unknown as PluginContext;
  const provided = new Map<string, Record<string, (...a: unknown[]) => unknown>>();
  (ctx.services as unknown as { provide: unknown }).provide = (
    name: string,
    fns: Record<string, (...a: unknown[]) => unknown>,
  ) => void provided.set(name, fns);
  setupSportel(ctx, { now: () => clock });
  const chat = (body: Record<string, unknown>, ip = '198.51.100.7') =>
    routes.get('POST /chat')!({
      siteId: 's',
      body,
      headers: { host: 'faro.example' },
      ip,
      params: {},
      query: {},
    });
  return {
    chat,
    routes,
    storage,
    asked,
    filters,
    jobs,
    provided,
    setSettings: (s: Record<string, unknown>) => void (settings = s),
    setPro: (p: Record<string, unknown> | null) => void (pro = p),
    advance: (ms: number) => void (clock += ms),
  };
}

describe('a visitor’s question', () => {
  it('is answered from the site, as a visitors’ chat, and kept', async () => {
    const s = setUp();
    const res = await s.chat({ message: 'Siete aperti il lunedì?', locale: 'it', page: '/' });
    expect(res.status ?? 200).toBe(200);
    expect(res.body).toMatchObject({
      text: 'Il lunedì siamo chiusi, vedi [Orari](/orari).',
      sources: [{ title: 'Orari', url: '/orari' }],
      unanswered: false,
    });
    expect(s.asked[0]!.purpose).toBe('visitors');
    expect(s.asked[0]!.messages[0]!.content).toContain('Siamo chiusi il lunedì.');
    const id = res.body!.id as string;
    // The same conversation goes on.
    await s.chat({ id, message: 'e la domenica?', locale: 'it' });
    expect(s.asked[1]!.messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
    ]);
    const list = s.storage.get('conversations') as { id: string; questions: number }[];
    expect(list).toEqual([expect.objectContaining({ id, questions: 2 })]);
  });

  it('gets “contact the site” when the site does not say, with Pro’s hand-over', async () => {
    const s = setUp(() => NO_ANSWER);
    const res = await s.chat({ message: 'Avete il parcheggio?', locale: 'it' });
    expect(res.body).toMatchObject({
      text: 'Non ho questa risposta: ti prego di contattare il sito.',
      unanswered: true,
    });
    expect(res.body!.handoff).toBeUndefined();
    s.setPro({ retentionDays: 60, handoff: { label: 'Scrivici', url: '/contatti' } });
    const pro = await s.chat({ message: 'Avete il parcheggio?', locale: 'it' });
    expect(pro.body!.handoff).toEqual({ label: 'Scrivici', url: '/contatti' });
  });

  it('ends every answer with Pro’s closing line, with its button when asked', async () => {
    const s = setUp();
    const line = 'Vuoi un preventivo? Lasciaci il tuo contatto.';
    s.setPro({ handoff: { label: 'Contattaci', url: '/contatti' }, closing: line });
    const res = await s.chat({ message: 'Quando aprite?', locale: 'it' });
    expect(String(res.body!.text).endsWith(`\n\n${line}`)).toBe(true);
    expect(res.body!.handoff).toBeUndefined();
    s.setPro({
      handoff: { label: 'Contattaci', url: '/contatti' },
      closing: line,
      closingHandoff: true,
    });
    const again = await s.chat({ message: 'Quando aprite?', locale: 'it' });
    expect(String(again.body!.text).split(line).length).toBe(2);
    expect(again.body!.handoff).toEqual({ label: 'Contattaci', url: '/contatti' });
  });

  it('is refused politely when the AI fails, too long, or too fast', async () => {
    const s = setUp(() => new Error('quota'));
    const failed = await s.chat({ message: 'Ciao', locale: 'it' });
    expect(failed.status).toBe(503);
    expect(failed.body!.message).toContain('non è disponibile');
    expect((await s.chat({ message: '   ' })).status).toBe(400);
    const ok = setUp();
    for (let i = 0; i < 6; i++) await ok.chat({ message: `domanda ${i}` });
    expect((await ok.chat({ message: 'ancora' })).status).toBe(429);
    expect((await ok.chat({ message: 'da un altro' }, '203.0.113.9')).status ?? 200).toBe(200);
  });

  it('is not taken when the assistant is off', async () => {
    const s = setUp();
    s.setSettings({ enabled: false });
    expect((await s.chat({ message: 'Ciao' })).status).toBe(404);
    expect(
      await s.filters.get('render.html')!('<body></body>', { siteId: 's', locale: 'it' }),
    ).toBe('<body></body>');
  });
});

describe('conversations', () => {
  it('are deleted after two days, or Pro’s days', async () => {
    const s = setUp();
    await s.chat({ message: 'Siete aperti il lunedì?' });
    s.advance(25 * 60 * 60_000);
    await s.jobs.get('purge-conversations')!('s');
    expect((s.storage.get('conversations') as unknown[]).length).toBe(1);
    s.advance(24 * 60 * 60_000);
    await s.jobs.get('purge-conversations')!('s');
    expect(s.storage.get('conversations')).toEqual([]);
    expect([...s.storage.keys()].some((k) => k.startsWith('c:'))).toBe(false);

    const p = setUp();
    p.setPro({ retentionDays: 60 });
    await p.chat({ message: 'Siete aperti il lunedì?' });
    p.advance(10 * 24 * 60 * 60_000);
    await p.jobs.get('purge-conversations')!('s');
    expect((p.storage.get('conversations') as unknown[]).length).toBe(1);
  });
});

describe('the window', () => {
  it('is added to public pages, not in the editor, with an escaped configuration', async () => {
    const s = setUp();
    s.setSettings({ title: 'Chiedi "a noi"', color: '#ff0000' });
    const render = s.filters.get('render.html')!;
    const html = await render(
      '<html><head><meta property="og:site_name" content="Trattoria del Faro"></head><body><p>x</p></body></html>',
      { siteId: 's', locale: 'it', route: 'entry' },
    );
    expect(html).toContain('<div id="sportel" data-sportel="');
    expect(html).toContain('Chiedi \\&quot;a noi\\&quot;');
    expect(html).toContain('--sportel:#ff0000');
    expect(html).toContain('/sportel/widget.js?v=');
    expect(html.indexOf('id="sportel"')).toBeLessThan(html.indexOf('</body>'));
    expect(await render('<body></body>', { siteId: 's', locale: 'it', editorFrame: true })).toBe(
      '<body></body>',
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(s.storage.get('site-name')).toBe('Trattoria del Faro');
  });

  it('is called Assistant and the site’s name, in Sportel Pro’s colors', async () => {
    const s = setUp();
    s.setPro({ colors: { assistant: '#fef3c7', visitorText: '#000000', panel: 'red;x:1' } });
    const html = await s.filters.get('render.html')!(
      '<html><head><meta property="og:site_name" content="Cleitext"></head><body></body></html>',
      { siteId: 's', locale: 'it', route: 'entry' },
    );
    expect(html).toContain('Assistente Cleitext');
    expect(html).toContain('--sportel-visitor-ink:#000000;--sportel-bot:#fef3c7"');
    expect(html).not.toContain('red;x:1');
    expect(html).toContain('themed');
  });
});

describe('Sportel Pro’s tools', () => {
  it('are offered to the AI, run, and their result answers', async () => {
    let round = 0;
    const s = setUp((input) =>
      round++ === 0
        ? { tool: 'order_status', args: '{"number":"1042","email":"a@b.it"}' }
        : `L'ordine risulta: ${String(input.messages.at(-1)!.content)}`,
    );
    s.setPro({
      tools: [
        { type: 'function', function: { name: 'order_status', parameters: { type: 'object' } } },
      ],
      toolsGuide: 'order_status: the status of an order, by number and email.',
    });
    const res = await s.chat({ message: 'Dov’è il mio ordine 1042? a@b.it', locale: 'it' });
    expect(res.body).toMatchObject({
      text: 'L\'ordine risulta: order_status {"number":"1042","email":"a@b.it"}: spedito',
      unanswered: false,
    });
    expect(s.asked[0]!.tools?.map((t) => t.function.name)).toEqual([
      'search_site',
      'read_page',
      'order_status',
    ]);
    expect(s.asked[0]!.messages[0]!.content).toContain('order_status: the status of an order');
    expect(s.asked[1]!.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 't1' });
  });

  it('get the questions without an answer', async () => {
    const s = setUp(() => '[[NO_ANSWER]]');
    await s.chat({ message: 'Avete il parcheggio?', locale: 'it', page: '/contatti' });
    const unanswered = (await s.provided.get('sportel')!.unanswered!('s', '2026-12-01')) as {
      question: string;
      page: string;
    }[];
    expect(unanswered).toEqual([
      expect.objectContaining({ question: 'Avete il parcheggio?', page: '/contatti' }),
    ]);
  });
});

describe('searching by meaning', () => {
  it('lets the AI search again with its own words, and link what it found', async () => {
    let round = 0;
    const s = setUp((input) => {
      if (round++ === 0) return { tool: 'search_site', args: '{"query":"pesce scoglio linguine"}' };
      const found = String(input.messages.at(-1)!.content);
      return found.includes('/menu')
        ? 'Sì: per esempio le linguine allo scoglio, vedi il [Menù](/menu).'
        : '[[NO_ANSWER]]';
    });
    const res = await s.chat({ message: 'Fate cucina di mare?', locale: 'it' });
    expect(res.body).toMatchObject({
      text: 'Sì: per esempio le linguine allo scoglio, vedi il [Menù](/menu).',
      sources: [{ title: 'Menù', url: '/menu' }],
      unanswered: false,
    });
    expect(String(s.asked[0]!.messages[0]!.content)).toContain('search_site');
    expect(s.asked[1]!.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 't1' });
  });
});

describe('reading a whole page', () => {
  it('gives the AI the page it asks for, and lets it link it', async () => {
    let round = 0;
    const s = setUp((input) => {
      if (round++ === 0)
        return { tool: 'read_page', args: '{"url":"https://trattoria.test/menu"}' };
      const page = String(input.messages.at(-1)!.content);
      return page.includes('tiramisù')
        ? 'Sì, c’è il tiramisù: vedi il [Menù](/menu).'
        : '[[NO_ANSWER]]';
    });
    const res = await s.chat({ message: 'Avete dolci?', locale: 'it' });
    expect(res.body).toMatchObject({ sources: [{ url: '/menu' }], unanswered: false });
    expect(s.asked[0]!.tools?.map((t) => t.function.name)).toContain('read_page');
  });
});
