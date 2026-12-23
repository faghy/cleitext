import { describe, expect, it } from 'vitest';
import { inlineScriptHashes } from '../src/common/security-headers.js';
import { usesVideoSound, videoSoundLabels, withVideoSound } from '../src/public/video-sound.js';

const page = (body: string) =>
  `<html lang="it"><head><title>x</title></head><body>${body}</body></html>`;
const hero =
  '<div class="hero" data-cx-sound><video autoplay muted loop playsinline src="/media/a.mp4"></video></div>';

describe('video sound buttons', () => {
  it('leaves pages without the attribute alone', () => {
    const html = page('<video autoplay muted></video><p>data-cx-sound in text</p>');
    expect(usesVideoSound(html)).toBe(false);
    expect(withVideoSound(html, 'it')).toBe(html);
  });

  it('adds the style, the labels and the script once', () => {
    const once = withVideoSound(page(hero), 'it');
    expect(once).toContain('<style id="cx-sound-style">');
    expect(once.indexOf('cx-sound-style')).toBeLessThan(once.indexOf('</head>'));
    expect(once).toContain('["Attiva audio","Disattiva audio"]');
    expect(once.match(/data-cx-sound-script/g)).toHaveLength(1);
    expect(once.indexOf('data-cx-sound-script')).toBeLessThan(once.indexOf('</body>'));
    expect(withVideoSound(once, 'it')).toBe(once);
  });

  it('recognises the attribute on a button with a corner value', () => {
    expect(usesVideoSound('<button data-cx-sound="top-left"></button>')).toBe(true);
    expect(usesVideoSound('<button type="button" data-cx-sound>Audio</button>')).toBe(true);
  });

  it('speaks the page language, English otherwise', () => {
    expect(videoSoundLabels('it-IT')).toEqual(['Attiva audio', 'Disattiva audio']);
    expect(videoSoundLabels('xx')).toEqual(['Turn sound on', 'Turn sound off']);
  });

  it('keeps its script hashable for the admin policy and the JSON labels inert', () => {
    const html = withVideoSound(page(hero), 'en');
    // Two inline scripts: the labels (JSON, never executed) and the code.
    expect(inlineScriptHashes(html)).toHaveLength(2);
    expect(html).not.toMatch(/<\/script>[^<]*<\/script>/);
  });
});
