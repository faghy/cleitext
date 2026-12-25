# DarCalend

Il plugin ufficiale di Cleitext per un calendario di eventi: un’alternativa a The Events Calendar per WordPress, gratuita.

- **Eventi con le loro date:** inizio e fine, con l’orario o per tutto il giorno, in un giorno solo o in più giorni.
- **Luoghi e organizzatori:** ognuno con la sua pagina; un luogo ha l’indirizzo e il link alla mappa, un organizzatore telefono, email e sito web.
- **Il foglietto con la data**, come un calendario da tavolo: il mese in alto, il giorno in grande, sotto il giorno della settimana e l’ora.
- **I dettagli dell’evento** in cima alla sua pagina, da soli: quando, dove (con la mappa), chi lo organizza e i pulsanti **Aggiungi al calendario** (un file di calendario per Apple, Outlook e gli altri, e Google Calendar).
- **Un elenco di eventi**, in programma o passati, in ordine di data, con il foglietto, il riassunto e l’immagine se vuoi, e le pagine.
- **Un calendario del mese** con gli eventi di ogni giorno e le frecce per i mesi prima e dopo; sul telefono diventa l’elenco dei giorni con eventi.
- **I motori di ricerca** ricevono date e luogo di ogni evento come dati strutturati (schema.org Event).

Non è nel pacchetto di base: installalo da **Plugin → Aggiungi nuovo** (catalogo), oppure scarica `cleitext-plugin-darcalend-<versione>.zip` dalla pagina Releases e caricalo in **Plugin → Carica plugin**.

## Come si usa

1. Attiva DarCalend. Nel menu compaiono **Eventi**, **Luoghi** e **Organizzatori**.
2. Scrivi un evento come una pagina qualsiasi. Nella barra laterale, il riquadro **Evento** chiede quando inizia e finisce, se dura tutto il giorno, il luogo e l’organizzatore.
3. Pubblicalo: la sua pagina mostra in cima il foglietto con la data e i dettagli. Se metti tu un blocco di DarCalend, la pagina mostra il tuo.
4. Aggiungi il blocco **Elenco eventi** o **Calendario eventi** a qualsiasi pagina (editor a blocchi o Fresco) per mostrare cosa c’è in programma.

Un evento senza date è una pagina normale: niente foglietto, niente dettagli.

## Blocchi

Ci sono tutti nell’editor a blocchi e in Fresco (nel gruppo Generale del pannello).

| Blocco               | Mostra                                                                                                                                                 |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Data dell’evento     | Il foglietto dell’evento mostrato (in un loop di Fresco Pro, di ogni elemento): giorno della settimana e ora se vuoi, dimensione, allineamento, colori |
| Dettagli dell’evento | Quando e dove, l’organizzatore e i pulsanti Aggiungi al calendario                                                                                     |
| Elenco eventi        | Gli eventi in programma, passati o tutti, quanti, il riassunto e l’immagine, le pagine, il testo quando non ce ne sono                                 |
| Calendario eventi    | Il mese con i suoi eventi, da lunedì o da domenica                                                                                                     |

## Siti portati da WordPress

Quando importi un sito WordPress che usava The Events Calendar, i suoi eventi mantengono date, luogo e organizzatore, e luoghi e organizzatori il loro indirizzo e i contatti. DarCalend li legge durante l’importazione: attivalo **prima** di importare. Gli eventi importati restano nel tipo di contenuto creato dall’importazione (`tribe_events`), che DarCalend conta già come eventi.

**Sito importato prima di attivare DarCalend?** Apri **Importa da WordPress**, scegli lo stesso export in **Aggiorna quello che è già stato importato**, premi **Prova** per vedere quali eventi ricevono le date, poi **Aggiorna i contenuti**. Non viene importato né cambiato nient’altro (Cleitext 0.147 o successivo).

Le regole di ripetizione degli eventi ricorrenti (una funzione a pagamento di The Events Calendar) non vengono lette: ogni evento importato mantiene le date che ha nell’esportazione.

## Impostazioni

**Impostazioni → DarCalend**:

- i tipi di contenuto di eventi, luoghi e organizzatori (già impostati per quelli di DarCalend e per quelli importati da The Events Calendar);
- se i dettagli vanno da soli in cima a ogni evento;
- se i motori di ricerca ricevono i dati strutturati degli eventi;
- il formato dell’ora (come si usa in ogni lingua, 24 o 12 ore) e il primo giorno della settimana.

**Strumenti → Calendario eventi** mostra quanti eventi hanno una data e ha il pulsante **Ricostruisci**: usalo dopo aver cambiato i tipi di contenuto nelle impostazioni, se un evento manca da un elenco.

## Per sviluppatori

Il contratto del servizio `darcalend` (ordine degli eventi per data, per altri plugin come il loop di Fresco Pro) e i nomi dei campi sono descritti nel [README in inglese](README.md#for-developers).

## Licenza

GPL-2.0-or-later. Copyright (C) 2026 Serafino Christian.

The Events Calendar è un marchio del suo titolare; DarCalend non è realizzato né approvato da loro e legge soltanto i dati delle loro esportazioni.
