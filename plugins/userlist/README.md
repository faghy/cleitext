# Userlist

The official Cleitext plugin to reach the people of your site by email. It is free and not in the base package: install it from **Plugins → Add New** (catalog), or download `cleitext-plugin-userlist-<version>.zip` from the Releases page and upload it in **Plugins → Upload Plugin**.

## What it does

In **Users → Userlist**, only for administrators:

- choose the **roles** (custom roles too), with how many people each has;
- take single people out of the list, or put them back;
- write the **subject** and the **text**: a ready text in Italian and English tells the new sign-in address of the site and how to choose a password;
- **Download .eml**: an email draft with everyone in **Bcc**, so no one sees the others' addresses. Outlook opens it as a message to send (`X-Unsent: 1`); in Thunderbird and Apple Mail choose "Edit as new". Check the sender before sending;
- **Download CSV**: name, email, role and status of the same people.

The files are made in your browser: nothing leaves the site. Every export is written in the **Record of exports**, with who made it, when, how many people and which roles.

In the text, `{site}` becomes the site's name, `{login}` its sign-in address and `{name}` the person's name (only when sent from the site).

## Sending from the site

Off by default. Turn it on in **Settings → Userlist** ("Allow sending the message from the site"): the page then has **Send from the site**, which sends one email per person, with their name, from the site's address. It needs the site's mail (**Settings → Email**). Up to 500 people at a time.

Plugin API 1.41: two admin endpoints (`routes:admin`), its own settings (`settings:own`) and `mail:send`.
