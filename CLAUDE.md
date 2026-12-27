# Mane

Editor per debuggare agenti AI. App desktop (Electron) in cui un agente AI modifica il codice e l'utente può capire **perché** lo ha fatto: dalla riga al passo, dal passo all'elemento di contesto, dall'elemento alla prova.

Il nome si scrive `Mane` nei testi e `mane` in pacchetti e cartelle (`@mane/core`, `@mane/shared`). Nell'interfaccia usa la costante `APP_NAME` di `packages/shared`.

## Documenti

Leggi quello che serve al compito, prima di scrivere codice:

- `docs/prodotto.md`: cosa fa l'app, per chi, cosa resta fuori
- `docs/architettura.md`: moduli, tipi, invarianti, sicurezza
- `docs/piano.md`: compiti in ordine, con il criterio per chiuderli
- `docs/design.md`: aspetto dell'app, significato di colori, spazi e angoli

Se codice e documenti si contraddicono, fermati e chiedi. Se cambi una decisione d'accordo con me, aggiorna il documento nello stesso commit.

## Come lavorare

- Prendi il primo compito aperto in `docs/piano.md`. Uno alla volta.
- Prima di un compito che tocca più file, proponi un piano breve e aspetta il mio ok.
- Un compito è chiuso solo quando il suo criterio è verificato con un comando o un test. Poi spunta la casella.
- Alla fine di ogni fase fermati: riassumi cosa funziona, cosa no e come provarlo a mano. Non iniziare la fase dopo senza il mio ok.
- Non aggiungere funzioni fuori dal piano. Se ti viene un'idea utile, scrivila in fondo a `docs/piano.md` sotto "Idee rimandate".
- Chiedi prima di aggiungere una dipendenza non elencata in `docs/architettura.md`.
- Devo saper spiegare questo progetto a un colloquio. Quando fai una scelta non ovvia, dimmi in due righe perché e quale alternativa hai scartato, e annotala in `docs/diario.md` con la data.

## Comandi

Creali nel compito 1.1 e tieni aggiornato questo elenco:

Ogni comando nasce nel compito che lo rende possibile.

- `npm test`: compila con `tsc -b` ed esegue i test di tutti i pacchetti
- `npm run check`: formattazione, lint, typecheck e test. Deve passare prima di ogni commit
- `npm run typecheck`: `tsc -b` e il controllo dei template Angular
- `npm run lint`: solo ESLint
- `npm run format`: formatta i file con Prettier
- `npm run smoke`: una prova con l'API vera. **A pagamento**
- `npm run record`: esegue l'esempio guida con l'API vera e salva le risposte. **A pagamento**
- `npm run proof`: mostra piano e costo stimato della prova sui 5 casi della fase 0, senza inviare nulla. Con `-- --pay` la esegue con l'API vera. **A pagamento**
- `npm run record:test`: mostra piano e costo stimato della prova della causa sull'esempio guida, senza inviare nulla. Con `-- --pay` la registra con l'API vera. **A pagamento**
- `npm run record:session`: ripete le risposte salvate nell'app e rigenera la sessione registrata. Gratis
- `npm run record:media`: rigenera la GIF e le schermate del README dalla sessione registrata. Gratis, richiede `ffmpeg`
- `npm run dev`: apre l'app in sviluppo, con ricarica automatica
- `npm run build`: compila tutto, interfaccia compresa
- `npm start`: compila e apre l'app come sarà distribuita, senza server di sviluppo
- `npm run test:e2e`: compila e prova l'app vera con Playwright (apre delle finestre)
- `npm run package`: crea l'app installabile per il sistema in uso, in `release/`
- `npm run test:package`: prova l'app creata da `npm run package`

## Regole del codice

- TypeScript `strict`. Niente `any`: usa `unknown` e controlla il tipo.
- Codice, commenti e nomi in inglese. Documenti in `docs/` in italiano.
- Testi dell'interfaccia in inglese, raccolti in un solo file.
- Angular: componenti standalone, Signals per lo stato, `input()` e `output()`, control flow `@if` / `@for`, `OnPush`. RxJS solo per i flussi di eventi dall'agente.
- `packages/core` non importa mai Electron o Angular: deve funzionare e avere i test in Node puro.
- L'interfaccia parla con l'esterno solo tramite `AppBridge`. Mai `window.agentApi` direttamente in un componente.
- I dati che entrano dall'esterno (messaggi tra processi, risposte del modello, input degli strumenti) si validano al confine.
- Gli errori non si nascondono: o si gestiscono, o arrivano all'utente con un messaggio chiaro.
- Commit piccoli, in inglese, formato Conventional Commits.

## Invarianti da non rompere

Ognuno ha un test. Se una modifica ne rompe uno, è sbagliata la modifica.

1. La richiesta salvata è identica a quella inviata al modello.
2. I passi salvati non si modificano e non si cancellano: ripartire crea un ramo nuovo.
3. Tornare a un passo ripristina i file della copia di lavoro byte per byte.
4. I file originali dell'utente cambiano solo quando accetta una modifica.
5. L'agente non legge né scrive fuori dalla cartella aperta, nemmeno tramite link simbolici.
6. La chiave API non compare mai in interfaccia, database, log o messaggi di errore.

## API del modello

- Modello: `claude-haiku-5-5`, con `thinking: { type: 'disabled' }`.
- Il ragionamento va tenuto spento: nei modelli recenti i blocchi di ragionamento sono legati ai messaggi precedenti, e modificare la cronologia può dare errore 400.
- Il tuo addestramento può essere più vecchio di questi modelli, di Angular 22 e di Electron 45. Prima di scrivere codice che li usa, controlla la documentazione: `platform.claude.com/docs`, `angular.dev` ed `electronjs.org/docs`.
- I test automatici usano sempre il modello finto, mai la rete.
- **Non lanciare `npm run smoke`, `npm run record`, `npm run proof -- --pay`, `npm run record:test -- --pay` né `prova/prova-contesto.ts` senza il mio ok:** costano denaro.
- Non leggere e non stampare il contenuto di `.env`.
