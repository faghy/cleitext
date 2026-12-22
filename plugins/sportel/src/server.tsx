/**
 * Sportel: an AI assistant that answers the visitors of the site from its own
 * published pages, posts and products, with links to them. When the site
 * does not say, it tells the visitor to contact the site. Conversations are
 * kept two days (Sportel Pro: longer, a hand-over to a person, actions).
 */
import { randomBytes } from 'node:crypto';
import {
  type AiChatMessage,
  type AiChatTool,
  definePlugin,
  type FieldDefinition,
  type PluginEntry,
  type PluginContext,
  type RouteRequest,
  type RouteResponse,
} from '@cleitext/plugin-sdk';
import {
  chatMessages,
  cleanAnswer,
  fallbackFor,
  guessLanguage,
  MAX_QUESTION,
  MAX_QUESTIONS,
  READ_TOOL,
  SEARCH_TOOL,
  searchText,
  sourcesText,
  type Turn,
} from './answer';
import WIDGET_CSS from './assets/widget.css.txt';
import WIDGET_JS from './assets/widget.js.txt';
import { documentText, KnowledgeIndex, type Source } from './knowledge';

const SLUG = 'sportel';
const VERSION = '1.3.2';
const ASSETS = `/${SLUG}`;
/** Content types read for the answers. */
const TYPES = ['page', 'article', 'product'];
/** The index is read again after this long, or at once after a change. */
const INDEX_MS = 30 * 60_000;
/** Conversations kept (Sportel Pro may keep them longer). */
const FREE_RETENTION_DAYS = 2;
/** Conversations listed in the admin at most. */
const MAX_LISTED = 2000;
const LIST_KEY = 'conversations';
const SITE_NAME_KEY = 'site-name';

/** A conversation as stored, under `c:<id>`. */
export interface Conversation {
  id: string;
  startedAt: string;
  updatedAt: string;
  locale: string;
  /** The page it started on. */
  page: string;
  turns: Turn[];
}

/** A line of the admin's list. */
export interface ConversationSummary {
  id: string;
  startedAt: string;
  updatedAt: string;
  questions: number;
  unanswered: number;
  first: string;
}

/**
 * What Sportel Pro adds, through the service `sportel.pro`: a longer keeping
 * and a hand-over to a person (a form or WhatsApp), shown under answers the
 * site does not have.
 */
export interface ProService {
  options(siteId: string): Promise<ProOptions>;
  /**
   * Runs one of the tools of `options().tools` (1.1): its answer for the AI,
   * as text. The visitor's conversation id comes along, never more powers
   * than the visitor has (an order needs its number and email).
   */
  runTool?(siteId: string, name: string, args: string, conversationId: string): Promise<string>;
}

export interface ProOptions {
  retentionDays?: number;
  handoff?: { label: string; url: string } | null;
  /** The window's colors (1.2), hex: Sportel Pro's. */
  colors?: Partial<Record<ColorName, string>>;
  /** More owner notes (1.1), e.g. Sportel Pro's answers to frequent questions. */
  notes?: string;
  /** Tools the AI may call (1.1), in the chat completions format. */
  tools?: AiChatTool[];
  /** A line added to the instructions about the tools. */
  toolsGuide?: string;
  /**
   * The closing line of every answer (1.4), e.g. Sportel Pro's invitation to
   * leave a contact; with `closingHandoff` its button comes along each time.
   */
  closing?: string;
  closingHandoff?: boolean;
}

/** The window's colors a Pro may set, and the CSS variable of each. */
const COLOR_VARS = {
  main: '--sportel',
  mainText: '--sportel-ink',
  panel: '--sportel-panel',
  panelText: '--sportel-panel-ink',
  visitor: '--sportel-visitor',
  visitorText: '--sportel-visitor-ink',
  assistant: '--sportel-bot',
  assistantText: '--sportel-bot-ink',
  link: '--sportel-link',
} as const;
export type ColorName = keyof typeof COLOR_VARS;

/** The style of the window: the free color, then the Pro's, hex only. */
export function colorStyle(
  color: string,
  colors: Partial<Record<string, unknown>> | undefined,
): { style: string; themed: boolean } {
  const vars = [`--sportel:${color}`];
  let themed = false;
  for (const [name, cssVar] of Object.entries(COLOR_VARS)) {
    const value = colors?.[name];
    if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) continue;
    vars.push(`${cssVar}:${value}`);
    if (name !== 'main' && name !== 'mainText') themed = true;
  }
  return { style: vars.join(';'), themed };
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Entries of one type read for the index, at most. */
const MAX_ENTRIES = 2000;
/** Rounds with tools for one question at most. */
const TOOL_ROUNDS = 6;
/** New searches (search_site) and whole pages (read_page) for one question at most. */
const MAX_SEARCHES = 4;
const MAX_READS = 3;
/** The longest answer, in tokens. */
const ANSWER_TOKENS = 1000;

const SETTINGS_FIELDS: FieldDefinition[] = [
  {
    name: 'enabled',
    type: 'boolean',
    default: true,
    label: { en: 'Show the assistant on the site', it: 'Mostra l’assistente sul sito' },
  },
  {
    name: 'title',
    type: 'text',
    maxLength: 40,
    label: { en: 'Name of the assistant', it: 'Nome dell’assistente' },
    help: {
      en: 'e.g. "Ask us". Default: Assistant and the name of the site.',
      it: 'Es. "Chiedi a noi". Predefinito: Assistente e il nome del sito.',
    },
  },
  {
    name: 'welcome',
    type: 'text',
    multiline: true,
    maxLength: 300,
    label: { en: 'Welcome message', it: 'Messaggio di benvenuto' },
    help: {
      en: 'The first message in the window. Default: "Hello! Ask me about this site."',
      it: 'Il primo messaggio nella finestra. Predefinito: "Ciao! Chiedimi pure di questo sito."',
    },
  },
  {
    name: 'notes',
    type: 'text',
    multiline: true,
    maxLength: 4000,
    label: { en: 'What the assistant should know', it: 'Cosa deve sapere l’assistente' },
    help: {
      en: 'Facts that are not in the pages, e.g. opening hours, areas you deliver to. The assistant answers only from your pages and these notes.',
      it: 'Fatti che non sono nelle pagine, es. orari, zone di consegna. L’assistente risponde solo dalle tue pagine e da queste note.',
    },
  },
  {
    name: 'position',
    type: 'select',
    label: { en: 'Position', it: 'Posizione' },
    options: [
      { value: 'right', label: { en: 'Bottom right', it: 'In basso a destra' } },
      { value: 'left', label: { en: 'Bottom left', it: 'In basso a sinistra' } },
    ],
    default: 'right',
  },
  {
    name: 'color',
    type: 'text',
    maxLength: 7,
    default: '#1d4ed8',
    label: { en: 'Color', it: 'Colore' },
    help: { en: 'A hex color, e.g. #1d4ed8.', it: 'Un colore esadecimale, es. #1d4ed8.' },
  },
];

interface Settings {
  enabled: boolean;
  title: string;
  welcome: string;
  notes: string;
  position: 'right' | 'left';
  color: string;
}

const str = (value: unknown, fallback = '') =>
  typeof value === 'string' && value.trim() ? value.trim() : fallback;

async function settingsOf(ctx: PluginContext, siteId: string): Promise<Settings> {
  const s = await ctx.settings.get(siteId);
  const color = str(s.color, '#1d4ed8');
  return {
    enabled: s.enabled !== false,
    title: str(s.title).slice(0, 40),
    welcome: str(s.welcome).slice(0, 300),
    notes: str(s.notes).slice(0, 4000),
    position: s.position === 'left' ? 'left' : 'right',
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#1d4ed8',
  };
}

/** Requests from one address in a span of time. */
class Window {
  private readonly hits = new Map<string, number[]>();
  constructor(private readonly spanMs: number) {}
  take(key: string, limit: number, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.spanMs);
    if (recent.length >= limit) return false;
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 20_000) this.hits.clear();
    return true;
  }
}

const escapeAttr = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The labels of the window in the page's language. */
function labels(locale: string, settings: Settings, siteName = '') {
  const it = locale.startsWith('it');
  return {
    title: settings.title || `${it ? 'Assistente' : 'Assistant'} ${siteName}`.trim().slice(0, 80),
    welcome:
      settings.welcome ||
      (it ? 'Ciao! Chiedimi pure di questo sito.' : 'Hello! Ask me about this site.'),
    open: it ? 'Fai una domanda' : 'Ask a question',
    close: it ? 'Chiudi' : 'Close',
    send: it ? 'Invia' : 'Send',
    placeholder: it ? 'Scrivi la tua domanda…' : 'Write your question…',
    disclosure: it
      ? 'Risponde un’intelligenza artificiale, solo con i testi di questo sito. Può sbagliare: per le cose importanti contatta il sito.'
      : 'An artificial intelligence answers, only from this site’s texts. It can be wrong: for important matters, contact the site.',
    thinking: it ? 'Sto cercando nel sito…' : 'Looking through the site…',
    error: it
      ? 'L’assistente non è disponibile in questo momento: ti prego di contattare il sito.'
      : 'The assistant is not available right now: please contact the site.',
    sources: it ? 'Fonti' : 'Sources',
    limit: it
      ? 'Hai fatto molte domande: per continuare, contatta il sito.'
      : 'You asked many questions: to go on, please contact the site.',
  };
}

export function setupSportel(ctx: PluginContext, options: { now?: () => number } = {}) {
  const now = options.now ?? Date.now;
  const indexes = new Map<string, { index: KnowledgeIndex; at: number; stale: boolean }>();
  const building = new Map<string, Promise<KnowledgeIndex>>();
  const perMinute = new Window(60_000);
  const perDay = new Window(24 * 60 * 60_000);
  /** Writes of the list of conversations, one after the other per site. */
  const writes = new Map<string, Promise<unknown>>();

  ctx.settings.define(SETTINGS_FIELDS, { title: { en: 'Sportel', it: 'Sportel' } });

  // ---- What the assistant knows ------------------------------------------------------

  async function build(siteId: string): Promise<KnowledgeIndex> {
    const sources: Source[] = [];
    for (const type of TYPES) {
      // A type the site does not have: none.
      // A page of 200 at a time (offset, plugin API 1.86), up to MAX_ENTRIES of
      // a type. Older cores ignore offset and give the first page again: stop.
      const byId = new Map<string, PluginEntry>();
      for (let offset = 0; offset < MAX_ENTRIES; offset += 200) {
        const page = await ctx.content
          .find(siteId, { type, limit: 200, offset, withDocument: true })
          .catch(() => [] as PluginEntry[]);
        const fresh = page.filter((e) => !byId.has(e.id));
        for (const e of fresh) byId.set(e.id, e);
        if (page.length < 200 || fresh.length === 0) break;
      }
      const entries = [...byId.values()];
      for (const entry of entries) {
        const text = [entry.excerpt ?? '', documentText(entry.document)].filter(Boolean).join('\n');
        sources.push({
          id: entry.id,
          title: entry.title,
          url: entry.url,
          type: entry.type,
          locale: entry.locale,
          text,
        });
      }
    }
    return new KnowledgeIndex(sources);
  }

  async function indexOf(siteId: string): Promise<KnowledgeIndex> {
    const cached = indexes.get(siteId);
    if (cached && !cached.stale && now() - cached.at < INDEX_MS) return cached.index;
    let pending = building.get(siteId);
    if (!pending) {
      pending = build(siteId)
        .then((index) => {
          indexes.set(siteId, { index, at: now(), stale: false });
          return index;
        })
        .finally(() => building.delete(siteId));
      building.set(siteId, pending);
    }
    // A stale index answers while the new one is read.
    return cached ? cached.index : pending;
  }

  const stale = (siteId: string) => {
    const cached = indexes.get(siteId);
    if (cached) cached.stale = true;
  };
  ctx.hooks.on('entry.published', (_e, { siteId }) => stale(siteId));
  ctx.hooks.on('entry.deleted', (_e, { siteId }) => stale(siteId));

  // ---- Conversations -----------------------------------------------------------------

  async function proService(siteId: string): Promise<ProService | null> {
    try {
      return (await ctx.services?.use<ProService & Record<string, never>>(
        siteId,
        'sportel.pro',
      )) as ProService | null;
    } catch {
      return null;
    }
  }

  // Sportel Pro's options for page views: a minute at most, not asked on each page.
  const proPages = new Map<string, { at: number; options: ProOptions }>();
  async function proForPage(siteId: string): Promise<ProOptions> {
    const cached = proPages.get(siteId);
    if (cached && now() - cached.at < 60_000) return cached.options;
    const options = await pro(siteId);
    proPages.set(siteId, { at: now(), options });
    return options;
  }

  async function pro(siteId: string): Promise<ProOptions> {
    try {
      return (await (await proService(siteId))?.options(siteId)) ?? {};
    } catch {
      return {};
    }
  }

  function retentionOf(options: { retentionDays?: number }): number {
    const days = Number(options.retentionDays);
    return Number.isFinite(days) && days >= 1 && days <= 365 ? days : FREE_RETENTION_DAYS;
  }

  function serial<T>(siteId: string, task: () => Promise<T>): Promise<T> {
    const previous = writes.get(siteId) ?? Promise.resolve();
    const next = previous.then(task, task);
    writes.set(
      siteId,
      next.catch(() => undefined),
    );
    return next;
  }

  async function listOf(siteId: string): Promise<ConversationSummary[]> {
    return (await ctx.storage.get<ConversationSummary[]>(siteId, LIST_KEY)) ?? [];
  }

  function summaryOf(conversation: Conversation): ConversationSummary {
    const questions = conversation.turns.filter((t) => t.role === 'visitor');
    return {
      id: conversation.id,
      startedAt: conversation.startedAt,
      updatedAt: conversation.updatedAt,
      questions: questions.length,
      unanswered: conversation.turns.filter((t) => t.unanswered).length,
      first: questions[0]?.text.slice(0, 160) ?? '',
    };
  }

  async function save(siteId: string, conversation: Conversation) {
    await ctx.storage.set(siteId, `c:${conversation.id}`, conversation);
    await serial(siteId, async () => {
      const list = (await listOf(siteId)).filter((c) => c.id !== conversation.id);
      list.unshift(summaryOf(conversation));
      const dropped = list.splice(MAX_LISTED);
      await ctx.storage.set(siteId, LIST_KEY, list);
      for (const old of dropped) await ctx.storage.delete(siteId, `c:${old.id}`);
    });
  }

  /** Conversations older than the keeping time, deleted. */
  async function purge(siteId: string) {
    const days = retentionOf(await pro(siteId));
    const limit = now() - days * 24 * 60 * 60_000;
    await serial(siteId, async () => {
      const list = await listOf(siteId);
      const keep = list.filter((c) => Date.parse(c.updatedAt) >= limit);
      if (keep.length === list.length) return;
      for (const old of list) {
        if (Date.parse(old.updatedAt) < limit) await ctx.storage.delete(siteId, `c:${old.id}`);
      }
      await ctx.storage.set(siteId, LIST_KEY, keep);
    });
  }
  ctx.schedule?.every('purge-conversations', 60, (siteId) => purge(siteId));

  // ---- The visitors' questions -------------------------------------------------------

  async function siteNameOf(siteId: string, request: RouteRequest): Promise<string> {
    const saved = await ctx.storage.get<string>(siteId, SITE_NAME_KEY);
    return saved || request.headers.host || 'this site';
  }

  async function ask(request: RouteRequest): Promise<RouteResponse> {
    const siteId = request.siteId;
    const settings = await settingsOf(ctx, siteId);
    const body = (request.body ?? {}) as Record<string, unknown>;
    const pageLocale = str(body.locale, 'en').slice(0, 10);
    const ui = labels(pageLocale, settings);
    if (!settings.enabled) return { status: 404, body: { error: 'off' } };
    const question = str(body.message).replace(/\s+/g, ' ').slice(0, MAX_QUESTION);
    if (!question) return { status: 400, body: { error: 'empty' } };
    const ip = request.ip || '?';
    if (!perMinute.take(`${siteId}|${ip}`, 6, now()) || !perDay.take(`${siteId}|${ip}`, 60, now()))
      return { status: 429, body: { error: 'rate_limited', message: ui.limit } };

    const id = typeof body.id === 'string' && /^[a-f0-9]{24}$/.test(body.id) ? body.id : null;
    const saved = id ? await ctx.storage.get<Conversation>(siteId, `c:${id}`) : null;
    const stamp = new Date(now()).toISOString();
    const conversation: Conversation = saved ?? {
      id: randomBytes(12).toString('hex'),
      startedAt: stamp,
      updatedAt: stamp,
      locale: pageLocale,
      page: str(body.page).slice(0, 300),
      turns: [],
    };
    if (conversation.turns.filter((t) => t.role === 'visitor').length >= MAX_QUESTIONS)
      return { status: 429, body: { error: 'too_many', message: ui.limit, id: conversation.id } };

    const language = guessLanguage(question) ?? pageLocale.slice(0, 2);
    const index = await indexOf(siteId);
    const passages = index.search(searchText(conversation.turns, question), 6, pageLocale);
    const options = await pro(siteId);
    const setup = {
      siteName: await siteNameOf(siteId, request),
      locale: pageLocale,
      notes: [settings.notes, String(options.notes ?? '').slice(0, 8000)]
        .filter(Boolean)
        .join('\n\n'),
    };

    let answer: ReturnType<typeof cleanAnswer>;
    try {
      const chat = ctx.ai.chat;
      if (!chat) throw new Error('no ai');
      const proTools = (options.tools ?? [])
        .filter((t) => ![SEARCH_TOOL, READ_TOOL].some((o) => o.function.name === t?.function?.name))
        .slice(0, 15);
      const service = proTools.length ? await proService(siteId) : null;
      const tools: AiChatTool[] = [SEARCH_TOOL, READ_TOOL, ...(service?.runTool ? proTools : [])];
      const messages: AiChatMessage[] = chatMessages(
        setup,
        passages,
        conversation.turns,
        question,
        true,
      );
      if (tools.length > 2 && options.toolsGuide)
        messages[0]!.content += `\n\nTOOLS (their results are facts of the site too):\n${options.toolsGuide.slice(0, 2000)}`;
      let result = await chat(siteId, {
        messages,
        tools,
        maxTokens: ANSWER_TOKENS,
        purpose: 'visitors',
      });
      // The AI searches again with its own words (search_site), or uses
      // Sportel Pro's tools (an order's status…): run, then asked again.
      let usedTool = false;
      let searches = 0;
      let reads = 0;
      for (let round = 0; round < TOOL_ROUNDS && result.message.tool_calls?.length; round++) {
        messages.push(result.message);
        for (const call of result.message.tool_calls.slice(0, 4)) {
          let output: string;
          if (call.function.name === SEARCH_TOOL.function.name) {
            let query = '';
            try {
              query = String(
                (JSON.parse(call.function.arguments) as { query?: unknown }).query ?? '',
              );
            } catch {
              // No words: nothing found.
            }
            const seen = new Set(passages.map((p) => `${p.url}\n${p.text.slice(0, 80)}`));
            const found =
              searches++ < MAX_SEARCHES && query.trim()
                ? index
                    .search(query.slice(0, 200), 8, pageLocale)
                    .filter((p) => !seen.has(`${p.url}\n${p.text.slice(0, 80)}`))
                    .slice(0, 4)
                : [];
            output = found.length
              ? sourcesText(found, passages.length + 1)
              : 'Nothing more found on the site for these words.';
            passages.push(...found);
            messages.push({ role: 'tool', tool_call_id: call.id, content: output });
            continue;
          }
          if (call.function.name === READ_TOOL.function.name) {
            let url = '';
            try {
              url = String((JSON.parse(call.function.arguments) as { url?: unknown }).url ?? '');
            } catch {
              // No address: no page.
            }
            const page = reads++ < MAX_READS && url ? index.page(url.slice(0, 500)) : null;
            if (page) {
              passages.push({
                sourceId: page.id,
                title: page.title,
                url: page.url,
                locale: page.locale,
                text: page.text.slice(0, 1800),
              });
              output = `${page.title}\nURL: ${page.url}\n${page.text.slice(0, 8000)}`;
            } else output = 'No such page on this site (use a URL given in the site texts).';
            messages.push({ role: 'tool', tool_call_id: call.id, content: output });
            continue;
          }
          if (!service?.runTool) {
            messages.push({ role: 'tool', tool_call_id: call.id, content: 'Unknown tool.' });
            continue;
          }
          try {
            output = String(
              await service.runTool(
                siteId,
                call.function.name,
                call.function.arguments,
                conversation.id,
              ),
            ).slice(0, 6000);
            usedTool = true;
          } catch (error) {
            output = `Error: ${String((error as Error).message ?? error).slice(0, 300)}`;
          }
          messages.push({ role: 'tool', tool_call_id: call.id, content: output });
        }
        result = await chat(siteId, {
          messages,
          ...(round + 1 < TOOL_ROUNDS ? { tools } : { toolChoice: 'none' as const, tools }),
          maxTokens: ANSWER_TOKENS,
          purpose: 'visitors',
        });
      }
      answer = cleanAnswer(
        result.message.content,
        passages,
        language,
        usedTool,
        result.finishReason === 'length',
      );
    } catch (error) {
      ctx.log.warn(
        `sportel: no answer (${String((error as Error).message ?? error).slice(0, 120)})`,
      );
      return {
        status: 503,
        body: { error: 'unavailable', message: ui.error, id: conversation.id },
      };
    }

    // The owner's closing line, always last (Sportel Pro's invitation to leave a contact).
    const closing = typeof options.closing === 'string' ? options.closing.trim().slice(0, 300) : '';
    if (closing && !answer.text.trimEnd().endsWith(closing))
      answer = { ...answer, text: `${answer.text.trimEnd()}\n\n${closing}` };
    const withHandoff = answer.unanswered || (closing !== '' && options.closingHandoff === true);

    conversation.turns.push({ role: 'visitor', text: question, at: stamp });
    conversation.turns.push({
      role: 'assistant',
      text: answer.text,
      at: new Date(now()).toISOString(),
      ...(answer.sources.length ? { sources: answer.sources } : {}),
      ...(answer.unanswered ? { unanswered: true } : {}),
    });
    conversation.updatedAt = new Date(now()).toISOString();
    await save(siteId, conversation);
    return {
      body: {
        id: conversation.id,
        text: answer.text,
        sources: answer.sources,
        unanswered: answer.unanswered,
        ...(withHandoff && options.handoff ? { handoff: options.handoff } : {}),
      },
    };
  }

  ctx.routes.api({ method: 'POST', path: '/chat', public: true, timeout: 'job', handler: ask });

  // For Sportel Pro (1.1): the questions the site could not answer since a time.
  ctx.services?.provide('sportel', {
    unanswered: async (siteId: unknown, since: unknown) => {
      if (typeof siteId !== 'string') return [];
      const from = Date.parse(String(since ?? '')) || 0;
      const out: { question: string; at: string; page: string; conversationId: string }[] = [];
      for (const summary of await listOf(siteId)) {
        if (Date.parse(summary.updatedAt) < from || summary.unanswered === 0) continue;
        const conversation = await ctx.storage.get<Conversation>(siteId, `c:${summary.id}`);
        conversation?.turns.forEach((turn, i) => {
          const asked = conversation.turns[i - 1];
          if (turn.unanswered && asked?.role === 'visitor' && Date.parse(asked.at) >= from)
            out.push({
              question: asked.text,
              at: asked.at,
              page: conversation.page,
              conversationId: conversation.id,
            });
        });
        if (out.length >= 500) break;
      }
      return out;
    },
  });

  // ---- The window on the site ----------------------------------------------------------

  const asset = (body: string, contentType: string) => () =>
    Promise.resolve({
      body,
      contentType,
      headers: { 'cache-control': 'public, max-age=31536000, immutable' },
    });
  ctx.routes.public({
    method: 'GET',
    path: `${ASSETS}/widget.js`,
    handler: asset(WIDGET_JS, 'text/javascript; charset=utf-8'),
  });
  ctx.routes.public({
    method: 'GET',
    path: `${ASSETS}/widget.css`,
    handler: asset(WIDGET_CSS, 'text/css; charset=utf-8'),
  });

  ctx.hooks.filter('render.html', async (html, context) => {
    if (context.editorFrame || context.route === 'maintenance') return html;
    // The site's name, for the assistant's first sentence.
    const name = /<meta[^>]+property="og:site_name"[^>]+content="([^"]{1,120})"/i.exec(html)?.[1];
    if (name) {
      void ctx.storage
        .get<string>(context.siteId, SITE_NAME_KEY)
        .then((saved) =>
          saved === name ? undefined : ctx.storage.set(context.siteId, SITE_NAME_KEY, name),
        )
        .catch(() => undefined);
    }
    const settings = await settingsOf(ctx, context.siteId);
    if (!settings.enabled) return html;
    const siteName =
      name ??
      (await ctx.storage.get<string>(context.siteId, SITE_NAME_KEY).catch(() => null)) ??
      '';
    const ui = labels(context.locale, settings, unescapeHtml(siteName));
    const colors = colorStyle(settings.color, (await proForPage(context.siteId)).colors);
    const data = {
      api: `/api/v1/ext/${SLUG}/chat`,
      locale: context.locale,
      position: settings.position,
      ...(colors.themed ? { themed: true } : {}),
      ...ui,
    };
    const tag =
      `<div id="sportel" data-sportel="${escapeAttr(JSON.stringify(data))}" style="${colors.style}"></div>` +
      `<link rel="stylesheet" href="${ASSETS}/widget.css?v=${VERSION}">` +
      `<script src="${ASSETS}/widget.js?v=${VERSION}" defer></script>`;
    return html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${tag}</body>`);
  });

  // ---- The admin ---------------------------------------------------------------------

  ctx.routes.api({
    method: 'GET',
    path: '/conversations',
    capability: 'manage_settings',
    handler: async (request) => {
      const options = await pro(request.siteId);
      const list = await listOf(request.siteId);
      const day = new Date(now()).toISOString().slice(0, 10);
      const todays = list.filter((c) => c.updatedAt.startsWith(day));
      return {
        body: {
          retentionDays: retentionOf(options),
          pro: Object.keys(options).length > 0,
          indexed: (await indexOf(request.siteId)).size,
          today: {
            conversations: todays.length,
            questions: todays.reduce((n, c) => n + c.questions, 0),
            unanswered: todays.reduce((n, c) => n + c.unanswered, 0),
          },
          conversations: list.slice(0, 200),
        },
      };
    },
  });

  ctx.routes.api({
    method: 'GET',
    path: '/conversations/:id',
    capability: 'manage_settings',
    handler: async (request) => {
      const id = request.params.id ?? '';
      const conversation = /^[a-f0-9]{24}$/.test(id)
        ? await ctx.storage.get<Conversation>(request.siteId, `c:${id}`)
        : null;
      return conversation
        ? { body: conversation }
        : { status: 404, body: { detail: 'Not found.' } };
    },
  });

  ctx.routes.api({
    method: 'DELETE',
    path: '/conversations/:id',
    capability: 'manage_settings',
    handler: async (request) => {
      const id = request.params.id ?? '';
      if (!/^[a-f0-9]{24}$/.test(id)) return { status: 404, body: { detail: 'Not found.' } };
      await ctx.storage.delete(request.siteId, `c:${id}`);
      await serial(request.siteId, async () => {
        const list = (await listOf(request.siteId)).filter((c) => c.id !== id);
        await ctx.storage.set(request.siteId, LIST_KEY, list);
      });
      return { status: 204 };
    },
  });

  return { indexOf, purge, fallbackFor };
}

export default definePlugin({
  setup(ctx: PluginContext) {
    setupSportel(ctx);
  },
});
