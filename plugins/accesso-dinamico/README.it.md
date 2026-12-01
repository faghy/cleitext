# Accesso dinamico

Il plugin ufficiale di Cleitext che nasconde ai bot la porta dell'amministrazione. È gratuito e non è nel pacchetto base: installalo da **Plugin → Aggiungi nuovo** (catalogo), oppure scarica `cleitext-plugin-accesso-dinamico-<versione>.zip` dalla pagina Releases e caricalo in **Plugin → Carica plugin**.

## Cosa fa

Ogni sito Cleitext si accede da `/cl-admin`, e i bot lo sanno: ci provano le password tutto il giorno. Con Accesso dinamico scegli una **parola segreta**, e l'accesso si apre solo a chi visita prima `https://tuo-sito/<parola segreta>`:

- quell'indirizzo dà al tuo browser un **lasciapassare** e apre l'amministrazione;
- il lasciapassare dura **24 ore** (da 1 ora a 30 giorni), solo in quel browser, ed è firmato dal sito: non si può indovinare né falsificare;
- senza lasciapassare l'accesso viene **rifiutato prima di controllare la password**, così i bot non arrivano a provarne nessuna;
- anche **Password dimenticata** è protetta (si può disattivare);
- scegliere una **parola nuova** rende inutili tutti i lasciapassare dati fino a quel momento.

Cosa non cambia:

- chi ha già fatto l'accesso resta dentro;
- le **passkey** funzionano sempre, con o senza lasciapassare;
- il link dell'email «nuova password» funziona come prima;
- il codice a due fattori (Profilo → Sicurezza) viene chiesto comunque dopo la password: tienilo attivo, è la protezione più forte.

Tutti gli altri indirizzi di una sola parola del sito funzionano come prima. Senza una parola segreta impostata, il plugin non fa nulla.

## Come si usa

1. Attiva il plugin, poi apri **Impostazioni → Accesso dinamico**.
2. Scrivi la parola segreta: almeno 8 lettere, cifre o trattini, es. `porta-7k2q9`. Evita l'indirizzo di una pagina del sito: l'indirizzo segreto la nasconderebbe.
3. Salva, e conserva l'indirizzo completo (`https://tuo-sito/porta-7k2q9`) insieme alle password, o nei preferiti del browser.

Da quel momento, per accedere apri quell'indirizzo invece di `/cl-admin`.

**L'app Cleitext**: accede attraverso il browser del telefono. Apri prima l'indirizzo segreto in quel browser, poi accedi dall'app.

## Se perdi la parola segreta

- Se hai ancora un accesso aperto da qualche parte, la leggi in **Impostazioni → Accesso dinamico**.
- Accedi con una **passkey**, se ne hai una.
- Dal server, spegni il plugin: `bin/cleitext plugin:deactivate accesso-dinamico` (come utente del sito), poi accedi come sempre.

Il modulo di accesso per i visitatori (`/account/login`, quando il sito permette le iscrizioni) non viene toccato: proteggilo con il plugin Captcha.
