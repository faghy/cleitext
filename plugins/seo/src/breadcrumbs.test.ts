import { describe, expect, it } from 'vitest';
import { hasOwnBreadcrumbList } from './server';

describe('BreadcrumbList of the page itself (2.9.0)', () => {
  it('is found in a block of HTML with structured data', () => {
    const html =
      '<script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[]}</script>';
    expect(hasOwnBreadcrumbList({ blocks: [{ type: 'core/html', attrs: { html } }] })).toBe(true);
  });

  it('is not found in plain text or other structured data', () => {
    expect(
      hasOwnBreadcrumbList({
        blocks: [{ type: 'core/paragraph', attrs: { text: 'BreadcrumbList spiegato' } }],
      }),
    ).toBe(false);
    const faq = '<script type="application/ld+json">{"@type":"FAQPage"}</script>';
    expect(hasOwnBreadcrumbList({ blocks: [{ type: 'core/html', attrs: { html: faq } }] })).toBe(
      false,
    );
    expect(hasOwnBreadcrumbList(undefined)).toBe(false);
  });
});
