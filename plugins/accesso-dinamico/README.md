# Accesso dinamico

The official Cleitext plugin that hides the admin's door from bots. It is free and not in the base package: install it from **Plugins → Add New** (catalog), or download `cleitext-plugin-accesso-dinamico-<version>.zip` from the Releases page and upload it in **Plugins → Upload Plugin**.

## What it does

Every Cleitext site signs in at `/cl-admin`, and bots know it: they try passwords there all day. With Accesso dinamico you choose a **secret word**, and the sign-in opens only to those who first visit `https://your-site/<secret word>`:

- that address gives your browser a **pass** and opens the admin;
- the pass lasts **24 hours** by default (1 hour to 30 days), in that browser only, and is signed by the site: it cannot be guessed or forged;
- without the pass, the sign-in is **refused before the password is checked**, so bots never get to try one;
- **Lost password** is protected too (you can turn it off);
- choosing a **new word** makes every pass given until then useless.

What does not change:

- people already signed in stay signed in;
- **passkeys** always work, with or without the pass;
- the link in the "new password" email works as before;
- the two-factor code (Profile → Security) is still asked after the password: keep it on, it is the strongest protection.

Every other one-word address of the site works as before. Without a secret word set, the plugin does nothing.

## How to use it

1. Activate the plugin, then open **Settings → Accesso dinamico**.
2. Write the secret word: at least 8 letters, digits or hyphens, e.g. `door-7k2q9`. Avoid the address of a page of the site: the secret address would hide it.
3. Save, and keep the full address (`https://your-site/door-7k2q9`) with your passwords, or in your browser's bookmarks.

From then on, open that address instead of `/cl-admin` to sign in.

**The Cleitext app**: it signs in through the phone's browser. Open the secret address in that browser first, then sign in from the app.

## If you lose the secret word

- If you are still signed in somewhere, read it in **Settings → Accesso dinamico**.
- Sign in with a **passkey**, if you have one.
- From the server, turn the plugin off: `bin/cleitext plugin:deactivate accesso-dinamico` (run as the site's user), then sign in as usual.

The sign-in form for visitors (`/account/login`, when the site lets people sign up) is not touched: protect it with the Captcha plugin.
