/**
 * Hide empty tabs (Fresco 2.15): the option on Tabs, and frontend.js's
 * check of which panels show nothing (on a small DOM built with htmlparser2).
 */
import { Parser } from 'htmlparser2';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { withDefaults } from '../src/core/css.js';
import type { FrescoNode, RenderContext } from '../src/core/model.js';
import { tabs } from '../src/elements/nested.js';
import { showsContent, tabForKey, type PanelNode } from '../src/public/tabs-empty.js';

interface FakeElement extends PanelNode {
  childNodes: PanelNode[];
  attrs: Record<string, string>;
}

/** The body of some HTML as DOM-like nodes. */
function dom(html: string): FakeElement {
  const element = (tagName: string, attrs: Record<string, string>): FakeElement => ({
    nodeType: 1,
    nodeValue: null,
    tagName: tagName.toUpperCase(),
    attrs,
    childNodes: [],
    getAttribute: (name) => attrs[name] ?? null,
  });
  const root = element('div', {});
  const stack: FakeElement[] = [root];
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const el = element(name, attrs);
        stack.at(-1)!.childNodes.push(el);
        stack.push(el);
      },
      ontext(text) {
        stack.at(-1)!.childNodes.push({ nodeType: 3, nodeValue: text, childNodes: [] });
      },
      onclosetag() {
        if (stack.length > 1) stack.pop();
      },
    },
    { decodeEntities: true },
  );
  parser.write(html);
  parser.end();
  return root;
}

const TITLE = '<button class="fr-tabs__mobile-title" data-fr-tab="0">Specs</button>';

describe('which tab panels show nothing', () => {
  it('leaves out the accordion title, empty field rows, scripts and blank text', () => {
    expect(showsContent(dom(`${TITLE}<div class="fr-e"> \n </div>`))).toBe(false);
    expect(
      showsContent(
        dom(
          `${TITLE}<div class="fr-e"><div class="fr-field-row is-empty"><span>Weight</span><span></span></div>` +
            '<div class="fr-field-row is-empty"><svg></svg>Color</div><style>.x{}</style></div>',
        ),
      ),
    ).toBe(false);
  });

  it('counts text, media and form fields', () => {
    expect(
      showsContent(
        dom(`${TITLE}<div class="fr-field-row is-empty">A</div><div class="fr-field-row">B</div>`),
      ),
    ).toBe(true);
    expect(showsContent(dom(`${TITLE}<div><img src="/a.jpg" alt=""></div>`))).toBe(true);
    expect(showsContent(dom(`${TITLE}<div><svg viewBox="0 0 1 1"></svg></div>`))).toBe(true);
    expect(showsContent(dom(`${TITLE}<form><input name="q"></form>`))).toBe(true);
  });
});

describe('moving between the tabs left', () => {
  const hidden = [true, false, true, false];
  it('skips hidden tabs with the arrows, Home and End', () => {
    expect(tabForKey(hidden, 1, 'ArrowRight')).toBe(3);
    expect(tabForKey(hidden, 3, 'ArrowRight')).toBe(1);
    expect(tabForKey(hidden, 1, 'ArrowLeft')).toBe(3);
    expect(tabForKey(hidden, 3, 'ArrowUp')).toBe(1);
    expect(tabForKey(hidden, 3, 'Home')).toBe(1);
    expect(tabForKey(hidden, 1, 'End')).toBe(3);
    expect(tabForKey(hidden, 1, 'Enter')).toBe(-1);
    expect(tabForKey([true, true], 0, 'ArrowRight')).toBe(-1);
    expect(tabForKey([false, false, false], 2, 'ArrowRight')).toBe(0);
  });
});

describe('the option on Tabs', () => {
  const item = (id: string): FrescoNode => ({
    id,
    type: 'fresco/container',
    v: 1,
    attrs: { _title: id },
    children: [],
  });
  const render = (attrs: Record<string, unknown>, editing = false) => {
    const node: FrescoNode = {
      id: 'abc123',
      type: 'fresco/tabs',
      v: 1,
      attrs,
      children: [item('a'), item('b')],
    };
    const context: RenderContext = {
      media: new Map(),
      locale: 'en',
      editing,
      site: { title: '', tagline: '', home: '/' },
    };
    const items = node.children!.map((k) => <div key={k.id} />);
    return renderToStaticMarkup(
      <>
        {tabs.render({
          node,
          settings: withDefaults(tabs, attrs),
          context,
          items,
          children: items,
        })}
      </>,
    );
  };

  it('is off by default, marks the tabs when on, and not in the editor', () => {
    expect(withDefaults(tabs, {}).hide_empty).toBeFalsy();
    expect(render({})).not.toContain('fr-tabs--hide-empty');
    expect(render({ hide_empty: true })).toContain('fr-tabs--hide-empty');
    expect(render({ hide_empty: true }, true)).not.toContain('fr-tabs--hide-empty');
  });
});
