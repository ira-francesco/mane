# Aspetto

Regole del design system di Francesco (2026-12-27). I valori stanno solo in `apps/ui/src/styles.css`, con gli stessi nomi usati qui: componenti ed editor li prendono da lì. Un test (`design.test.ts`) controlla i contrasti e che nessun componente abbia un colore scritto a mano.

## La regola dell'arancione

L'arancione significa una cosa sola: **questa è la causa**. `cause`, `cause-text` e `cause-bg` servono solo per l'elemento che ha prodotto l'errore, mai per pulsanti, link, avvisi o decorazione. Se nulla è stato identificato come causa, non c'è arancione.

Nell'app compare solo quando l'ultima prova di un elemento dà "Probable cause", in tre punti: il bordo dell'elemento, il suo filo e il titolo dell'esito. Con ogni altro esito, durante la prova o dopo averla annullata, non c'è. Il colore non è mai l'unico segno: l'esito è sempre scritto. Il filo di un elemento spento resta interrotto: il colore dice la causa, la forma dice che non verrà inviato.

Fuori da lì sta solo nel logo e nel disegno della schermata iniziale, che è un esempio con la causa già nota. Due test lo controllano, uno sul codice e uno nella finestra.

## Colori

Si sceglie il token per il suo significato, non per l'aspetto.

| Token | Uso |
| --- | --- |
| `bg` | finestra |
| `surface` | pannelli ed editor |
| `raised` | menu, dialoghi e ciò che sta sopra il resto |
| `sunken` | barre e campi; anche il passaggio del mouse |
| `border`, `border-strong` | il primo è decorativo e resta sotto 3:1; il secondo delimita i controlli |
| `text`, `text-muted`, `text-subtle` | testo, dal più al meno importante |
| `primary`, `primary-hover`, `on-primary` | pulsante principale, neutro di proposito |
| `focus` | anello di focus, link, interruttori accesi e **filo**: la riga scelta, il suo passo e ciò che lì era nuovo |
| `selected-bg` | ciò che è selezionato |
| `added`, `removed` | differenze, sempre insieme ai segni + e − |
| `branch` | ciò che nasce da "Riparti da qui" |
| `warning` | avvisi ed errori. Giallo, per non confondersi con la causa |
| `syn-*` | codice. Nessuno è arancione |

I nomi sono gli stessi nei due temi, cambiano i valori. Il tema segue il sistema operativo.

**Contrasto:** testi almeno 4,5:1; bordi dei controlli e indicatori almeno 3:1, in entrambi i temi. Nel tema chiaro `cause` è sotto 3:1 su `sunken` e `selected-bg` (2,96 e 2,88): lì non va usato come indicatore, e per questo la riga della causa non cambia fondo al passaggio del mouse.

## Spazi, angoli e ombre

- Griglia di 4 px: il numero indica i passi, `space-4` è 16 px. `space-half` serve solo per i ritocchi. L'app è densa: `space-2` nelle righe, `space-3` nei pannelli.
- Lo spazio tra gruppi è maggiore di quello dentro un gruppo. Prima lo spazio, poi una linea, solo se la separazione non è chiara.
- Più l'elemento è grande, più l'angolo è tondo: `radius-sm` etichette, `radius-md` controlli, `radius-lg` pannelli e menu, `radius-xl` dialoghi. Dentro un altro elemento il raggio è più piccolo. Angoli vivi per i pannelli attaccati alla finestra e le righe dell'editor.
- L'ombra dice che qualcosa sta sopra il resto. I pannelli fissi hanno solo il bordo. `shadow-md` per menu e notifiche, `shadow-lg` per i dialoghi, sempre su `raised`.
- `shadow-focus` si mostra con `:focus-visible`. Dove verrebbe tagliato (righe, schede, editor) lo sostituisce un contorno interno dello stesso colore.

## Icone dei file

Nell'albero la forma dice il tipo di file, il colore no: sono tutte `text-muted`. I colori originali di Seti UI comprendono l'arancione, riservato alla causa, e distrarrebbero dalle righe aggiunte e tolte. Le forme (licenza MIT, inclusa) sono in `apps/ui/src/file-icons`; un tipo senza icona mostra il foglio.

## Carattere

Schibsted Grotesk (licenza OFL, inclusa in `apps/ui/src/fonts`) nei pesi 400, 500 e 700. Il codice usa il monospaziato del sistema. Per il marchio vale `brand/LEGGIMI.md`.
