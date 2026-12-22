# Sportel

Un assistente IA per i tuoi visitatori: un pulsante di chat in ogni pagina che risponde alle domande **solo con il tuo sito**, cioè le pagine, gli articoli e i prodotti pubblicati, più qualche nota che scrivi tu. Ogni risposta ha il link alle pagine da cui viene. Quando il sito non lo dice, non tira a indovinare: risponde «Non ho questa risposta: ti prego di contattare il sito».

## Cosa fa

- **Risponde con i tuoi contenuti.** Sportel legge il testo delle pagine, degli articoli e dei prodotti pubblicati, con qualsiasi editor siano stati scritti (editor a blocchi, Fresco, Prisma, Classic Editor), e trova i brani che corrispondono a ogni domanda. L'IA riceve solo quei brani e le tue note, con l'istruzione di non usare altro.
- **Ragiona come una persona che conosce il tuo sito (1.2).** Capisce cosa intende il visitatore anche con parole diverse («chatbot» dove le tue pagine dicono «assistente IA»), cerca di nuovo nel sito con parole sue, legge le pagine intere quando serve, poi ragiona, confronta e consiglia, sempre e solo con quello che il sito dice. Con un'IA potente (la tua chiave) le risposte sono molto migliori che con Chriss base.
- **Ha un suo volto (1.3).** La finestra mostra l'avatar di Sportel, la C di Cleitext (e di Chriss), e «Assistente» seguito dal nome del tuo sito, per esempio «Assistente Cleitext» (oppure il nome che scegli tu). Legge tutto il sito, 200 contenuti alla volta (Cleitext 0.141 o successivo).
- **Dice che è un'IA.** La finestra lo scrive sopra la conversazione, come chiede l'AI Act europeo.
- **Leggero sulle pagine.** Aggiunge solo un piccolo pulsante; finché la finestra non si apre non parte nulla e nulla viene salvato nel browser del visitatore (poi la conversazione resta nella scheda finché non si chiude). Niente cookie.
- **Parla la lingua del visitatore.** Risponde nella lingua della domanda.
- **Conversazioni per due giorni.** Le leggi in **Sportel** nel menu dell'admin, con le domande a cui non ha saputo rispondere; dopo due giorni vengono cancellate.
- **Protetto dagli abusi.** Domande fino a 600 caratteri, 20 per conversazione, 6 al minuto e 60 al giorno dallo stesso indirizzo; il visitatore non può fargli cambiare le regole.

## Impostazioni

**Impostazioni → Sportel**: mostrarlo o nasconderlo, il nome dell'assistente, il messaggio di benvenuto, le note che deve conoscere (orari, zone di consegna: fatti che non sono nelle pagine), la posizione e il colore.

## L'IA che usa

Sportel usa l'IA del sito, impostata in **Admin → Chriss**. Per i tuoi visitatori ti consigliamo, in quest'ordine:

1. **Un servizio IA a pagamento** (OpenAI, Anthropic, Mistral e simili) con la tua chiave: risposte veloci, nessun limite nostro, condizioni chiare per i dati dei visitatori. Un modello piccolo costa una frazione di centesimo a conversazione.
2. **Il piano gratuito di Mistral**, per partire senza spendere: registrati su console.mistral.ai, crea una chiave e in Admin → Chriss imposta l'indirizzo `https://api.mistral.ai/v1` e il modello `mistral-small-latest`. Ha limiti più bassi; verifica nelle condizioni di Mistral come può usare i testi inviati con il piano gratuito.
3. **Chriss base**, l'IA gratuita di ogni sito Cleitext, già pronta: è un modello piccolo e condiviso, quindi poche domande al giorno (i visitatori hanno una quota tutta loro e non consumano mai le domande degli amministratori) e risposte che possono richiedere un po' di tempo. Va bene per provare Sportel. Serve Cleitext 0.139 o successivo.

## Sportel Pro

[Sportel Pro](https://cleitext.com/it/plugin/sportel-pro) (59 € l'anno, tre siti) conserva le conversazioni 60 giorni, alza la quota giornaliera di Chriss base e aggiunge: il passaggio a una persona (il tuo modulo di contatto o WhatsApp) quando il sito non ha la risposta, lo stato degli ordini di Cleishop, gli orari liberi e le prenotazioni di Agenda, l'iscrizione alla newsletter e un elenco settimanale delle domande senza risposta, ognuna trasformata in una bozza di FAQ con un clic.

## Per sviluppatori

La chat dei visitatori passa da `ctx.ai.chat` con `purpose: 'visitors'` (API dei plugin 1.85). Sportel Pro si aggancia con il servizio `sportel.pro`: `options(siteId)` → `{ retentionDays, handoff: { label, url }, notes, tools, toolsGuide, colors, closing, closingHandoff }` e `runTool(siteId, name, args, conversationId)` (1.1: strumenti che l'IA può chiamare; 1.3: colori della finestra; 1.4: una frase finale dopo ogni risposta, con il suo pulsante se `closingHandoff`). Sportel offre il servizio `sportel`: `unanswered(siteId, since)`, le domande a cui il sito non ha saputo rispondere.
