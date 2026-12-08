/**
 * A public demo (core 0.132, `CLEITEXT_DEMO=true`): whoever signs in with the
 * shared account can try every screen, but not what would reach outside the
 * demo or lock the next visitor out. The site is reset from a backup (`cleitext
 * restore`) every hour by the server, so content changes are allowed.
 */

/** Requests a demo refuses: method and path under `/api/v1` (query string left out). */
const REFUSED: readonly [method: string, path: RegExp][] = [
  // Code and files from outside: packages, uploads, updates.
  ['POST', /^\/plugins\/upload$/],
  ['DELETE', /^\/plugins\/[^/]+$/],
  ['POST', /^\/plugins\/[^/]+\/network$/],
  ['POST', /^\/catalog\/[^/]+\/[^/]+\/install$/],
  ['POST', /^\/themes\/upload$/],
  ['DELETE', /^\/themes\/[^/]+$/],
  ['POST', /^\/themes\/[^/]+\/child$/],
  ['POST', /^\/updates\/(core|auto\/run)$/],
  ['PUT', /^\/updates\/auto$/],
  ['POST', /^\/media$/],
  ['POST', /^\/profile\/avatar$/],
  // Email: the site's SMTP server.
  ['*', /^\/settings\/mail(\/.*)?$/],
  // The shared account: its email, password, two-factor and passkeys.
  ['PATCH', /^\/profile$/],
  ['POST', /^\/profile\/password$/],
  ['*', /^\/profile\/(2fa|passkeys)(\/.*)?$/],
  ['POST', /^\/auth\/password\/(forgot|reset)$/],
  // People and sites: invitations, accounts, domains.
  ['POST', /^\/users\/invite$/],
  // (and roles: the demo account could take its own away from the next visitor)
  ['PATCH', /^\/users\/[^/]+(\/account)?$/],
  ['DELETE', /^\/users\/[^/]+$/],
  ['POST', /^\/sites$/],
  ['*', /^\/sites\/(domains\/[^/]+|[^/]+\/domains)$/],
];

/** True when a demo refuses this request (`url` as received, with `/api/v1`). */
export function demoRefuses(method: string, url: string): boolean {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  const path = url.split('?')[0]!.replace(/\/+$/, '');
  // AI assistants (MCP) act for the account from outside: not in a demo.
  if (path === '/mcp' || path.startsWith('/oauth/')) return true;
  if (!path.startsWith('/api/v1/')) return false;
  const rest = path.slice('/api/v1'.length);
  return REFUSED.some(([m, re]) => (m === '*' || m === method) && re.test(rest));
}
