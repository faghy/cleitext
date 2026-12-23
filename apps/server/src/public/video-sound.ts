/**
 * Sound for background videos (0.145.0). A video that starts by itself must
 * be muted (browsers refuse sound without a click), so a hero video stays
 * silent. Mark it with `data-cx-sound`:
 *
 * - on the video, or on an element holding it: a round speaker button
 *   appears in a corner (`data-cx-sound="bottom-left"`, `top-right`,
 *   `top-left`; bottom right by default);
 * - on a `<button>` of your own: it turns the nearest video's sound on and
 *   off, with `aria-pressed`; an empty button gets the speaker and the label,
 *   one with its own text keeps it.
 *
 * The first click starts the video again from the beginning, with sound;
 * the next ones mute it and turn it back on. Visitors who prefer reduced
 * motion get no autoplay: the poster stays until they press the button.
 * The script is added only to pages that use the attribute, and served
 * inline like the "back to top" arrow (its hash is in the admin's policy;
 * public pages allow inline scripts).
 */

const LABELS: Record<string, [on: string, off: string]> = {
  en: ['Turn sound on', 'Turn sound off'],
  it: ['Attiva audio', 'Disattiva audio'],
  es: ['Activar sonido', 'Desactivar sonido'],
  fr: ['Activer le son', 'Couper le son'],
  de: ['Ton einschalten', 'Ton ausschalten'],
  pt: ['Ativar som', 'Desativar som'],
};

export function videoSoundLabels(locale: string): [string, string] {
  return LABELS[locale.slice(0, 2).toLowerCase()] ?? LABELS.en!;
}

const STYLE = `.cx-sound{position:absolute;right:16px;bottom:16px;z-index:5;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:44px;height:44px;padding:0 12px;border:0;border-radius:22px;background:rgba(17,24,39,.72);color:#fff;font:600 14px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);transition:background .2s}
.cx-sound:hover{background:rgba(17,24,39,.9)}
.cx-sound:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
.cx-sound[hidden]{display:none}
.cx-sound.is-left{right:auto;left:16px}
.cx-sound.is-top{bottom:auto;top:16px}
button[data-cx-sound] svg{width:1.25em;height:1.25em;vertical-align:-.25em;margin-right:.35em}
.cx-sound svg{width:22px;height:22px;flex:none}
.cx-sound .cx-sound-text{white-space:nowrap}
.cx-sound[aria-pressed="true"] .cx-sound-text{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.cx-sound{transition:none}}
@media print{.cx-sound{display:none}}`;

const ICON_ON =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_OFF =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/** The script; `L` holds the two labels, `I` the two icons (muted, with sound). */
const SCRIPT = `(function(){var L=JSON.parse(document.getElementById('cx-sound-labels').textContent),I=[${JSON.stringify(ICON_OFF)},${JSON.stringify(ICON_ON)}],R=matchMedia('(prefers-reduced-motion: reduce)').matches;function near(el){if(el.tagName==='VIDEO')return el;var p=el;while(p&&p!==document.documentElement){var v=p.tagName==='VIDEO'?p:p.querySelector('video');if(v)return v;p=p.parentElement}return null}document.querySelectorAll('[data-cx-sound]').forEach(function(el){var v=near(el);if(!v||el.cxSound)return;el.cxSound=1;var b=el,own=el.tagName==='BUTTON',fill=own&&!el.textContent.trim()&&!el.children.length;if(!own){var host=el.tagName==='VIDEO'?el.parentElement:el;if(getComputedStyle(host).position==='static')host.style.position='relative';b=document.createElement('button');b.type='button';b.className='cx-sound';var at=(el.getAttribute('data-cx-sound')||'').toLowerCase();if(at.indexOf('left')>-1)b.classList.add('is-left');if(at.indexOf('top')>-1)b.classList.add('is-top');host.appendChild(b);fill=true}if(R&&v.autoplay){v.autoplay=false;v.pause()}function draw(){var s=!v.muted&&!v.paused;b.setAttribute('aria-pressed',s?'true':'false');if(fill){b.setAttribute('aria-label',s?L[1]:L[0]);b.title=s?L[1]:L[0];b.innerHTML=I[s?1:0]+'<span class="cx-sound-text">'+(s?L[1]:L[0])+'</span>'}}b.addEventListener('click',function(e){e.preventDefault();if(v.muted||v.paused){if(!v.cxStarted){v.cxStarted=1;try{v.currentTime=0}catch(x){}}v.muted=false;var p=v.play();if(p&&p.catch)p.catch(function(){})}else v.muted=true;draw()});v.addEventListener('volumechange',draw);v.addEventListener('play',draw);v.addEventListener('pause',draw);b.hidden=false;draw()})})();`;

/** Whether the page asks for sound buttons. */
export function usesVideoSound(html: string): boolean {
  return /\sdata-cx-sound[\s=>]/.test(html);
}

/** The style, the labels and the script, when the page uses `data-cx-sound`. */
export function withVideoSound(html: string, locale: string): string {
  if (!usesVideoSound(html) || html.includes('id="cx-sound-labels"')) return html;
  const labels = JSON.stringify(videoSoundLabels(locale)).replace(/</g, '\\u003c');
  const headAt = html.indexOf('</head>');
  if (headAt !== -1) {
    html = `${html.slice(0, headAt)}<style id="cx-sound-style">${STYLE}</style>${html.slice(headAt)}`;
  }
  const tail =
    `<script type="application/json" id="cx-sound-labels">${labels}</script>` +
    `<script data-cx-sound-script>${SCRIPT}</script>`;
  const at = html.lastIndexOf('</body>');
  return at === -1 ? html + tail : html.slice(0, at) + tail + html.slice(at);
}
