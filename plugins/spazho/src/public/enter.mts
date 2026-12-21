/**
 * The only Spazho script on a normal page load (a few hundred bytes once minified).
 * The page already shows the space as HTML: a list of places and links. This
 * script decides whether the 3D opens by itself, and loads the engine with a
 * dynamic import() only then, or when the visitor presses «Entra».
 *
 * The 3D opens by itself only when:
 * - the browser has WebGL2;
 * - the data saver is off;
 * - «reduce motion» is off;
 * - the visitor has not chosen the classic site before (kept in localStorage,
 *   a preference the visitor asked for: no tracking).
 *
 * © Serafino Christian. GPL-2.0-or-later.
 */

const PREF = 'spazho:mode';

interface PageData {
  auto?: boolean;
  [key: string]: unknown;
}

function canRun3d(): boolean {
  try {
    return Boolean(document.createElement('canvas').getContext('webgl2'));
  } catch {
    return false;
  }
}

function prefersClassic(): boolean {
  try {
    return localStorage.getItem(PREF) === 'classic';
  } catch {
    return false;
  }
}

function remember(mode: 'classic' | '3d') {
  try {
    if (mode === 'classic') localStorage.setItem(PREF, 'classic');
    else localStorage.removeItem(PREF);
  } catch {
    /* private browsing: nothing to remember */
  }
}

async function enter(root: HTMLElement, data: PageData, button: HTMLButtonElement | null) {
  button?.setAttribute('aria-busy', 'true');
  const engineUrl = new URL('./viewer.mjs', import.meta.url).href;
  try {
    const { Viewer } = await import(/* @vite-ignore */ engineUrl);
    const where = root.dataset.viewpoint
      ? { viewpoint: root.dataset.viewpoint, hotspot: location.hash.slice(1) || undefined }
      : undefined;
    await Viewer.open({ ...data, onExit: () => remember('classic') }, where);
  } catch (error) {
    console.error('[spazho]', error);
    document.querySelector('.spazho-stage')?.remove();
    document.documentElement.style.overflow = '';
    if (button) button.hidden = true;
  } finally {
    button?.removeAttribute('aria-busy');
  }
}

function init() {
  const root = document.querySelector<HTMLElement>('[data-spazho]');
  const json = root?.querySelector('script[type="application/json"]');
  if (!root || !json) return;
  const data = JSON.parse(json.textContent || '{}') as PageData;
  const button = root.querySelector<HTMLButtonElement>('[data-spazho-enter]');
  if (!canRun3d()) return; // the button stays hidden: the page is the site
  if (button) {
    button.hidden = false;
    button.addEventListener('click', () => {
      remember('3d');
      void enter(root, data, button);
    });
  }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  const quiet = conn?.saveData || matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (data.auto !== false && !quiet && !prefersClassic()) void enter(root, data, button);
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
