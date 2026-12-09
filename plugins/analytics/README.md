# Analytics

The official Cleitext plugin to connect measurement and webmaster services: **Matomo**, **Google Analytics 4**, **Google Tag Manager**, the **Meta Pixel**, **Google Ads**, and the site verification of **Google Search Console** and **Bing Webmaster Tools**. Turn on as many as you use. It is not in the base package: download `cleitext-plugin-analytics-<version>.zip` from the Releases page and upload it in **Plugins → Upload Plugin**.

## Privacy rules, applied for you

Each service tells the **Privacy & GDPR** plugin what it does, and that plugin applies the rules — nothing to copy by hand:

| Service                              | Consent     | Category                | Cookies                                           | Policy                                                                         |
| ------------------------------------ | ----------- | ----------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------ |
| Matomo, anonymous mode (recommended) | not needed  | —                       | none                                              | legitimate interest, aggregate statistics                                      |
| Matomo with cookies                  | needed      | Statistics              | `_pk_id.*`, `_pk_ses.*`                           | consent                                                                        |
| Matomo, hybrid mode (1.2.0)          | for cookies | Statistics (cookies)    | `_pk_id.*`, `_pk_ses.*` after consent             | legitimate interest without cookies; consent for the cookies                   |
| Google Analytics 4                   | needed      | Statistics              | `_ga`, `_ga_<id>`                                 | consent, Google, transfer to the USA (Data Privacy Framework), Consent Mode v2 |
| Google Tag Manager                   | needed      | Statistics or Marketing | those of its tags (add them in Privacy → Cookies) | consent, Consent Mode v2                                                       |
| Meta Pixel                           | needed      | Marketing               | `_fbp`, `fr`                                      | consent, Meta, transfer outside the EU                                         |
| Google Ads                           | needed      | Marketing               | `_gcl_au`                                         | consent, Google, Consent Mode v2, transfer outside the EU                      |
| Search Console, Bing                 | not needed  | —                       | none (a meta tag)                                 | —                                                                              |

- The banner offers the categories the services need, even when the site itself offers none; it asks visitors again when the services change.
- Services that need consent reach the page inert and run only after the visitor accepts their category. Without Privacy & GDPR active (or with its banner off) they are not loaded at all.
- Google services turn on Google Consent Mode v2: everything starts _denied_ and follows the choice.
- Their cookies appear in the cookie table, and the privacy policy describes each service when you create it again in **Privacy → Policies**.

**Matomo hybrid mode** (1.2.0) counts every visit without cookies, as the anonymous mode does, and adds the cookies (returning visitors, visits) for those who accept Statistics: at once, without reloading the page, and deleted when the consent is taken back (`requireCookieConsent`, `rememberCookieConsentGiven`, `forgetCookieConsentGiven`). Without the banner it is the anonymous mode. In every mode Matomo also measures the time on each page (`enableHeartBeatTimer`) and the searches of the site (`/search?q=`, as site searches), besides downloads and outbound links.

**Matomo anonymous mode** uses no cookies (`disableCookies`). The Italian Garante (guidelines of 10 June 2021) allows such analytics without consent when the IP address is masked and the data is not combined with other data: in Matomo, set **Privacy → Anonymize data** to at least 2 bytes.

**Matomo events** (1.3.0, off until turned on): a click on a phone number or an email address
(Contacts › Phone / Email, with the page's path), how far each page is read, once per page view
(Reading › 25%, 50%, 75%, 100%), and what pages mark with
`data-cx-event="Category|Action|Name"` on a link or a button (sent when clicked) or on a form (sent
when submitted); without a name, the page's path. Italian pages get Italian names (Contatti,
Telefono, Lettura). Drive marks directions, a venue's website and menu, Drive Reviews a review sent.
An element marked `data-cx-event-view` sends its event when the address points at it (`#id`), as a
form's sent message; scripts of other plugins call `window.cxEvent(category, action, name)` and
`window.cxSearch(words, category, results)`, defined only when events are on. Events add no cookies: they follow the mode chosen above.

**Matomo data retention** (1.4.0, empty until set): the months Matomo keeps the raw data, as set in Matomo (**Privacy → Anonymize data → Delete old raw data**). The privacy policy says it in the description of Matomo: “Data on individual visits collected by Matomo is kept for N months and then deleted; only aggregate statistics, with no personal data, are kept.”

## Search engines

Paste the verification code of Google Search Console (the `google-site-verification` tag, or just its content) or Bing (`msvalidate.01`), then submit the sitemap `https://<your site>/sitemap.xml` in their consoles.

## Install

```bash
bin/cleitext plugin:install plugins/analytics
```

or upload the zip in **Plugins → Upload Plugin**, then activate it with **Privacy & GDPR**. The settings are in **Analytics** in the admin menu. It needs Cleitext 0.13 or later (plugin API 1.4).

## Google Ads (1.1.0)

The base tag of an `AW-` conversion ID, loaded only after consent to Marketing, with Google Consent Mode v2 (`ad_storage`, `ad_user_data`, `ad_personalization`, set by Privacy & GDPR). It has its own copy of `gtag.js`, so with Google Analytics 4 each service loads only with the consent to its own category. Optional conversion labels (the part after the slash in `send_to`) are sent as `conversion` events on a click on a phone number (`tel:`), on a WhatsApp link (`wa.me`, `api.whatsapp.com`, `whatsapp:`) and when a form is sent (search forms aside).
