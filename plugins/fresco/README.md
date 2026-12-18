# Fresco

The official Cleitext page builder: drag containers and elements onto the page, style each element for desktop, tablet and mobile, and use global colors and fonts. Fresco Pro adds more elements and the theme builder.

## What is new in 2.16

- **2.16.1**: in the HTML widget, placeholders left where a picture's address should be (`<img src="INSERISCI_URL_FOTO_1">`) are no longer fetched by the browser, in the editor and on the page: a burst of such requests looked like a scan to firewalls and got the editor banned. Real addresses and file names are untouched, and the saved HTML does not change (core 0.138.2 does the same for the Custom HTML block).

- **Text** (and every rich text): Font Awesome icons written in the HTML, such as `<i class="fa fa-phone"></i>` or `<i class="fas fa-heart"></i>` in pages converted from WordPress, show as Fresco's own icons, drawn inline: no icon font to load. Font Awesome 4, 5 and 6 names work, and `fa-lg` and `fa-2x`…`fa-5x` keep their size.

## What is new in 2.15

- **Containers**: a width wider than the screen (e.g. 1600px) no longer overflows: the container is capped to the page, as in Elementor.
- **Icon box, Image box**: with the icon or image on top (or below), the **Alignment** moves the icon and the text too: left-aligned boxes are left-aligned, not centred.
- **Tabs**: new option **Hide empty tabs** (off by default). Tabs whose content shows nothing on the page, e.g. only empty dynamic fields, are hidden with their title; the first tab left opens, and the arrow keys skip the hidden ones.
- **Site settings API**: `PUT /api/v1/ext/fresco/kit` with only a part of the settings (e.g. `{"theme":{"texts":{"body":…}}}`) changes only that part; the others stay as they are (`null` clears a setting). A whole kit, as the editor saves it, still replaces the stored one; `?replace=1` replaces it with the body whatever it is (an empty body resets the site settings).

## What is new in 2.12

- **Flip box** (new free element): a front side (image or color background, icon, title, text) and a back side (title, text, a button with its link). It turns on hover, and on keyboard focus or a tap, so it works with a keyboard and on touch screens. Effects: flip (left, right, up, down) or fade.
- **Image carousel**: each image can have its own link (under **Images**); it wins over the carousel's link. WPBakery carousels with custom links are imported with each image's link.
- **Containers**: the width and boxed width also take a size written as CSS (the **Custom** button next to the slider), such as `calc(100% - 40px)`, `min()`, `max()` or `clamp()`. Margins can be negative.
- **Background videos** (YouTube, Vimeo): the video is held until the visitor accepts it when the Privacy plugin is active; the background image shows until then. MP4 and WebM files play at once.
- **Text**: list markers (`list-style-type`, `<ol type>`, `<ul type>`) are kept.
- **Image**: with only a maximum width set, the image still never gets wider than its box and keeps its proportions.

## License

GPL-3.0-or-later. Copyright (C) 2026 Serafino Christian.
