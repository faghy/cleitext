/**
 * Userlist: the pure part (no browser, no server), shared by the admin page
 * and the server: who is chosen, the email draft (.eml) and the CSV file.
 */

export interface Contact {
  id: string;
  email: string;
  displayName: string;
  status: 'active' | 'invited' | 'suspended';
  role: { slug: string; name: string };
}

/** Placeholders of the subject and the text: the site, its sign-in address, the person. */
export interface Placeholders {
  site: string;
  login: string;
  name?: string;
}

export const EMAIL_RE = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[^\s@<>(),;:"[\]\\]+$/;

/** People of the chosen roles, with a usable address, each address once. */
export function chooseContacts(people: Contact[], roles: ReadonlySet<string>): Contact[] {
  const seen = new Set<string>();
  const out: Contact[] = [];
  for (const person of people) {
    if (!roles.has(person.role.slug)) continue;
    const key = person.email.trim().toLowerCase();
    if (!EMAIL_RE.test(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(person);
  }
  return out;
}

/** How many people each role has, for the boxes of the filter. */
export function countByRole(people: Contact[]): Map<string, { name: string; count: number }> {
  const roles = new Map<string, { name: string; count: number }>();
  for (const person of people) {
    const role = roles.get(person.role.slug) ?? { name: person.role.name, count: 0 };
    role.count += 1;
    roles.set(person.role.slug, role);
  }
  return roles;
}

/** `{site}`, `{login}` and `{name}` in a text (`{name}` empty for a message to everyone). */
export function fillIn(text: string, values: Placeholders): string {
  return text
    .replaceAll('{site}', values.site)
    .replaceAll('{login}', values.login)
    .replaceAll('{name}', values.name ?? '');
}

export const DEFAULT_SUBJECT = '{site}: il nuovo accesso al sito / the new sign-in address';

export const DEFAULT_TEXT = [
  'Ciao {name},',
  '',
  '{site} ha un nuovo sistema di gestione. Da oggi si accede da questo indirizzo:',
  '{login}',
  '',
  'Se è il primo accesso, o non ricordi la password, scegli «Password dimenticata?»',
  'e inserisci questo indirizzo email: riceverai il link per sceglierne una nuova.',
  '',
  'Grazie,',
  '{site}',
  '',
  '---',
  '',
  'Hi {name},',
  '',
  '{site} has a new content management system. From today, sign in here:',
  '{login}',
  '',
  'If it is your first time, or you do not remember your password, choose',
  '"Lost your password?" and enter this email address: you will get a link',
  'to choose a new one.',
  '',
  'Thank you,',
  '{site}',
].join('\n');

const utf8 = new TextEncoder();

/** Base64 of the UTF-8 bytes, in the browser as on the server. */
function base64(text: string): string {
  let binary = '';
  for (const byte of utf8.encode(text)) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** One header line: the text alone, line breaks taken out (header injection). */
const oneLine = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();

/** RFC 2047 for a header with characters outside ASCII. */
function encodeWord(value: string): string {
  const text = oneLine(value);
  if (/^[\x20-\x7e]*$/.test(text)) return text;
  // Words of at most 45 bytes (60 base64 characters), on lines of their own.
  const words: string[] = [];
  let chunk = '';
  for (const char of text) {
    if (utf8.encode(chunk + char).length > 45) {
      words.push(chunk);
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${base64(w)}?=`).join('\r\n ');
}

function base64Lines(text: string): string {
  const encoded = base64(text.replace(/\r?\n/g, '\r\n'));
  return encoded.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

/** The email date (RFC 5322), in UTC. */
function mailDate(date: Date): string {
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${days[date.getUTCDay()]}, ${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

/**
 * An email draft (.eml) to everyone, in Bcc: no one sees the others'
 * addresses. `X-Unsent: 1` makes Outlook open it as a message to send;
 * Thunderbird and Apple Mail open it and send it with "Edit as new".
 */
export function buildEml(input: {
  subject: string;
  text: string;
  bcc: string[];
  date?: Date;
}): string {
  const addresses = input.bcc.map(oneLine).filter((a) => EMAIL_RE.test(a));
  const headers = [
    'MIME-Version: 1.0',
    `Date: ${mailDate(input.date ?? new Date())}`,
    'X-Unsent: 1',
    'To: undisclosed-recipients:;',
    `Bcc: ${addresses.join(',\r\n ')}`,
    `Subject: ${encodeWord(input.subject)}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
  ];
  return `${headers.join('\r\n')}\r\n\r\n${base64Lines(input.text)}\r\n`;
}

/** A CSV cell, also kept from being read as a formula by spreadsheets. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",;\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

const STATUS_IT: Record<Contact['status'], string> = {
  active: 'attivo',
  invited: 'invitato',
  suspended: 'sospeso',
};

/** Name, email, role and status, with a BOM so Excel reads the accents. */
export function buildCsv(people: Contact[], italian: boolean): string {
  const head = italian ? ['Nome', 'Email', 'Ruolo', 'Stato'] : ['Name', 'Email', 'Role', 'Status'];
  const rows = people.map((p) => [
    p.displayName,
    p.email,
    p.role.name,
    italian ? STATUS_IT[p.status] : p.status,
  ]);
  return `\ufeff${[head, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
