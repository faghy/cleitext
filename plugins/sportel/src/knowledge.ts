/**
 * What Sportel knows: the text of the site's published entries, cut into
 * passages and found again by the words of a visitor's question (BM25, the
 * ranking of search engines), without the plugin context.
 */

/** An entry as Sportel reads it. */
export interface Source {
  id: string;
  title: string;
  url: string;
  type: string;
  locale: string;
  text: string;
}

/** A piece of an entry, a few paragraphs long. */
export interface Passage {
  sourceId: string;
  title: string;
  url: string;
  locale: string;
  text: string;
}

/** Attributes that hold addresses, styles and ids, never text for people. */
const NOT_TEXT =
  /^(id|ref|key|url|href|src|srcset|link|links|image|images|media|mediaid|icon|class|classname|style|styles|css|color|colors|background|anchor|align|width|height|size|sizes|layout|type|tag|tagname|variant|template|lang|locale|target|rel|fontfamily|font|animation|position|ratio|aspectratio|provider|embed|svg|code|html)$/i;

/** HTML to plain text: tags out, entities of everyday text decoded. */
export function plainText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;/g, '’')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .trim();
}

/** Looks like words for people: letters and a space, not an address or a value. */
function wordy(value: string): boolean {
  const text = value.trim();
  if (text.length < 2 || text.length > 20_000) return false;
  if (/^(https?:|\/|#|data:|mailto:|tel:)/i.test(text)) return false;
  // One lowercase word is a setting (`large`, `alignfull`, `center`), not a text.
  if (!/\s/.test(text) && /^[a-z0-9_-]+$/.test(text)) return false;
  if (/^[\w-]+$/.test(text) && text.length > 24) return false;
  return /\p{L}/u.test(text);
}

/**
 * The text of a block document, whatever editor wrote it: the blocks' inline
 * content, then the strings of their attributes (Fresco, Prisma, tables,
 * buttons), HTML made plain.
 */
export function documentText(document: unknown): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const push = (value: string) => {
    const text = plainText(value);
    if (!text || seen.has(text)) return;
    seen.add(text);
    parts.push(text);
  };
  const inline = (nodes: unknown): string => {
    if (!Array.isArray(nodes)) return '';
    return nodes
      .map((node) => {
        if (!node || typeof node !== 'object') return '';
        const n = node as { text?: unknown; content?: unknown; children?: unknown };
        if (typeof n.text === 'string') return n.text;
        return inline(n.content ?? n.children);
      })
      .join('');
  };
  const attrs = (value: unknown, depth: number): void => {
    if (depth > 12 || value === null || value === undefined) return;
    if (typeof value === 'string') {
      if (wordy(value)) push(value);
      return;
    }
    if (Array.isArray(value)) {
      // Inline content inside an attribute (a table cell, a caption).
      if (value.some((v) => v && typeof v === 'object' && typeof v.text === 'string')) {
        const text = inline(value);
        if (text.trim()) push(text);
        return;
      }
      for (const item of value) attrs(item, depth + 1);
      return;
    }
    if (typeof value === 'object') {
      for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
        if (NOT_TEXT.test(key.replace(/[_-]/g, ''))) continue;
        attrs(inner, depth + 1);
      }
    }
  };
  const walk = (blocks: unknown, depth: number): void => {
    if (!Array.isArray(blocks) || depth > 40) return;
    for (const block of blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as { content?: unknown; attrs?: unknown; children?: unknown };
      const text = inline(b.content);
      if (text.trim()) push(text);
      attrs(b.attrs, 0);
      walk(b.children, depth + 1);
    }
  };
  walk((document as { blocks?: unknown } | null)?.blocks, 0);
  return parts.join('\n');
}

/** Cuts a text into passages of about `size` characters, at paragraph or sentence ends. */
export function passagesOf(source: Source, size = 900): Passage[] {
  const out: Passage[] = [];
  const paragraphs = source.text.split(/\n+/).filter((p) => p.trim());
  let current = '';
  const flush = () => {
    if (current.trim())
      out.push({
        sourceId: source.id,
        title: source.title,
        url: source.url,
        locale: source.locale,
        text: current.trim(),
      });
    current = '';
  };
  for (const paragraph of paragraphs) {
    if (paragraph.length > size) {
      flush();
      const sentences = paragraph.match(/[^.!?]+[.!?]*\s*/g) ?? [paragraph];
      for (const sentence of sentences) {
        if (current.length + sentence.length > size) flush();
        current += sentence;
      }
      flush();
      continue;
    }
    if (current.length + paragraph.length + 1 > size) flush();
    current += `${paragraph}\n`;
  }
  flush();
  // An entry with no text still answers "is there a page about…".
  if (out.length === 0)
    out.push({
      sourceId: source.id,
      title: source.title,
      url: source.url,
      locale: source.locale,
      text: '',
    });
  return out;
}

/** Words that carry no meaning of their own, in the languages of Cleitext's sites. */
const STOP = new Set(
  (
    'il lo la i gli le un uno una di a da in con su per tra fra e ed o ma se che chi cui non più come dove quando quanto quale quali è sono sei siamo siete ho hai ha abbiamo avete hanno del dello della dei degli delle al allo alla ai agli alle dal dallo dalla dai dagli dalle nel nello nella nei negli nelle sul sullo sulla sui sugli sulle mi ti ci vi si ne lo questo questa questi queste quello quella anche ancora già molto poco tutto tutti voi noi io tu lui lei loro mio tuo suo nostro vostro c è avete potete posso puoi può vorrei grazie ciao salve buongiorno buonasera ' +
    'the a an of to in on at for from by with and or but if is are was were be been being do does did have has had i you he she it we they me my your our their this that these those what which who whom how where when why can could would should will shall may might must not no yes please thanks hello hi ' +
    'el la los las un una de del al y o en con por para es son que como donde cuando ' +
    'der die das ein eine und oder mit von zu im ist sind wie wo wann ' +
    'le la les un une des du de et ou en avec pour est sont que comment où quand'
  ).split(/\s+/),
);

/** The words of a text, lowercase, without accents and stop words, Italian plurals folded. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

/** A light stem: the last vowel of Italian and Spanish words and the English plural off. */
function stem(word: string): string {
  if (/^\d+$/.test(word) || word.length <= 4) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  return word.replace(/(i|e|a|o|s)$/, '');
}

/** The passages of a site, searchable. */
export class KnowledgeIndex {
  private readonly passages: Passage[] = [];
  private readonly terms: Map<string, number>[] = [];
  private readonly lengths: number[] = [];
  private readonly df = new Map<string, number>();
  private average = 1;
  private readonly pages = new Map<string, Source>();

  constructor(sources: Source[], size = 900) {
    for (const source of sources) {
      if (!this.pages.has(source.url)) this.pages.set(source.url, source);
      for (const passage of passagesOf(source, size)) {
        // The title counts for each of its passages: "Orari" finds the hours.
        const tokens = words(`${passage.title} ${passage.title} ${passage.text}`);
        const counts = new Map<string, number>();
        for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
        for (const token of counts.keys()) this.df.set(token, (this.df.get(token) ?? 0) + 1);
        this.passages.push(passage);
        this.terms.push(counts);
        this.lengths.push(tokens.length);
      }
    }
    const total = this.lengths.reduce((sum, n) => sum + n, 0);
    this.average = this.passages.length ? Math.max(1, total / this.passages.length) : 1;
  }

  get size(): number {
    return this.passages.length;
  }

  /** A whole page by its address (with or without the site's origin), or null. */
  page(url: string): Source | null {
    const path = url.trim().replace(/^https?:\/\/[^/]+/i, '') || '/';
    return (
      this.pages.get(url.trim()) ??
      this.pages.get(path) ??
      this.pages.get(path.replace(/\/+$/, '')) ??
      this.pages.get(`${path.replace(/\/+$/, '')}/`) ??
      null
    );
  }

  /**
   * The passages that best match a question, best first, at most `limit`,
   * in the visitor's language first when the site has several.
   */
  search(question: string, limit = 5, locale?: string): Passage[] {
    const query = [...new Set(words(question))];
    if (query.length === 0) return [];
    const n = this.passages.length;
    const k1 = 1.2;
    const b = 0.75;
    const scored: { index: number; score: number }[] = [];
    for (let i = 0; i < n; i++) {
      const counts = this.terms[i]!;
      let score = 0;
      for (const term of query) {
        const tf = counts.get(term);
        if (!tf) continue;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        score +=
          idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * this.lengths[i]!) / this.average)));
      }
      if (score <= 0) continue;
      if (locale && this.passages[i]!.locale === locale) score *= 1.3;
      scored.push({ index: i, score });
    }
    scored.sort((x, y) => y.score - x.score);
    return scored.slice(0, limit).map((s) => this.passages[s.index]!);
  }
}
