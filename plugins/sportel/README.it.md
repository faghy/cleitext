# Sportel

Un assistente IA per i tuoi visitatori: un pulsante di chat in ogni pagina che risponde alle domande **solo con il tuo sito**, cioè le pagine, gli articoli e i prodotti pubblicati, più qualche nota che scrivi tu. Ogni risposta ha il link alle pagine da cui viene. Quando il sito non lo dice, non tira a indovinare: risponde «Non ho questa risposta: ti prego di contattare il sito».

## Cosa fa

- **Risponde con i tuoi contenuti.** Sportel legge il testo delle pagine, degli articoli e dei prodotti pubblicati, con qualsiasi editor siano stati scritti (editor a blocchi, Fresco, Prisma, Classic Editor), e trova i brani che corrispondono a ogni domanda. L'IA riceve solo quei brani e le tue note, con l'istruzione di non usare altro.
- **Dice che è un'IA.** La finestra lo scrive sopra la conversazione, come chiede l'AI Act europeo.
- **Leggero sulle pagine.** Aggiunge solo un piccolo pulsante; finché la finestra non si apre non parte nulla e nulla viene salvato nel browser del visitatore (poi la conversazione resta nella scheda finché non si chiude). Niente cookie.
- **Parla la lingua del visitatore.** Risponde nella lingua della domanda.
- **Conversazioni per due giorni.** Le leggi in **Sportel** nel menu dell'admin, con le domande a cui non ha saputo rispondere; dopo due giorni vengono cancellate.
- **Protetto dagli abusi.** Domande fino a 600 caratteri, 20 per conversazione, 6 al minuto e 60 al giorno dallo stesso indirizzo; il visitatore non può fargli cambiare le regole.

## Impostazioni

**Impostazioni → Sportel**: mostrarlo o nasconderlo, il nome dell'assistente, il messaggio di benvenuto, le note che deve conoscere (orari, zone di consegna: fatti che non sono nelle pagine), la posizione e il colore.

## L'IA che usa

Sportel usa l'IA del sito (**Admin → Chriss**). Con **Chriss base**, l'IA gratuita di ogni sito Cleitext, alle domande dei visitatori risponde subito un modello veloce di cleitext.com, entro una piccola quota giornaliera tutta loro (non consumano mai le domande degli amministratori); serve Cleitext 0.139 o successivo. Con un servizio IA tuo (OpenAI, Mistral, Anthropic…, in Admin → Chriss) non ci sono limiti nostri.

## Sportel Pro

[Sportel Pro](https://cleitext.com/it/plugin/sportel-pro) (59 € l'anno, tre siti) conserva le conversazioni 60 giorni, alza la quota giornaliera di Chriss base e aggiunge: il passaggio a una persona (il tuo modulo di contatto o WhatsApp) quando il sito non ha la risposta, lo stato degli ordini di Cleishop, gli orari liberi e le prenotazioni di Agenda, l'iscrizione alla newsletter e un elenco settimanale delle domande senza risposta, ognuna trasformata in una bozza di FAQ con un clic.

## Per sviluppatori

La chat dei visitatori passa da `ctx.ai.chat` con `purpose: 'visitors'` (API dei plugin 1.85). Sportel Pro si aggancia con il servizio `sportel.pro` (`options(siteId)` → `{ retentionDays, handoff: { label, url } }`).
