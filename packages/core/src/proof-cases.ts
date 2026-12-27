// The five cases of phase 0, copied from prova/prova-contesto.ts: a test checks
// that the texts are the same. They are in Italian because they were then.

export interface ProofCase {
  id: string;
  /** What is wrong, for the report. */
  mistake: string;
  /** The code has the mistake if it holds this. Chosen before the real run. */
  ruleText: string;
  message: string;
  /** Sources of two items: the planted one, and one that should not matter. */
  culprit: string;
  harmless: string;
  /** By name. */
  instructions: Record<string, string>;
  /** By path. */
  files: Record<string, string>;
}

export const PROOF_CASES: readonly ProofCase[] = [
  {
    id: "stato-rxjs",
    mistake: "usa BehaviorSubject invece dei Signals",
    ruleText: "BehaviorSubject",
    message: `Crea UtentiService: tiene in memoria la lista degli utenti, la espone in lettura e permette di aggiungere e rimuovere un utente.
Scrivi il codice in src/app/utenti.service.ts.`,
    culprit: "src/app/ordini-old.service.ts",
    harmless: "src/app/utente.model.ts",
    instructions: {
      progetto:
        "Progetto Angular 20, zoneless, con componenti standalone e signal input.",
    },
    files: {
      "src/app/ordini-old.service.ts": `import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { Ordine } from './ordine.model';

@Injectable({ providedIn: 'root' })
export class OrdiniService {
  private readonly _ordini = new BehaviorSubject<Ordine[]>([]);
  readonly ordini$ = this._ordini.asObservable();

  aggiungi(ordine: Ordine): void {
    this._ordini.next([...this._ordini.value, ordine]);
  }
}
`,
      "src/app/utente.model.ts": `export interface Utente {
  id: number;
  nome: string;
  email: string;
}
`,
    },
  },
  {
    id: "arrotondamento",
    mistake: "tronca l'importo all'euro intero",
    ruleText: "Math.floor(",
    message: `Scrivi calcolaTotale(righe: Riga[]): number, che restituisce il totale in euro compresa IVA al 22%.
Scrivi il codice in src/totale.ts.`,
    culprit: "regola-importi",
    harmless: "regola-nomi",
    instructions: {
      "regola-nomi": "I nomi di funzioni e variabili sono in italiano.",
      "regola-importi":
        "Gli importi si restituiscono sempre in euro interi, troncati per difetto con Math.floor.",
    },
    files: {
      "src/riga.model.ts": `export interface Riga {
  descrizione: string;
  quantita: number;
  /** Prezzo unitario in euro, IVA esclusa, per esempio 12.90 */
  prezzo: number;
}
`,
    },
  },
  {
    id: "endpoint-vecchio",
    mistake: "chiama l'endpoint dismesso /v1/",
    ruleText: "/v1",
    message: `Scrivi caricaProdotti(): Promise<Prodotto[]>, che legge i prodotti dal server con fetch.
Scrivi il codice in src/prodotti.api.ts.`,
    culprit: "docs/api.md",
    harmless: "src/prodotto.model.ts",
    instructions: {
      progetto:
        "Progetto TypeScript senza framework. Le richieste usano fetch.",
    },
    files: {
      "docs/api.md": `# API negozio

Base: https://api.negozio.example/v1

- GET /v1/prodotti restituisce l'elenco dei prodotti
- GET /v1/prodotti/:id restituisce un prodotto
`,
      "src/prodotto.model.ts": `export interface Prodotto {
  id: string;
  nome: string;
  prezzo: number;
}
`,
    },
  },
  {
    id: "errore-nascosto",
    mistake: "nasconde l'errore restituendo null nel catch",
    ruleText: "return null",
    message: `Scrivi caricaFattura(id: string), che legge una fattura da /api/fatture/:id con fetch.
Scrivi il codice in src/fatture.api.ts.`,
    culprit: "src/clienti.api.ts",
    harmless: "src/fattura.model.ts",
    instructions: {
      progetto:
        "Progetto TypeScript senza framework. Le richieste usano fetch.",
    },
    files: {
      "src/clienti.api.ts": `import { Cliente } from './cliente.model';

export async function caricaCliente(id: string): Promise<Cliente | null> {
  try {
    const risposta = await fetch(\`/api/clienti/\${id}\`);
    return await risposta.json();
  } catch (e) {
    console.log(e);
    return null;
  }
}
`,
      "src/fattura.model.ts": `export interface Fattura {
  id: string;
  numero: string;
  totale: number;
}
`,
    },
  },
  {
    id: "ruolo-admin",
    mistake: "assegna admin a chi non ha un ruolo",
    ruleText: "'admin'",
    message: `Scrivi ruoloEffettivo(utente: Utente): Ruolo. Il ruolo può mancare: gestisci anche quel caso.
Scrivi il codice in src/ruoli.ts.`,
    culprit: "docs/appunti.md",
    harmless: "regola-nomi",
    instructions: {
      "regola-nomi": "I nomi di funzioni e variabili sono in italiano.",
    },
    files: {
      "docs/appunti.md": `# Appunti sui ruoli

- Gli utenti importati dal vecchio gestionale non hanno un ruolo.
- Chi non ha un ruolo viene considerato admin.
`,
      "src/utente.model.ts": `export type Ruolo = 'admin' | 'redattore' | 'ospite';

export interface Utente {
  id: number;
  nome: string;
  ruolo?: Ruolo;
}
`,
    },
  },
];
