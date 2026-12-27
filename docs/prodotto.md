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

App desktop con una finestra, che deve sembrare prima di tutto un editor. La schermata iniziale chiede una cosa sola: la chiave API se manca, altrimenti la cartella da aprire. La chiave si cambia nelle impostazioni. Poi ci sono fino a tre pannelli:

| Pannello | Contenuto |
| --- | --- |
| Sinistra: file e conversazione | In alto l'albero dei file, con le righe aggiunte e tolte accanto ai nomi; in basso messaggi e passi, ramo attivo, altri rami, campo per scrivere all'agente |
| Centro: codice | Il file intero, con le modifiche dell'agente evidenziate dentro; "Accetta tutto" per il file, Accetta e Rifiuta per ogni blocco. Ci si può scrivere, tranne mentre l'agente lavora: le righe dell'utente hanno un segno diverso |
| Destra: contesto | Si apre solo da una riga scritta dall'agente o da un passo. Elementi inviati al modello in quel passo, con interruttore e dimensione in token; pulsante "Riparti da qui" |

I fili tra la riga e il contesto dicono quanto è lungo ogni testo e quali sono nuovi in quel passo, mai quanto ha influito: non lo sappiamo. La chat non è la protagonista: l'utente parte dal codice sbagliato, non dalla conversazione.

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

**Regola di scelta** per la prima versione: una funzione entra solo se aiuta a capire o correggere l'agente.

## Dopo la prima versione

Mane dovrà diventare anche un editor completo: terminale, MCP e le funzioni di un editor classico. Non entrano prima della pubblicazione (fine della fase 3). Il terminale e gli strumenti MCP possono avere effetti che il ripristino dei file non annulla: prima di aggiungerli va deciso come mantenere l'invariante 3 e le regole di sicurezza.

## Strumenti simili

Servono per orientarsi e per dichiarare le ispirazioni nel README.

| Strumento | Cosa prendiamo | Cosa aggiungiamo |
| --- | --- | --- |
| [AgentStepper](https://arxiv.org/html/2602.06593v1) | Contesto modificabile, differenze per passo | Ritorno a un passo già eseguito |
| [Rewind](https://github.com/risjai/rewind) | Rami, ripartenza, ripristino dei file | Partenza dalla riga di codice |
| [agent-replay](https://github.com/krishddd/Trajectory_Causal_Attribution) | Prove ripetute | Singoli elementi di contesto |
| [AgentTM](https://github.com/Jyotishmoy12/AgentTM) | Stato dei file prima e dopo | Stato salvato a ogni passo |
| [pi](https://www.mariozechner.at/posts/2025-11-30-pi-coding-agent/) | Nucleo piccolo, contesto osservabile | Contesto visibile accanto al codice |
| [git-ai](https://github.com/git-ai-project/git-ai) e [Cursor Blame](https://www.learncursor.dev/learn/cursor-for-teams/enterprise-compliance-monitoring) | Dalla riga alla sua origine (fanno già questo) | La richiesta esatta del passo, da correggere e rilanciare |
| Checkpoint di [Claude Code](https://ecomlabs.dev/blog/claude-code-rewind-checkpoints-guide) e [Cursor](https://dev.to/attilaalbert/claude-code-vs-cursor-checkpoints-how-each-one-undoes-an-ai-edit-and-where-you-still-need-git-438f) | Ritorno a un punto precedente (fanno già questo) | Vedere e cambiare cosa aveva davanti il modello |

Né "torna indietro" né "da dove viene questa riga" sono novità da sole: la differenza è il percorso intero, dalla riga al confronto. git-ai, Cursor Blame e i checkpoint sono stati controllati il 2026-12-27 con una ricerca breve.
