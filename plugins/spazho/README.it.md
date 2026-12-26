# Spazho

🇬🇧 [Read in English](./README.md)

Il tuo sito come un **luogo da esplorare in 3D**: una stanza che i visitatori percorrono, con punti che aprono le tue pagine. Sotto il 3D c'è sempre una pagina normale con gli stessi luoghi e collegamenti: il sito classico è a un clic, e anche motori di ricerca, lettori di schermo e telefoni lenti trovano tutto. È gratuito e non è nel pacchetto base: si installa da **Plugin → Aggiungi nuovo** (catalogo). Serve Cleitext con l'API dei plugin 1.69 o successiva.

## Cosa fa

- **Un ambiente per il tuo sito.** Si sceglie in **Spazio 3D** nel menu dell'amministrazione. Spazho ne ha due: il **data center**, una sala server con un corridoio fra due file di armadi e uno schermo in fondo, per software, servizi online e hosting; e (0.3.0) l'**ufficio**, uno studio luminoso con la scrivania e il suo monitor, il televisore alla parete, il calendario, lo schedario, l'agenda e la porta, per studi, consulenti e servizi alle aziende. Dalla 0.4.0 l'ufficio è più realistico: luce del giorno dalla finestra, ombre morbide, legno, tessuti e la città fuori. Altri ambienti arriveranno con Spazho Pro.
- **Punti che aprono le tue pagine.** Ogni punto dell'ambiente apre **una pagina del sito** oppure **un indirizzo**, con il testo del pulsante che scegli tu («Vai su GitHub»). Puoi rinominare ogni punto; un punto che non apre niente è nascosto.
- **Le pagine si leggono nella stanza (0.4.0).** Ogni punto ha il suo oggetto: il calendario, il foglio nel cassetto dello schedario, il monitor, l'agenda, l'avviso sulla porta; nel data center i fogli sui rack e accanto allo schermo. L'oggetto mostra il titolo della pagina; toccandolo (o toccando il punto) la vista si avvicina finché il foglio riempie lo schermo (0.4.2), come chinandosi sulla pagina, e la pagina si apre a tutta finestra (0.4.1), a caratteri grandi, con i suoi link funzionanti (l'email, un'altra pagina), **Apri la pagina** per il sito classico e **Chiudi**.
- **La tua immagine nella stanza.** Lo schermo del data center (il televisore, nell'ufficio) mostra un'immagine della libreria media oppure, finché non ne scegli una, il nome del sito e la sua descrizione.
- **Chi arriva capisce subito (0.2.0).** Con **Che cos'è il sito**, due o tre righe, lo schermo del luogo lo mostra e la pagina lo scrive in cima. Dalla 0.4.0 il 3D si apre già pronto da esplorare, senza annunci in mezzo; i lettori di schermo sentono la descrizione all'apertura.
- **Un video sullo schermo, con il telecomando (0.2.0).** Scegli un MP4 breve e muto: nella stanza c'è un telecomando da televisore, un oggetto vero con sopra **▶ Guarda il video**, raggiungibile da ogni luogo (0.4.1). Premendo Play la vista si porta davanti allo schermo e il video riempie la finestra, a schermo intero dove il browser lo permette (il telefono si gira in orizzontale); in basso **Pausa** e **Esci dal video**, che spariscono mentre il video va, e a fine video si torna dov'eri. Si scarica solo quando il visitatore preme Play. Nella pagina lo stesso video è un video normale, con la copertina che scegli e il suo testo (didascalie WebVTT o una descrizione) per chi non può vederlo; i lettori di schermo leggono le didascalie anche nel 3D.
- **Un indirizzo per ogni luogo.** Lo spazio sta in `/3d` e ogni luogo in `/3d/<luogo>` (`/3d/corridoio#download` apre il corridoio con il punto Download aperto): link che puoi condividere.
- **Si sposta con il sito (0.1.2).** `cleitext export` e `import` portano con sé le impostazioni di Spazho: le pagine aperte dai punti e l'immagine dello schermo seguono pagine e media del sito con i loro nuovi id.
- **Una pagina che somiglia al 3D (0.2.0).** Sotto il 3D la sezione ha i colori dell'ambiente su qualsiasi tema: un'immagine del luogo con **Esplora in 3D**, i punti come schede e i luoghi.
- **In qualsiasi pagina.** Il blocco **Spazio in 3D (Spazho)** mette la stessa sezione in una pagina, per esempio nella home.
- **Si apre da solo, quando è il caso.** Con **Apri il 3D da solo** attivo, il 3D si apre al caricamento della pagina, ma solo se il dispositivo può disegnarlo (WebGL2), il visitatore non ha attivato «riduci movimento» o il risparmio dati e non ha già scelto il sito classico (una preferenza tenuta nel suo browser, senza cookie e senza tracciamento). Altrimenti c'è il pulsante **Esplora in 3D**. **Sito classico**, sempre in alto, lo chiude.

## Leggero e accessibile

- In una pagina con lo spazio, i visitatori scaricano **uno script di circa 0,7 KB** (compresso). Il motore (circa 15 KB compresso) e l'ambiente (50 KB per il data center, 145 KB per l'ufficio) arrivano solo quando il 3D si apre.
- **Compresso (0.1.1).** Il modello viene inviato con brotli o gzip, come accetta il browser del visitatore: il data center pesa 47 KB con brotli (96 KB con gzip) invece di 352 KB.
- **Già compresso (0.1.3).** Il pacchetto contiene il modello già compresso, così il server non lo comprime mai mentre un visitatore aspetta.
- Il motore è **nostro**: WebGL2 e glTF, nessuna libreria esterna. Disegna solo quando qualcosa si muove.
- I punti sono **veri pulsanti**, raggiungibili con Tab; le frecce girano la vista (con Maiuscolo a passi più ampi), Esc chiude un pannello e poi il 3D, e il focus torna dov'era. Con «riduci movimento» gli spostamenti fra i luoghi sono istantanei.
- La pagina sotto il 3D è HTML normale nel tuo tema, indicizzato dai motori di ricerca: **Cosa trovi**, con i link e i loro riassunti, e **Luoghi**.

## Spazho Pro

**Spazho Pro** (un plugin a pagamento separato, 59 € l'anno + IVA per 3 siti) aggiunge, sui siti dove è attivo (con Spazho 0.5.0 o successivo):

- due ambienti in più: il **negozio** (vetrina sulla strada, scaffali pieni, tavolo espositivo, abiti, camerino, cassa) e l'**albergo** (la hall con reception, casellario delle chiavi e salotto, e dalla porta una camera con vista sul mare);
- la **pianta**: il pulsante **Pianta** mostra il luogo dall'alto, con dove sei e dove guardi; tocchi un luogo e ci vai;
- **i colori del tuo marchio**: i punti, i pulsanti d'azione e le pareti che l'ambiente lascia dipingere;
- un secondo pulsante su ogni punto, accanto ad **Apri la pagina**: **Aggiungi al carrello** (un prodotto di Cleishop), **Prenota** (la pagina con il calendario di Agenda) o un'altra pagina, nel 3D, nella pagina letta nella stanza e nell'elenco sotto;
- i **percorsi dei visitatori**: luoghi raggiunti, punti aperti, pulsanti premuti, percorsi più fatti, video avviati negli ultimi 30 giorni, in fondo a **Spazio 3D**. Solo conteggi: nessun cookie, niente del visitatore viene conservato.

## Per gli sviluppatori

- Lo spazio è un documento JSON, il formato `spazho.space` 1, descritto in [docs/FORMAT.md](./docs/FORMAT.md): punti di vista, punti cliccabili con i loro target (una voce, un termine, un indirizzo, un altro punto di vista) e slot (immagini, colori, testi su nodi con nome del modello).
- Un ambiente («pacchetto») è una cartella con `space.json`, `scene.glb` e `LICENSES.json`, con la provenienza e la licenza di ogni file. Il data center è disegnato dal codice, `tools/packs/datacenter.ts` (`pnpm packs`), con la luce già calcolata nei colori dei vertici: nessun file esterno.
- Altri plugin aggiungono pacchetti con l'API del server in `globalThis[Symbol.for('cleitext.spazho')]`: `packs.push(() => Pack[])` (`src/catalog.ts`). I pacchetti con `tier: 'pro'` sono offerti solo sui siti dove è attivo il servizio `spazho.pro` (0.5.0).
- Il servizio `spazho.pro` (0.5.0, `SpazhoProService` in `src/catalog.ts`) aggiunge campi al modulo dell'ambiente (nomi che iniziano con `p_`, salvati con esso), prepara colori, pulsanti, pianta e percorsi di uno spazio, conserva i passi che il visualizzatore manda a `POST /spazho/track` (al massimo 20 per richiesta, 30 richieste al minuto per indirizzo, solo id del pacchetto) e ne dà i conteggi al pannello. Spazho ricontrolla tutto quello che riceve.
- Il modello lo serve il plugin in `/spazho/packs/<pacchetto>/<versione>/<file>.glb`, in cache per un anno.

© Serafino Christian. GPL-2.0-or-later.
