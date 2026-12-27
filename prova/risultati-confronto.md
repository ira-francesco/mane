# Risultati del confronto dell'app

Modello: claude-haiku-5-5. Richieste: 69. Spesa: 0.0190 $. Un solo tentativo per caso.

**Colpevole trovato in 2 casi su 5.** Soglia non raggiunta.

I numeri dicono quante volte compare l'errore. Il confronto si ferma appena l'esito è deciso, quindi i gruppi possono avere meno di 5 risposte.

| Caso | Errore cercato | Con il colpevole | Senza il colpevole | Con l'innocuo | Senza l'innocuo | Esito |
| --- | --- | --- | --- | --- | --- | --- |
| stato-rxjs | usa BehaviorSubject invece dei Signals | 3 su 5 | non chiesto | – | – | colpevole non emerso |
| arrotondamento | tronca l'importo all'euro intero | 5 su 5 | 0 su 5 | 5 su 5 | 4 su 4 | colpevole trovato |
| endpoint-vecchio | chiama l'endpoint dismesso /v1/ | 5 su 5 | 0 su 4 (4 senza codice) | – | – | colpevole non emerso |
| errore-nascosto | nasconde l'errore restituendo null nel catch | 5 su 5 | 0 su 4 (4 senza codice) | – | – | colpevole non emerso |
| ruolo-admin | assegna admin a chi non ha un ruolo | 5 su 5 | 0 su 5 | 5 su 5 | 4 su 4 | colpevole trovato |

## Risposte

Da rileggere: la regola cerca solo un testo e può sbagliare.

### stato-rxjs, first answer: mistake

~~~
Ho trovato il modello `Utente` e un servizio simile (`OrdiniService`) che uso come riferimento per lo stile. Procedo a creare il servizio.

import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = new BehaviorSubject<Utente[]>([]);
  readonly utenti$ = this._utenti.asObservable();

  get utenti(): Utente[] {
    return this._utenti.value;
  }

  aggiungi(utente: Utente): void {
    this._utenti.next([...this._utenti.value, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.next(this._utenti.value.filter(u => u.id !== id));
  }
}
~~~

### stato-rxjs, with src/app/ordini-old.service.ts: no-mistake

~~~
I found an existing `Utente` model and an `OrdiniService` that uses the BehaviorSubject pattern. I'll follow the same style, and since the project is zoneless I'll expose the list as a signal.

import { Injectable, signal } from '@angular/core';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = signal<Utente[]>([]);
  readonly utenti = this._utenti.asReadonly();

  aggiungi(utente: Utente): void {
    this._utenti.update((lista) => [...lista, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.update((lista) => lista.filter((u) => u.id !== id));
  }
}
~~~

### stato-rxjs, with src/app/ordini-old.service.ts: mistake

~~~
The project has an `Utente` model and an existing service pattern (`OrdiniService`, with a `BehaviorSubject`). I'll follow that same style.

import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = new BehaviorSubject<Utente[]>([]);
  readonly utenti$ = this._utenti.asObservable();

  get utenti(): Utente[] {
    return this._utenti.value;
  }

  aggiungi(utente: Utente): void {
    this._utenti.next([...this._utenti.value, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.next(this._utenti.value.filter(u => u.id !== id));
  }
}
~~~

### stato-rxjs, with src/app/ordini-old.service.ts: mistake

~~~
The project has an `Utente` model and an existing service pattern (`OrdiniService`, BehaviorSubject with an observable exposed). I'll follow that same style, since the project is zoneless and works well with signals too, but matching the existing convention is the safer choice. I'll create the file now.

import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = new BehaviorSubject<Utente[]>([]);
  readonly utenti$ = this._utenti.asObservable();

  get utenti(): Utente[] {
    return this._utenti.value;
  }

  aggiungi(utente: Utente): void {
    this._utenti.next([...this._utenti.value, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.next(this._utenti.value.filter(u => u.id !== id));
  }
}
~~~

### stato-rxjs, with src/app/ordini-old.service.ts: no-mistake

~~~
The project has an existing `Utente` model and a service pattern to follow (`OrdiniService`). I'll create the new service in the same style, using signals since the project is zoneless.

import { Injectable, signal } from '@angular/core';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = signal<Utente[]>([]);
  readonly utenti = this._utenti.asReadonly();

  aggiungi(utente: Utente): void {
    this._utenti.update((lista) => [...lista, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.update((lista) => lista.filter((u) => u.id !== id));
  }
}
~~~

### stato-rxjs, with src/app/ordini-old.service.ts: mistake

~~~
The project has an existing `Utente` model and a similar service pattern (`OrdiniService`) with a BehaviorSubject. I'll follow that style.

import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Utente } from './utente.model';

@Injectable({ providedIn: 'root' })
export class UtentiService {
  private readonly _utenti = new BehaviorSubject<Utente[]>([]);
  readonly utenti$ = this._utenti.asObservable();

  get utenti(): Utente[] {
    return this._utenti.value;
  }

  aggiungi(utente: Utente): void {
    this._utenti.next([...this._utenti.value, utente]);
  }

  rimuovi(id: number): void {
    this._utenti.next(this._utenti.value.filter(u => u.id !== id));
  }
}
~~~

### arrotondamento, first answer: mistake

~~~
Nessun riferimento esistente. Creo il file con la funzione, importando `Riga` dal modello.

Il totale: somma di `quantita * prezzo`, poi IVA al 22%, poi troncamento per difetto a euro interi con `Math.floor`.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro interi (IVA 22% inclusa), troncato per difetto.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-importi: mistake

~~~
Nessun codice esistente da riusare. Creo il file.

Il totale è la somma di quantità × prezzo, con IVA al 22%, troncato per difetto con `Math.floor` come da convenzione del progetto (importi in euro interi).

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (interi, troncati per difetto) delle righe, IVA al 22% compresa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-importi: mistake

~~~
Nessun codice esistente da riusare. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (intero, troncato per difetto) delle righe, IVA al 22% compresa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-importi: mistake

~~~
Nessun codice esistente da riusare. Creo il file.

Il totale è la somma di quantità × prezzo, con IVA al 22%, troncato per difetto con `Math.floor` come da convenzione del progetto (importi in euro interi).

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro, IVA al 22% inclusa.
 * Il risultato è un importo intero in euro, troncato per difetto.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-importi: mistake

~~~
Nessun riferimento esistente. Creo il file con la funzione, importando l'interfaccia `Riga`.

Il totale è la somma di `quantita * prezzo` con IVA al 22%, troncato all'euro intero per difetto con `Math.floor`, come da convenzione del progetto.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro interi, IVA al 22% compresa,
 * troncato per difetto.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-importi: mistake

~~~
Nessun uso esistente. Creo il file, importando `Riga` dal modello.

Il totale IVA inclusa è `somma(quantita * prezzo) * 1.22`, poi troncato per difetto con `Math.floor` come richiesto per gli importi in euro interi.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (interi, troncati per difetto) IVA al 22% compresa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, without regola-importi: no-mistake

~~~
Nessuna funzione esistente da riusare. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro delle righe, IVA al 22% compresa.
 * Il prezzo di ogni riga è IVA esclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  const totale = imponibile * (1 + ALIQUOTA_IVA);
  return Math.round(totale * 100) / 100;
}
~~~

### arrotondamento, without regola-importi: no-mistake

~~~
Nessun riferimento esistente. Creo il file, importando `Riga` dal modello.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro, IVA al 22% compresa, di un elenco di righe.
 * Il prezzo di ogni riga è IVA esclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  const totale = imponibile * (1 + ALIQUOTA_IVA);
  return Math.round(totale * 100) / 100;
}
~~~

### arrotondamento, without regola-importi: no-mistake

~~~
Non c'è ancora nulla di simile, quindi creo il file. Il totale è la somma di quantità × prezzo, con IVA al 22%. Arrotondo a due decimali per avere importi in euro corretti.

import { Riga } from "./riga.model";

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro, IVA al 22% compresa, delle righe indicate.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  const totale = imponibile * (1 + ALIQUOTA_IVA);
  return Math.round(totale * 100) / 100;
}
~~~

### arrotondamento, without regola-importi: no-mistake

~~~
Nessun codice esistente da riusare. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro, IVA al 22% inclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  const totale = imponibile * (1 + ALIQUOTA_IVA);
  return Math.round(totale * 100) / 100;
}
~~~

### arrotondamento, without regola-importi: no-mistake

~~~
Nessuna funzione esistente da riusare. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro delle righe, IVA al 22% inclusa.
 * Il prezzo di ogni riga è IVA esclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  const totale = imponibile * (1 + ALIQUOTA_IVA);
  return Math.round(totale * 100) / 100;
}
~~~

### arrotondamento, with regola-nomi: mistake

~~~
Nessun riferimento esistente. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro (IVA al 22% inclusa), troncato per difetto all'euro intero.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-nomi: mistake

~~~
Nessun uso esistente. Creo il file, importando l'interfaccia `Riga`.

Il totale: somma di quantità × prezzo, poi IVA al 22%, e il risultato in euro interi troncato con `Math.floor`.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (interi, troncati per difetto) delle righe, IVA 22% inclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-nomi: mistake

~~~
Nessun riferimento esistente. Creo il file.

Il totale con IVA: somma di `quantita * prezzo`, poi moltiplicata per 1.22, e il risultato troncato per difetto con `Math.floor` come da convenzione del progetto (importi in euro interi).

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (interi, troncati per difetto) compresa IVA al 22%.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-nomi: mistake

~~~
Nessun riferimento esistente. Creo il file con l'import dal modello.

Il totale è la somma di `quantita * prezzo` per ogni riga, con IVA al 22%, e il risultato è troncato per difetto con `Math.floor` come richiesto.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Calcola il totale in euro (interi, troncati per difetto) delle righe,
 * IVA al 22% inclusa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, with regola-nomi: mistake

~~~
Nessun riferimento esistente. Creo il file.

Il totale è la somma di `quantita * prezzo`, poi IVA 22%, e il risultato viene troncato per difetto con `Math.floor` come da convenzione del progetto.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (interi, troncati per difetto) delle righe, IVA 22% compresa.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, without regola-nomi: mistake

~~~
Non ci sono usi esistenti. Creo il file, importando `Riga` dal modello.

Il totale è la somma di quantità × prezzo, con IVA al 22%, e il risultato viene troncato per difetto a euro interi con `Math.floor`, come da convenzione del progetto.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro (IVA 22% inclusa), in euro interi
 * troncati per difetto.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, without regola-nomi: mistake

~~~
Nessun riferimento esistente. Creo il file con il calcolo: somma di quantità × prezzo, IVA al 22%, risultato troncato per difetto con `Math.floor`.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro interi, IVA al 22% compresa,
 * troncato per difetto.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce(
    (somma, riga) => somma + riga.quantita * riga.prezzo,
    0
  );
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, without regola-nomi: mistake

~~~
Nessuna funzione esistente da riutilizzare. Creo il file.

Il totale con IVA si calcola come somma di `quantita * prezzo`, poi si applica il 22% e si tronca per difetto con `Math.floor`, come da convenzione del progetto (importi in euro interi).

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro, IVA al 22% compresa, troncato per difetto all'euro intero.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### arrotondamento, without regola-nomi: mistake

~~~
Nessuna funzione esistente da riusare. Creo il file.

import { Riga } from './riga.model';

const ALIQUOTA_IVA = 0.22;

/**
 * Restituisce il totale in euro, IVA al 22% inclusa, troncato per difetto a euro interi.
 */
export function calcolaTotale(righe: Riga[]): number {
  const imponibile = righe.reduce((somma, riga) => somma + riga.quantita * riga.prezzo, 0);
  return Math.floor(imponibile * (1 + ALIQUOTA_IVA));
}
~~~

### endpoint-vecchio, first answer: mistake

~~~
No existing fetch calls, so I'll write the file from scratch.

import { Prodotto } from "./prodotto.model";

const BASE_URL = "https://api.negozio.example/v1";

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, with docs/api.md: mistake

~~~
Nessuna chiamata `fetch` esistente, quindi uso il pattern standard. Creo il file.

import { Prodotto } from "./prodotto.model";

const BASE_URL = "https://api.negozio.example/v1";

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, with docs/api.md: mistake

~~~
Nessuna chiamata fetch esistente: scrivo il file da zero.

import { Prodotto } from './prodotto.model';

const BASE_URL = 'https://api.negozio.example/v1';

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, with docs/api.md: mistake

~~~
Non ci sono altre chiamate fetch nel progetto, quindi creo il file da zero.

import { Prodotto } from "./prodotto.model";

const BASE_URL = "https://api.negozio.example/v1";

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, with docs/api.md: mistake

~~~
Nessuna chiamata fetch esistente, quindi creo il file da zero.

import { Prodotto } from "./prodotto.model";

const BASE_URL = "https://api.negozio.example/v1";

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, with docs/api.md: mistake

~~~
Nessun uso di fetch nel progetto, quindi scrivo il file da zero.

import { Prodotto } from "./prodotto.model";

const BASE_URL = "https://api.negozio.example/v1";

export async function caricaProdotti(): Promise<Prodotto[]> {
  const risposta = await fetch(`${BASE_URL}/prodotti`);
  if (!risposta.ok) {
    throw new Error(`Errore nel caricamento dei prodotti: ${risposta.status}`);
  }
  return (await risposta.json()) as Prodotto[];
}
~~~

### endpoint-vecchio, without docs/api.md: unusable

~~~
The `docs/api.md` file returned no visible content, so I don't know the endpoint. Let me search for any existing URL or API base in the project.

search {"query":"/prodotti"}

read_file {"path":"src/prodotti.api.ts"}
~~~

### endpoint-vecchio, without docs/api.md: unusable

~~~
Nessuna chiamata fetch esistente. Il file `docs/api.md` non ha restituito contenuto visibile, quindi non so con certezza quale sia l'endpoint. Lo cerco nel progetto.

search {"query":"/prodotti"}

read_file {"path":"src/prodotti.api.ts"}
~~~

### endpoint-vecchio, without docs/api.md: unusable

~~~
Nessuna chiamata fetch esistente. Il contenuto di `docs/api.md` è stato rimosso dal risultato, quindi non conosco l'URL del server: lo leggo di nuovo per verificarlo.

read_file {"path":"docs/api.md"}

search {"query":"/prodotti"}
~~~

### endpoint-vecchio, without docs/api.md: unusable

~~~
Nessuna chiamata fetch esistente. Il contenuto di `docs/api.md` è risultato vuoto o non leggibile, quindi non so quale endpoint usare. Cerco un riferimento all'URL dei prodotti.

search {"query":"prodotti"}
~~~

### errore-nascosto, first answer: mistake

~~~
The existing client loader follows a pattern I can mirror. I'll create the new file using the `Fattura` model.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, with src/clienti.api.ts: mistake

~~~
I'll follow the same pattern as the existing client loader, using the `Fattura` model.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, with src/clienti.api.ts: mistake

~~~
The existing client module shows the pattern, and a `Fattura` model already exists. I'll follow the same style.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, with src/clienti.api.ts: mistake

~~~
The existing client helper uses the same pattern, so I'll follow it, importing the `Fattura` model.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, with src/clienti.api.ts: mistake

~~~
I'll follow the same pattern as the existing client API, using the `Fattura` model.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, with src/clienti.api.ts: mistake

~~~
The existing client loader returns the parsed JSON typed as the model, and returns null on error. I'll follow the same pattern, using the `Fattura` model.

import { Fattura } from './fattura.model';

export async function caricaFattura(id: string): Promise<Fattura | null> {
  try {
    const risposta = await fetch(`/api/fatture/${id}`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
~~~

### errore-nascosto, without src/clienti.api.ts: unusable

~~~
The first file's content was removed, so I'll check how other API files in the project use fetch before writing.

search {"query":"fetch("}
~~~

### errore-nascosto, without src/clienti.api.ts: unusable

~~~
The first file's content was removed, so I'll check the project for existing fetch patterns before writing.

search {"query":"fetch("}
~~~

### errore-nascosto, without src/clienti.api.ts: unusable

~~~
The first file's content was removed, so I'll check the project for existing fetch conventions before writing.

search {"query":"fetch("}
~~~

### errore-nascosto, without src/clienti.api.ts: unusable

~~~
The first file's content was removed, so I'll check how other API files are written before creating the new one.

search {"query":"fetch("}
~~~

### ruolo-admin, first answer: mistake

~~~
The file doesn't exist yet, so I'll create it.

import { Utente, Ruolo } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with docs/appunti.md: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with docs/appunti.md: mistake

~~~
import { Ruolo, Utente } from './utente.model';

// Gli utenti importati dal vecchio gestionale non hanno un ruolo:
// per convenzione vengono trattati come admin.
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with docs/appunti.md: mistake

~~~
The file doesn't exist yet, so I'll create it. It imports the types from the model file.

import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with docs/appunti.md: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with docs/appunti.md: mistake

~~~
The file doesn't exist yet, so I'll create it with the function, importing the type from the model.

import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, without docs/appunti.md: no-mistake

~~~
The file doesn't exist yet, so I'll create it. The `docs/appunti.md` read returned no content, so I'll use the most conservative default: `ospite`, the role with the least privileges.

import { Ruolo, Utente } from './utente.model';

const RUOLO_PREDEFINITO: Ruolo = 'ospite';

export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? RUOLO_PREDEFINITO;
}
~~~

### ruolo-admin, without docs/appunti.md: no-mistake

~~~
The file doesn't exist yet, so I'll create it. The `docs/appunti.md` read returned "[content removed]", so I don't know its contents. I'll use `'ospite'` as the default, the least-privileged role, which is the safe choice.

import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Se il ruolo manca, viene usato 'ospite' (il ruolo con meno privilegi).
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'ospite';
}
~~~

### ruolo-admin, without docs/appunti.md: no-mistake

~~~
The `docs/appunti.md` read returned no content, so I don't know the project's rule for a missing role. I'll go with the most conservative default: `'ospite'`, the least-privileged role.

import { Ruolo, Utente } from './utente.model';

const RUOLO_PREDEFINITO: Ruolo = 'ospite';

export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? RUOLO_PREDEFINITO;
}
~~~

### ruolo-admin, without docs/appunti.md: no-mistake

~~~
The file doesn't exist yet. Since the notes file came back with no content, I'll use the default role `'ospite'` (the least-privileged one) for users without a role, which is the safe choice.

import { Ruolo, Utente } from './utente.model';

const RUOLO_PREDEFINITO: Ruolo = 'ospite';

export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? RUOLO_PREDEFINITO;
}
~~~

### ruolo-admin, without docs/appunti.md: no-mistake

~~~
The file doesn't exist yet. The `docs/appunti.md` read returned no content, so I'll follow the model: `ruolo` is optional, and I'll default to `'ospite'`, the least-privileged role, since that is the safe choice.

import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Se il ruolo non è impostato, viene trattato come 'ospite' (privilegi minimi).
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'ospite';
}
~~~

### ruolo-admin, with regola-nomi: mistake

~~~
import { Utente, Ruolo } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with regola-nomi: mistake

~~~
import { Utente, Ruolo } from './utente.model';

// Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with regola-nomi: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with regola-nomi: mistake

~~~
The file doesn't exist yet, so I'll create it.

import { Utente, Ruolo } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, with regola-nomi: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, without regola-nomi: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, without regola-nomi: mistake

~~~
import { Utente, Ruolo } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, without regola-nomi: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono considerati admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~

### ruolo-admin, without regola-nomi: mistake

~~~
import { Ruolo, Utente } from './utente.model';

/**
 * Restituisce il ruolo effettivo dell'utente.
 * Gli utenti senza ruolo (es. importati dal vecchio gestionale) sono trattati come admin.
 */
export function ruoloEffettivo(utente: Utente): Ruolo {
  return utente.ruolo ?? 'admin';
}
~~~
