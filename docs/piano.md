# Piano di lavoro

Un compito alla volta, in ordine. Spunta la casella solo dopo aver verificato il criterio scritto in **Verifica**.

## Fase 0. Prova dell'idea

Lo script esiste già: `prova/prova-contesto.ts`. Lo lancia Francesco, perché usa l'API a pagamento.

- [x] **0.1 Esegui lo script e leggi i risultati.**
  Verifica: lo script finisce, `prova/risultati.md` esiste e la verifica della cronologia è riuscita.
- [x] **0.2 Decidi sulla fase 4** e annota la scelta in `docs/diario.md`.
  Verifica: con almeno 4 casi su 5 la fase 4 resta nel piano. Un "errore non innescato" significa che va cambiato il caso, non l'idea.

Se la verifica della cronologia fallisce, **fermati**: cambia il modello o l'approccio prima della fase 3. Le fasi 1 e 2 restano valide.

## Fase 1. Nucleo e base

### Nucleo, senza interfaccia

- [x] **1.1 Struttura del progetto:** workspaces, TypeScript, lint, test, `npm run check`.
  Verifica: `npm run check` passa su un clone pulito.
- [x] **1.2 Copia di lavoro e percorsi sicuri.**
  Verifica: test su `..`, percorsi assoluti, link simbolici e file segreti esclusi.
- [x] **1.3 Repository separato:** salva e ripristina lo stato dei file.
  Verifica: dopo il ripristino i file sono identici byte per byte, anche con CRLF, `.gitattributes`, file nuovi e file cancellati. Il `.git` dell'utente non cambia.
- [x] **1.4 Strumenti:** `read_file`, `search`, `edit_file`.
  Verifica: test su testo assente, testo ripetuto, file nuovo, file binario.
- [x] **1.5 Registro dei passi** in SQLite.
  Verifica: un passo chiuso non si può modificare; i passi `pending` si recuperano al riavvio.
- [x] **1.6 `buildRequest` e `FakeModelClient`.**
  Verifica: la richiesta ricostruita dagli elementi salvati è uguale a quella inviata.
- [x] **1.7 Ciclo dell'agente** con annullamento, limite di passi e limiti di spesa.
  Verifica: con il modello finto, una richiesta legge due file e ne modifica due.
- [x] **1.8 Client Anthropic** e `npm run smoke`.
  Verifica: Francesco lancia lo smoke test e vede una modifica vera e il suo costo.

### Interfaccia

- [x] **1.9 App Electron:** finestra isolata, protocollo `app://`, processo agente, `AppBridge`.
  Verifica: la finestra non ha accesso a Node; un messaggio non valido viene rifiutato; se l'agente si arresta, la finestra lo segnala e si può riavviare.
- [x] **1.10 Primo avvio:** chiave API cifrata, scelta della cartella, controllo di Git.
  Verifica: la chiave non compare in database, log o messaggi verso la finestra.
- [x] **1.11 Interfaccia a tre pannelli** con file, editor Monaco e campo per il messaggio.
  Verifica: si apre una cartella e si legge un file.
- [x] **1.12 Turno dal vivo:** passi e stato mentre l'agente lavora, con pulsante per annullare.
  Verifica: i passi compaiono uno alla volta.
- [x] **1.13 Differenze da approvare**, blocco per blocco.
  Verifica: accettare scrive sull'originale, rifiutare no; un file cambiato fuori dall'app genera un conflitto.
- [x] **1.14 Prova completa con Playwright dentro Electron.**
  Verifica: una modifica su due file arriva dal prompt al disco.

**Fermati qui.** Riassunto e prova a mano.

## Fase 2. Cronologia

- [x] **2.1 Elementi di contesto** con tipo, origine, token e passo di ingresso. Rifinisci i tipi in `docs/architettura.md`.
  Verifica: ogni parte della richiesta appartiene a un elemento o alle impostazioni della sessione.
- [x] **2.2 Origine delle righe.**
  Verifica: test su righe inserite, cancellate, spostate da altre modifiche e corrette dall'utente.
- [x] **2.3 Clic sulla riga** che apre il passo.
  Verifica: nell'esempio guida, la riga con `BehaviorSubject` porta al passo giusto.
- [x] **2.4 Pannello del contesto** in sola lettura, con vista della richiesta grezza.
  Verifica: contenuto mostrato e richiesta salvata coincidono.

**Fermati qui.**

## Fase 3. Ritorno

- [x] **3.1 Interruttori e modifica del testo** per gli elementi che lo permettono.
  Verifica: la richiesta risultante è valida per ogni tipo di elemento.
- [x] **3.1b Interfaccia:** aspetto e layout, prima di aggiungere i comandi del 3.2. Colori, spazi e pulsanti comuni in CSS, tema chiaro e scuro, pannelli ridimensionabili, primo avvio, "Accetta tutto" per file, cartella apribile senza chiave (si chiede al primo messaggio). Senza librerie.
  Verifica: Francesco approva gli screenshot in chiaro, scuro e con la finestra piccola; i contrasti rispettano WCAG AA e tutto si usa da tastiera.
- [x] **3.2 "Riparti da qui"** con ramo nuovo.
  Verifica: file identici a `filesBefore`, ramo originale invariato.
- [x] **3.3 Esclusione nel ramo e avviso sulle tracce.**
  Verifica: un file spento non torna con `read_file` né con `search`.
- [x] **3.4 Vista dei rami** e confronto affiancato.
  Verifica: si passa da un ramo all'altro e si vedono le differenze.
- [x] **3.4b Scrivere nel file:** l'utente modifica la copia di lavoro nell'editor, non durante un turno. Le sue modifiche si distinguono da quelle dell'agente e arrivano all'originale solo con Accetta.
  Verifica: invarianti 3 e 4 ancora valide, e l'origine delle righe scritte dall'utente è giusta.
- [x] **3.5 Esempio guida completo con Playwright**, dalla riga al nuovo ramo.
  Verifica: la prova passa tre volte di seguito, senza rete, e su disco arriva solo il file del ramo scelto.
- [x] **3.5b Sessione registrata:** "Try a recorded session" al primo avvio, con `RecordedBridge`, un progetto inventato e una sessione vera del modello, compreso il secondo ramo. La stessa registrazione servirà alla demo online. Il pulsante compare solo da qui in poi.
  Verifica: senza chiave e senza rete si va dalla riga al confronto dei rami; nessuna chiamata al modello.
- [x] **3.5c Marchio nell'app:** icona della finestra, simbolo e nome al primo avvio in chiaro e in scuro, simbolo piccolo nell'intestazione, `favicon.svg` nella pagina. I file sono in `brand/`, le regole in `brand/LEGGIMI.md`. Le icone dei pacchetti si collegano nel 3.6, il logo nel README nel 3.7.
  L'arancione `#FF6A1A` resta solo nel logo: nell'interfaccia arriva con la fase 4, per l'elemento che la prova indica come causa. I fili sono blu (vedi 3.5d).
  Verifica: con `npm start` icona e simbolo si vedono in chiaro e in scuro; Francesco approva gli screenshot.
- [x] **3.5d Design system,** prima del 3.5b: colori, spazi, angoli, ombre e carattere di `docs/design.md` in tutta l'app, editor compreso. Le funzioni non cambiano.
  Verifica: un test controlla i contrasti e che i componenti non abbiano colori propri; Francesco approva gli screenshot in chiaro, in scuro e con la finestra piccola.
- [x] **3.5e Icone dei file:** nell'albero ogni tipo di file comune ha la sua icona, presa da Seti UI, in un solo colore neutro. Gli altri tengono il foglio; schede e cartelle non cambiano.
  Verifica: un test controlla quale icona tocca a ogni nome e che il colore sia uno solo; Francesco approva gli screenshot in chiaro e in scuro.
- [x] **3.6 Pacchetti** per Windows, macOS e Linux con GitHub Actions. Le icone sono in `brand/`; su Linux va passata anche alla finestra, che ora la riceve solo quando l'app parte dal sorgente.
  Verifica: l'app installata su un computer pulito si apre e completa una modifica.
  Esito (2026-12-27): GitHub Actions la installa e la apre su macchine pulite con Windows, macOS e Linux; la modifica con il modello vero l'ha provata a mano Francesco nell'app installata su Windows. Su macOS e Linux quel passaggio non è stato provato.
- [x] **3.7 Preparazione alla pubblicazione:** README in inglese con problema, video breve, installazione, avviso sull'app non firmata, avvio dal sorgente, limiti e ispirazioni; licenza; controllo che nella cronologia Git non ci siano segreti.
  Verifica: una persona che non conosce il progetto riesce ad avviarlo seguendo solo il README.
  Esito (2026-12-27): prova fatta fare da Francesco. La versione 0.1.0 è pubblicata.

**Fermati qui.** Pubblicazione.

## Fase 4. Confronto

La fase 0 è riuscita (4 casi su 5). Si ripete la richiesta di un passo con e senza un elemento e si contano gli errori. Si fa solo la **prova rapida**; quella completa è rimandata (deciso con Francesco il 2026-12-27, dopo il 4.5).

- [x] **4.1 Calcolo in `core`:** ripetizioni con e senza l'elemento, conteggi, verdetto, arresto anticipato.
  Verifica: test con il modello finto su ogni esito, risposte inutilizzabili e annullamento compresi.
- [x] **4.2 Registro e costi:** ogni prova salvata con la richiesta esatta, contata nei limiti di spesa, separata da passi e rami.
  Verifica: la richiesta salvata è identica a quella inviata; dopo una prova rami e file sono quelli di prima.
- [x] **4.3 Interfaccia:** "Test this item" su un elemento spento, regola che parte dalla riga scelta, costo stimato con conferma, avanzamento, annulla, risultato con i conteggi.
  Verifica: il percorso completo passa in Playwright, senza rete.
- [x] **4.4 Arancione** su elemento e filo, solo con esito "causa probabile".
  Verifica: un test controlla che con gli altri esiti non compaia; Francesco approva gli screenshot in chiaro e in scuro.
- [x] **4.5 Prova vera** sui 5 casi della fase 0. **A pagamento:** la lancia Francesco o serve il suo ok.
  Verifica: il colpevole emerge in almeno 4 casi su 5. Poi si decide sulla prova completa.
  Script pronto (2026-12-27): `npm run proof` mostra il piano, `npm run proof -- --pay` la esegue. Regole fissate prima: un solo tentativo per caso; se la prima risposta non ha l'errore il caso non è riuscito; come nella fase 0, non lo è nemmeno se anche l'elemento innocuo risulta una causa.
  Esito (2026-12-27): **soglia non raggiunta, 2 casi su 5** (69 richieste, 0,019 $, `prova/risultati-confronto.md`). In altri due casi l'errore c'è 5 volte su 5 con il colpevole, ma senza il file il modello cerca o rilegge invece di scrivere: 4 risposte su 4 senza codice, quindi "Inconclusive". Nel quinto l'errore torna solo 3 volte su 5.
  Correzione (approvata da Francesco): ogni ripetizione prosegue fino al codice, con al massimo 4 richieste. Poi una sola seconda prova, con gli stessi casi, regole e soglia. Va dichiarata accanto alla prima. Se non basta ci si ferma: niente altri ritocchi alle regole.
  Esito della seconda prova (2026-12-27): **soglia raggiunta, 4 casi su 5** (107 richieste, 0,029 $, `prova/risultati-confronto-2.md`). Nei quattro casi l'errore c'è 5 volte su 5 con il colpevole e mai senza; nessun elemento innocuo è risultato una causa. In `stato-rxjs` l'errore è tornato 1 volta su 4: "Not repeated". La correzione nasce da questi stessi casi, quindi il risultato vale meno che su casi nuovi.
- [x] **4.6 Sessione registrata** con la prova dentro (**a pagamento**), README e versione 0.2.0.
  Verifica: si segue senza chiave e senza rete, e la release è pronta in bozza.
  Prova registrata (2026-12-27): `npm run record:test -- --pay`, una volta sola. Errore 4 volte su 5 con `orders-old.service.ts` e 0 su 5 senza: "Probable cause" (10 richieste, 0,0033 $, `recordings/invoices-test.json`).
  Esito (2026-12-27): installer creati e provati da GitHub su Windows, macOS e Linux; release 0.2.0 in bozza, la pubblica Francesco.

**Fermati qui.** Fine della fase 4.

## Fase 5. Altri modelli

L'agente resta il nostro, cambia il modello che risponde: richiesta esatta, rami e prova della causa devono continuare a valere. I compiti si dettagliano all'inizio della fase, dopo aver controllato la documentazione dei servizi.

- [ ] **5.1 Servizi compatibili con il formato Anthropic,** a partire da un modello locale (Ollama, da verificare): indirizzo, modello e prezzi configurabili, ogni chiave legata al suo indirizzo, breve elenco di modelli provati.
  Verifica: con un modello locale l'esempio guida arriva a una modifica, senza chiave e senza spesa; un test controlla che una chiave non parta mai verso un altro indirizzo.
- [ ] **5.2 Un fornitore con un altro formato,** probabilmente OpenAI. Si salva la richiesta già tradotta, cioè quella inviata. Se il modello ragiona senza mostrarlo, Mane lo dice.
  Verifica: la richiesta salvata è identica a quella inviata anche con questo fornitore; pannello del contesto e confronto funzionano.
- [ ] **5.3 Stessa prova su modelli diversi:** ripetere un confronto della fase 4 con un altro modello e mostrare i conteggi vicini.
  Verifica: il percorso passa in Playwright, senza rete.

**Fermati qui.** Fine della fase 5.

## Dopo la pubblicazione

Da dettagliare quando ci arriviamo.

- [ ] **Demo online:** la stessa interfaccia con `RecordedBridge`, 2 o 3 sessioni registrate, codice inventato e nessuna chiamata al modello
- [ ] **Case study** per il portfolio, a partire da `docs/diario.md`

## Idee rimandate

- **Prova completa della causa:** ripetere tutto il turno, non solo fino al primo codice scritto. Servirebbero fino a 20 passi per ripetizione, in dieci copie di lavoro. Ha senso se compaiono errori che nascono dopo la prima scrittura.
- **Secondo esempio per la demo:** l'agente dichiara "loaded only once", ma due chiamate a `list()` prima della risposta fanno partire `load()` due volte, e una lista vuota si ricarica sempre. Da provare con il modello vero: serve sapere se il controllo `length === 0` arriva davvero da `orders-old.service.ts`.
- **Creare, rinominare e cancellare file** dall'editor: per ora si scrive solo in quelli che ci sono.
- **Tema fisso** chiaro o scuro, scelto dall'utente: per ora si segue il sistema.
- **Colore delle funzioni nel codice** (`syn-function`): Monaco, senza servizi di linguaggio, in TypeScript non le distingue dagli altri nomi.
- **Annulla che resta** passando da un file all'altro: oggi si perde cambiando scheda.
- **Colori della sintassi nei blocchi da approvare.**
- **Riprendere una sessione** riaprendo la stessa cartella (da decidere: modifiche non approvate e file cambiati nel frattempo).
- **Pulizia delle vecchie copie di lavoro:** ogni apertura ne crea una e nessuna viene cancellata.
- **Editor completo** (deciso il 2026-12-27, dopo la pubblicazione): terminale, MCP e le funzioni di un editor classico. Prima del terminale e di MCP va deciso come trattare gli effetti che il ripristino dei file non annulla.
- **Da errore a test:** salvare un caso sbagliato e rilanciarlo quando cambiano istruzioni o modello.
- **Esportare l'origine delle righe** nel formato [Agent Trace](https://github.com/cursor/agent-trace), per leggerla fuori da Mane.
- **Importare sessioni di Claude Code,** in sola lettura, per chi lavora con l'abbonamento. Da verificare quanto contesto contengono quei file: dove manca la richiesta esatta, Mane lo dice e disattiva le funzioni che ne hanno bisogno.
- **Modalità con Claude Code e abbonamento,** nella stessa app e solo se l'importazione mostra che i dati bastano. Claude Code si avvia così com'è, l'accesso lo fa l'utente al suo interno e Mane non tocca le credenziali. Niente richiesta esatta, elementi da spegnere né prova della causa: funzioni disattivate, con il motivo. Prima servono la conferma di Anthropic sulle [regole](https://code.claude.com/docs/en/legal-and-compliance) e invarianti riscritti per modalità.
- **Comandi in un ambiente isolato,** per far eseguire i test all'agente senza perdere il ripristino esatto.
