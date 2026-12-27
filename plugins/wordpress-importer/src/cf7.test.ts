import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CxdBlock } from '@cleitext/blocks';
import {
  cf7Recipients,
  commonRecipient,
  convertCf7,
  fieldName,
  parseTags,
  type Cf7Form,
} from './cf7';
import { wxrToDocument } from './wxr';

const fixtures = new URL('../../../apps/server/test/fixtures/wxr/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, fixtures), 'utf8');

describe('Contact Form 7 tags', () => {
  it('are read with their options, values and enclosed text', () => {
    const [text, acceptance, submit] = parseTags(
      '[text* your-name class:big placeholder "Name"] [acceptance ok optional] I agree [/acceptance] [submit "Go"]',
    );
    expect(text).toMatchObject({
      type: 'text',
      required: true,
      name: 'your-name',
      options: ['class:big', 'placeholder'],
      values: ['Name'],
    });
    expect(acceptance).toMatchObject({
      type: 'acceptance',
      options: ['optional'],
      content: ' I agree ',
    });
    expect(submit).toMatchObject({ type: 'submit', values: ['Go'] });
    expect(fieldName('Your Name!')).toBe('your-name');
  });

  it('keeps grid columns, a consent written after its tag and a button written in HTML', () => {
    const { attrs } = convertCf7({
      id: 2,
      title: 'Contact form 1',
      hash: '',
      template:
        '<div class="row"><div class="col-md-6">[text* name placeholder "Name"]</div><div class="col-md-6">[email* email placeholder "Email"]</div>' +
        '<div class="col-lg-12">[textarea message placeholder "Message"]</div>' +
        '<div class="col-sm-12">[acceptance acceptance-720] Acconsento al trattamento dei dati <a href="/privacy-policy">Privacy Policy</a>\n' +
        '    <button type="submit" class="send_btn">Send Message</button></div></div>',
      mail: null,
      messages: null,
    } as never);
    const fields = attrs.fields as { name: string; width: string; label: string }[];
    expect(fields.map((f) => [f.name, f.width])).toEqual([
      ['name', '1/2'],
      ['email', '1/2'],
      ['message', 'full'],
      ['acceptance-720', 'full'],
    ]);
    expect(fields[3]!.label).toBe(
      'Acconsento al trattamento dei dati <a href="/privacy-policy">Privacy Policy</a>',
    );
    expect(attrs.buttonLabel).toBe('Send Message');
  });

  it('become Forms fields, with labels from the markup around them', () => {
    const { attrs, warnings } = convertCf7(
      {
        id: 1,
        title: 'Hotel',
        hash: '',
        template:
          '<p>Name*<br />[text* name]</p><p>[email* email placeholder "Email*"]</p><label>Notes [textarea notes]Hello[/textarea]</label><p>Checks</p>[checkbox opt default:2 "A" "B"][hidden secret "x"][submit]',
        mail: {
          subject: '[_site_title] – [name] [_remote_ip]',
          recipient: '[_site_admin_email]',
          additional_headers: '',
        },
        mail2: null,
        messages: null,
      },
      'Hotel Aurora',
    );
    expect(attrs).toEqual({
      formName: 'Hotel',
      buttonLabel: 'Send',
      fields: [
        { name: 'name', type: 'text', label: 'Name', width: 'full', required: true },
        {
          name: 'email',
          type: 'email',
          label: '',
          width: 'full',
          required: true,
          placeholder: 'Email*',
        },
        { name: 'notes', type: 'textarea', label: 'Notes', width: 'full', value: 'Hello' },
        {
          name: 'opt',
          type: 'checkbox',
          label: 'Checks',
          width: 'full',
          options: 'A\nB',
          value: 'B',
        },
        { name: 'secret', type: 'hidden', label: 'secret', width: 'full', value: 'x' },
      ],
      subject: 'Hotel Aurora – {name}',
    });
    expect(warnings).toEqual([]);
  });

  it('turn a menu with several choices into checkboxes', () => {
    const { attrs, warnings } = convertCf7({
      id: 1,
      title: 'X',
      hash: '',
      template: '[select* rooms multiple "Single|s" "Double|d"]',
      mail: null,
      mail2: null,
      messages: null,
    });
    expect((attrs.fields as unknown[])[0]).toMatchObject({
      type: 'checkbox',
      options: 's|Single\nd|Double',
    });
    expect(warnings[0]).toContain('became checkboxes');
  });
});

describe('the addresses of Contact Form 7 forms (Forms 1.13.0)', () => {
  const form = (id: number, recipient: string): Cf7Form => ({
    id,
    title: `Form ${id}`,
    hash: '',
    template: '[email* your-email] [submit "Go"]',
    mail: { recipient },
    mail2: null,
    messages: null,
  });

  it('are read as plain addresses, or not at all when built from tags', () => {
    expect(cf7Recipients(form(1, '[_site_admin_email]'))).toEqual([]);
    expect(cf7Recipients(form(1, ''))).toEqual([]);
    expect(
      cf7Recipients(form(1, 'Office <Office@example.com>, b@example.com;b@example.com')),
    ).toEqual(['office@example.com', 'b@example.com']);
    expect(cf7Recipients(form(1, '[your-email]'))).toBeNull();
    expect(cf7Recipients(form(1, 'not an address'))).toBeNull();
  });

  it('keep the address of most forms for the site, the others on their form', () => {
    const forms = [
      form(1, 'info@example.com'),
      form(2, 'info@example.com'),
      form(3, 'Desk <desk@example.com>'),
      form(4, '[_site_admin_email]'),
    ];
    const common = commonRecipient(forms);
    expect(common).toBe('info@example.com');
    expect(convertCf7(forms[0]!, '', common)).toMatchObject({ warnings: [] });
    expect(convertCf7(forms[0]!, '', common).attrs.recipient).toBeUndefined();
    const desk = convertCf7(forms[2]!, '', common);
    expect(desk.attrs.recipient).toBe('desk@example.com');
    expect(desk.warnings).toEqual([
      'its messages go to desk@example.com, as before, once the address is among the other addresses in Settings → Forms',
    ]);
    expect(convertCf7(forms[3]!, '', common).attrs.recipient).toBeUndefined();
    // Built from a field: left to the site's address, as before.
    const tagged = convertCf7(form(5, '[your-email]'), '', common);
    expect(tagged.attrs.recipient).toBeUndefined();
    expect(tagged.warnings[0]).toContain('Forms sends every form to the address in Settings');
    expect(commonRecipient([form(1, '[_site_admin_email]')])).toBe('');
  });
});

describe('a site with Contact Form 7', () => {
  const { document, warnings } = wxrToDocument(read('cf7.xml'), { locale: 'en' });
  const forms = (ref: string) =>
    document
      .entries!.find((e) => e.ref === ref)!
      .document.blocks.filter((b): b is CxdBlock => (b as CxdBlock).type === 'forms/contact');

  it('shows Forms blocks where the shortcodes were, by id, title or hash', () => {
    const [booking] = forms('post:70');
    expect(booking!.attrs).toMatchObject({
      formName: 'Booking',
      buttonLabel: 'Send request',
      subject: 'Rooms by the sea booking from {your-name}',
      replyTo: 'your-email',
      successMessage: 'Thank you, we will reply within a day.',
      submitInline: true,
    });
    const fields = booking!.attrs.fields as { name: string; type: string; label: string }[];
    expect(fields.map((f) => [f.name, f.type, f.label])).toEqual([
      ['your-name', 'text', 'Your name'],
      ['your-email', 'email', 'Your email'],
      ['your-phone', 'tel', 'Phone'],
      ['your-site', 'url', 'Website'],
      ['guests', 'number', 'Guests'],
      ['arrival', 'date', 'Arrival'],
      ['room', 'select', 'Room'],
      ['extras', 'checkbox', 'Extras'],
      ['contact-by', 'radio', 'Contact me by'],
      ['your-message', 'textarea', 'Your message'],
      ['privacy', 'acceptance', 'I accept the <a href="/privacy-policy">privacy policy</a>'],
    ]);
    expect(fields[4]).toMatchObject({ min: '1', max: '8', value: '2' });
    expect(fields[6]).toMatchObject({
      placeholder: 'Choose a room',
      options: 'single|Single\ndouble|Double',
      value: 'double',
    });
    // By title, and by CF7 5.8's hash.
    expect(forms('post:71').map((b) => b.attrs.formName)).toEqual(['Newsletter', 'Booking']);
    expect(forms('post:71')[0]!.attrs.fields).toEqual([
      {
        name: 'news-email',
        type: 'email',
        label: '',
        width: 'full',
        required: true,
        placeholder: 'Your email',
      },
      { name: 'consent', type: 'checkbox', label: 'Send me news', width: 'full' },
    ]);
  });

  it('reports what Forms cannot do, and the forms missing from the export', () => {
    const report = warnings.join('\n');
    expect(report).toContain('Contact Form 7 form "Booking": the quiz "capital" was left out');
    expect(report).toContain('the file upload "cv" was left out');
    expect(report).toContain('the field [dynamictext source] has no equivalent');
    // The address of most forms goes to Settings → Forms; the blocks keep none.
    expect(report).toContain(
      'Contact Form 7 sent most messages to bookings@rooms.example.com: set it as the address in Settings → Forms.',
    );
    expect(report).not.toContain('its messages go');
    expect(forms('post:70')[0]!.attrs.recipient).toBeUndefined();
    expect(report).toContain('its autoresponder (Mail (2)) was left out');
    expect(report).toContain('3 Contact Form 7 shortcode(s) became Forms blocks (2 form(s))');
    expect(report).toContain(
      '[contact-form-7 id="99" title="Gone"]: the form is not in the export',
    );
    expect(forms('post:72')).toEqual([]);
  });
});

describe('a site with Contact Form 7 blocks, hidden fields and Zapier', () => {
  const xml = read('cf7-block.xml');
  const { document, warnings } = wxrToDocument(xml, { locale: 'en' });
  const blocks = (ref: string) =>
    document.entries!.find((e) => e.ref === ref)!.document.blocks as CxdBlock[];

  it('turns the CF7 block into a Forms block, keeping its classes on a group', () => {
    const group = blocks('post:300').find((b) => b.type === 'core/group')!;
    expect(group.attrs).toEqual({ className: 'col-md-6 mx-auto' });
    const form = group.children![0]!;
    expect(form.type).toBe('forms/contact');
    expect(form.attrs.formName).toBe('Form Zapier');
    expect(
      (form.attrs.fields as { name: string; type: string; label: string; value?: string }[]).map(
        (f) => [f.name, f.type, f.label, f.value],
      ),
    ).toEqual([
      ['service', 'hidden', 'service', 'Mould removal'],
      ['product-id', 'hidden', 'product-id', 'PROD-EXAMPLE-1'],
      ['full-name', 'text', 'Full name', undefined],
      ['town', 'text', 'Town', undefined],
      ['phone', 'tel', 'Phone', undefined],
      ['email', 'email', 'Email', undefined],
      ['request', 'textarea', 'Request', undefined],
    ]);
    expect(blocks('post:301').map((b) => b.type)).toEqual(['forms/contact']);
    const report = warnings.join('\n');
    expect(report).toContain('2 Contact Form 7 shortcode(s) became Forms blocks (1 form(s))');
    expect(report).not.toContain('contains shortcodes');
  });

  it('hands its Zapier webhook to Zaphook, turned off, with the hidden values', () => {
    expect(document.plugins?.zaphook).toEqual({
      version: 1,
      webhooks: [
        {
          label: 'Zapier – Form Zapier',
          url: 'https://hooks.zapier.com/hooks/catch/0/xxx/',
          enabled: false,
          scope: 'selected',
          forms: ['Form Zapier'],
          fixedFields: [
            { name: 'service', value: 'Mould removal' },
            { name: 'product-id', value: 'PROD-EXAMPLE-1' },
          ],
          skipMail: true,
        },
      ],
    });
    expect(warnings.join('\n')).toContain(
      '1 Zapier webhook(s) of Contact Form 7 became Zaphook webhooks, turned off',
    );
  });

  it('says to export again when the pages use forms the export does not have', () => {
    const without = xml.replace(/<item>[\s\S]*?wpcf7_contact_form[\s\S]*?<\/item>/, '');
    const result = wxrToDocument(without, { locale: 'en' });
    const report = result.warnings.join('\n');
    expect(report).toContain(
      '1 Contact Form 7 form(s) are used on the pages, but the export has none of the forms',
    );
    expect(report).not.toContain('the form is not in the export');
    expect(result.document.plugins?.zaphook).toBeUndefined();
  });
});
