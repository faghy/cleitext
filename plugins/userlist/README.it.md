# Userlist

Il plugin ufficiale di Cleitext per scrivere alle persone del sito. È gratuito e non è nel pacchetto base: installalo da **Plugin → Aggiungi nuovo** (catalogo), oppure scarica `cleitext-plugin-userlist-<versione>.zip` dalla pagina Releases e caricalo in **Plugin → Carica plugin**.

## Cosa fa

In **Utenti → Userlist**, solo per gli amministratori:

- scegli i **ruoli** (anche quelli personalizzati), con il numero di persone di ciascuno;
- togli dall'elenco singole persone, o rimettile;
- scrivi **oggetto** e **testo**: un testo pronto in italiano e inglese indica il nuovo indirizzo di accesso del sito e come scegliere la password;
- **Scarica .eml**: una bozza email con tutti in **Ccn**, così nessuno vede gli indirizzi degli altri. Outlook la apre come messaggio da inviare (`X-Unsent: 1`); in Thunderbird e Apple Mail scegli «Modifica come nuovo». Controlla il mittente prima di inviare;
- **Scarica CSV**: nome, email, ruolo e stato delle stesse persone.

I file vengono creati nel tuo browser: nessun dato esce dal sito. Ogni esportazione finisce nel **Registro delle esportazioni**, con chi l'ha fatta, quando, quante persone e quali ruoli.

Nel testo, `{site}` diventa il nome del sito, `{login}` il suo indirizzo di accesso e `{name}` il nome della persona (solo nell'invio dal sito).

## Invio dal sito

Spento di default. Si accende in **Impostazioni → Userlist** («Consenti di inviare il messaggio dal sito»): la pagina mostra allora **Invia dal sito**, che manda un'email per persona, con il suo nome, dall'indirizzo del sito. Serve la posta del sito configurata (**Impostazioni → Email**). Fino a 500 persone per volta.
