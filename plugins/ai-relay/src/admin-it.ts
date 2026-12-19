/** Italian texts of the AI Relay page (and of the server's messages it shows). */
export const IT: Record<string, string> = {
  'Chriss base, the free AI of Cleitext sites: they send their requests here, and this site answers with its own AI provider (Admin → Chriss), within the limits below. The texts are not stored or logged.':
    'Chriss base, l’AI gratuita dei siti Cleitext: i siti inviano qui le richieste e questo sito risponde con il proprio fornitore AI (Admin → Chriss), entro i limiti qui sotto. I testi non vengono salvati né registrati nei log.',
  'This server cannot use its AI provider for other sites: update Cleitext.':
    'Questo server non può usare il suo fornitore AI per altri siti: aggiorna Cleitext.',
  Service: 'Servizio',
  'On: sites can register and ask.': 'Attivo: i siti possono registrarsi e fare richieste.',
  'Off: every request is refused.': 'Spento: ogni richiesta viene rifiutata.',
  'Requests today: {total} of {limit}.': 'Richieste di oggi: {total} su {limit}.',
  'Turn off': 'Spegni',
  'Turn on': 'Accendi',
  'Saved.': 'Salvato.',
  Limits: 'Limiti',
  'Questions per site per day': 'Domande al giorno per sito',
  'A question is a request ending with the person’s message. Default: 20.':
    'Una domanda è una richiesta che termina con il messaggio della persona. Predefinito: 20.',
  'Requests per question': 'Richieste per domanda',
  'Each tool Chriss uses is one more request. Default: 8.':
    'Ogni strumento che Chriss usa è una richiesta in più. Predefinito: 8.',
  'Requests per minute from one address': 'Richieste al minuto da un indirizzo',
  'Default: 10.': 'Predefinito: 10.',
  'Requests per day from all sites': 'Richieste al giorno da tutti i siti',
  'Protects this server. Default: 2000.': 'Protegge questo server. Predefinito: 2000.',
  'Tokens of an answer at most': 'Token massimi di una risposta',
  'Default: 1024.': 'Predefinito: 1024.',
  'Characters of a request at most': 'Caratteri massimi di una richiesta',
  'Messages and tools together, about 6000 tokens. Default: 22000.':
    'Messaggi e strumenti insieme, circa 6000 token. Predefinito: 22000.',
  'Requests answered at the same time': 'Richieste servite contemporaneamente',
  'The others wait their turn. A CPU answers best one at a time. Default: 1.':
    'Le altre aspettano il loro turno. Una CPU risponde meglio una alla volta. Predefinito: 1.',
  'Requests waiting for their turn': 'Richieste in attesa del turno',
  'For a minute and a half at most; more are asked to try again. Default: 5.':
    'Al massimo un minuto e mezzo; alle altre si chiede di riprovare. Predefinito: 5.',
  Save: 'Salva',
  'Registered sites': 'Siti registrati',
  'No site has registered yet.': 'Nessun sito si è ancora registrato.',
  Site: 'Sito',
  'Questions today': 'Domande di oggi',
  'Requests today': 'Richieste di oggi',
  'Last used': 'Ultimo uso',
  revoked: 'revocato',
  'Revoke {site}? It can no longer use the free service.':
    'Revocare {site}? Non potrà più usare il servizio gratuito.',
  'Allow again': 'Consenti di nuovo',
  Revoke: 'Revoca',
  'Address for the sites': 'Indirizzo per i siti',
  'Sites use it by default for Chriss base. A site can use another relay with CLEITEXT_AI_RELAY, or none with an empty value.':
    'I siti lo usano per impostazione predefinita per Chriss base. Un sito può usare un altro relay con CLEITEXT_AI_RELAY, o nessuno con un valore vuoto.',
  'This site is not registered.': 'Questo sito non è registrato.',
  'Visitors’ questions per site per day': 'Domande dei visitatori al giorno per sito',
  'Chats with the visitors of a site (Sportel), answered at once. Default: 10.':
    'Chat con i visitatori di un sito (Sportel), con risposta immediata. Predefinito: 10.',
  'Visitors’ questions per day with Sportel Pro':
    'Domande dei visitatori al giorno con Sportel Pro',
  'For sites with an active license of Sportel Pro in the Store. Default: 150.':
    'Per i siti con una licenza attiva di Sportel Pro nello Store. Predefinito: 150.',
  'Visitors’ requests per day from all sites': 'Richieste dei visitatori al giorno da tutti i siti',
  'Caps the cost of the visitors’ service. Default: 20000.':
    'Limita il costo del servizio per i visitatori. Predefinito: 20000.',
  'Visitors’ requests at the same time': 'Richieste dei visitatori contemporanee',
  'More are asked to try again in a moment. Default: 8.':
    'Alle altre si chiede di riprovare tra poco. Predefinito: 8.',
  'Visitors’ AI service': 'Servizio IA per i visitatori',
  'A fast OpenAI-compatible service for the chats with the visitors of the sites (Sportel): they wait on the page, so they never go through the queue above. Without one, this site’s own AI provider answers them.':
    'Un servizio veloce compatibile con OpenAI per le chat con i visitatori dei siti (Sportel): aspettano sulla pagina, quindi non passano mai dalla coda qui sopra. Senza, risponde il fornitore IA di questo sito.',
  'Visitors’ requests today: {total}.': 'Richieste dei visitatori oggi: {total}.',
  Address: 'Indirizzo',
  Model: 'Modello',
  Key: 'Chiave',
  'Saved: leave empty to keep it.': 'Salvata: lascia vuoto per mantenerla.',
  Remove: 'Rimuovi',
  'Visitors today': 'Visitatori oggi',
  'The visitors’ requests of today are used up.':
    'Le richieste dei visitatori di oggi sono esaurite.',
  'An https address (e.g. https://api.mistral.ai/v1) and a model.':
    'Un indirizzo https (es. https://api.mistral.ai/v1) e un modello.',
};
