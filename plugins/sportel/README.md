# Sportel

An AI assistant for your visitors: a chat button on every page that answers questions **only from your own site**, its published pages, posts and products, plus a few notes you write. Each answer links to the pages it comes from. When the site does not say, it does not guess: it answers «I don't have this answer: please contact the site».

## What it does

- **Answers from your content.** Sportel reads the text of your published pages, posts and products, whatever editor wrote them (block editor, Fresco, Prisma, Classic Editor), and finds the passages that match each question. The AI gets only those passages and your notes, and is told to use nothing else.
- **Works like a person who knows your site (1.2).** It understands what the visitor means even in other words («chatbot» where your pages say «AI assistant»), searches your site again with its own words, reads whole pages when it needs them, then reasons, compares and recommends, still only with what your site says. With a capable AI (your own key) the answers are much better than with Chriss base.
- **Its own face (1.3).** The window shows Sportel's avatar, the C of Cleitext (and of Chriss), and «Assistant» followed by your site's name, e.g. «Assistant Cleitext» (or the name you choose). It reads the whole site, 200 entries at a time (Cleitext 0.141 or later).
- **Says it is an AI.** The window says so above the conversation, as the European AI Act asks.
- **Light on your pages.** Only a small button is added; nothing is sent, and nothing is stored in the visitor's browser, until the window is opened (then the conversation stays in the browser tab until it is closed). No cookies.
- **Speaks the visitor's language.** It answers in the language of the question.
- **Conversations for two days.** You read them in **Sportel** in the admin menu, with the questions it could not answer; they are deleted after two days.
- **Protected against abuse.** Questions up to 600 characters, 20 per conversation, 6 a minute and 60 a day from one address; the visitor cannot make it change its rules.

## Settings

**Settings → Sportel**: show or hide it, the assistant's name, the welcome message, the notes it should know (opening hours, delivery areas: facts that are not in your pages), the position and the color.

## The AI behind it

Sportel uses the site's AI, set in **Admin → Chriss**. For your visitors we recommend, in this order:

1. **A paid AI service** (OpenAI, Anthropic, Mistral and the like) with your own key: fast answers, no limits from us, clear terms for your visitors' data. A small model costs a fraction of a cent per conversation.
2. **Mistral's free plan**, to start without paying: sign up at console.mistral.ai, create a key, and in Admin → Chriss set the address `https://api.mistral.ai/v1` and the model `mistral-small-latest`. It has lower limits; check in Mistral's terms how it may use the texts sent on the free plan.
3. **Chriss base**, the free AI of every Cleitext site, already there: a small shared model, so few questions a day (visitors have a daily allowance of their own and never use the administrators' questions) and answers that can take a while. Fine to try Sportel. It needs Cleitext 0.139 or later.

## Sportel Pro

[Sportel Pro](https://cleitext.com/plugins/sportel-pro) (€59 a year, three sites) keeps conversations 60 days, raises the daily allowance of Chriss base, and adds: a hand-over to a person (your contact form or WhatsApp) when the site does not have the answer, the status of Cleishop orders, free slots and bookings of Agenda, newsletter sign-ups, and a weekly list of the questions without an answer, each turned into a draft FAQ in one click.

## For developers

The visitors' chat goes through `ctx.ai.chat` with `purpose: 'visitors'` (plugin API 1.85). Sportel Pro plugs in through the service `sportel.pro`: `options(siteId)` → `{ retentionDays, handoff: { label, url }, notes, tools, toolsGuide, colors, closing, closingHandoff }` and `runTool(siteId, name, args, conversationId)` (1.1: tools the AI may call; 1.3: colors of the window; 1.4: a closing line after every answer, with its button if `closingHandoff`). Sportel offers the service `sportel`: `unanswered(siteId, since)`, the questions the site could not answer.
