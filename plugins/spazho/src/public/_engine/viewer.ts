/**
 * The Spazho viewer: mounts a space over the page that already lists its
 * contents in HTML. Hotspots and passages are real buttons over the canvas
 * (Tab, Enter, screen readers); the panel is a dialog with a real link; the
 * address follows the viewpoint; «reduce motion» makes every move instant.
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */
import {
  hotspotsFrom,
  textIn,
  yawPitch,
  type Hotspot,
  type Space,
  type Vec3,
  type Viewpoint,
} from '../../format/space.ts';
import type { Cue } from '../../captions.ts';
import { parseGlb } from './gltf.ts';
import { cross, easeInOut, lerp, lerpYaw, project } from './math.ts';
import { linearColor, Renderer, type Camera } from './renderer.ts';
import { layoutPage, pagePicture, titlePicture, type Para } from './page.ts';

/** A target resolved by the server: what the panel shows. */
export interface Resolved {
  title: string;
  excerpt?: string;
  image?: string;
  url: string;
  /** Short word on the button, e.g. «Prenota». */
  action?: string;
  external?: boolean;
  /** The page's text, read in the scene on the hotspot's `read` surface (0.4.0). */
  body?: Para[];
  /** A second button (Spazho Pro, 0.5.0): «Add to cart», «Book»… */
  cta?: { label: string; href: string; external?: boolean };
}

export interface ViewerOptions {
  space: Space;
  /** Where the space's relative files are (the pack folder), ending with `/`. */
  baseUrl: string;
  /** Targets resolved by the server, by hotspot id. Hotspots missing here are not shown. */
  resolved: Record<string, Resolved>;
  locale: string;
  /** For the screen slot when it has no picture: the site's name and motto. */
  site?: { name: string; tagline?: string; accent?: string };
  /** What the site is, in a few lines: on the screen, and read to screen readers on arrival (0.2.0). */
  intro?: string;
  /** The video slot the remote plays, and its captions (read to screen readers). */
  video?: { slot: string; cues?: Cue[] };
  /** Address of the space; the viewer writes `<base>/<viewpoint>` and `#<hotspot>`. Missing: the address is left alone. */
  addressBase?: string;
  /** Called when the visitor leaves for the classic site. */
  onExit?: () => void;
  /** The floor plan, to see the place from above and move (Spazho Pro, 0.5.0). */
  plan?: boolean;
  /** Where to send the visitor's steps, without cookie or id (Spazho Pro, 0.5.0). */
  track?: string;
  /** Interface words, in the visitor's language. */
  words?: Partial<typeof WORDS_IT>;
}

const WORDS_IT = {
  scene: 'Vista 3D. Trascina o usa le frecce per guardarti intorno.',
  goTo: 'Vai a',
  open: 'Apri la pagina',
  openLink: 'Apri il link',
  close: 'Chiudi',
  classic: 'Sito classico',
  places: 'Luoghi',
  loading: 'Caricamento dello spazio…',
  failed: 'Lo spazio 3D non si è caricato. Il sito classico funziona come sempre.',
  watch: 'Guarda il video',
  play: '▶ Play',
  pause: '❚❚ Pausa',
  resume: '▶ Riprendi',
  leaveVideo: 'Esci dal video',
  prev: 'Indietro',
  next: 'Avanti',
  page: 'Pagina',
  of: 'di',
  read: 'Leggi',
  plan: 'Pianta',
  planTitle: 'Pianta del luogo: scegli dove andare',
  here: 'Sei qui',
};

const STYLE = `
.spazho-stage{position:fixed;inset:0;z-index:2147483000;background:#0f1312;color:#eef3f1;font:15px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden;touch-action:none}
.spazho-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;outline:none}
.spazho-stage canvas:focus-visible{box-shadow:inset 0 0 0 3px #4cbcae}
.spazho-stage button{font:inherit;cursor:pointer}
.spazho-top{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;gap:12px;padding:12px 16px;background:linear-gradient(#0f1312e6,#0f131200);pointer-events:none}
.spazho-top>*{pointer-events:auto}
.spazho-title{font-weight:700;font-size:17px;margin:0;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spazho-exit{background:#f6f4ef;color:#0f1312;border:0;border-radius:999px;padding:9px 16px;font-weight:600}
.spazho-hs{position:absolute;left:0;top:0;display:flex;align-items:center;gap:8px;background:none;border:0;color:inherit;padding:0;will-change:transform}
.spazho-hs .d{width:26px;height:26px;border-radius:50%;background:var(--spazho-accent,#4cbcae);box-shadow:0 0 0 6px color-mix(in srgb,var(--spazho-accent,#4cbcae) 25%,transparent),0 0 16px var(--spazho-accent,#4cbcae);flex:none}
.spazho-hs .l{background:#0f1312d9;border:1px solid color-mix(in srgb,var(--spazho-accent,#4cbcae) 60%,transparent);border-radius:8px;padding:6px 10px;font-weight:600;white-space:nowrap}
.spazho-hs:hover .l,.spazho-hs:focus-visible .l,.spazho-hs[aria-expanded=true] .l{background:var(--spazho-accent,#4cbcae);color:#0f1312}
.spazho-hs:focus-visible{outline:none}
.spazho-hs:focus-visible .d{outline:3px solid #fff;outline-offset:3px}
.spazho-go{position:absolute;left:0;top:0;background:#0f1312cc;color:#eef3f1;border:1px dashed #eef3f199;border-radius:999px;padding:6px 12px;font-weight:600;white-space:nowrap}
.spazho-go:focus-visible,.spazho-nav button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.spazho-nav{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:8px;align-items:center;background:#0f1312d9;border:1px solid #ffffff22;border-radius:999px;padding:6px 8px 6px 14px;max-width:calc(100% - 24px);overflow-x:auto}
.spazho-nav span{opacity:.75;white-space:nowrap}
.spazho-nav button{background:transparent;color:inherit;border:1px solid #ffffff44;border-radius:999px;padding:6px 12px;white-space:nowrap}
.spazho-nav button[aria-current=true]{background:#eef3f1;color:#0f1312;border-color:#eef3f1}
.spazho-panel{position:absolute;right:16px;bottom:72px;width:min(340px,calc(100% - 32px));background:#f6f4ef;color:#0f1312;border-radius:14px;padding:16px 18px;box-shadow:0 10px 40px #0009;border-top:4px solid var(--spazho-warm,#c25a2c)}
.spazho-panel[hidden]{display:none}
.spazho-panel img{width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:8px;margin-bottom:10px;background:#ddd}
.spazho-panel h2{margin:0 0 6px;font-size:18px}
.spazho-panel h2:focus{outline:none}
.spazho-panel p{margin:0 0 12px;color:#3b4442}
.spazho-panel .row{display:flex;gap:10px;align-items:center}
.spazho-panel a{background:#0e6e68;color:#fff;border-radius:8px;padding:8px 12px;font-weight:600;text-decoration:none}
.spazho-panel a:focus-visible,.spazho-panel .x:focus-visible,.spazho-exit:focus-visible{outline:3px solid #c25a2c;outline-offset:2px}
.spazho-panel .x{margin-left:auto;background:none;border:0;color:#3b4442;padding:6px}
.spazho-status{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:24px;pointer-events:none}
.spazho-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.spazho-stage :is(h1,h2,h3){color:inherit;letter-spacing:normal}
.spazho-hs.play .d{background:var(--spazho-warm,#c25a2c);box-shadow:0 0 0 6px color-mix(in srgb,var(--spazho-warm,#c25a2c) 30%,transparent),0 0 18px var(--spazho-warm,#c25a2c)}
.spazho-hs.play .l{border-color:color-mix(in srgb,var(--spazho-warm,#c25a2c) 70%,transparent)}
.spazho-hs.play:hover .l,.spazho-hs.play:focus-visible .l,.spazho-hs.play[aria-pressed=true] .l{background:var(--spazho-warm,#c25a2c);color:#fff}
.spazho-bar[hidden],.spazho-full[hidden],.spazho-sheet[hidden]{display:none}
.spazho-bar :is(button,a):focus-visible{outline:3px solid #fff;outline-offset:2px}
.spazho-bar{position:absolute;z-index:3;left:50%;bottom:16px;width:max-content;transition:opacity .3s;transform:translateX(-50%);display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:center;background:#0f1312e6;border:1px solid #ffffff22;border-radius:18px;padding:8px 10px;max-width:calc(100% - 24px)}
.spazho-bar :is(button,a){background:transparent;color:#eef3f1;border:1px solid #ffffff44;border-radius:999px;padding:7px 14px;font-weight:600;text-decoration:none;white-space:nowrap}
.spazho-bar .p{background:var(--spazho-accent,#4cbcae);color:#0f1312;border-color:transparent}
.spazho-bar .n{opacity:.8;padding:0 4px;white-space:nowrap}
.spazho-bar button:disabled{opacity:.35;cursor:default}
.spazho-stage.focused .spazho-layer,.spazho-stage.focused .spazho-nav,.spazho-stage.focused .spazho-plan{display:none}
.spazho-planb{background:#0f1312cc;color:#eef3f1;border:1px solid #ffffff55;border-radius:999px;padding:8px 14px;font-weight:600}
.spazho-planb[aria-expanded=true]{background:var(--spazho-accent,#4cbcae);color:#0f1312;border-color:transparent}
.spazho-plan{position:absolute;left:16px;top:64px;width:min(240px,calc(100% - 32px));background:#0f1312e6;border:1px solid #ffffff2a;border-radius:14px;padding:10px;box-shadow:0 10px 30px #0008}
.spazho-plan svg{display:block;width:100%;height:auto;max-height:min(46vh,340px)}
.spazho-plan .room{fill:#eef3f114;stroke:#eef3f1aa;stroke-width:.06;stroke-linejoin:round}
.spazho-plan .pt{fill:var(--spazho-accent,#4cbcae);opacity:.75}
.spazho-plan .vp circle{fill:#0f1312;stroke:#eef3f1;stroke-width:.07}
.spazho-plan .vp text{fill:#eef3f1;font:600 .34px system-ui,sans-serif;paint-order:stroke;stroke:#0f1312;stroke-width:.1}
.spazho-plan .vp{cursor:pointer;outline:none}
.spazho-plan .vp:hover circle,.spazho-plan .vp:focus-visible circle{fill:var(--spazho-accent,#4cbcae)}
.spazho-plan .vp:focus-visible circle{stroke-width:.12}
.spazho-plan svg *{outline:none!important;box-shadow:none!important}
.spazho-plan .vp[aria-current=true] circle{fill:var(--spazho-warm,#c25a2c);stroke:#fff}
.spazho-plan .me{fill:var(--spazho-warm,#c25a2c);opacity:.55}
.spazho-panel .cta,.spazho-bar .cta{background:var(--spazho-warm,#c25a2c);color:#fff;border-color:transparent}
.spazho-sheet .cta{display:inline-block;margin:1.2em 0 .4em;background:var(--sheet-mark);color:#fff;border-radius:999px;padding:.55em 1.2em;text-decoration:none;font-weight:700}
.spazho-full{position:absolute;inset:0;z-index:2;background:#000;opacity:0;transition:opacity .35s}
.spazho-full.on{opacity:1}
.spazho-full video{width:100%;height:100%;object-fit:contain;display:block}
.spazho-stage.still .spazho-bar{opacity:0}
.spazho-stage.still{cursor:none}
.spazho-sheet{position:absolute;inset:0;z-index:2;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y;background:var(--sheet-bg);color:var(--sheet-ink);opacity:0;transform:scale(1.06);transition:opacity .45s ease-out,transform .45s ease-out;-webkit-overflow-scrolling:touch}
.spazho-sheet.on{opacity:1;transform:none}
.spazho-sheet article{max-width:46rem;margin:0 auto;padding:64px 28px 128px;font-size:clamp(18px,0.6vw + 14px,22px);line-height:1.6;outline:none}
.spazho-sheet h2{font-size:2em;line-height:1.15;margin:0 0 .25em;color:var(--sheet-ink)}
.spazho-sheet h2::after{content:"";display:block;width:2.2em;height:5px;border-radius:3px;background:var(--sheet-mark);margin-top:.35em}
.spazho-sheet h3{font-size:1.25em;margin:1.3em 0 .3em;color:var(--sheet-head)}
.spazho-sheet p,.spazho-sheet ul{margin:0 0 .9em}
.spazho-sheet :is(p,ul,li,strong,b,em,span){color:inherit;background:none;font-family:inherit}
.spazho-sheet strong{font-weight:700}
.spazho-sheet ul{padding-left:1.3em}
.spazho-sheet li{margin:.3em 0}
.spazho-sheet li::marker{color:var(--sheet-mark)}
.spazho-sheet a{color:var(--sheet-link);text-decoration:underline;text-underline-offset:3px;font-weight:600}
.spazho-sheet a:focus-visible{outline:3px solid var(--sheet-link);outline-offset:2px;border-radius:2px}
.spazho-sheet .x{position:fixed;top:12px;right:14px;z-index:1;width:44px;height:44px;border-radius:50%;border:0;background:#0f1312cc;color:#fff;font-size:20px}
.spazho-sheet .x:focus-visible{outline:3px solid var(--sheet-link);outline-offset:2px}
@media (max-width:600px){.spazho-sheet article{padding:60px 20px 140px}}
@media (prefers-reduced-motion:reduce){.spazho-full,.spazho-sheet,.spazho-bar{transition:none}}
@media (max-width:600px){.spazho-panel{left:12px;right:12px;width:auto;bottom:68px}.spazho-hs .l{font-size:13px;padding:5px 8px}}
`;

export class Viewer {
  private o: ViewerOptions;
  private w: typeof WORDS_IT;
  private stage!: HTMLDivElement;
  private canvas!: HTMLCanvasElement;
  private renderer!: Renderer;
  private layer!: HTMLDivElement;
  private nav!: HTMLDivElement;
  private panel!: HTMLDivElement;
  private live!: HTMLDivElement;
  private camera: Camera = { position: [0, 1.6, 0], yaw: 0, pitch: 0, fov: 60 };
  private current!: Viewpoint;
  private hotspotButtons = new Map<string, HTMLButtonElement>();
  private passageButtons = new Map<string, HTMLButtonElement>();
  private openHotspot: Hotspot | null = null;
  private frame = 0;
  private moving: ((now: number) => boolean) | null = null;
  private reduceMotion: boolean;
  private cleanups: (() => void)[] = [];
  private previousFocus: Element | null;
  private full!: HTMLDivElement;
  private sheet!: HTMLDivElement;
  private shown = 0;
  private stillTimer = 0;
  private bar!: HTMLDivElement;
  private reader!: HTMLElement;
  /** Close-up on the screen (video) or on a page read in the scene (0.4.0), and where the eye was. */
  private focus:
    | { kind: 'video'; back: Camera }
    | {
        kind: 'read';
        back: Camera;
        h: Hotspot;
        page: number;
        pages: number;
        previous?: WebGLTexture;
      }
    | null = null;
  /** The pictures read surfaces show while closed: their page's title (0.4.0). */
  private idle = new Map<string, WebGLTexture>();
  private video: HTMLVideoElement | null = null;
  private videoTexture: WebGLTexture | null = null;
  private screenTexture: WebGLTexture | undefined;
  private cue = -1;
  /** The floor plan (0.5.0): its panel, the marker of the eye, its scale. */
  private plan: { box: HTMLDivElement; button: HTMLButtonElement; me: SVGPathElement } | null =
    null;
  /** Steps waiting to be sent (0.5.0). */
  private steps: { kind: 'v' | 'h' | 'a' | 'p'; id: string; from?: string }[] = [];
  private stepTimer = 0;

  private constructor(options: ViewerOptions) {
    this.o = options;
    this.w = { ...WORDS_IT, ...options.words };
    this.reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.previousFocus = document.activeElement;
  }

  /** WebGL2 is there (checked without keeping a context). */
  static supported(): boolean {
    try {
      return Boolean(document.createElement('canvas').getContext('webgl2'));
    } catch {
      return false;
    }
  }

  /** Builds the stage, loads the model, shows the start (or the address's) viewpoint. */
  static async open(
    options: ViewerOptions,
    startAt?: { viewpoint?: string; hotspot?: string },
  ): Promise<Viewer> {
    const v = new Viewer(options);
    v.build();
    try {
      await v.load();
    } catch (error) {
      v.status(v.w.failed);
      throw error;
    }
    const vp =
      options.space.viewpoints.find((p) => p.id === startAt?.viewpoint) ??
      v.viewpoint(options.space.start);
    v.goTo(vp, true);
    const h = startAt?.hotspot ? v.visibleHotspots().find((x) => x.id === startAt.hotspot) : null;
    if (h) v.openPanel(h);
    else v.canvas.focus({ preventScroll: true });
    if (!h && options.intro) v.live.textContent = options.intro;
    return v;
  }

  private viewpoint(id: string): Viewpoint {
    return this.o.space.viewpoints.find((p) => p.id === id)!;
  }

  private text(t: Record<string, string> | undefined) {
    return textIn(t, this.o.locale);
  }

  // -------------------------------------------------------------------------
  // DOM

  private build() {
    if (!document.getElementById('spazho-style')) {
      const style = document.createElement('style');
      style.id = 'spazho-style';
      style.textContent = STYLE;
      document.head.append(style);
    }
    const s = document.createElement('div');
    s.className = 'spazho-stage';
    s.setAttribute('role', 'region');
    s.setAttribute('aria-label', this.text(this.o.space.name));
    if (this.o.site?.accent) s.style.setProperty('--spazho-accent', this.o.site.accent);
    s.innerHTML = `
      <canvas tabindex="0" role="img"></canvas>
      <div class="spazho-layer"></div>
      <div class="spazho-top"><p class="spazho-title"></p><button type="button" class="spazho-exit"></button></div>
      <nav class="spazho-nav"><span></span></nav>
      <div class="spazho-panel" role="dialog" aria-modal="false" hidden>
        <img alt="" hidden><h2 tabindex="-1"></h2><p></p>
        <div class="row"><a></a><button type="button" class="x"></button></div>
      </div>
      <div class="spazho-full" hidden></div>
      <div class="spazho-sheet" role="dialog" aria-modal="true" hidden><button type="button" class="x"></button><article tabindex="-1"></article></div>
      <div class="spazho-bar" hidden></div>
      <div class="spazho-status" aria-hidden="true"></div>
      <div class="spazho-sr" aria-live="polite"></div>`;
    this.stage = s;
    this.canvas = s.querySelector('canvas')!;
    this.canvas.setAttribute('aria-label', this.w.scene);
    this.layer = s.querySelector('.spazho-layer')!;
    this.nav = s.querySelector('.spazho-nav')!;
    this.nav.setAttribute('aria-label', this.w.places);
    this.nav.querySelector('span')!.textContent = this.w.goTo;
    this.panel = s.querySelector('.spazho-panel')!;
    this.live = s.querySelector('.spazho-sr')!;
    this.full = s.querySelector('.spazho-full')!;
    this.sheet = s.querySelector('.spazho-sheet')!;
    this.bar = s.querySelector('.spazho-bar')!;
    this.reader = this.sheet.querySelector('article')!;
    const shut = this.sheet.querySelector<HTMLButtonElement>('.x')!;
    shut.textContent = '✕';
    shut.setAttribute('aria-label', this.w.close);
    shut.addEventListener('click', () => this.leaveFocus());
    if (this.o.intro) this.canvas.setAttribute('aria-description', this.o.intro);
    const env = this.o.space.environment;
    if (env.type === 'model') {
      if (env.accent && !this.o.site?.accent) s.style.setProperty('--spazho-accent', env.accent);
      if (env.warm) s.style.setProperty('--spazho-warm', env.warm);
    }
    s.querySelector('.spazho-title')!.textContent =
      this.o.site?.name ?? this.text(this.o.space.name);
    const exit = s.querySelector<HTMLButtonElement>('.spazho-exit')!;
    if (this.o.plan) this.buildPlan(exit);
    exit.textContent = this.w.classic;
    exit.addEventListener('click', () => this.close());
    const x = this.panel.querySelector<HTMLButtonElement>('.x')!;
    x.textContent = this.w.close + ' ✕';
    x.addEventListener('click', () => this.closePanel());
    document.body.append(s);
    document.documentElement.style.overflow = 'hidden';
    this.status(this.w.loading);

    const r = Renderer.create(this.canvas);
    if (!r) throw new Error('WebGL2 is not available');
    this.renderer = r;
    this.listen();
  }

  private status(text: string) {
    const el = this.stage.querySelector('.spazho-status')!;
    el.textContent = text;
    this.live.textContent = text;
  }

  private async load() {
    const env = this.o.space.environment;
    if (env.type !== 'model') throw new Error(`Environment ${env.type} is not supported yet`);
    const url = new URL(env.src, new URL(this.o.baseUrl, location.href)).href;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`Cannot load ${url}: ${res.status}`);
    const model = parseGlb(await res.arrayBuffer());
    await this.renderer.load(model);
    if (env.background) this.renderer.background = linearColor(env.background);
    this.stage.style.background = env.background ?? '#000';
    await this.applySlots();
    this.dressReadSurfaces();
    this.status('');
  }

  private async applySlots() {
    for (const slot of this.o.space.slots ?? []) {
      if (!this.renderer.hasNode(slot.node)) continue;
      if (slot.kind === 'color' && typeof slot.value === 'string')
        this.renderer.setNodeColor(slot.node, slot.value);
      else if (slot.kind === 'image' && typeof slot.value === 'string') {
        try {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = new URL(slot.value, new URL(this.o.baseUrl, location.href)).href;
          await img.decode();
          this.renderer.setNodeTexture(slot.node, img);
        } catch {
          /* the pack's own look stays */
        }
      } else if (slot.kind === 'image' && this.o.site)
        this.renderer.setNodeTexture(slot.node, this.screenPicture());
      else if (slot.kind === 'text' && slot.value && typeof slot.value === 'object')
        this.renderer.setNodeTexture(
          slot.node,
          this.screenPicture(this.text(slot.value as Record<string, string>)),
        );
    }
  }

  /**
   * The default picture of a screen slot (0.2.0): the site's name, what it is
   * (the intro, else the motto) and the wave; 16:9 like the screen.
   */
  private screenPicture(title?: string): HTMLCanvasElement {
    const W = 1280;
    const H = 720;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    // The place's own colours (0.3.0): its accent sunk into its background, the wave in its warm colour.
    const env = this.o.space.environment;
    const model = env.type === 'model' ? env : null;
    const bg = model?.background ?? '#0f1312';
    const accent = model?.accent ?? '#4cbcae';
    const grad = g.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, mixHex(accent, bg, 0.5));
    grad.addColorStop(1, mixHex(accent, bg, 0.22));
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    const lines = (text: string, font: string, max: number, width: number) => {
      g.font = font;
      const out: string[] = [];
      let line = '';
      for (const word of text.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (g.measureText(next).width > width && line) {
          out.push(line);
          line = word;
          if (out.length === max) break;
        } else line = next;
      }
      if (out.length < max && line) out.push(line);
      else if (out.length === max && line) out[max - 1] = `${out[max - 1]}…`;
      return out;
    };
    const name = title ?? this.o.site?.name ?? '';
    const about = title ? '' : (this.o.intro ?? this.o.site?.tagline ?? '');
    const body = about ? lines(about, '40px system-ui, sans-serif', 4, 1060) : [];
    const nameSize = name.length > 22 ? 96 : 132;
    const block = nameSize + (body.length ? 40 + body.length * 54 : 0);
    let y = (H - 70 - block) / 2 + nameSize * 0.8;
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = `bold ${nameSize}px system-ui, sans-serif`;
    g.fillText(name, W / 2, y, 1160);
    y += 40;
    g.fillStyle = mixHex(accent, '#ffffff', 0.12);
    g.font = '40px system-ui, sans-serif';
    for (const line of body) {
      y += 54;
      g.fillText(line, W / 2, y - 14);
    }
    g.strokeStyle = model?.warm ?? '#c25a2c';
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    const wy = H - 70;
    g.moveTo(W / 2 - 200, wy);
    for (let i = 0; i < 8; i++) {
      g.quadraticCurveTo(W / 2 - 175 + i * 50, wy - 18, W / 2 - 150 + i * 50, wy);
      g.quadraticCurveTo(W / 2 - 125 + i * 50, wy + 18, W / 2 - 100 + i * 50, wy);
    }
    g.stroke();
    return c;
  }

  // -------------------------------------------------------------------------
  // Watching the video

  /** The remote's hotspot (a `play` target whose slot has a video), if the space has one. */
  private remote(): Hotspot | undefined {
    return (this.o.space.hotspots ?? []).find(
      (h) => !h.hidden && h.target?.kind === 'play' && this.videoSlot(h.target.slot),
    );
  }

  private videoSlot(id: string) {
    const slot = (this.o.space.slots ?? []).find((s) => s.id === id && s.kind === 'video');
    const value = slot?.value as { src?: string } | undefined;
    return slot && value?.src ? { node: slot.node, src: value.src } : null;
  }

  // -------------------------------------------------------------------------
  // Video (0.2.0): the remote plays the slot's MP4 on the screen. It downloads
  // only then; it pauses when the visitor walks away or leaves.

  private async play(h: Hotspot) {
    this.step('p', h.id);
    if (h.target?.kind !== 'play') return;
    const slot = this.videoSlot(h.target.slot);
    if (!slot) return;
    if (this.video && !this.video.paused) return this.pause();
    if (!this.video) {
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.crossOrigin = 'anonymous';
      v.src = new URL(slot.src, location.href).href;
      v.addEventListener('ended', () => this.stopVideo());
      v.addEventListener('timeupdate', () => this.speakCue());
      this.video = v;
      this.screenTexture = this.renderer.nodeTextureOf(slot.node);
      this.videoTexture = this.renderer.setNodeVideo(slot.node);
      this.videoNode = slot.node;
    }
    try {
      await this.video.play();
    } catch {
      this.stopVideo();
      return;
    }
    this.markRemote(true);
    if (this.focus?.kind === 'read') this.leaveFocus(false);
    if (this.focus?.kind !== 'video') {
      this.focusOn(slot.node, { kind: 'video' }, 1.02);
      this.fillScreen();
    }
    this.videoBar();
    this.wake();
    this.request();
  }

  /**
   * After the walk up to the screen, the video fills the window (0.4.1): the
   * browser's full screen where it allows it, a phone turned sideways.
   */
  private fillScreen() {
    const v = this.video;
    if (!v) return;
    this.full.replaceChildren(v);
    this.full.hidden = false;
    const shown = ++this.shown;
    setTimeout(
      () => shown === this.shown && this.full.classList.add('on'),
      this.reduceMotion ? 0 : 820,
    );
    const s = this.stage as HTMLDivElement & { webkitRequestFullscreen?: () => void };
    try {
      const asked = s.requestFullscreen
        ? s.requestFullscreen({ navigationUI: 'hide' })
        : (s.webkitRequestFullscreen?.(), undefined);
      void asked
        ?.then(() =>
          (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
            .lock?.('landscape')
            .catch(() => {}),
        )
        .catch(() => {});
    } catch {
      /* the window is enough */
    }
  }

  private unfillScreen() {
    this.shown++;
    this.full.classList.remove('on');
    this.full.hidden = true;
    this.full.replaceChildren();
    this.stage.classList.remove('still');
    clearTimeout(this.stillTimer);
    if (document.fullscreenElement === this.stage) {
      try {
        screen.orientation.unlock?.();
      } catch {
        /* not locked */
      }
      void document.exitFullscreen().catch(() => {});
    }
  }

  /** While the video plays, its controls fade after a moment and come back on a move or a tap. */
  private wake() {
    this.stage.classList.remove('still');
    clearTimeout(this.stillTimer);
    if (this.focus?.kind !== 'video' || !this.video || this.video.paused) return;
    if (this.bar.contains(document.activeElement) && document.activeElement !== this.bar.firstChild)
      return;
    this.stillTimer = window.setTimeout(() => {
      if (this.focus?.kind === 'video' && this.video && !this.video.paused)
        this.stage.classList.add('still');
    }, 2600);
  }

  private videoNode = '';

  /** The controls of the video close up: pause or resume, and back to the place. */
  private videoBar() {
    if (this.focus?.kind !== 'video') return;
    const bar = this.bar;
    bar.replaceChildren();
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'p';
    const playing = Boolean(this.video && !this.video.paused);
    toggle.textContent = playing ? this.w.pause : this.w.resume;
    toggle.setAttribute('aria-pressed', String(playing));
    toggle.addEventListener('click', () => {
      const remote = this.remote();
      if (this.video && !this.video.paused) this.pause();
      else if (remote) void this.play(remote);
    });
    const out = document.createElement('button');
    out.type = 'button';
    out.textContent = `${this.w.leaveVideo} ✕`;
    out.addEventListener('click', () => this.leaveFocus());
    bar.append(toggle, out);
    bar.hidden = false;
    if (!bar.contains(document.activeElement)) toggle.focus({ preventScroll: true });
  }

  private pause() {
    this.video?.pause();
    this.markRemote(false);
    this.videoBar();
    this.wake();
  }

  /** Back to the screen's picture. */
  private stopVideo() {
    if (!this.video) return;
    this.video.pause();
    this.unfillScreen();
    this.video.removeAttribute('src');
    this.video.load();
    this.video = null;
    this.videoTexture = null;
    this.renderer.restoreNodeTexture(this.videoNode, this.screenTexture);
    this.cue = -1;
    this.markRemote(false);
    if (this.focus?.kind === 'video') this.leaveFocus();
    this.request();
  }

  private markRemote(playing: boolean) {
    const remote = this.remote();
    const b = remote && this.hotspotButtons.get(remote.id);
    if (!b) return;
    b.setAttribute('aria-pressed', String(playing));
    b.querySelector('.l')!.textContent = playing ? this.w.pause : this.text(remote.label);
  }

  /** Each caption once, to screen readers (the video itself has no sound). */
  private speakCue() {
    const cues = this.o.video?.cues;
    if (!cues?.length || !this.video) return;
    const t = this.video.currentTime;
    const i = cues.findIndex((c) => t >= c.start && t < c.end);
    if (i >= 0 && i !== this.cue) {
      this.cue = i;
      this.live.textContent = cues[i]!.text;
    }
  }

  // -------------------------------------------------------------------------
  // Input

  private listen() {
    const on = <E extends Event>(
      el: HTMLElement | Window | Document,
      type: string,
      handler: (e: E) => void,
      opts?: AddEventListenerOptions,
    ) => {
      const fn = handler as unknown as EventListener;
      el.addEventListener(type, fn, opts);
      this.cleanups.push(() => el.removeEventListener(type, fn, opts));
    };
    // The steps go out when the page is left or hidden (0.5.0).
    on(window, 'pagehide', () => this.flushSteps());
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flushSteps();
    });
    let drag: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null;
    let down: { x: number; y: number; t: number } | null = null;
    on(this.canvas, 'pointerdown', (e: PointerEvent) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (this.focus) return;
      drag = {
        x: e.clientX,
        y: e.clientY,
        yaw: this.camera.yaw,
        pitch: this.camera.pitch,
        id: e.pointerId,
      };
      this.canvas.setPointerCapture(e.pointerId);
      this.moving = null;
    });
    on(this.canvas, 'pointermove', (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const k = this.camera.fov / this.canvas.clientHeight;
      this.camera.yaw = drag.yaw - (e.clientX - drag.x) * k;
      this.camera.pitch = Math.max(-60, Math.min(60, drag.pitch + (e.clientY - drag.y) * k));
      this.request();
    });
    const end = () => (drag = null);
    on(this.canvas, 'pointerup', (e: PointerEvent) => {
      drag = null;
      const d = down;
      down = null;
      // A tap, not a drag: on an object, it does what the object's point does (0.4.0).
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 600)
        return;
      if (this.focus) return;
      const h = this.pick(e.clientX, e.clientY);
      if (h) this.activate(h);
    });
    on(this.canvas, 'pointercancel', end);
    on(this.stage, 'pointermove', () => this.focus?.kind === 'video' && this.wake());
    on(this.stage, 'pointerdown', () => this.focus?.kind === 'video' && this.wake());
    on(this.stage, 'focusin', () => this.focus?.kind === 'video' && this.wake());
    on(document, 'fullscreenchange', () => {
      // Esc or the phone's back gesture left the full screen: back to the place.
      if (!document.fullscreenElement && this.focus?.kind === 'video') this.leaveFocus();
    });
    on(this.canvas, 'pointermove', (e: PointerEvent) => {
      if (drag || this.focus || e.pointerType !== 'mouse') return;
      this.canvas.style.cursor = this.pick(e.clientX, e.clientY) ? 'pointer' : '';
    });
    on(
      this.canvas,
      'wheel',
      (e: WheelEvent) => {
        e.preventDefault();
        const fov = this.current.view.fov ?? 60;
        this.camera.fov = Math.max(
          fov - 25,
          Math.min(fov + 15, this.camera.fov + Math.sign(e.deltaY) * 3),
        );
        this.request();
      },
      { passive: false },
    );
    on(this.canvas, 'keydown', (e: KeyboardEvent) => {
      if (this.focus) return;
      const step = e.shiftKey ? 30 : 10;
      if (e.key === 'ArrowLeft') this.turn(-step, 0);
      else if (e.key === 'ArrowRight') this.turn(step, 0);
      else if (e.key === 'ArrowUp') this.turn(0, step);
      else if (e.key === 'ArrowDown') this.turn(0, -step);
      else return;
      e.preventDefault();
    });
    on(this.stage, 'keydown', (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (this.focus) this.leaveFocus();
      else if (!this.panel.hidden) this.closePanel();
      else this.close();
      e.preventDefault();
    });
    on(window, 'resize', () => {
      // Turning a phone: the eye moves to where that shape of screen sees best.
      if (this.focus) this.reframe();
      else if (!this.moving && this.current) this.camera.position = this.eye(this.current);
      this.request();
    });
    on(window, 'popstate', () => this.followAddress());
  }

  private turn(dYaw: number, dPitch: number) {
    const to = {
      yaw: this.camera.yaw + dYaw,
      pitch: Math.max(-60, Math.min(60, this.camera.pitch + dPitch)),
    };
    this.animate(this.camera.position, to.yaw, to.pitch, this.camera.fov, 180);
  }

  // -------------------------------------------------------------------------
  // Moving

  /** Where the eye stands at a viewpoint: further back on an upright phone, when the place says so. */
  private eye(vp: Viewpoint): Vec3 {
    const portrait = this.stage.clientWidth < this.stage.clientHeight;
    return [...(portrait && vp.portrait ? vp.portrait.position : vp.position)] as Vec3;
  }

  /** Moves to a viewpoint: a short glide, or a jump with «reduce motion». */
  goTo(vp: Viewpoint, instant = false) {
    const previous = this.current;
    this.current = vp;
    this.closePanel(false);
    if (this.focus) this.leaveFocus(false);
    const fov = vp.view.fov ?? 60;
    if (instant || this.reduceMotion || !previous) {
      this.camera = {
        position: this.eye(vp),
        yaw: vp.view.yaw,
        pitch: vp.view.pitch,
        fov,
      };
      this.moving = null;
    } else {
      const to = this.eye(vp);
      const dist = Math.hypot(...(to.map((v, i) => v - this.camera.position[i]!) as Vec3));
      this.animate(to, vp.view.yaw, vp.view.pitch, fov, Math.min(1400, 500 + dist * 120));
    }
    this.buildButtons();
    this.writeAddress(null);
    this.live.textContent = this.text(vp.label);
    this.step('v', vp.id, previous && previous !== vp ? previous.id : undefined);
    this.markPlan();
    this.request();
  }

  private animate(to: Vec3, yaw: number, pitch: number, fov: number, ms: number) {
    if (this.reduceMotion) ms = 0;
    const from = { ...this.camera, position: [...this.camera.position] as Vec3 };
    const start = performance.now();
    this.moving = (now) => {
      const t = ms ? Math.min(1, (now - start) / ms) : 1;
      const k = easeInOut(t);
      this.camera.position = from.position.map((v, i) => lerp(v, to[i]!, k)) as Vec3;
      this.camera.yaw = lerpYaw(from.yaw, yaw, k);
      this.camera.pitch = lerp(from.pitch, pitch, k);
      this.camera.fov = lerp(from.fov, fov, k);
      return t < 1;
    };
    this.request();
  }

  private request() {
    if (!this.frame) this.frame = requestAnimationFrame((now) => this.draw(now));
  }

  private draw(now: number) {
    this.frame = 0;
    if (this.moving && !this.moving(now)) this.moving = null;
    if (this.video && this.videoTexture) this.renderer.updateVideo(this.videoTexture, this.video);
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    // Portrait screens see a narrow slice: widen the view so the place still reads.
    const fov = this.viewFov(width, height);
    this.renderer.render(
      { ...this.camera, fov },
      width,
      height,
      Math.min(devicePixelRatio || 1, 2),
    );
    this.placeButtons(width, height);
    this.movePlanMarker();
    if (this.moving || (this.video && !this.video.paused)) this.request();
  }

  // -------------------------------------------------------------------------
  // Hotspots and passages

  private visibleHotspots(): Hotspot[] {
    // While the model loads there is no place yet (the pointer may already move).
    if (!this.current) return [];
    // The remote is reachable from every place (0.4.1): the video starts there and only there.
    const remote = this.remote();
    const seen = hotspotsFrom(this.o.space, this.current.id);
    if (remote && !seen.includes(remote)) seen.push(remote);
    return seen.filter(
      (h) =>
        h.target?.kind === 'viewpoint' ||
        (h.target?.kind === 'play' && this.videoSlot(h.target.slot)) ||
        this.o.resolved[h.id],
    );
  }

  private buildButtons() {
    this.layer.replaceChildren();
    this.hotspotButtons.clear();
    this.passageButtons.clear();
    for (const h of this.visibleHotspots()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'spazho-hs';
      b.setAttribute('aria-expanded', 'false');
      b.innerHTML = '<span class="d" aria-hidden="true"></span><span class="l"></span>';
      b.querySelector('.l')!.textContent = this.text(h.label);
      if (h.target?.kind === 'play') {
        b.classList.add('play');
        b.removeAttribute('aria-expanded');
        b.setAttribute('aria-pressed', String(Boolean(this.video && !this.video.paused)));
        if (this.video && !this.video.paused) b.querySelector('.l')!.textContent = this.w.pause;
      }
      b.addEventListener('click', () => this.activate(h));
      this.layer.append(b);
      this.hotspotButtons.set(h.id, b);
    }
    // Passages: in the scene when in front of the eye, and always in the bar below.
    const bar = this.nav;
    bar.querySelectorAll('button').forEach((b) => b.remove());
    for (const vp of this.o.space.viewpoints) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = this.text(vp.label);
      if (vp.id === this.current.id) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => vp.id !== this.current.id && this.goTo(vp));
      bar.append(b);
    }
    for (const id of this.current.links ?? []) {
      const vp = this.viewpoint(id);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'spazho-go';
      b.textContent = `→ ${this.text(vp.label)}`;
      b.addEventListener('click', () => this.goTo(vp));
      this.layer.append(b);
      this.passageButtons.set(id, b);
    }
  }

  /** Follows the scene with the buttons; hides those behind the eye; keeps labels apart. */
  private placeButtons(width: number, height: number) {
    const m = this.renderer.viewProjection;
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    const items: {
      el: HTMLElement;
      p: { x: number; y: number; depth: number } | null;
      dx: number;
    }[] = [];
    for (const [id, el] of this.hotspotButtons) {
      const h = this.o.space.hotspots!.find((x) => x.id === id)!;
      items.push({ el, p: project(m, h.position, width, height), dx: 13 });
    }
    for (const [id, el] of this.passageButtons) {
      const vp = this.viewpoint(id);
      const floorPoint: Vec3 = [vp.position[0], 0.35, vp.position[2]];
      items.push({ el, p: project(m, floorPoint, width, height), dx: 0 });
    }
    items.sort((a, b) => (a.p?.y ?? 0) - (b.p?.y ?? 0));
    for (const it of items) {
      const p = it.p;
      // Off to a side, a button waits at the edge (clamped below); behind the eye or off the top/bottom, it hides.
      const onScreen = p && p.x > -width && p.x < 2 * width && p.y > 40 && p.y < height - 60;
      it.el.style.visibility = onScreen ? 'visible' : 'hidden';
      if (!onScreen) continue;
      const w = it.el.offsetWidth;
      const h = it.el.offsetHeight;
      let x = it.dx ? p!.x - it.dx : p!.x - w / 2;
      x = Math.max(8, Math.min(x, width - w - 8));
      let y = p!.y - h / 2;
      for (let tries = 0; tries < 8; tries++) {
        const hit = placed.find(
          (r) => x < r.x + r.w + 4 && x + w > r.x - 4 && y < r.y + r.h + 4 && y + h > r.y - 4,
        );
        if (!hit) break;
        y = hit.y + hit.h + 6;
      }
      placed.push({ x, y, w, h });
      it.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
  }

  /** What a point does: plays, moves, or opens its page (read in the scene when it can). */
  private activate(h: Hotspot) {
    if (h.target?.kind === 'play') void this.play(h);
    else if (h.target?.kind === 'viewpoint') {
      const id = h.target.id;
      const target = this.o.space.viewpoints.find((p) => p.id === id);
      if (target) this.goTo(target);
    } else this.openPanel(h);
  }

  /** The visible point whose object (or read surface) is under the pointer, the nearest. */
  private pick(clientX: number, clientY: number): Hotspot | null {
    const rect = this.canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    const nx = ((clientX - rect.left) / width) * 2 - 1;
    const ny = 1 - ((clientY - rect.top) / height) * 2;
    const fov = this.viewFov(width, height) * (Math.PI / 180);
    const ty = Math.tan(fov / 2);
    const tx = ty * (width / height);
    const f = direction(this.camera.yaw, this.camera.pitch);
    const right = normalize(cross(f, [0, 1, 0]));
    const up = cross(right, f);
    const dir: Vec3 = normalize(
      [0, 1, 2].map((i) => f[i]! + right[i]! * nx * tx + up[i]! * ny * ty) as Vec3,
    );
    let best: { h: Hotspot; t: number } | null = null;
    for (const h of this.visibleHotspots()) {
      for (const node of [h.node, h.read?.node]) {
        const b = node ? this.renderer.nodeBounds(node) : undefined;
        if (!b) continue;
        const t = rayBox(this.camera.position, dir, b.min, b.max);
        if (t !== null && (!best || t < best.t)) best = { h, t };
      }
    }
    return best?.h ?? null;
  }

  /** The vertical field of view drawn: wider on an upright screen. */
  private viewFov(width: number, height: number) {
    return width < height
      ? Math.min(95, this.camera.fov / Math.sqrt(width / height))
      : this.camera.fov;
  }

  /**
   * The eye in front of a flat node, so that it fills the window (`margin` 1
   * edge to edge): for the video, and to read a page in the scene (0.4.0).
   */
  private framing(node: string, margin: number, bottom = 90, cover = false): Camera | null {
    const b = this.renderer.nodeBounds(node);
    if (!b?.origin || !b.right || !b.up) return null;
    const n = b.normal;
    const w = Math.hypot(...b.right);
    const h = Math.hypot(...b.up);
    const center: Vec3 = [0, 1, 2].map(
      (i) => b.origin![i]! + b.right![i]! / 2 + b.up![i]! / 2,
    ) as Vec3;
    const width = this.stage.clientWidth || 1;
    const height = this.stage.clientHeight || 1;
    const fov = 50;
    const portrait = width < height;
    const fv = (portrait ? Math.min(95, fov / Math.sqrt(width / height)) : fov) * (Math.PI / 180);
    const fh = 2 * Math.atan(Math.tan(fv / 2) * (width / height));
    // Room for the bar at the bottom and the title at the top: the surface sits between.
    const top = bottom ? 56 : 0;
    const room = Math.max(0.55, (height - bottom - top) / height);
    // Contain: the whole surface in the window. Cover (reading, 0.4.2): the
    // surface fills the window, as when leaning over a page.
    const fit = cover ? Math.min : Math.max;
    const d = fit(h / 2 / (Math.tan(fv / 2) * room), w / 2 / Math.tan(fh / 2)) * margin;
    const look = yawPitch([-n[0], -n[1], -n[2]]);
    // Aim a little lower than the centre, so the surface sits above the bar.
    const lift = ((bottom - top) / 2 / height) * (fv * (180 / Math.PI));
    const eye: Vec3 = [0, 1, 2].map((i) => center[i]! + n[i]! * d) as Vec3;
    return { position: eye, yaw: look.yaw, pitch: look.pitch - lift, fov };
  }

  /** The close-up fills the window: the page or the video opens over it (0.4.1). */
  private reserve(_kind: 'video' | 'read') {
    return 0;
  }

  private focusOn(
    node: string,
    f:
      | { kind: 'video' }
      | { kind: 'read'; h: Hotspot; page: number; pages: number; previous?: WebGLTexture },
    margin: number,
  ) {
    const to = this.framing(node, margin, this.reserve(f.kind), f.kind === 'read');
    if (!to) return;
    const back = this.focus?.back ?? {
      ...this.camera,
      position: [...this.camera.position] as Vec3,
    };
    this.focus = { ...f, back } as typeof this.focus;
    this.focusNode = node;
    this.focusMargin = margin;
    this.stage.classList.add('focused');
    this.closePanel(false);
    this.animate(to.position, to.yaw, to.pitch, to.fov, 900);
  }

  private focusNode = '';
  private focusMargin = 1;

  /** A turned phone: the close-up is computed again for the new shape. */
  private reframe() {
    const to =
      this.focus &&
      this.framing(
        this.focusNode,
        this.focusMargin,
        this.reserve(this.focus.kind),
        this.focus.kind === 'read',
      );
    if (to) this.camera = to;
  }

  /** Back from the close-up to where the eye was. */
  private leaveFocus(animate = true) {
    const f = this.focus;
    if (!f) return;
    this.focus = null;
    this.stage.classList.remove('focused');
    this.bar.hidden = true;
    this.bar.replaceChildren();
    if (f.kind === 'video') this.stopVideo();
    if (f.kind === 'read') {
      const node = f.h.read!.node;
      const idle = this.idle.get(node);
      this.renderer.restoreNodeTexture(node, idle ?? f.previous);
      this.hideSheet();
      this.writeAddress(null);
    }
    if (animate) this.animate(f.back.position, f.back.yaw, f.back.pitch, f.back.fov, 700);
    const button =
      f.kind === 'read'
        ? this.hotspotButtons.get(f.h.id)
        : this.hotspotButtons.get(this.remote()?.id ?? '');
    (button ?? this.canvas).focus({ preventScroll: true });
    this.request();
  }

  // -------------------------------------------------------------------------
  // Reading in the scene (0.4.0): the page on the object, close up, page by page.

  /** The read surfaces (not screens) show their page's title while closed. */
  private dressReadSurfaces() {
    const screens = new Set((this.o.space.slots ?? []).map((s) => s.node));
    for (const h of this.o.space.hotspots ?? []) {
      const r = this.o.resolved[h.id];
      const node = h.read?.node;
      if (!r || !node || screens.has(node) || h.hidden || !this.renderer.hasNode(node)) continue;
      const b = this.renderer.nodeBounds(node)!;
      const picture = titlePicture(r.title, r.excerpt ?? '', aspectOf(b), this.colours());
      const t = this.renderer.texture(picture);
      this.idle.set(node, t);
      this.renderer.restoreNodeTexture(node, t);
    }
  }

  private colours() {
    const env = this.o.space.environment;
    const model = env.type === 'model' ? env : null;
    return {
      accent: model?.accent ?? '#4cbcae',
      warm: model?.warm ?? '#c25a2c',
      background: model?.background ?? '#0f1312',
    };
  }

  /**
   * Reading (0.4.1): the eye walks up to the object, whose surface shows the
   * page; then the page opens over the whole window, large, with its real links.
   */
  private read(h: Hotspot, r: Resolved) {
    const node = h.read!.node;
    if (this.video && this.videoNode === node) this.stopVideo();
    const b = this.renderer.nodeBounds(node)!;
    const screen = (this.o.space.slots ?? []).some((s) => s.node === node);
    const layout = layoutPage(r.title, r.body ?? [], aspectOf(b), screen ? 'screen' : 'paper');
    const previous = this.idle.has(node) ? undefined : this.renderer.nodeTextureOf(node);
    this.focusOn(node, { kind: 'read', h, page: 0, pages: 1, previous }, 0.92);
    this.renderer.restoreNodeTexture(
      node,
      this.renderer.texture(pagePicture(layout, 0, this.colours())),
    );
    this.fillSheet(r, screen);
    this.readBar(r);
    this.writeAddress(h.id);
    this.request();
  }

  private fillSheet(r: Resolved, screen: boolean) {
    const c = this.colours();
    const sheet = this.sheet;
    const dark = screen;
    sheet.style.setProperty('--sheet-bg', dark ? mixHex(c.accent, c.background, 0.1) : '#f6f4ef');
    sheet.style.setProperty('--sheet-ink', dark ? '#f2f5f4' : '#1d2422');
    sheet.style.setProperty(
      '--sheet-head',
      dark ? mixHex(c.accent, '#ffffff', 0.75) : mixHex(c.accent, '#1d2422', 0.7),
    );
    sheet.style.setProperty('--sheet-mark', c.warm);
    sheet.style.setProperty(
      '--sheet-link',
      dark ? mixHex(c.accent, '#ffffff', 0.7) : mixHex(c.accent, '#0f1312', 0.6),
    );
    const article = this.reader;
    article.replaceChildren();
    const title = document.createElement('h2');
    title.textContent = r.title;
    article.append(title);
    let list: HTMLUListElement | null = null;
    for (const para of r.body ?? []) {
      const el = document.createElement(para.kind === 'h' ? 'h3' : para.kind === 'li' ? 'li' : 'p');
      for (const run of para.runs) {
        if (run.href) {
          const a = document.createElement('a');
          a.href = run.href;
          if (
            /^https?:/i.test(run.href) &&
            new URL(run.href, location.href).host !== location.host
          ) {
            a.target = '_blank';
            a.rel = 'noopener';
          }
          a.textContent = run.text;
          if (run.bold) a.style.fontWeight = '700';
          el.append(a);
        } else if (run.bold) {
          const strong = document.createElement('strong');
          strong.textContent = run.text;
          el.append(strong);
        } else el.append(run.text);
      }
      if (para.kind === 'li') {
        if (!list) article.append((list = document.createElement('ul')));
        list.append(el);
      } else {
        list = null;
        article.append(el);
      }
    }
    const h = this.focus?.kind === 'read' ? this.focus.h : null;
    if (r.cta && h) {
      const p = document.createElement('p');
      p.append(this.ctaLink(h, r.cta));
      article.append(p);
    }
    sheet.setAttribute('aria-label', r.title);
    sheet.scrollTop = 0;
    sheet.hidden = false;
    const shown = ++this.shown;
    setTimeout(
      () => {
        if (shown !== this.shown) return;
        sheet.classList.add('on');
        article.focus({ preventScroll: true });
      },
      this.reduceMotion ? 0 : 520,
    );
  }

  private hideSheet() {
    this.shown++;
    this.sheet.classList.remove('on');
    this.sheet.hidden = true;
    this.reader.replaceChildren();
  }

  private readBar(r: Resolved) {
    const bar = this.bar;
    bar.replaceChildren();
    const page = document.createElement('a');
    page.href = r.url;
    page.textContent = this.w.open;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'p';
    x.textContent = `${this.w.close} ✕`;
    x.addEventListener('click', () => this.leaveFocus());
    bar.append(page);
    const h = this.focus?.kind === 'read' ? this.focus.h : null;
    if (r.cta && h) bar.append(this.ctaLink(h, r.cta));
    bar.append(x);
    bar.hidden = false;
  }

  // -------------------------------------------------------------------------
  // Panel

  openPanel(h: Hotspot) {
    const r = this.o.resolved[h.id];
    if (!r) return;
    this.step('h', h.id);
    if (h.read && r.body?.length && this.renderer.hasNode(h.read.node)) return this.read(h, r);
    this.openHotspot = h;
    const img = this.panel.querySelector('img')!;
    img.hidden = !r.image;
    if (r.image) img.src = r.image;
    this.panel.querySelector('h2')!.textContent = r.title || this.text(h.label);
    const p = this.panel.querySelector('p')!;
    p.textContent = r.excerpt ?? '';
    p.hidden = !r.excerpt;
    const a = this.panel.querySelector('a')!;
    a.href = r.url;
    a.textContent = r.action ?? (r.external ? this.w.openLink : this.w.open);
    if (r.external) {
      a.target = '_blank';
      a.rel = 'noopener';
    } else {
      a.removeAttribute('target');
      a.removeAttribute('rel');
    }
    this.panel.querySelector('.cta')?.remove();
    if (r.cta) a.after(this.ctaLink(h, r.cta));
    this.panel.setAttribute('aria-label', r.title);
    this.panel.hidden = false;
    for (const [id, b] of this.hotspotButtons) b.setAttribute('aria-expanded', String(id === h.id));
    this.panel.querySelector<HTMLElement>('h2')!.focus({ preventScroll: true });
    this.writeAddress(h.id);
  }

  closePanel(restoreFocus = true) {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    const h = this.openHotspot;
    this.openHotspot = null;
    for (const b of this.hotspotButtons.values()) b.setAttribute('aria-expanded', 'false');
    if (restoreFocus) (h && this.hotspotButtons.get(h.id))?.focus({ preventScroll: true });
    this.writeAddress(null);
  }

  // -------------------------------------------------------------------------
  // Address

  private writeAddress(hotspot: string | null) {
    const base = this.o.addressBase;
    if (!base) return;
    const url = `${base.replace(/\/$/, '')}/${this.current.id}${hotspot ? '#' + hotspot : ''}`;
    if (location.pathname + location.hash !== url) history.replaceState(history.state, '', url);
  }

  private followAddress() {
    const base = this.o.addressBase?.replace(/\/$/, '');
    if (!base || !location.pathname.startsWith(base)) return;
    const id = location.pathname.slice(base.length + 1);
    const vp = this.o.space.viewpoints.find((p) => p.id === id);
    if (vp && vp !== this.current) this.goTo(vp, true);
  }

  // -------------------------------------------------------------------------

  // Spazho Pro (0.5.0): the second button, the paths, the floor plan

  private ctaLink(h: Hotspot, cta: NonNullable<Resolved['cta']>): HTMLAnchorElement {
    const a = document.createElement('a');
    a.className = 'cta';
    a.href = cta.href;
    a.textContent = cta.label;
    if (cta.external) {
      a.target = '_blank';
      a.rel = 'noopener';
    }
    a.addEventListener('click', () => {
      this.step('a', h.id);
      this.flushSteps();
    });
    return a;
  }

  /** Notes a step to send: no cookie, no id, nothing about the visitor. */
  private step(kind: 'v' | 'h' | 'a' | 'p', id: string, from?: string) {
    if (!this.o.track) return;
    this.steps.push({ kind, id, ...(from ? { from } : {}) });
    if (this.steps.length >= 20) return this.flushSteps();
    clearTimeout(this.stepTimer);
    this.stepTimer = window.setTimeout(() => this.flushSteps(), 8000);
  }

  private flushSteps() {
    clearTimeout(this.stepTimer);
    if (!this.o.track || !this.steps.length) return;
    const body = JSON.stringify({ events: this.steps.splice(0, 20) });
    try {
      const blob = new Blob([body], { type: 'application/json' });
      if (!navigator.sendBeacon?.(this.o.track, blob))
        void fetch(this.o.track, {
          method: 'POST',
          body,
          headers: { 'content-type': 'application/json' },
          keepalive: true,
          credentials: 'omit',
        }).catch(() => {});
    } catch {
      /* nothing to do: the steps are only counted */
    }
  }

  private buildPlan(before: HTMLElement) {
    const NS = 'http://www.w3.org/2000/svg';
    const space = this.o.space;
    const env = space.environment;
    const rooms = env.type === 'model' && env.plan ? env.plan.rooms : [];
    const xs: number[] = [];
    const zs: number[] = [];
    for (const room of rooms)
      for (const [x, z] of room) {
        xs.push(x);
        zs.push(z);
      }
    for (const vp of space.viewpoints) {
      xs.push(vp.position[0]);
      zs.push(vp.position[2]);
    }
    const pad = 0.6;
    const x0 = Math.min(...xs) - pad;
    const z0 = Math.min(...zs) - pad;
    const w = Math.max(...xs) + pad - x0;
    const d = Math.max(...zs) + pad - z0;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `${x0} ${z0} ${w} ${d}`);
    svg.setAttribute('role', 'group');
    svg.setAttribute('aria-label', this.w.planTitle);
    const el = (name: string, attrs: Record<string, string>) => {
      const node = document.createElementNS(NS, name);
      for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
      return node;
    };
    for (const room of rooms)
      svg.append(el('polygon', { class: 'room', points: room.map((c) => c.join(',')).join(' ') }));
    for (const h of space.hotspots ?? []) {
      if (h.hidden || !h.target || !this.o.resolved[h.id]) continue;
      svg.append(
        el('circle', {
          class: 'pt',
          cx: String(h.position[0]),
          cy: String(h.position[2]),
          r: '.09',
        }),
      );
    }
    const me = el('path', { class: 'me', d: '' }) as SVGPathElement;
    svg.append(me);
    for (const vp of space.viewpoints) {
      const g = el('g', { class: 'vp', tabindex: '0', role: 'button', 'data-vp': vp.id });
      g.setAttribute('aria-label', this.text(vp.label));
      const [x, , z] = vp.position;
      g.append(el('circle', { cx: String(x), cy: String(z), r: '.22' }));
      const t = el('text', { x: String(x + 0.32), y: String(z + 0.12) });
      t.textContent = this.text(vp.label);
      g.append(t);
      const go = () => {
        if (vp !== this.current) this.goTo(vp);
      };
      g.addEventListener('click', go);
      g.addEventListener('keydown', (e) => {
        if ((e as KeyboardEvent).key === 'Enter' || (e as KeyboardEvent).key === ' ') {
          e.preventDefault();
          go();
        }
      });
      svg.append(g);
    }
    const box = document.createElement('div');
    box.className = 'spazho-plan';
    box.hidden = true;
    box.append(svg);
    this.stage.append(box);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'spazho-planb';
    button.textContent = this.w.plan;
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      box.hidden = !box.hidden;
      button.setAttribute('aria-expanded', String(!box.hidden));
      this.movePlanMarker();
    });
    before.before(button);
    this.plan = { box, button, me };
  }

  private markPlan() {
    if (!this.plan) return;
    for (const g of this.plan.box.querySelectorAll('.vp'))
      g.setAttribute('aria-current', String(g.getAttribute('data-vp') === this.current.id));
  }

  /** The eye on the plan: a cone looking where the camera looks. */
  private movePlanMarker() {
    if (!this.plan || this.plan.box.hidden) return;
    const [x, , z] = this.camera.position;
    const RAD = Math.PI / 180;
    const half = Math.min(40, (this.camera.fov ?? 60) * 0.6) * RAD;
    const yaw = this.camera.yaw * RAD;
    const len = 1.1;
    const p = (a: number) => `${x + Math.sin(a) * len},${z - Math.cos(a) * len}`;
    this.plan.me.setAttribute('d', `M${x},${z} L${p(yaw - half)} L${p(yaw + half)} Z`);
  }

  /** Back to the classic page; the focus returns where it was. */
  close() {
    this.flushSteps();
    this.stopVideo();
    cancelAnimationFrame(this.frame);
    for (const c of this.cleanups) c();
    this.renderer?.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.stage.remove();
    document.documentElement.style.overflow = '';
    if (this.previousFocus instanceof HTMLElement)
      this.previousFocus.focus({ preventScroll: true });
    this.o.onExit?.();
  }
}

/** `a` mixed into `b`: `t` of `a` (colours as #rrggbb). */
function mixHex(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(ch(a, i) * t + ch(b, i) * (1 - t))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function direction(yaw: number, pitch: number): Vec3 {
  const RAD = Math.PI / 180;
  const cp = Math.cos(pitch * RAD);
  return [Math.sin(yaw * RAD) * cp, Math.sin(pitch * RAD), -Math.cos(yaw * RAD) * cp];
}

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Where a ray enters a box, or null (slab test). */
function rayBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3): number | null {
  let t0 = 0;
  let t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const pad = 0.02; // thin surfaces are easier to hit
    const lo = min[i]! - pad;
    const hi = max[i]! + pad;
    if (Math.abs(d[i]!) < 1e-9) {
      if (o[i]! < lo || o[i]! > hi) return null;
      continue;
    }
    let a = (lo - o[i]!) / d[i]!;
    let b = (hi - o[i]!) / d[i]!;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return null;
  }
  return t0;
}

/** Width over height of a flat node's surface. */
function aspectOf(b: { right?: Vec3; up?: Vec3 }): number {
  if (!b.right || !b.up) return 1;
  return Math.max(0.3, Math.min(3, Math.hypot(...b.right) / Math.max(0.01, Math.hypot(...b.up))));
}
