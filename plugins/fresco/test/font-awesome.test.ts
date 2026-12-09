import { beforeAll, describe, expect, it } from 'vitest';
import icons from '../src/public/icons.json';
import { setIconData, type IconData } from '../src/core/icons.js';
import { fontAwesomeSvg, sanitizeRich } from '../src/core/sanitize.js';

describe('Font Awesome icons in rich text (2.16.0)', () => {
  beforeAll(() => {
    setIconData(icons as unknown as IconData);
  });

  it('draws the icon of every way of writing it', () => {
    for (const classes of ['fa fa-heart', 'fas fa-heart', 'fa-solid fa-heart', 'fa-heart fas']) {
      expect(fontAwesomeSvg(classes)).toMatch(/^<svg class="fr-icon" viewBox="0 0 \d+ \d+"/);
    }
    // The outlined icons of Font Awesome 4 are the regular ones.
    expect(fontAwesomeSvg('fa fa-heart-o')).toBe(fontAwesomeSvg('far fa-heart'));
    // The brands, and the old "f" of Facebook.
    expect(fontAwesomeSvg('fab fa-instagram')).toBeTruthy();
    expect(fontAwesomeSvg('fa fa-facebook')).toBe(fontAwesomeSvg('fab fa-facebook-f'));
    // Not an icon, or an unknown one: left as it is.
    expect(fontAwesomeSvg('fa-fw')).toBeNull();
    expect(fontAwesomeSvg('fa fa-no-such-icon-here')).toBeNull();
    expect(fontAwesomeSvg('emphasis')).toBeNull();
  });

  it('keeps the classes and the size, and leaves other italics alone', () => {
    const html = sanitizeRich('<p><i class="fa fa-phone fa-2x"></i> Call us, <i>today</i></p>');
    expect(html).toMatch(
      /^<p><i class="fa fa-phone fa-2x fr-fa" aria-hidden="true" style="font-size:2em"><svg class="fr-icon"[^>]*><path fill="currentColor" d="[^"]+"\/><\/svg><\/i> Call us, <i>today<\/i><\/p>$/,
    );
    // Saved again from the editor (the svg dropped): the same result.
    expect(sanitizeRich(html.replace(/<svg[\s\S]*?<\/svg>/, ''))).toBe(html);
  });
});
