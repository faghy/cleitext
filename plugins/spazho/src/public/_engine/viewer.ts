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
  type Hotspot,
  type Space,
  type Vec3,
  type Viewpoint,
} from '../../format/space.ts';
import { parseGlb } from './gltf.ts';
import { easeInOut, lerp, lerpYaw, project } from './math.ts';
import { linearColor, Renderer, type Camera } from './renderer.ts';

/** A target resolved by the server: what the panel shows. */
export interface Resolved {
  title: string;
  excerpt?: string;
  image?: string;
  url: string;
  /** Short word on the button, e.g. «Prenota». */
  action?: string;
  external?: boolean;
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
  /** Address of the space; the viewer writes `<base>/<viewpoint>` and `#<hotspot>`. Missing: the address is left alone. */
  addressBase?: string;
  /** Called when the visitor leaves for the classic site. */
  onExit?: () => void;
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
    s.querySelector('.spazho-title')!.textContent =
      this.o.site?.name ?? this.text(this.o.space.name);
    const exit = s.querySelector<HTMLButtonElement>('.spazho-exit')!;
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
        this.renderer.setNodeTexture(slot.node, this.screenPicture(this.text(slot.value)));
    }
  }

  /** The default picture of a screen slot: the site's name and motto. */
  private screenPicture(title?: string): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 576;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 1024, 576);
    grad.addColorStop(0, '#0e6e68');
    grad.addColorStop(1, '#0a4a46');
    g.fillStyle = grad;
    g.fillRect(0, 0, 1024, 576);
    g.textAlign = 'center';
    g.fillStyle = '#ffffff';
    g.font = 'bold 140px system-ui, sans-serif';
    g.fillText(title ?? this.o.site?.name ?? '', 512, 270, 940);
    const tagline = this.o.site?.tagline;
    if (tagline && !title) {
      g.font = '38px system-ui, sans-serif';
      g.fillStyle = '#d7efe9';
      const words = tagline.split(' ');
      let line = '';
      let y = 360;
      for (const word of words) {
        if (g.measureText(line + word).width > 860 && line) {
          g.fillText(line.trim(), 512, y);
          line = '';
          y += 50;
        }
        line += word + ' ';
      }
      g.fillText(line.trim(), 512, y);
    }
    g.strokeStyle = this.o.site?.accent ? '#c25a2c' : '#c25a2c';
    g.lineWidth = 10;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(312, 500);
    for (let i = 0; i < 8; i++) {
      g.quadraticCurveTo(337 + i * 50, 482, 362 + i * 50, 500);
      g.quadraticCurveTo(387 + i * 50, 518, 412 + i * 50, 500);
    }
    g.stroke();
    return c;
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
    let drag: { x: number; y: number; yaw: number; pitch: number; id: number } | null = null;
    on(this.canvas, 'pointerdown', (e: PointerEvent) => {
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
    on(this.canvas, 'pointerup', end);
    on(this.canvas, 'pointercancel', end);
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
      if (!this.panel.hidden) this.closePanel();
      else this.close();
      e.preventDefault();
    });
    on(window, 'resize', () => this.request());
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

  /** Moves to a viewpoint: a short glide, or a jump with «reduce motion». */
  goTo(vp: Viewpoint, instant = false) {
    const previous = this.current;
    this.current = vp;
    this.closePanel(false);
    const fov = vp.view.fov ?? 60;
    if (instant || this.reduceMotion || !previous) {
      this.camera = {
        position: [...vp.position] as Vec3,
        yaw: vp.view.yaw,
        pitch: vp.view.pitch,
        fov,
      };
      this.moving = null;
    } else {
      const dist = Math.hypot(...(vp.position.map((v, i) => v - previous.position[i]!) as Vec3));
      this.animate(vp.position, vp.view.yaw, vp.view.pitch, fov, Math.min(1400, 500 + dist * 120));
    }
    this.buildButtons();
    this.writeAddress(null);
    this.live.textContent = this.text(vp.label);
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
    const width = this.stage.clientWidth;
    const height = this.stage.clientHeight;
    // Portrait screens see a narrow slice: widen the view so the place still reads.
    const fov =
      width < height ? Math.min(95, this.camera.fov / Math.sqrt(width / height)) : this.camera.fov;
    this.renderer.render(
      { ...this.camera, fov },
      width,
      height,
      Math.min(devicePixelRatio || 1, 2),
    );
    this.placeButtons(width, height);
    if (this.moving) this.request();
  }

  // -------------------------------------------------------------------------
  // Hotspots and passages

  private visibleHotspots(): Hotspot[] {
    return hotspotsFrom(this.o.space, this.current.id).filter(
      (h) => h.target?.kind === 'viewpoint' || this.o.resolved[h.id],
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
      b.addEventListener('click', () => {
        if (h.target?.kind === 'viewpoint') {
          const target = this.o.space.viewpoints.find(
            (p) => p.id === (h.target as { id: string }).id,
          );
          if (target) this.goTo(target);
        } else this.openPanel(h);
      });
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

  // -------------------------------------------------------------------------
  // Panel

  openPanel(h: Hotspot) {
    const r = this.o.resolved[h.id];
    if (!r) return;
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

  /** Back to the classic page; the focus returns where it was. */
  close() {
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
