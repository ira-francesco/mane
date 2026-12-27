# Architettura

App desktop con Electron, divisa in tre processi. Il pezzo centrale è il **registro dei passi**: senza, non si può tornare indietro.

```
Finestra (Angular, isolata, senza accesso a Node)
  file, passi e rami | editor Monaco | pannello contesto
        |
        |  AppBridge -> preload -> messaggi IPC
        v
Processo principale (Electron)
  finestra, scelta della cartella, chiave API, controllo dei messaggi
        |
        |  utilityProcess, messaggi
        v
Processo agente (Node, usa packages/core)
  ciclo dell'agente  -> API del modello
  strumenti          -> copia di lavoro
  registro dei passi -> SQLite + repository Git separato
```

L'agente ha un processo suo perché ricerche e database non blocchino la finestra, e perché un suo arresto non chiuda l'app.

## Stack

- Node 24 LTS (24.15 o successivo; Angular 22 lo richiede), npm workspaces
- Electron 45, `electron-builder` (che include `@electron/fuses`)
- Angular 22 (senza `zone.js`), con `rxjs` e `tslib` che Angular richiede, `monaco-editor`
- `node:sqlite`, incluso in Node: nessun modulo nativo da ricompilare per Electron
- `@anthropic-ai/sdk`, `diff`, `ignore`, `zod`
- `vitest`, `eslint`, `@eslint/js`, `typescript-eslint`, `prettier`, `eslint-config-prettier`; `@playwright/test` per la prova completa dentro Electron
- `typescript` 6.0.x e `@types/node` 24.x. TypeScript resta alla 6.0 perché sia Angular 22 sia `typescript-eslint` richiedono `>=6.0 <6.1`

Versioni esatte in `package.json` (`save-exact=true` in `.npmrc`) e `package-lock.json` nel repository. Con `engine-strict=true`, `npm install` si rifiuta di partire con un Node più vecchio di 24.15.

Git deve essere installato: si usa il comando `git`, senza librerie. L'app lo cerca all'avvio e, se manca, spiega come installarlo.

## Cartelle

```
apps/desktop        Electron: processo principale, preload, processo agente
apps/ui             interfaccia Angular
packages/shared     tipi, schemi zod e interfaccia AppBridge
packages/core       agente, strumenti, registro. Nessuna rete tranne ModelClient
scripts/            avvio in sviluppo, cattura della sessione registrata e immagini del README
recordings/         risposte vere del modello per l'esempio guida
prova/              script di prova del contesto, indipendente dal resto
brand/              logo e icone, con le regole d'uso in LEGGIMI.md
docs/
```

## AppBridge

L'interfaccia non sa di essere dentro Electron: usa un contratto con comandi (apri cartella, invia messaggio, annulla, accetta, rifiuta, riparti) e un flusso di eventi.

- `ElectronBridge`: la versione vera, che passa dal preload.
- `RecordedBridge`: riproduce una sessione salvata. Serve a "Try a recorded session" e alla demo online, dove la stessa interfaccia gira in un sito statico.

La sessione registrata nasce in tre passaggi:

1. `npm run record` esegue l'esempio guida con il modello vero, **a pagamento**, e salva le risposte in una cartella temporanea. Quelle del tentativo scelto si copiano in `recordings/invoices.json`.
2. `npm run record:test -- --pay` ripete gratis quel turno fino al passo con l'errore e lì prova l'elemento con il modello vero, **a pagamento** e una volta sola. Le risposte vanno in `recordings/invoices-test.json`, ognuna con l'impronta della sua richiesta: le ripetizioni vanno tre alla volta e l'ordine può cambiare.
3. `npm run record:session` le ripete gratis nell'app vera, con il modello finto, e salva ciò che la finestra riceve in `apps/ui/src/recorded/session.json`. Va rilanciato quando cambiano i dati mandati alla finestra.

Il file contiene risposte già pronte, controllate con uno schema: non c'è un agente che gira. Quindi si può ripartire in un solo modo e provare un solo elemento con un solo testo, quelli registrati, e l'interfaccia lo dice. Turno e prova vengono da due momenti diversi, ma la richiesta provata è la stessa.

## Concetti

- **Sessione:** una cartella aperta, con modello e parametri.
- **Turno:** un messaggio dell'utente e tutti i passi fino alla risposta finale.
- **Passo:** una richiesta al modello, la sua risposta e l'esecuzione degli strumenti chiesti.
- **Elemento di contesto:** un pezzo della richiesta che si può mostrare e, se previsto, spegnere.
- **Ramo:** un percorso nell'albero dei passi, dalla radice a una foglia.

## Tipi principali

```ts
type ContextItem = {
  id: string;             // stabile tra i passi; rileggere un file crea un elemento nuovo
  kind: 'instruction' | 'user' | 'assistant' | 'file' | 'search' | 'edit' | 'tool-error';
  source: string;         // percorso, query o nome dell'istruzione
  enteredAtStep: string | null; // primo passo la cui richiesta lo contiene; null = non ancora inviato
  content: unknown;       // testo, oppure i blocchi originali per i messaggi dell'assistente
  toolUseId?: string;     // collega il risultato alla chiamata
  state: 'on' | 'off' | 'edited';
  editedText?: string;
};

type Step = {
  id: string;
  sessionId: string;
  parentId: string | null;
  createdAt: string;
  status: 'pending' | 'done' | 'failed' | 'cancelled';
  items: ContextItem[];
  request: unknown;       // corpo JSON esatto, senza header
  response: unknown | null;
  newItems: ContextItem[]; // ciò che il passo ha prodotto: risposta e risultati degli strumenti
  usage: { inputTokens: number; outputTokens: number; costUsd: number } | null;
  filesBefore: string;    // hash del commit nel repository separato
  filesAfter: string | null;
  restoreTo: string | null; // solo per il primo passo di un ramo: i file da rimettere se non riesce
};

type Edit = {
  id: string;
  stepId: string;
  path: string;
  before: string | null;  // null = file nuovo
  after: string;
};

type HunkDecision = { editPath: string; hunkId: string; decision: 'accepted' | 'rejected' };

type LineOrigin = {       // una per riga del file, calcolata e mai salvata
  stepId: string | null;      // chi l'ha scritta; null = mai l'agente
  movedAtStep: string | null; // l'ultimo passo che l'ha spostata senza cambiarla
  editedByUser: boolean;
};

// Calcolato da un passo salvato con describeContext, mai salvato
type RequestParts = {
  items: { itemId: string; path: (string | number)[] | null; tokens: number | null }[];
  settings: { tokens: number | null }; // strumenti e parametri, uguali per tutta la sessione
};
```

`Step` in SQLite: `items`, `request`, `response` e `newItems` come JSON. Un passo passa da `pending` a uno stato finale una volta sola, poi non cambia più. Lo impongono dei trigger del database; per sessione c'è al massimo un passo `pending`. Le sessioni hanno cartella, modello e parametri; tra i parametri ci sono `max_tokens` e le definizioni degli strumenti, per poter ricostruire una vecchia richiesta. Schemi e tipi salvati sono in `packages/shared`.

**Elementi e richiesta.** Ogni parte della richiesta appartiene a un solo elemento, indicato dal suo percorso (`messages[2].content[0]`), oppure alle impostazioni: `model`, `max_tokens`, `thinking`, `tools`. Fa eccezione il `role` del messaggio che raccoglie i risultati degli strumenti, che è solo un contenitore. Un file letto al passo N entra al passo N+1.

**Pannello del contesto.** `readStep` manda la richiesta salvata e, per ogni elemento, il suo percorso. La finestra legge il testo da lì, non dall'elemento: ciò che si vede è ciò che il modello ha ricevuto. Cambiano solo i fine riga e i caratteri nascosti, scritti per esteso. La richiesta grezza è lo stesso JSON con i rientri aggiunti.

**Token.** L'API dà solo il totale: si divide in proporzione alla lunghezza dei testi. La somma è esatta, il valore di ogni elemento è una **stima** e va mostrato con "~". Senza risposta dell'API non ci sono numeri.

## Dati dell'app e messaggi

Nella cartella dati (`app.getPath('userData')`):

```
api-key.bin                  chiave cifrata con safeStorage
steps.db                     registro dei passi
sessions/<id>/copy/          copia di lavoro della sessione
sessions/<id>/git/           repository separato della sessione
sessions/<id>/base/          versioni concordate dei file
sessions/<id>/rejected.json  rifiuti da segnalare al modello
```

La finestra riceve un unico stato (`AppState`): stato dell'agente, presenza della chiave, presenza di Git, cartella aperta, riassunto dei passi e ultimo turno. Un riassunto contiene ciò che il modello ha detto e gli strumenti usati, mai la richiesta né il contenuto dei file. Ogni cambiamento lo rimanda per intero. La richiesta di un passo si chiede a parte con `readStep`, solo per i passi della cartella aperta. I comandi che possono fallire restituiscono un codice di errore, e il testo sta nell'interfaccia.

La finestra elenca e legge i file della copia di lavoro con `listFiles` e `readProjectFile` di `core`, che passano dagli stessi controlli degli strumenti. L'editor mostra la copia, in sola lettura, con i caratteri nascosti scritti per esteso. I blocchi da decidere sono quelli di `core`: Monaco li disegna soltanto, e solo se corrispondono al testo sullo schermo. `acceptFile` riceve gli id dei blocchi mostrati: se nel frattempo sono cambiati, non scrive nulla.

Colori, spazi, angoli e ombre stanno solo in `styles.css`, in chiaro e in scuro secondo il sistema; Monaco li legge da lì. Il loro significato è in `docs/design.md`. Il carattere Schibsted Grotesk (licenza OFL) è incluso in `apps/ui/src/fonts`.

Monaco: solo editor, funzioni e colorazione della sintassi, con il worker di base; niente servizi di linguaggio. Il suo CSS esce in `main.css`, che `index.html` collega a mano.

Durante un turno non si apre un'altra cartella. All'avvio il processo agente recupera i passi rimasti `pending`; se si arresta durante un turno, il processo principale segna subito turno e passo come falliti.

Solo nell'app non distribuita, `MANE_FAKE_MODEL` indica un file con le risposte di un modello finto (`delayMs`, `responses`): serve alle prove senza rete e senza costi.

Il processo principale manda all'agente la chiave a ogni avvio dell'agente e la cartella scelta. Ogni apertura crea una sessione e una copia nuove.

## Ciclo dell'agente

```
1. costruisci gli elementi di contesto
2. request = buildRequest(items, params)       funzione pura
3. salva lo stato dei file, poi il passo "pending" con la richiesta
4. invia ESATTAMENTE la richiesta salvata
5. esegui gli strumenti chiesti, nell'ordine
6. salva risposta, costo e stato dei file; chiudi il passo
7. se il modello ha chiesto strumenti, torna a 1; altrimenti fine del turno
```

- Limite di 20 passi per turno.
- L'utente può annullare: il passo diventa `cancelled` e i file tornano a `filesBefore`.
- All'avvio, i passi rimasti `pending` per un arresto improvviso diventano `failed`, con lo stesso ripristino.
- Senza ragionamento il modello può saltare uno strumento o scriverlo come testo. In quel caso mostra la risposta com'è, senza interpretarla.
- Gli strumenti si eseguono solo con `stop_reason: 'tool_use'`. `max_tokens`, `refusal`, `model_context_window_exceeded`, un errore dell'API o un motivo sconosciuto rendono il passo `failed`: i file tornano a `filesBefore` e il costo della risposta si registra comunque.
- La cronologia continua dal passo attivo della sessione (`sessions.head`), l'ultimo `done` del ramo attivo: i suoi `items`, poi i suoi `newItems`, poi il nuovo messaggio.
- I limiti di spesa si controllano prima di ogni richiesta, quindi si possono superare al massimo di una richiesta.
- `ModelClient` è un'interfaccia con due versioni: Anthropic e `FakeModelClient`, che segue un copione.

## Strumenti

| Nome | Input | Note |
| --- | --- | --- |
| `read_file` | `path` | Massimo 200 KB. File binari rifiutati |
| `search` | `query` | Testo semplice, massimo 50 risultati con percorso e riga |
| `edit_file` | `path`, `old_text`, `new_text` | `old_text` deve comparire una sola volta. Vuoto = crea un file nuovo |

Un errore dello strumento torna al modello come `tool_result` con `is_error: true`. Non interrompe il turno.

`search` distingue maiuscole e minuscole e salta i file binari. `edit_file` non sovrascrive un file con `old_text` vuoto; se il file usa solo CRLF, converte `old_text` e `new_text`.

## Copia di lavoro e file originali

- All'apertura, i file si copiano nella cartella dati dell'app (`app.getPath('userData')`), **fuori** dal progetto dell'utente.
- Si escludono: `.git`, `node_modules`, ciò che è in `.gitignore`, link simbolici, file oltre 1 MB, segreti (`.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`).
- L'agente lavora solo sulla copia, quindi può proseguire prima che l'utente approvi.
- **Anche l'utente scrive nella copia,** mai nell'originale (`writeProjectFile`), solo in file che ci sono già e non durante un turno. Ciò che scrive diventa un blocco come gli altri: arriva all'originale con Accetta, e con Rifiuta si toglie.
- L'editor conosce solo `\n`. Le righe non toccate conservano il loro fine riga, quelle nuove prendono il più comune del file; il BOM resta. Se il file non è più quello su cui si è scritto, non si scrive nulla e si avvisa.
- Un file con caratteri nascosti è in sola lettura: nell'editor sono scritti per esteso, e si salverebbero così. Da ciò che si incolla si tolgono.
- **Salvataggio automatico** (`DraftSaver`): il primo carattere subito, così l'app sa che c'è qualcosa da decidere prima di chiudere; gli altri ogni mezzo secondo, e sempre prima di un'azione (messaggio, decisione, ripartenza, cambio di ramo, altro file). Se non riesce, l'azione non parte.
- All'agente si dice quali file l'utente ha modificato, **senza il testo**: potrebbe essere un file spento. Vale anche se si rifiuta un blocco con righe dell'utente.
- Per ogni file c'è una **versione concordata** (`base/`), all'inizio uguale alla copia. Ciò che differisce tra questa e la copia è da decidere, diviso in blocchi. L'identificatore di un blocco dipende dal contenuto: uno vecchio viene rifiutato.
- Le decisioni si prendono a turno concluso. **Accetta** scrive il blocco nel file originale e nella versione concordata. **Rifiuta** lo toglie dalla copia e lo segnala all'agente nel messaggio successivo, come elemento `user` separato (`rejected-changes`); l'avviso resta finché un passo che lo contiene non riesce.
- **Conflitto:** "Usa il file su disco" scarta, dopo conferma, le modifiche dell'agente a quel file. Se il file in mezzo è di quelli esclusi dalla copia, il suo contenuto **non** entra: si toglie solo il file dell'agente.
- Aprire un'altra cartella con modifiche in sospeso richiede conferma. Anche chiudere l'app, se ci sono modifiche da decidere o un turno in corso: la domanda compare nella finestra, e un secondo tentativo di chiusura vale come sì, ma solo dopo 2 secondi. Se non si può sapere (agente fermo o lento), si chiede.
- Prima di scrivere, confronta l'originale con la versione copiata all'inizio. Se è cambiato fuori dall'app, non sovrascrivere: mostra il conflitto.
- La scrittura è atomica: file temporaneo nella stessa cartella, poi rinomina.

## Repository separato

- Sta nella cartella dati dell'app, con `GIT_DIR` e `GIT_WORK_TREE` espliciti. Il `.git` dell'utente non si tocca mai.
- Va isolato dalla configurazione dell'utente: `GIT_CONFIG_GLOBAL` e `GIT_CONFIG_SYSTEM` su file vuoti, `core.hooksPath` su una cartella vuota, `core.autocrlf=false`.
- In `info/attributes` metti `* -text -filter -ident !working-tree-encoding`, altrimenti un `.gitattributes` del progetto può cambiare i fine riga e rompere il ripristino byte per byte.
- Aggiungi i file con `git add -A -f`.
- Passa gli argomenti come array a `execFile`, mai come stringa a una shell.
- Lancia `git` dalla cartella dati, mai dalla copia di lavoro: su Windows un `git.exe` del progetto verrebbe eseguito.

## Dalla riga al passo

Per ogni file si tiene un `LineOrigin` per riga. Dopo ogni modifica si confrontano le righe prima e dopo:

- righe invariate: ereditano l'origine
- righe aggiunte o cambiate dall'agente: prendono il passo corrente
- righe corrette dall'utente: tengono il passo della riga che sostituiscono, con `editedByUser: true`; quelle che aggiunge non hanno passo
- righe spostate dall'utente: tengono chi le ha scritte, con `editedByUser: true`
- righe ripristinate da un rifiuto o dal file su disco: riprendono l'origine che avevano prima

L'origine non si salva: `lineOrigins` la ricalcola dalle modifiche del registro, lungo il ramo del passo indicato. Quelle dell'agente stanno in `edits`; quelle scritte dall'utente nell'editor in `user_edits`, con il passo attivo in quel momento (i salvataggi di seguito restano una modifica sola). Se il testo è cambiato senza nessuna delle due, è stato un rifiuto o il file preso dal disco. Il confronto ignora i fine riga.

**Nella finestra.** `readFile` restituisce il testo e le origini calcolate su quel testo: chiederle a parte potrebbe dare origini di una versione diversa. Si sceglie una riga con il clic o con Ctrl+Invio (Invio va a capo), nei blocchi da approvare e nel file intero; le righe tolte non si scelgono, perché nella copia non ci sono più. Compare una frase sull'origine e il passo si evidenzia nell'elenco. Se l'agente non ha scritto la riga ma l'ha spostata, si apre il passo che l'ha spostata.

**Righe spostate.** Si confronta il file all'inizio e alla fine del passo. Un gruppo di righe tolto e aggiunto identico altrove tiene chi l'ha scritto e segna `movedAtStep`, se ha almeno 20 lettere o cifre e la corrispondenza è una sola. Tra file diversi, in passi diversi o con un rientro diverso, vale il passo che ha incollato.

**Righe corrette.** Se il blocco ha lo stesso numero di righe si abbinano per posizione; altrimenti per somiglianza (almeno metà del testo, parola per parola), nello stesso ordine. Senza una riga simile non c'è passo: meglio nessuno che uno sbagliato.

## Ripartire da un passo

"Riparti da qui" sul passo N:

1. copia gli elementi di N e applica gli interruttori
2. salva lo stato attuale dei file e crea un passo **fratello** di N, con lo stesso `parentId`; lo stato attuale va in `restoreTo`
3. ripristina i file a `filesBefore` di N
4. prosegue il ciclo normale

**Quando nasce il ramo.** Il ramo nuovo diventa attivo solo se il suo primo passo riesce. Se fallisce, si annulla o l'app si ferma, i file tornano a `restoreTo` e resta attivo il ramo di prima. `restoreTo` si salva prima di toccare i file, così anche un arresto improvviso si recupera. L'elenco dei passi mostra solo il ramo attivo.

**Avvisi dei rifiuti.** Quelli in sospeso (`rejected.json`) parlano dei file del ramo che si lascia: il ramo nuovo non li riceve e, se parte, si cancellano. Restano salvati con il ramo lasciato.

## Rami

Un ramo è il percorso dalla radice a un passo `done` dopo il quale non ce ne sono altri `done`. Non si salva: `listBranches` lo ricava dall'albero. Il suo nome nella finestra è un numero in ordine di nascita, con il passo da cui è ripartito e ciò che era spento o modificato.

**Cambiare ramo** (`switchBranch`): salva file e avvisi del ramo attivo, rimette quelli dell'altro **come li avevi lasciati**, poi sposta `sessions.head`. La tabella `left_branches` li conserva: a differenza dei passi si riscrive ogni volta che il ramo si lascia, anche con "Riparti da qui". I passi non cambiano. Durante un turno non si cambia ramo, e durante il cambio non parte un turno. Se è stata accettata una modifica che l'altro ramo non ha, prima si avvisa. Di un ramo ripreso si vedono i passi riusciti: quelli falliti non fanno parte della conversazione.

**Confronto** (`compareBranch`): i file che differiscono tra la copia attuale e quelli salvati dell'altro ramo, affiancati nell'editor delle differenze di Monaco, in sola lettura. Dei file binari si dice solo che differiscono. Passi e contesto non si affiancano.

Regole per cambiare un elemento (`ITEM_CONTROLS` in `packages/shared`, usate da interfaccia e nucleo):

Un elemento già spento o modificato in una ripartenza precedente si può riportare al testo originale (`state: 'on'`).

| Tipo | Spegnere | Modificare |
| --- | --- | --- |
| `instruction` | Sì: si toglie dalla richiesta | Sì |
| `file`, `search` | Sì: il risultato resta, con testo `[content removed]`, perché la chiamata deve avere la sua risposta | No: l'agente potrebbe rileggere il file vero |
| `user` | No | Sì |
| `assistant`, `edit`, `tool-error` | No | No |

Il testo originale resta in `content`, quello nuovo va in `editedText` e non può essere vuoto. Finché non si riparte, i cambiamenti sono una bozza nella finestra, una per passo: si perde aprendo un'altra cartella o chiudendo l'app. `previewStep` restituisce la richiesta che ne verrebbe, costruita con `buildRequest` come quella vera, senza salvare né inviare nulla.

**Esclusione nel ramo:** `read_file` e `search` non restituiscono ciò che è spento, nei passi successivi di quel ramo. Altrimenti l'agente lo rilegge e la prova non vale più. Non si salva nulla a parte: `excludedFrom` ricava l'elenco dagli elementi spenti, che passano di passo in passo.

- **File:** si spegne per intero, con tutte le sue letture. Il nome di un elemento `file` è quello vero restituito da `read_file`, e al momento della chiamata il file si riconosce dalla sua identità su disco: un altro modo di scrivere il percorso non lo aggira. `read_file` risponde "This file is not available", `search` lo salta.
- **Ricerca:** la stessa identica ricerca viene rifiutata. **Limite:** una ricerca diversa può ritrovare le stesse righe.
- **`edit_file`** resta permesso: non restituisce il contenuto, e il file spento spesso è quello da modificare. **Limite:** provando un `old_text` il modello scopre se quel testo c'è.

**Tracce:** ciò che resta dopo aver spento un elemento. `describeContext` indica per ogni `file` e `search` se dopo la lettura c'è un messaggio dell'assistente, che può contenere ciò che è stato tolto, e quali risultati di ricerca mostrano righe del file. Il pannello avvisa quando l'elemento è spento.

**Decisioni già prese:** i file originali non tornano indietro da soli. Se dopo quel passo è stato accettato un blocco (o preso un file dal disco), prima di ripartire si avvisa: quelle modifiche ricompaiono come differenze da decidere. La tabella `acceptances` ricorda con quale passo attivo è stata presa ogni decisione.

## Confronto (fase 4)

- **Prova rapida** (`runComparison`): ripete la richiesta del passo fino al codice. Se il modello legge o cerca, riceve ciò che chiede e continua, con al massimo 4 richieste per ripetizione. Una modifica proposta si guarda e non si esegue mai: file e passi restano come sono. Ciò che il modello ha scritto dopo aver letto l'elemento resta nella richiesta: il risultato lo ricorda.
- **Prova completa,** da decidere dopo il 4.5: riparte dal passo in cui l'elemento è entrato e lascia proseguire l'agente, ogni volta in una copia di lavoro propria.
- Fino a 5 ripetizioni con l'elemento e 5 senza, tre richieste alla volta, un elemento per volta. Prima quelle con l'elemento. La risposta salvata nel passo non conta: è stata scelta perché sbagliata.
- Letture e ricerche usano i file del passo (`filesBefore`), estratti da `SnapshotRepository.extract` in una cartella temporanea: una per prova, creata solo se serve, cancellata alla fine e all'avvio. Ciò che è spento resta escluso, come nei rami. Ogni richiesta successiva è quella di prima, parola per parola, più la risposta e i risultati.
- Si guarda solo il codice scritto con `edit_file`, senza badare agli spazi. Una ripetizione che non arriva al codice, o con la risposta troncata, è inutilizzabile e gioca sempre contro la conclusione.
- Una richiesta fallita ferma la prova: con meno risposte da un lato il confronto non sarebbe equo.
- L'esito è una regola scelta dall'utente: il codice contiene, o non contiene, un testo.
- Con uno scarto inferiore a 4 su 5 il risultato è "non conclusivo"; se con l'elemento l'errore non torna quasi mai, è "non si è ripetuto". Ci si ferma quando 4 non è più raggiungibile.
- Mostra sempre i conteggi. Scrivi "causa probabile", mai "causa".
- Prima di partire mostra il costo stimato e chiedi conferma.
- **Nella finestra** si chiama "test" (`ItemTest`): "confronto" è già quello tra rami. `startTest` risponde quando la prova è partita; i conteggi arrivano con lo stato (`AppState.tests`), senza richieste né risposte. Prova e turno non girano insieme, perché condividono i limiti di spesa; i file si possono scrivere.
- La prova non parte se la risposta salvata nel passo non ha l'errore descritto dalla regola: si pagherebbe per cercare ciò che non c'era. Senza codice scritto nel passo non si può provare nulla (`StepContext.test` è `null`).
- **Registro:** tabelle `comparisons` (passo, elemento, regola, le due richieste esatte, stato, esito) e `trials` (una risposta ciascuna, con costo ed esito). Non sono passi: rami, cronologia e origine delle righe non le vedono. Le richieste si salvano prima di inviarle, le risposte appena arrivano. Dei trigger impediscono di cambiarle o cancellarle; per sessione c'è al massimo una prova aperta, e quella rimasta aperta dopo una chiusura improvvisa diventa `failed` all'avvio.
- **Letture** (tabella `readings`): le risposte che chiedono solo di leggere, prima di quella che conta, ciascuna con il costo e la richiesta esatta inviata dopo. Si legano alla ripetizione con `trialId` e contano nella spesa come le altre.

## Costi

- Modello e prezzi stanno in un solo file di configurazione. Per Haiku 5.5 il prezzo aumenta oltre i 100.000 token di richiesta: controlla la [pagina dei prezzi](https://platform.claude.com/docs/en/about-claude/pricing).
- Limiti predefiniti: 0,50 $ per sessione, 10 $ al mese. Al limite l'agente si ferma e lo dice.
- Il conteggio usa i token restituiti dall'API, salvati a ogni passo e a ogni risposta di una prova.
- Una prova non parte se il costo massimo (40 volte quello del passo) supera quanto resta di un limite. Il limite si ricontrolla prima di ogni richiesta; con tre richieste alla volta può essere superato di poco.
- **Limite:** una richiesta interrotta non restituisce i token, quindi il suo costo non si conta.

## Sicurezza

Finestra ed Electron:

- `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`.
- Il preload espone poche funzioni con nome. Mai `ipcRenderer` intero. Con la sandbox non può usare moduli ES né caricare altri file: è un solo file CommonJS (`preload.cts`) che importa solo `electron`.
- Il processo principale controlla mittente e schema di ogni messaggio.
- Le pagine si caricano da un protocollo proprio (`app://`), non da `file://`. In sviluppo è ammesso solo il server locale di Angular.
- Content Security Policy restrittiva. Monaco usa worker e stili in linea: concedi solo quelli.
- Navigazione e finestre nuove bloccate; i link esterni si aprono nel browser, solo se `https:`.
- Nell'app distribuita disattiva i fuse `runAsNode`, `nodeOptions` e `nodeCliInspect`.

Chiave API:

- Si inserisce nell'app e si salva cifrata con `safeStorage`, usando le funzioni **asincrone**: quelle sincrone sono deprecate.
- Su Linux, se `getSelectedStorageBackend()` restituisce `basic_text`, la cifratura non protegge: non salvarla e chiedila a ogni avvio.
- Al salvataggio l'agente chiede all'API l'elenco dei modelli, una richiesta che non genera testo. Una chiave rifiutata non si salva; se l'API non risponde si salva e lo si dice.
- Dopo l'inserimento non torna mai alla finestra: l'interfaccia sa solo se è presente. Il processo principale la passa all'agente.

File e contenuti:

- Percorsi: rifiuta quelli assoluti e con `..`, risolvi con `realpath` la parte che esiste e verifica che stia nella copia di lavoro. I link rotti si rifiutano.
- `.git`, `node_modules` e i segreti sono vietati anche agli strumenti, controllando sia il percorso chiesto sia quello reale. Si rifiutano anche i nomi che Windows interpreta (`:`, punto o spazio finale, `NUL` e simili).
- La cartella da aprire arriva solo dalla finestra di sistema, mai come testo dall'interfaccia.
- Il codice e le risposte del modello si mostrano come testo, mai come HTML.
- I file del progetto sono contenuto non fidato: possono contenere istruzioni rivolte all'agente. Per questo non ha terminale né accesso alla rete.

## Distribuzione

- `electron-builder` crea i pacchetti (`apps/desktop/electron-builder.yml`): `.exe` per Windows x64, `.dmg` per Apple Silicon, `.deb` per Linux x64.
- GitHub Actions li costruisce, li installa e prova l'app installata. Parte a mano o con un tag `v*`: tre sistemi sono troppi per ogni push. Con il tag prepara anche la release, in bozza: la pubblica una persona.
- L'app impacchettata si prova solo attraverso la finestra: i fuse spenti impediscono a Playwright di entrare nel processo principale. Il modello finto lì non c'è, quindi si segue la sessione registrata.
- Le licenze di font, icone e librerie dell'interfaccia sono in `resources/licenses`.
- L'identificativo `io.github.ira-francesco.mane` non si cambia dopo la pubblicazione.
- La prima versione **non è firmata** da uno sviluppatore riconosciuto (su macOS ha solo la firma locale, senza cui Apple Silicon non la avvia): Windows e macOS mostrano avvisi o bloccano l'avvio. Il README lo dice e spiega anche l'avvio dal codice sorgente.
- Firma e aggiornamenti automatici sono rimandati.

## Test

- `core`: test unitari con `FakeModelClient` e cartelle temporanee vere.
- Un test per ciascun invariante di `CLAUDE.md`.
- `desktop`: messaggi con schema non valido o mittente sbagliato vengono rifiutati.
- `ui`: funzioni e `RecordedBridge`, con la sessione registrata.
- Playwright avvia l'app Electron ed esegue l'esempio guida di `docs/prodotto.md`, con il modello finto. Segue anche la sessione registrata, senza chiave e con la rete bloccata.

## Decisioni e alternative scartate

| Decisione | Alternativa | Perché |
| --- | --- | --- |
| App desktop con Electron | App web locale, estensione VS Code | Finestra e icona proprie, interfaccia libera; `AppBridge` lascia possibile la demo online |
| Electron | Tauri | L'agente è in Node: con Tauri servirebbe comunque un processo Node a parte |
| `node:sqlite` | `better-sqlite3` | Nessun modulo nativo da gestire nei pacchetti |
| Ciclo dell'agente scritto da noi | SDK per agenti già pronti | Serve il controllo esatto di ogni richiesta |
| Ragionamento spento | Modello che ragiona | La cronologia deve restare modificabile |
| Git separato per i file | Copie complete a ogni passo | Meno spazio, ripristino già risolto |
| SQLite | File JSON | L'albero dei passi si interroga meglio |
| Copia di lavoro | Modifiche dirette ai file | L'agente prosegue senza toccare gli originali |
