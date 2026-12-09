import { ICONS } from './icons';
import {
  amounts as parseAmounts,
  bitcoin,
  customUrl,
  iban,
  ibanGroups,
  paypalTakesAmount,
  paypalUrl,
  SERVICES,
  serviceUrl,
  taxCode,
} from './services';

/** The settings that shape the donation box (Settings → Dona). */
export interface DonaConfig {
  title: string;
  message: string;
  currency: string;
  /** Raw values of the services, by id (see `SERVICES`). */
  services: Record<string, string>;
  amounts: string;
  iban: string;
  holder: string;
  bank: string;
  reason: string;
  taxCode: string;
  bitcoin: string;
  links: { label: string; url: string }[];
  look: 'labels' | 'icons';
}

export const EMPTY_CONFIG: DonaConfig = {
  title: '',
  message: '',
  currency: 'EUR',
  services: {},
  amounts: '',
  iban: '',
  holder: '',
  bank: '',
  reason: '',
  taxCode: '',
  bitcoin: '',
  links: [],
  look: 'labels',
};

export const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'] as const;

interface Strings {
  title: string;
  online: string;
  transfer: string;
  iban: string;
  holder: string;
  bank: string;
  reason: string;
  fiveTitle: string;
  five: string;
  bitcoin: string;
  copy: string;
  copied: string;
  other: string;
  withPaypal: string;
}

const STRINGS: Record<'en' | 'it' | 'es' | 'de', Strings> = {
  en: {
    title: 'Support us',
    online: 'Donate online:',
    transfer: 'Bank transfer',
    iban: 'IBAN',
    holder: 'Account holder',
    bank: 'Bank',
    reason: 'Reference',
    fiveTitle: '5×1000',
    five: 'Italian taxpayers can give their 5×1000: sign the box in the tax return and write this tax code.',
    bitcoin: 'Bitcoin',
    copy: 'Copy',
    copied: 'Copied',
    other: 'Other amount',
    withPaypal: 'Donate with PayPal:',
  },
  it: {
    title: 'Sostienici',
    online: 'Dona online:',
    transfer: 'Bonifico bancario',
    iban: 'IBAN',
    holder: 'Intestatario',
    bank: 'Banca',
    reason: 'Causale',
    fiveTitle: '5×1000',
    five: 'Dona il tuo 5×1000: nella dichiarazione dei redditi firma nel riquadro e scrivi questo codice fiscale.',
    bitcoin: 'Bitcoin',
    copy: 'Copia',
    copied: 'Copiato',
    other: 'Altro importo',
    withPaypal: 'Dona con PayPal:',
  },
  es: {
    title: 'Apóyanos',
    online: 'Dona en línea:',
    transfer: 'Transferencia bancaria',
    iban: 'IBAN',
    holder: 'Titular',
    bank: 'Banco',
    reason: 'Concepto',
    fiveTitle: '5×1000',
    five: 'Los contribuyentes italianos pueden destinar su 5×1000: firma en la casilla de la declaración y escribe este código fiscal.',
    bitcoin: 'Bitcoin',
    copy: 'Copiar',
    copied: 'Copiado',
    other: 'Otro importe',
    withPaypal: 'Dona con PayPal:',
  },
  de: {
    title: 'Unterstütze uns',
    online: 'Online spenden:',
    transfer: 'Banküberweisung',
    iban: 'IBAN',
    holder: 'Kontoinhaber',
    bank: 'Bank',
    reason: 'Verwendungszweck',
    fiveTitle: '5×1000',
    five: 'Italienische Steuerzahler können ihre 5×1000 spenden: im Feld der Steuererklärung unterschreiben und diese Steuernummer eintragen.',
    bitcoin: 'Bitcoin',
    copy: 'Kopieren',
    copied: 'Kopiert',
    other: 'Anderer Betrag',
    withPaypal: 'Mit PayPal spenden:',
  },
};

export function stringsFor(locale: string): Strings {
  const lang = locale.slice(0, 2).toLowerCase();
  return STRINGS[(lang in STRINGS ? lang : 'en') as keyof typeof STRINGS];
}

const SYMBOLS: Record<string, string> = { EUR: '€', USD: '$', GBP: '£', CHF: 'CHF' };

/** An amount as people read it in the page language: `5 €`, `$5`, `12,50 €`. */
export function money(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    }).format(value);
  } catch {
    return `${value} ${SYMBOLS[currency] ?? currency}`;
  }
}

function Icon({ name }: { name: string }) {
  const icon = ICONS[name];
  if (!icon) return null;
  return (
    <svg className="dn-icon" viewBox={icon.viewBox} aria-hidden="true" focusable="false">
      <path d={icon.d} />
    </svg>
  );
}

/** A value with its copy button (shown by the page script). */
function Copyable({ value, shown, t }: { value: string; shown: string; t: Strings }) {
  return (
    <span className="dn-copyable">
      <code className="dn-value">{shown}</code>
      <button
        type="button"
        className="dn-copy"
        data-dn-copy={value}
        data-dn-copied={t.copied}
        hidden
      >
        <Icon name="copy" />
        <span>{t.copy}</span>
      </button>
    </span>
  );
}

export interface Donation {
  id: string;
  label: string;
  url: string;
}

/** The donation links the settings give, in the order of `SERVICES`, then the custom ones. */
export function donationLinks(config: DonaConfig): Donation[] {
  const out: Donation[] = [];
  for (const service of SERVICES) {
    const url = serviceUrl(service.id, config.services[service.id], config.currency);
    if (url) out.push({ id: service.id, label: service.label, url });
  }
  for (const link of config.links) {
    const url = customUrl(link.url);
    const label = link.label.trim();
    if (url && label) out.push({ id: 'link', label, url });
  }
  return out;
}

/** Whether the box has anything to show. */
export function hasContent(config: DonaConfig): boolean {
  return (
    donationLinks(config).length > 0 ||
    Boolean(iban(config.iban) || taxCode(config.taxCode) || bitcoin(config.bitcoin))
  );
}

/** The donation box: online services, suggested PayPal amounts, bank transfer, 5×1000, Bitcoin. */
export function DonationBox({ config, locale }: { config: DonaConfig; locale: string }) {
  if (!hasContent(config)) return null;
  const t = stringsFor(locale);
  const iconsOnly = config.look === 'icons';
  const paypal = config.services.paypal?.trim() ?? '';
  const suggested = paypal && paypalTakesAmount(paypal) ? parseAmounts(config.amounts) : [];
  // With the amounts, PayPal has its own row (and «Other amount»).
  const links = donationLinks(config).filter((l) => !(suggested.length && l.id === 'paypal'));
  const account = iban(config.iban);
  const code = taxCode(config.taxCode);
  const btc = bitcoin(config.bitcoin);
  const title = config.title.trim() || t.title;
  return (
    <section className={`dn${iconsOnly ? ' dn--icons' : ''}`} aria-label={title}>
      <h2 className="dn-title">
        <Icon name="heart" />
        <span>{title}</span>
      </h2>
      {config.message.trim() && (
        <div className="dn-message">
          {config.message
            .trim()
            .split(/\n{2,}/)
            .map((p, i) => (
              <p key={i}>{p}</p>
            ))}
        </div>
      )}
      {suggested.length > 0 && (
        <div className="dn-row">
          <span className="dn-label">{t.withPaypal}</span>
          <ul className="dn-list dn-amounts">
            {suggested.map((amount) => (
              <li key={amount}>
                <a
                  className="dn-link dn-amount dn-paypal"
                  href={paypalUrl(paypal, config.currency, amount)!}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {money(amount, config.currency, locale)}
                </a>
              </li>
            ))}
            <li>
              <a
                className="dn-link dn-amount dn-paypal"
                href={paypalUrl(paypal, config.currency)!}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t.other}
              </a>
            </li>
          </ul>
        </div>
      )}
      {links.length > 0 && (
        <div className="dn-row">
          <span className="dn-label">{t.online}</span>
          <ul className="dn-list">
            {links.map((link, i) => (
              <li key={`${link.id}-${i}`}>
                <a
                  className={`dn-link dn-${link.id}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  {...(iconsOnly ? { 'aria-label': link.label, title: link.label } : {})}
                >
                  <Icon name={link.id} />
                  {iconsOnly ? null : <span>{link.label}</span>}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {account && (
        <div className="dn-block dn-transfer">
          <h3 className="dn-subtitle">
            <Icon name="bank" />
            <span>{t.transfer}</span>
          </h3>
          <dl className="dn-details">
            {config.holder.trim() && (
              <>
                <dt>{t.holder}</dt>
                <dd>{config.holder.trim()}</dd>
              </>
            )}
            <dt>{t.iban}</dt>
            <dd>
              <Copyable value={account} shown={ibanGroups(account)} t={t} />
            </dd>
            {config.bank.trim() && (
              <>
                <dt>{t.bank}</dt>
                <dd>{config.bank.trim()}</dd>
              </>
            )}
            {config.reason.trim() && (
              <>
                <dt>{t.reason}</dt>
                <dd>
                  <Copyable value={config.reason.trim()} shown={config.reason.trim()} t={t} />
                </dd>
              </>
            )}
          </dl>
        </div>
      )}
      {code && (
        <div className="dn-block dn-five">
          <h3 className="dn-subtitle">
            <Icon name="fivexmille" />
            <span>{t.fiveTitle}</span>
          </h3>
          <p>{t.five}</p>
          <Copyable value={code} shown={code} t={t} />
        </div>
      )}
      {btc && (
        <div className="dn-block dn-btc">
          <h3 className="dn-subtitle">
            <Icon name="bitcoin" />
            <span>{t.bitcoin}</span>
          </h3>
          <a className="dn-btc-link" href={`bitcoin:${btc}`}>
            <Copyable value={btc} shown={btc} t={t} />
          </a>
        </div>
      )}
      <style data-dn-css="" dangerouslySetInnerHTML={{ __html: DONA_CSS }} />
      <script dangerouslySetInnerHTML={{ __html: DONA_JS }} />
    </section>
  );
}

const colors = SERVICES.filter((s) => s.color)
  .map((s) => `.dn-${s.id} .dn-icon{fill:${s.color}}`)
  .join('');

/** Default look: rounded buttons like the theme's text; themes can override the `dn-` classes. */
export const DONA_CSS =
  `.dn{margin:1.5rem 0;padding:1.25rem 1.5rem;border:1px solid rgba(127,127,127,.3);border-radius:12px;display:flex;flex-direction:column;gap:.85rem}
.dn-title{display:flex;align-items:center;gap:.5em;margin:0;font-size:1.25em}.dn-title .dn-icon{fill:#e0245e}
.dn-message p{margin:0 0 .5em}.dn-message p:last-child{margin:0}
.dn-row{display:flex;flex-wrap:wrap;gap:.4rem .6rem;align-items:center}.dn-label{font-weight:600}
.dn-list{display:flex;flex-wrap:wrap;gap:.4rem;list-style:none;margin:0;padding:0}
.dn-link{display:inline-flex;align-items:center;gap:.45em;padding:.35em .85em;border:1px solid rgba(127,127,127,.35);border-radius:999px;color:inherit;line-height:1.3;text-decoration:none}
.dn-link:hover,.dn-link:focus-visible{border-color:currentColor}.dn-amount{font-weight:600}
.dn--icons .dn-list:not(.dn-amounts) .dn-link{padding:.5em}
.dn-subtitle{display:flex;align-items:center;gap:.45em;margin:0 0 .4rem;font-size:1em}
.dn-block p{margin:0 0 .4rem}.dn-details{display:grid;grid-template-columns:auto 1fr;gap:.25rem .9rem;margin:0}
.dn-details dt{font-weight:600}.dn-details dd{margin:0}
.dn-copyable{display:inline-flex;flex-wrap:wrap;align-items:center;gap:.5em}
.dn-value{font-family:ui-monospace,monospace;user-select:all;word-break:break-all}
.dn-copy{display:inline-flex;align-items:center;gap:.3em;padding:.15em .6em;border:1px solid rgba(127,127,127,.35);border-radius:999px;background:none;color:inherit;font:inherit;font-size:.85em;cursor:pointer}
.dn [hidden]{display:none}.dn-btc-link{color:inherit;text-decoration:none}
.dn-icon{width:1.1em;height:1.1em;flex:none;fill:currentColor}.dn-btc .dn-subtitle .dn-icon{fill:#f7931a}${colors}`.replace(
    /\n/g,
    '',
  );

/** The page script: shows the copy buttons and copies their value. */
export const DONA_JS = `(function(){if(window.__dnReady)return;window.__dnReady=1;function run(){document.querySelectorAll('.dn [data-dn-copy]').forEach(function(b){if(!navigator.clipboard)return;b.hidden=false;b.addEventListener('click',function(e){e.preventDefault();e.stopPropagation();navigator.clipboard.writeText(b.getAttribute('data-dn-copy')).then(function(){var l=b.querySelector('span');if(l)l.textContent=b.getAttribute('data-dn-copied')}).catch(function(){})})})}if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run);else run()})();`;
