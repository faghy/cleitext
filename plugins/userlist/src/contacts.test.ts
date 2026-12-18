import { describe, expect, it } from 'vitest';
import { buildCsv, buildEml, chooseContacts, type Contact, countByRole, fillIn } from './contacts';

const person = (id: string, email: string, role: string, name = id): Contact => ({
  id,
  email,
  displayName: name,
  status: 'active',
  role: { slug: role, name: role[0]!.toUpperCase() + role.slice(1) },
});

const people = [
  person('a', 'admin@site.it', 'administrator'),
  person('b', 'mario@papernest.com', 'author', 'Mario Rossi'),
  person('c', 'MARIO@papernest.com', 'author'),
  person('d', 'not-an-address', 'author'),
  person('e', 'lia@selectra.net', 'editor'),
];

describe('choosing people', () => {
  it('keeps the chosen roles, each address once, only usable addresses', () => {
    const chosen = chooseContacts(people, new Set(['author', 'editor']));
    expect(chosen.map((p) => p.id)).toEqual(['b', 'e']);
  });

  it('counts the people of each role', () => {
    const roles = countByRole(people);
    expect(roles.get('author')).toEqual({ name: 'Author', count: 3 });
    expect(roles.get('administrator')?.count).toBe(1);
  });

  it('fills in the site, the sign-in address and the name', () => {
    expect(
      fillIn('Ciao {name}, vai su {login} ({site})', {
        site: 'GP',
        login: 'https://x/cl-admin/',
        name: 'Lia',
      }),
    ).toBe('Ciao Lia, vai su https://x/cl-admin/ (GP)');
  });
});

describe('the email draft', () => {
  const eml = buildEml({
    subject: 'Geekpress: il nuovo accesso è qui',
    text: 'Riga uno\nRiga due: àèì',
    bcc: ['a@x.it', 'b@y.com', 'bad\r\nBcc: evil@z.com'],
    date: new Date(Date.UTC(2026, 11, 18, 9, 5, 0)),
  });
  const [head = '', body = ''] = eml.split('\r\n\r\n');

  it('is a draft to send, with everyone in Bcc and no one in To or Cc', () => {
    expect(head).toContain('X-Unsent: 1');
    expect(head).toContain('To: undisclosed-recipients:;');
    expect(head).not.toMatch(/^Cc:/m);
    expect(head).toContain('Bcc: a@x.it,\r\n b@y.com');
    expect(head).toContain('Date: Fri, 18 Dec 2026 09:05:00 +0000');
  });

  it('never lets an address add a header', () => {
    expect(eml).not.toContain('evil@z.com');
  });

  it('encodes the subject and the text as UTF-8', () => {
    const subject = /^Subject: (.+(?:\r\n .+)*)/m.exec(head)![1]!;
    const decoded = subject
      .split('\r\n ')
      .map((w) =>
        new TextDecoder().decode(
          Uint8Array.from(atob(/\?B\?(.+)\?=/.exec(w)![1]!), (c) => c.charCodeAt(0)),
        ),
      )
      .join('');
    expect(decoded).toBe('Geekpress: il nuovo accesso è qui');
    const text = new TextDecoder().decode(
      Uint8Array.from(atob(body.replace(/\s/g, '')), (c) => c.charCodeAt(0)),
    );
    expect(text).toBe('Riga uno\r\nRiga due: àèì');
  });
});

describe('the CSV file', () => {
  it('has a header, quotes cells and keeps formulas out', () => {
    const csv = buildCsv(
      [
        person('b', 'mario@papernest.com', 'author', 'Rossi, Mario'),
        person('x', 'x@y.it', 'author', '=HYPERLINK("http://evil")'),
      ],
      true,
    );
    const lines = csv.replace('\ufeff', '').trim().split('\r\n');
    expect(lines[0]).toBe('Nome,Email,Ruolo,Stato');
    expect(lines[1]).toBe('"Rossi, Mario",mario@papernest.com,Author,attivo');
    expect(lines[2]).toBe(`"'=HYPERLINK(""http://evil"")",x@y.it,Author,attivo`);
  });
});
