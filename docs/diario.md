# Diario delle scelte

Una voce per ogni scelta non ovvia: data, scelta, alternativa scartata, motivo. Servirà per il case study.

## 2026-12-25

- **Agente con ragionamento spento.** Scartato un modello che ragiona sempre: la cronologia deve restare modificabile.
- **Niente terminale.** Ripristinare i file non annulla gli effetti di un comando.
- **Prima lo script, poi l'editor.** Se togliere un elemento non cambia il risultato in modo riconoscibile, la fase 4 non si costruisce.

## 2026-12-26

- **App desktop con Electron.** Scartata l'app web locale: si vuole un programma con la sua finestra. La demo online resta possibile perché l'interfaccia passa da `AppBridge`.
- **Nome: Mane.** Scelto da Francesco.
- **Ogni configurazione viene dalla documentazione ufficiale** (typescript-eslint.io, vitest.dev, typescriptlang.org, prettier.io, docs.npmjs.com) e il `tsconfig` parte dal modello di `tsc --init` di TypeScript 6.0.3. Scartata la configurazione scritta a memoria: deve essere spiegabile e verificabile.
- **TypeScript 6.0 e non 7.** La 7 è l'ultima uscita, ma Angular 22 e `typescript-eslint` accettano solo `>=6.0 <6.1`. Verificato sul registro npm.
- **Versioni esatte e `engine-strict`.** Scartati gli intervalli `^`: chi clona il progetto installa esattamente le stesse versioni, e npm rifiuta un Node sbagliato invece di avvisare e basta.
- **Project references (`tsc -b`) con i pacchetti compilati in `dist/`.** Scartato l'import diretto dei file `.ts` di un altro pacchetto: con `composite` TypeScript lo vieta, e il processo agente dovrà comunque girare su JavaScript compilato. Costo: i test compilano prima di partire.
- **Progetti Vitest scritti uno per uno, non con un glob.** La documentazione di Vitest dice che i progetti trovati con un glob non ereditano le opzioni della radice: con `packages/*` girava anche la copia compilata dei test in `dist/`.
- **Lint con le regole che usano i tipi** (`strictTypeChecked`). Scartato il solo `recommended`: trova promesse non gestite e controlli inutili, che contano in un ciclo dell'agente asincrono.
- **Comandi creati quando servono.** `dev`, `package` e `smoke` nascono nei compiti 1.9, 3.6 e 1.8. Scartati gli script vuoti: farebbero credere che funzionino.
- **`.gitignore` letto con `ignore`, non con `git check-ignore`.** Funziona anche in cartelle che non sono repository. Costo: un file tracciato ma scritto in `.gitignore` viene escluso, e non si leggono `.git/info/exclude` né le esclusioni globali.
- **Esclusioni controllate anche sul percorso reale.** Scartato il controllo sul solo testo richiesto: un link, o su Windows il nome corto `GIT~1`, porterebbe a un file protetto.
- **`.git` e `node_modules` vietati anche agli strumenti, non solo alla copia.** Un file creato in `.git/hooks` e poi accettato eseguirebbe codice sul computer dell'utente.
- **Nomi che Windows interpreta rifiutati su ogni sistema** (`file:flusso`, punto o spazio finale, `NUL`). Scartato il controllo solo su Windows: il comportamento e i test sarebbero diversi da un sistema all'altro.
- **Git lanciato dalla cartella dati, mai dalla copia di lavoro.** Su Windows Node cerca il programma prima nella cartella di lavoro del processo: un `git.exe` dentro il progetto verrebbe eseguito. Il test rimuove `NoDefaultCurrentDirectoryInExePath`, che in alcuni terminali nasconde il problema.
- **Un riferimento per ogni stato salvato, senza catena di commit.** Scartata la catena: ripartendo da un passo vecchio alcuni stati resterebbero scollegati e la pulizia di Git potrebbe cancellarli.
- **Ripristino con `add` e poi `read-tree --reset -u`.** Scartato `git clean`: lavora sulle regole di esclusione ed è più facile sbagliarlo.
- **Fine riga in `edit_file`.** Il modello scrive `\n` anche per file CRLF: se il file usa solo CRLF, si convertono il testo cercato e quello nuovo. Scartato il confronto esatto, che su Windows farebbe fallire molte modifiche. I file con fine riga misti non si convertono.
- **`read_file` senza numeri di riga.** Il modello può copiare il testo così com'è in `old_text`. Scartata la numerazione: finirebbe nei testi da sostituire.
- **Un solo schema `zod` per strumento:** controlla l'input e genera la descrizione inviata al modello. Scartato lo schema JSON scritto a mano, che col tempo diverge dal controllo.
- **L'immutabilità dei passi la impongono dei trigger di SQLite.** Scartato il controllo solo nel codice: un errore potrebbe riscrivere la cronologia. Serve `recursive_triggers`, altrimenti `INSERT OR REPLACE` cancella righe senza attivarli.
- **Un solo passo `pending` per sessione,** con un indice unico. L'agente lavora in sequenza: due passi aperti sono un errore.
- **Recupero: prima i file, poi lo stato del passo.** Al contrario, un arresto a metà lascerebbe un passo chiuso con i file non ripristinati.
- **Tipo di elemento `edit`** per il risultato di `edit_file` riuscito, in sola lettura. Scartato `file`: spegnendolo si nasconderebbe una modifica come se fosse una lettura.
- **`@anthropic-ai/sdk` installato già ora, per i soli tipi:** il compilatore controlla la forma della richiesta. Scartati tipi scritti a mano, che col tempo divergono.
- **Le definizioni degli strumenti si salvano nella sessione.** Ricostruendo una richiesta con quelle correnti, un aggiornamento dell'app la cambierebbe.
- **`buildRequest` rifiuta ciò che l'API rifiuterebbe** (chiamata senza risultato, ultimo messaggio dell'assistente): l'errore emerge prima di spendere.
- **`newItems` in ogni passo.** Scartato ricavare i risultati dalla richiesta del passo successivo: se il ciclo si ferma per un limite, andrebbero persi.
- **Dopo un errore o un annullamento si riparte dall'ultimo passo riuscito,** così la conversazione non contiene chiamate senza risultato. Costo: il messaggio di un turno fallito al primo passo va riscritto.
- **Limite di spesa controllato prima di ogni richiesta,** sul già speso. Scartata la stima in anticipo: richiede di contare i token ed è comunque approssimata.
- **Errori dell'API riscritti, chiave in campi privati.** Scartato inoltrare gli errori dell'SDK: possono contenere intestazioni e risposte con la chiave.
- **Indirizzo, credenziali e log dell'SDK impostati nel codice.** L'SDK leggerebbe `ANTHROPIC_BASE_URL` e simili dall'ambiente e potrebbe mandare la chiave altrove.
- **Smoke test diviso in due:** la prova in `smoke.ts`, testata con il modello finto, e l'ingresso a pagamento in `smoke-main.ts`. Così non si scopre un errore dello script spendendo soldi.
- **Preload in un solo file CommonJS (`preload.cts`).** Con la sandbox non può usare moduli ES né caricare altri file. Scartato un bundler: il preload è piccolo, la validazione sta nel processo principale e il compilatore controlla che i nomi dei canali coincidano con quelli di `shared`.
- **`npm run dev` con uno script nostro** (`scripts/dev.mjs`). Scartati `concurrently` e simili: sono poche righe e non aggiungono dipendenze.
- **Un solo modo per aggiungere un comando** (`commandRegistry`), che controlla mittente e argomenti prima di eseguirlo. Scartato il controllo ripetuto in ogni gestore: basta dimenticarlo una volta.
- **Test end-to-end fuori da `npm run check`** (`npm run test:e2e`). Aprono finestre vere e richiedono la compilazione completa; il controllo prima di ogni commit resta veloce e gira ovunque.
- **La chiave non si prova con una chiamata all'API.** Costerebbe denaro e richiederebbe la rete: una chiave sbagliata emergerà al primo messaggio. Si controlla solo la forma.
- **Git lo controlla il processo agente,** che è quello che poi lo usa. Scartato il controllo nel processo principale.
- **Ogni apertura crea una sessione e una copia nuove,** e l'ultima cartella non si ricorda. Riprendere una sessione richiede di decidere cosa fare con le modifiche non approvate. Costo: le vecchie copie restano sul disco.
- **Stato unico verso la finestra** (`AppState`). Scartato un evento per ogni informazione: l'interfaccia dovrebbe ricomporle e potrebbe perderne una.
- **Gli errori sulla chiave si registrano senza dettagli.** Scartato scrivere l'errore originale: il suo testo potrebbe contenerla.
- **File a sinistra, sopra i passi.** `prodotto.md` non prevedeva un elenco dei file e `piano.md` sì: deciso con Francesco.
- **Monaco senza servizi di linguaggio,** solo colorazione. Senza il progetto completo (per esempio senza `node_modules`) segnalerebbero errori falsi. Scartata la versione completa, anche più pesante.
- **Si mostra la copia di lavoro, non l'originale:** è ciò che l'agente vede e modifica.
- **CSS di Monaco collegato a mano** (`main.css`, con `outputHashing: media` per avere un nome fisso). Angular genera il CSS importato dal codice ma non lo collega. Scartato il foglio della versione AMD, deprecata. L'hash serve alla cache del web, che qui non c'è.
- **Monaco escluso dal prebundle del server di sviluppo:** altrimenti lì il CSS segue un'altra strada e il font delle icone viene bloccato.
- **Avviso di `npm audit` su `dompurify` lasciato aperto.** Monaco 0.58 usa una copia inclusa nel suo pacchetto, non quella segnalata, e non attiva `SAFE_FOR_TEMPLATES`, a cui si riferisce l'avviso. Scartato il ritorno a Monaco 0.53. Da ricontrollare alla prossima versione di Monaco.
- **La fase 4 resta nel piano.** La prova del contesto con `claude-haiku-5-5` ha trovato il colpevole in 4 casi su 5, la soglia decisa prima di lanciarla: 77 chiamate, circa 0,018 $, cronologia modificabile verificata. Limite: cinque casi costruiti da noi, con 5 ripetizioni ciascuno.
- **Il quinto caso (`stato-rxjs`, l'esempio guida) va tenuto presente.** Con tutto il contesto l'errore compare 5 volte su 5; senza il vecchio servizio 0 su 5, ma anche senza il modello dell'utente, ritenuto innocuo, 0 su 5. L'esito dipende quindi da entrambi i file, e il perché non è verificato. Per la fase 4: più elementi possono risultare "causa probabile" dello stesso errore. Per la demo: l'esempio guida non isola un solo colpevole.
- **Modello finto nell'app vera con `MANE_FAKE_MODEL`,** ignorata nell'app distribuita. Scartati i test con l'API vera: costano e rispondono ogni volta in modo diverso.
- **La finestra riceve un riassunto dei passi,** non la richiesta completa con il testo dei file. Quella arriverà con il pannello del contesto (2.4).
- **Il repository separato sta accanto alla copia di lavoro** (`sessions/<id>/git`): i due non possono contenersi.
- **Versione concordata per ogni file** (`base/`). Le differenze da approvare si ricavano confrontandola con la copia: non serve ricordare le singole decisioni. Scartato il confronto con l'originale, che confonderebbe le modifiche dell'agente con quelle fatte dall'utente fuori dall'app.
- **Blocchi mostrati in un elenco nostro,** con un interruttore per il file intero in Monaco. Scartati i pulsanti dentro Monaco: più belli, ma fragili, e i suoi blocchi potrebbero non coincidere con quelli su cui agiamo. Costo: nei blocchi mancano i colori della sintassi.
- **Conflitto: si può solo scartare la modifica dell'agente** ("Usa il file su disco"). Scartata la fusione automatica delle due versioni.
- **Scrittura sull'originale: controllo, file temporaneo, rinomina.** Un link che porta altrove blocca la scrittura. Resta un intervallo minimo tra controllo e rinomina in cui un altro programma potrebbe scrivere.
- **Le esclusioni della copia valgono anche dopo l'apertura.** La revisione di sicurezza ha trovato che "Usa il file su disco" copiava nella copia di lavoro anche un file in `.gitignore`, se l'agente ne creava uno allo stesso percorso: il contenuto arrivava al modello. Ora copia e `useOriginal` usano la stessa regola, letta dai `.gitignore` dell'utente. Scartato un controllo separato nel solo `useOriginal`: le due regole potrebbero divergere.
- **Caratteri nascosti scritti per esteso nei blocchi e nei nomi da approvare** (controlli di direzione, spazi a larghezza zero, separatori di riga). Ciò che si approva deve apparire come ciò che viene scritto. Scartato il rifiuto del file: un testo può contenerli per buoni motivi.
- **Avviso alla chiusura con modifiche in sospeso,** aggiunto fuori dal piano su richiesta di Francesco. La domanda sta nella finestra, come i testi; scartata la finestra di sistema, con i testi nel processo principale. Un secondo tentativo chiude comunque: una pagina rotta non deve bloccare l'app.
- **Chiusura: la risposta si tiene pronta.** Il processo principale ricorda se l'ultimo elenco delle modifiche era vuoto, e lo dimentica appena i file cambiano: così, se non c'è nulla da perdere, la finestra si chiude senza essere trattenuta (su macOS trattenerla può interrompere la disconnessione; lì non è stato provato). Scartato il controllo fatto ogni volta alla chiusura, che la bloccava sempre.
- **Il secondo tentativo di chiusura vale come sì solo dopo 2 secondi:** un doppio clic non è una risposta. Scartato il sì immediato, che poteva chiudere prima che la domanda si leggesse.
- **Token per elemento stimati** dividendo il totale reale dell'API in proporzione alla lunghezza dei testi. Scartato l'endpoint di conteggio: gratuito, ma dà anch'esso una stima e aggiunge una chiamata di rete per ogni elemento.
- **Strumenti e parametri non sono elementi di contesto,** ma una voce fissa "impostazioni": valgono per tutta la sessione e non si spengono. Scartato un nuovo tipo di elemento, che cambierebbe il formato salvato senza vantaggi.
- **Un elemento "entra" nel primo passo la cui richiesta lo contiene,** non in quello che lo ha prodotto: per la fase 4 è da lì che bisogna ripartire. Il passo che lo ha prodotto è il genitore.
- **Origine delle righe ricalcolata dal registro,** che ha già il testo prima e dopo ogni modifica. Scartato il salvataggio di un'origine per riga: un secondo dato da tenere allineato al primo.
- **Le righe ripristinate da un rifiuto riprendono l'origine di prima.** Con la regola iniziale ("cambiata dall'utente: tiene il passo") il clic avrebbe portato al passo rifiutato, che quella riga non l'ha scritta.
- **Una riga spostata tiene chi l'ha scritta, e ricorda chi l'ha spostata.** Per capire un errore conta dove il modello ha deciso il contenuto. La soglia di 20 lettere o cifre è quella di `git blame -M`. Scartato il confronto a ogni singola modifica: non vedrebbe gli spostamenti in cui l'agente incolla prima di tagliare.
- **Correzioni dell'utente abbinate per somiglianza** quando le righe non sono altrettante. Scartato l'abbinamento per posizione, che poteva indicare un passo sbagliato.
- **Le origini delle righe viaggiano insieme al testo del file.** Scartato un comando separato: tra le due risposte il file può cambiare, e il clic porterebbe al passo sbagliato.
- **Righe cliccabili anche nei blocchi da approvare,** non solo nel file intero: è lì che l'utente si accorge dell'errore.
- **Il pannello mostra il testo preso dalla richiesta salvata,** alla posizione dell'elemento. Scartato il testo dell'elemento: è una copia, e se divergesse il pannello mostrerebbe qualcosa che il modello non ha ricevuto.
- **Richiesta grezza al centro, nell'editor.** Scartato il pannello destro, troppo stretto per leggere JSON.
- **Cambiamenti agli elementi tenuti come bozza nella finestra.** Scartato il database: aggiungerebbe dati senza un passo a cui appartenere.
- **Anteprima costruita dal nucleo, con la stessa funzione della richiesta vera.** Scartato il calcolo nella finestra: potrebbe differire da ciò che verrà inviato.
- **Le istruzioni si possono anche modificare,** non solo togliere. I file letti no: l'agente potrebbe rileggere quello vero e trovare un testo diverso.
- **Interfaccia rifatta partendo dall'editor** (3.1b), dopo un bozzetto approvato. La prima versione metteva davanti la revisione e sembrava un visualizzatore di differenze.
- **Accetta e Rifiuta dentro il file intero, al posto dell'elenco dei blocchi.** Cambia la decisione di prima: il rischio era che i blocchi di Monaco non coincidessero con i nostri, quindi si usano solo i nostri. Se non corrispondono al testo sullo schermo non compaiono. I pulsanti stanno sopra Monaco, non dentro, così si raggiungono anche da tastiera. Scartata una riga di pulsanti sotto ogni blocco: spezzava la lettura.
- **"Accetta tutto" in una sola scrittura, con gli id dei blocchi mostrati.** Scartata una decisione per blocco ripetuta: a metà lascerebbe un file che non compila.
- **La chiave si prova al salvataggio,** chiedendo l'elenco dei modelli. Cambia la decisione di prima, che temeva un costo: questa richiesta non genera testo, anche se la documentazione non dice esplicitamente che è gratuita. Scartato il blocco senza rete: la chiave si salva con un avviso.
- **La cartella si apre senza chiave,** chiesta al primo messaggio: chi vuole solo guardare non deve fermarsi lì.
- **Barlow incluso nell'app,** in quattro file senza pacchetto npm. Scartato il carattere di sistema, diverso su ogni computer.
- **Lo spessore dei fili è solo la lunghezza del testo.** Scartato un filo più grosso per il file sospetto: sembrerebbe una prova di influenza.
- **L'editor prende tutti i colori da `styles.css`,** senza ereditare quelli di Monaco e senza parentesi colorate: alcune tinte non erano abbastanza leggibili e il giallo si confondeva con quello del filo. Scartato un tema pronto.

## 2026-12-27

- **Dopo la pubblicazione Mane diventa un editor completo** (terminale, MCP, funzioni classiche), per scelta di Francesco. La prima versione resta com'è. Scartato restare per sempre uno strumento solo per capire l'agente. Costo: terminale e MCP hanno effetti che il ripristino dei file non annulla, e il terminale è anche un rischio con file di progetto non fidati.
- **Il registro ricorda il passo attivo della sessione** (3.2). Scartato continuare dall'ultimo passo riuscito: con due rami, conversazione e file potevano non corrispondere.
- **Un ramo nuovo esiste solo se il suo primo passo riesce;** altrimenti tornano i file e il ramo di prima. Scartato restare su un ramo vuoto: si perderebbe di vista il lavoro senza avere nulla in cambio.
- **I file di prima si salvano nel passo, prima di toccarli.** Scartato tenerli in memoria: con un arresto improvviso i file resterebbero quelli vecchi sotto la conversazione nuova.
- **Le modifiche già accettate non tornano indietro nei file dell'utente:** si avvisa e ricompaiono da decidere. Scartato ripristinare anche gli originali: cambierebbero senza un Accetta.
- **L'esclusione si ricava dagli elementi spenti** (3.3). Scartata una tabella delle esclusioni: un secondo dato da tenere allineato agli elementi.
- **Un file escluso si riconosce dalla sua identità su disco.** Scartato il confronto dei nomi: maiuscole, `./` e barre rovesciate lo aggirerebbero.
- **Spegnendo una ricerca si rifiuta la stessa ricerca, non i file che aveva trovato,** per scelta di Francesco: escluderli poteva togliere al modello mezzo progetto. Limite: una ricerca diversa ritrova le righe.
- **`edit_file` resta permesso su un file escluso,** per scelta di Francesco: non restituisce il contenuto e spesso è il file da modificare. Limite: un `old_text` di prova rivela se quel testo c'è.
- **Tornando su un ramo si ritrovano i file come li avevi lasciati** (3.4), per scelta di Francesco. Scartato rimettere quelli dell'agente, più semplice ma cancellerebbe i rifiuti.
- **Il confronto mostra solo i file,** per scelta di Francesco: bastano per decidere quale ramo tenere. Scartato affiancare anche passi e contesto: molto più lavoro.
- **I rami si ricavano dall'albero dei passi.** Scartata una tabella dei rami, da tenere allineata. Si salva solo ciò che dall'albero non si ricava: i file e gli avvisi di un ramo lasciato.
- **Confronto con l'editor delle differenze di Monaco,** già tra le dipendenze. Scartato quello usato per approvare: lì i blocchi devono essere i nostri, qui non si decide nulla.
- **L'arancione del marchio resta solo nel logo fino alla fase 4,** per scelta di Francesco: indica l'elemento che ha causato la modifica, e prima della prova la causa non si conosce. Scartato usarlo subito per i fili, che restano gialli: suggerirebbe una causa non dimostrata.
- **Ciò che l'utente scrive si registra** (3.4b), in una tabella a parte. Finora l'origine delle righe si ricavava tutta dalle modifiche dell'agente, ma così una riga dell'utente risultava "non toccata" se l'agente non aveva ancora modificato il file, e una `}` riscritta passava per sua. Scartato continuare a dedurlo: i dati non bastano.
- **Salvataggio automatico nella copia,** per scelta di Francesco. Scartato Ctrl+S: ci sarebbero due conferme, "salvato" e "accettato", e un turno potrebbe partire senza le ultime righe.
- **Il primo carattere si salva subito,** gli altri ogni mezzo secondo. Scartato aspettare sempre una pausa: chiudendo in quel mezzo secondo l'app non avrebbe chiesto nulla.
- **All'agente si dice quale file è cambiato, non come.** Scartato mandare le differenze: un file spento rientrerebbe da lì. Costo: una lettura in più.
- **I file con caratteri nascosti restano in sola lettura.** Nell'editor sono scritti per esteso (`⟨U+200B⟩`). Scartato riconvertirli al salvataggio: non si distinguerebbero da chi scrive davvero quel testo.
- **Il clic sulla riga apre ancora il passo, anche scrivendo,** per scelta di Francesco; da tastiera Ctrl+Invio. Tab scrive il rientro e Ctrl+M lo libera, come in VS Code: da tastiera si deve poter uscire dall'editor.
- **Logo e favicon si importano dal codice,** direttamente da `brand/` (3.5c). Angular non copia file fuori da `apps/ui`. Scartata una seconda copia lì dentro: prima o poi sarebbe diversa dalla prima.
- **Nell'intestazione il simbolo ha il suo fondo scuro** (`favicon.svg`): sotto i 24 px serve la versione semplificata, che non ha una variante per il tema scuro. Scartato disegnarne una noi.
