# Dona

The official Cleitext plugin to collect donations. One box with every way to give:

- **Online:** PayPal (with suggested amounts), Liberapay, Stripe (Payment Links), Ko-fi, Buy Me a Coffee, Patreon, GitHub Sponsors, Open Collective and any other link (Satispay, a crowdfunding page…).
- **Bank transfer:** IBAN, account holder, bank and reference, with copy buttons.
- **5×1000:** the tax code to write in the Italian tax return.
- **Bitcoin:** the address, with a copy button.

Every service takes what you have at hand: the username, or the address of your page copied from the service. PayPal also takes the email of the account, a PayPal.me name or the ID of a PayPal donate button. Services left empty do not show.

It is not in the base package: install it from **Plugins → Add New** (catalog), or download `cleitext-plugin-dona-<version>.zip` from the Releases page and upload it in **Plugins → Upload Plugin**.

## Settings

**Settings → Donations**:

- title and message (in every language with the Multilingual plugin);
- the services, the suggested PayPal amounts and the currency;
- bank transfer details, the 5×1000 tax code and the Bitcoin address;
- the look of the buttons: icons and names, or icons only;
- where the box goes by itself: only where the **Donations** block is placed (default), or before or after the content of posts, optionally on pages too.

The **Donations** block puts the box anywhere, also in Fresco and in the block editor, with its own title and message if you like.

## Privacy

No payment passes through the site and nothing is loaded from other sites: the buttons are plain links to each service's own page, opened only when the visitor clicks. A small script adds the copy buttons.

## License

GPL-2.0-or-later. Copyright (C) 2026 Serafino Christian.

Icons: Font Awesome Free 7.3.1 by Fonticons, Inc. (https://fontawesome.com), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Names and logos of the services are trademarks of their owners and only name their services; this plugin is not made or endorsed by them.
