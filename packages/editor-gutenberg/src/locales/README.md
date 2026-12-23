# Block editor translations

`it.json` holds the block editor's own texts (block names and descriptions,
toolbars, settings, tooltips) in Italian. It comes from WordPress's
translation of its block editor scripts, made by the WordPress Italian
translation team on translate.wordpress.org and licensed GPL-2.0-or-later,
like Cleitext.

To update it, or to add a language, download a WordPress core language pack
and run the script:

    curl -sLO https://downloads.wordpress.org/translation/core/<version>/it_IT.zip
    unzip it_IT.zip -d it_IT
    node scripts/locale-from-wordpress.mjs it_IT it

A new language also needs its line in `src/locale.ts`.
