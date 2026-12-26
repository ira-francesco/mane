# Prodotto

**Mane è un editor in cui l'agente AI si può debuggare come il codice.**

## Problema

Quando un agente sbaglia, di solito si riscrive il prompt a tentativi. Non si sa quale file o istruzione lo ha portato fuori strada.

L'utente è uno sviluppatore che usa già agenti e vuole capire l'errore, non solo rifiutare la modifica.

## Esempio guida

Usalo per i test, la demo e i dati di esempio.

1. L'utente chiede un `UsersService` che tenga in memoria una lista.
2. L'agente legge `orders-old.service.ts` e lo prende come modello: usa `BehaviorSubject`, mentre l'utente voleva i Signals.
3. L'utente clicca sulla riga con `BehaviorSubject`.
4. Si apre il passo che l'ha scritta, con tutto ciò che il modello aveva davanti.
5. L'utente spegne `orders-old.service.ts` e sceglie "Riparti da qui".
6. Nasce un secondo ramo, in cui l'agente usa `signal()`.
7. L'utente confronta i rami e accetta quello giusto.
8. Con la fase 4, ripete la prova più volte: con il file l'errore compare 5 volte su 5, senza 0 su 5.

## Schermata

App desktop con una finestra. Al primo avvio chiede la chiave API e una cartella; poi mostra tre pannelli affiancati:

| Pannello | Contenuto |
| --- | --- |
| Sinistra: file e passi | In alto l'albero dei file; in basso l'elenco dei passi, ramo attivo, altri rami |
| Centro: codice | Editor con le differenze; pulsanti Accetta e Rifiuta per ogni blocco |
| Destra: contesto | Elementi inviati al modello in quel passo, con interruttore e dimensione in token; pulsante "Riparti da qui" |

In basso al centro c'è il campo per scrivere all'agente. La chat non è la protagonista: l'utente parte dal codice sbagliato, non dalla conversazione.

## Fasi

| Fase | Cosa fa l'utente | Finita quando |
| --- | --- | --- |
| 1. Base | Apre una cartella, chiede una modifica, accetta o rifiuta ogni differenza | Una modifica su due file arriva dal prompt al disco senza uscire dall'editor |
| 2. Cronologia | Clicca una riga e vede il contesto del passo che l'ha scritta | Il contesto mostrato coincide con la richiesta inviata |
| 3. Ritorno | Torna a un passo, spegne o modifica un elemento, riparte su un nuovo ramo | I file tornano identici a quel passo e il ramo originale resta intatto |
| 4. Confronto | Ripete il passo con e senza un elemento | Nei 5 casi di prova, il colpevole noto emerge in almeno 4 |

Si pubblica alla fine della fase 3. La fase 4 si costruisce solo se `prova/prova-contesto.ts` riesce in almeno 4 casi su 5.

## Fuori dalla prima versione

- Terminale ed esecuzione di comandi: i loro effetti non si annullano ripristinando i file
- Più agenti, estensioni, MCP
- Più fornitori di modelli
- Account, salvataggio nel cloud, aggiornamenti automatici
- Autocompletamento e altre funzioni da IDE

**Regola di scelta:** una funzione entra solo se aiuta a capire o correggere l'agente.

## Strumenti simili

Servono per orientarsi e per dichiarare le ispirazioni nel README.

| Strumento | Cosa prendiamo | Cosa aggiungiamo |
| --- | --- | --- |
| [AgentStepper](https://arxiv.org/html/2602.06593v1) | Contesto modificabile, differenze per passo | Ritorno a un passo già eseguito |
| [Rewind](https://github.com/risjai/rewind) | Rami, ripartenza, ripristino dei file | Partenza dalla riga di codice |
| [agent-replay](https://github.com/krishddd/Trajectory_Causal_Attribution) | Prove ripetute | Singoli elementi di contesto |
| [AgentTM](https://github.com/Jyotishmoy12/AgentTM) | Stato dei file prima e dopo | Stato salvato a ogni passo |
| [pi](https://www.mariozechner.at/posts/2025-11-30-pi-coding-agent/) | Nucleo piccolo, contesto osservabile | Contesto visibile accanto al codice |
