# Sportel

An AI assistant for your visitors: a chat button on every page that answers questions **only from your own site**, its published pages, posts and products, plus a few notes you write. Each answer links to the pages it comes from. When the site does not say, it does not guess: it answers «I don't have this answer: please contact the site».

## What it does

- **Answers from your content.** Sportel reads the text of your published pages, posts and products, whatever editor wrote them (block editor, Fresco, Prisma, Classic Editor), and finds the passages that match each question. The AI gets only those passages and your notes, and is told to use nothing else.
- **Says it is an AI.** The window says so above the conversation, as the European AI Act asks.
- **Light on your pages.** Only a small button is added; nothing is sent, and nothing is stored in the visitor's browser, until the window is opened (then the conversation stays in the browser tab until it is closed). No cookies.
- **Speaks the visitor's language.** It answers in the language of the question.
- **Conversations for two days.** You read them in **Sportel** in the admin menu, with the questions it could not answer; they are deleted after two days.
- **Protected against abuse.** Questions up to 600 characters, 20 per conversation, 6 a minute and 60 a day from one address; the visitor cannot make it change its rules.

## Settings

**Settings → Sportel**: show or hide it, the assistant's name, the welcome message, the notes it should know (opening hours, delivery areas: facts that are not in your pages), the position and the color.

## The AI behind it

Sportel uses the site's AI (**Admin → Chriss**). With **Chriss base**, the free AI of every Cleitext site, visitors' questions are answered at once by a fast model of cleitext.com, within a small daily allowance of their own (they never use the administrators' questions); it needs Cleitext 0.139 or later. With your own AI service (OpenAI, Mistral, Anthropic…, set in Admin → Chriss) there are no limits from us.

## Sportel Pro

[Sportel Pro](https://cleitext.com/plugins/sportel-pro) (€59 a year, three sites) keeps conversations 60 days, raises the daily allowance of Chriss base, and adds: a hand-over to a person (your contact form or WhatsApp) when the site does not have the answer, the status of Cleishop orders, free slots and bookings of Agenda, newsletter sign-ups, and a weekly list of the questions without an answer, each turned into a draft FAQ in one click.

## For developers

The visitors' chat goes through `ctx.ai.chat` with `purpose: 'visitors'` (plugin API 1.85). Sportel Pro plugs in through the service `sportel.pro` (`options(siteId)` → `{ retentionDays, handoff: { label, url } }`).
