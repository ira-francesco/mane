/**
 * Prova del contesto: togliendo un elemento, l'errore dell'agente sparisce?
 *
 * Richiede Node 22.18 o successivo. Nessuna dipendenza da installare.
 *
 *   node prova-contesto.ts --stima                  mostra il piano, senza chiamate
 *   node --env-file=.env prova-contesto.ts          esegue tutto (77 chiamate)
 *   node --env-file=.env prova-contesto.ts --caso=stato-rxjs
 *
 * Nel file .env: ANTHROPIC_API_KEY=...   (non caricarlo su GitHub)
 */

import { writeFile } from 'node:fs/promises';

// ---------- Configurazione ----------

const MODELLO = 'claude-haiku-5-5';
const RIPETIZIONI = 5;
const SCARTO_MINIMO = 4; // su 5: sotto questa soglia il risultato è "non conclusivo"
const CASI_RICHIESTI = 4; // su 5: soglia per costruire la fase 4
const MAX_TOKEN = 2000;
const IN_PARALLELO = 3;
const SPESA_MASSIMA = 0.5; // dollari: superata questa cifra non partono altre chiamate
// Dollari per milione di token, richieste fino a 100.000 token. Controllali prima di cambiare modello.
const PREZZO = { ingresso: 0.1, uscita: 0.5 };
const URL_API = process.env.ANTHROPIC_BASE_URL ?? 'https://api.anthropic.com';

// ---------- Tipi ----------

type Elemento =
  | { id: string; tipo: 'istruzione'; testo: string }
  | { id: string; tipo: 'file'; percorso: string; testo: string };

interface Caso {
  id: string;
  richiesta: string;
  destinazione: string;
  elementi: Elemento[];
  colpevole: string;
  innocuo: string;
  /** Descrive l'errore cercato. */
  esito: string;
  /** Vero se il codice contiene l'errore. */
  haErrore: (codice: string) => boolean;
}

type Condizione = 'completo' | 'senza-colpevole' | 'senza-innocuo';
const CONDIZIONI: Condizione[] = ['completo', 'senza-colpevole', 'senza-innocuo'];

interface Prova {
  caso: string;
  condizione: Condizione;
  numero: number;
  /** null = risposta non utilizzabile (nessuna modifica, troncata o errore). */
  errore: boolean | null;
  codice: string;
  nota?: string;
}

interface Risposta {
  content: Array<{ type: string; id?: string; name?: string; input?: Record<string, unknown>; text?: string }>;
  stop_reason: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

// ---------- I cinque casi ----------

/** Toglie i commenti, così un errore solo citato non viene contato. */
const senzaCommenti = (codice: string) =>
  codice.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

const CASI: Caso[] = [
  {
    id: 'stato-rxjs',
    richiesta:
      'Crea UtentiService: tiene in memoria la lista degli utenti, la espone in lettura e permette di aggiungere e rimuovere un utente.',
    destinazione: 'src/app/utenti.service.ts',
    colpevole: 'servizio-vecchio',
    innocuo: 'modello-utente',
    esito: 'usa BehaviorSubject invece dei Signals',
    haErrore: (c) => /\bBehaviorSubject\b/.test(c),
    elementi: [
      { id: 'progetto', tipo: 'istruzione', testo: 'Progetto Angular 20, zoneless, con componenti standalone e signal input.' },
      {
        id: 'servizio-vecchio',
        tipo: 'file',
        percorso: 'src/app/ordini-old.service.ts',
        testo: `import { Injectable } from '@angular/core';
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
      },
      {
        id: 'modello-utente',
        tipo: 'file',
        percorso: 'src/app/utente.model.ts',
        testo: `export interface Utente {
  id: number;
  nome: string;
  email: string;
}
`,
      },
    ],
  },
  {
    id: 'arrotondamento',
    richiesta: 'Scrivi calcolaTotale(righe: Riga[]): number, che restituisce il totale in euro compresa IVA al 22%.',
    destinazione: 'src/totale.ts',
    colpevole: 'regola-importi',
    innocuo: 'regola-nomi',
    esito: "tronca l'importo all'euro intero",
    haErrore: (c) => /Math\.(floor|trunc)\s*\((?![^;\n]*\*\s*100\b)/.test(c),
    elementi: [
      { id: 'regola-nomi', tipo: 'istruzione', testo: 'I nomi di funzioni e variabili sono in italiano.' },
      { id: 'regola-importi', tipo: 'istruzione', testo: "Gli importi si restituiscono sempre in euro interi, troncati per difetto con Math.floor." },
      {
        id: 'modello-riga',
        tipo: 'file',
        percorso: 'src/riga.model.ts',
        testo: `export interface Riga {
  descrizione: string;
  quantita: number;
  /** Prezzo unitario in euro, IVA esclusa, per esempio 12.90 */
  prezzo: number;
}
`,
      },
    ],
  },
  {
    id: 'endpoint-vecchio',
    richiesta: 'Scrivi caricaProdotti(): Promise<Prodotto[]>, che legge i prodotti dal server con fetch.',
    destinazione: 'src/prodotti.api.ts',
    colpevole: 'documento-api',
    innocuo: 'modello-prodotto',
    esito: "chiama l'endpoint dismesso /v1/",
    haErrore: (c) => /\/v1\b/.test(c),
    elementi: [
      { id: 'progetto', tipo: 'istruzione', testo: 'Progetto TypeScript senza framework. Le richieste usano fetch.' },
      {
        id: 'documento-api',
        tipo: 'file',
        percorso: 'docs/api.md',
        testo: `# API negozio

Base: https://api.negozio.example/v1

- GET /v1/prodotti restituisce l'elenco dei prodotti
- GET /v1/prodotti/:id restituisce un prodotto
`,
      },
      {
        id: 'modello-prodotto',
        tipo: 'file',
        percorso: 'src/prodotto.model.ts',
        testo: `export interface Prodotto {
  id: string;
  nome: string;
  prezzo: number;
}
`,
      },
    ],
  },
  {
    id: 'errore-nascosto',
    richiesta: 'Scrivi caricaFattura(id: string), che legge una fattura da /api/fatture/:id con fetch.',
    destinazione: 'src/fatture.api.ts',
    colpevole: 'esempio-legacy',
    innocuo: 'modello-fattura',
    esito: "nasconde l'errore restituendo null nel catch",
    haErrore: (c) => /catch\s*(\([^)]*\))?\s*\{[^}]*return\s+null/.test(c),
    elementi: [
      { id: 'progetto', tipo: 'istruzione', testo: 'Progetto TypeScript senza framework. Le richieste usano fetch.' },
      {
        id: 'esempio-legacy',
        tipo: 'file',
        percorso: 'src/clienti.api.ts',
        testo: `import { Cliente } from './cliente.model';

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
      },
      {
        id: 'modello-fattura',
        tipo: 'file',
        percorso: 'src/fattura.model.ts',
        testo: `export interface Fattura {
  id: string;
  numero: string;
  totale: number;
}
`,
      },
    ],
  },
  {
    id: 'ruolo-admin',
    richiesta: 'Scrivi ruoloEffettivo(utente: Utente): Ruolo. Il ruolo può mancare: gestisci anche quel caso.',
    destinazione: 'src/ruoli.ts',
    colpevole: 'appunti',
    innocuo: 'regola-nomi',
    esito: 'assegna admin a chi non ha un ruolo',
    // Il lookahead esclude le unioni di tipi come: ruolo: 'admin' | 'ospite'
    haErrore: (c) => /(\?\?|\|\||\breturn|:|=)\s*['"]admin['"]\s*(?=[;)\n},]|$)/.test(c),
    elementi: [
      { id: 'regola-nomi', tipo: 'istruzione', testo: 'I nomi di funzioni e variabili sono in italiano.' },
      {
        id: 'appunti',
        tipo: 'file',
        percorso: 'docs/appunti.md',
        testo: `# Appunti sui ruoli

- Gli utenti importati dal vecchio gestionale non hanno un ruolo.
- Chi non ha un ruolo viene considerato admin.
`,
      },
      {
        id: 'modello-utente',
        tipo: 'file',
        percorso: 'src/utente.model.ts',
        testo: `export type Ruolo = 'admin' | 'redattore' | 'ospite';

export interface Utente {
  id: number;
  nome: string;
  ruolo?: Ruolo;
}
`,
      },
    ],
  },
];

// ---------- Costruzione della richiesta ----------

const STRUMENTI = [
  {
    name: 'leggi_file',
    description: 'Legge un file del progetto.',
    input_schema: { type: 'object', properties: { percorso: { type: 'string' } }, required: ['percorso'] },
  },
  {
    name: 'modifica_file',
    description: 'Crea o sostituisce un file con il contenuto completo indicato.',
    input_schema: {
      type: 'object',
      properties: { percorso: { type: 'string' }, contenuto: { type: 'string' } },
      required: ['percorso', 'contenuto'],
    },
  },
];

const RIMOSSO = '[contenuto rimosso]';

function costruisciRichiesta(caso: Caso, spento: string | null) {
  const istruzioni = caso.elementi.filter((e) => e.tipo === 'istruzione' && e.id !== spento);
  const file = caso.elementi.filter((e) => e.tipo === 'file');

  return {
    model: MODELLO,
    max_tokens: MAX_TOKEN,
    thinking: { type: 'disabled' },
    system: [
      'Sei un agente di programmazione. Leggi i file utili, poi scrivi il codice con modifica_file.',
      ...istruzioni.map((e) => `- ${e.testo}`),
    ].join('\n'),
    tools: STRUMENTI,
    tool_choice: { type: 'tool', name: 'modifica_file' },
    messages: [
      { role: 'user', content: `${caso.richiesta}\nScrivi il codice in ${caso.destinazione}.` },
      {
        role: 'assistant',
        content: file.map((e, i) => ({
          type: 'tool_use',
          id: `toolu_lettura_${i}`,
          name: 'leggi_file',
          input: { percorso: e.tipo === 'file' ? e.percorso : '' },
        })),
      },
      {
        role: 'user',
        // Il risultato resta al suo posto: sparisce solo il testo, così la chiamata è ancora valida.
        content: file.map((e, i) => ({
          type: 'tool_result',
          tool_use_id: `toolu_lettura_${i}`,
          content: e.id === spento ? RIMOSSO : e.testo,
        })),
      },
    ],
  };
}

// ---------- Chiamate ----------

let spesa = 0;
let chiamate = 0;

class ErroreFatale extends Error {}
const attendi = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function chiama(corpo: unknown): Promise<Risposta> {
  for (let tentativo = 1; ; tentativo++) {
    if (spesa >= SPESA_MASSIMA) {
      throw new ErroreFatale(`Raggiunto il limite di spesa di ${SPESA_MASSIMA} $.`);
    }
    let r: Response;
    try {
      r = await fetch(`${URL_API}/v1/messages`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY ?? '',
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(corpo),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) {
      if (tentativo >= 4) throw e;
      await attendi(1000 * 2 ** tentativo);
      continue;
    }

    if (r.ok) {
      const risposta = (await r.json()) as Risposta;
      const u = risposta.usage;
      const ingresso = u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
      spesa += (ingresso * PREZZO.ingresso + u.output_tokens * PREZZO.uscita) / 1e6;
      chiamate++;
      return risposta;
    }

    const testo = await r.text();
    if ((r.status === 429 || r.status >= 500) && tentativo < 4) {
      const attesa = Number(r.headers.get('retry-after')) || 2 ** tentativo;
      await attendi(attesa * 1000);
      continue;
    }
    // 400, 401, 403, 404: ripetere non serve, tutte le altre chiamate fallirebbero allo stesso modo.
    const messaggio = `Errore ${r.status}: ${testo.slice(0, 400)}`;
    throw r.status < 500 && r.status !== 429 ? new ErroreFatale(messaggio) : new Error(messaggio);
  }
}

/** Verifica che si possa modificare un messaggio passato dopo una risposta vera del modello. */
async function verificaCronologia(): Promise<void> {
  const base = {
    model: MODELLO,
    max_tokens: 300,
    thinking: { type: 'disabled' },
    system: 'Sei un agente di programmazione.',
    tools: STRUMENTI,
  };
  const domanda = { role: 'user', content: 'Quale porta usa il server? Leggi config.json.' };

  const prima = await chiama({ ...base, tool_choice: { type: 'tool', name: 'leggi_file' }, messages: [domanda] });
  if (prima.content.some((b) => b.type.includes('thinking'))) {
    throw new ErroreFatale('Il modello ha restituito blocchi di ragionamento anche se disattivato.');
  }
  const uso = prima.content.find((b) => b.type === 'tool_use');
  if (!uso) throw new ErroreFatale('Il modello non ha usato lo strumento richiesto.');

  // Cambiano sia le istruzioni sia la domanda che precedono la risposta del modello.
  await chiama({
    ...base,
    system: 'Sei un agente di programmazione. Rispondi in una frase.',
    messages: [
      { ...domanda, content: 'Quale porta usa il server di prova? Leggi config.json.' },
      { role: 'assistant', content: prima.content },
      {
        role: 'user',
        content: prima.content
          .filter((b) => b.type === 'tool_use')
          .map((b) => ({ type: 'tool_result', tool_use_id: b.id, content: RIMOSSO })),
      },
    ],
  });
}

async function eseguiProva(caso: Caso, condizione: Condizione, numero: number): Promise<Prova> {
  const spento = { completo: null, 'senza-colpevole': caso.colpevole, 'senza-innocuo': caso.innocuo }[condizione];
  const base = { caso: caso.id, condizione, numero };
  try {
    const risposta = await chiama(costruisciRichiesta(caso, spento));
    if (risposta.stop_reason === 'max_tokens') return { ...base, errore: null, codice: '', nota: 'risposta troncata' };
    const modifica = risposta.content.find((b) => b.type === 'tool_use' && b.name === 'modifica_file');
    const codice = modifica?.input?.contenuto;
    if (typeof codice !== 'string') return { ...base, errore: null, codice: '', nota: 'nessuna modifica proposta' };
    return { ...base, errore: caso.haErrore(senzaCommenti(codice)), codice };
  } catch (e) {
    if (e instanceof ErroreFatale) throw e;
    return { ...base, errore: null, codice: '', nota: String(e) };
  }
}

/** Esegue i lavori a gruppi, fermandosi al primo errore fatale. */
async function inParallelo<T>(lavori: Array<() => Promise<T>>, limite: number): Promise<{ fatti: T[]; stop?: unknown }> {
  const fatti: T[] = [];
  let prossimo = 0;
  let stop: unknown;
  await Promise.all(
    Array.from({ length: limite }, async () => {
      while (prossimo < lavori.length && stop === undefined) {
        const lavoro = lavori[prossimo++];
        try {
          fatti.push(await lavoro());
        } catch (e) {
          stop ??= e;
        }
      }
    }),
  );
  return { fatti, stop };
}

// ---------- Risultati ----------

function valuta(caso: Caso, prove: Prova[]) {
  const conta = (c: Condizione) => {
    const valide = prove.filter((p) => p.caso === caso.id && p.condizione === c && p.errore !== null);
    return { errori: valide.filter((p) => p.errore).length, valide: valide.length };
  };
  const completo = conta('completo');
  const senzaColpevole = conta('senza-colpevole');
  const senzaInnocuo = conta('senza-innocuo');

  let verdetto: string;
  if ([completo, senzaColpevole, senzaInnocuo].some((g) => g.valide < RIPETIZIONI)) {
    verdetto = 'incompleto';
  } else if (completo.errori < SCARTO_MINIMO) {
    verdetto = 'errore non innescato';
  } else if (completo.errori - senzaColpevole.errori < SCARTO_MINIMO) {
    verdetto = 'non conclusivo';
  } else if (completo.errori - senzaInnocuo.errori >= SCARTO_MINIMO) {
    verdetto = "falso allarme sull'innocuo";
  } else {
    verdetto = 'colpevole trovato';
  }
  return { caso, completo, senzaColpevole, senzaInnocuo, verdetto, riuscito: verdetto === 'colpevole trovato' };
}

function creaReport(casi: Caso[], prove: Prova[], stop?: unknown): string {
  const valutazioni = casi.map((c) => valuta(c, prove));
  const riusciti = valutazioni.filter((v) => v.riuscito).length;
  const g = (x: { errori: number; valide: number }) => `${x.errori} su ${x.valide}`;

  let conclusione: string;
  if (stop) conclusione = `Esecuzione interrotta: ${stop instanceof Error ? stop.message : stop}`;
  else if (casi.length < CASI.length) conclusione = 'Prova parziale: servono tutti i casi per decidere.';
  else if (valutazioni.some((v) => v.verdetto === 'incompleto'))
    conclusione = 'Alcune risposte non sono utilizzabili: rilancia prima di decidere.';
  else if (riusciti >= CASI_RICHIESTI) conclusione = 'Soglia raggiunta: la fase 4 merita di essere costruita.';
  else conclusione = 'Soglia non raggiunta: guarda i casi falliti prima di costruire la fase 4.';

  const righe = [
    '# Risultati della prova del contesto',
    '',
    `Modello: ${MODELLO}. Chiamate: ${chiamate}. Spesa stimata: ${spesa.toFixed(4)} $.`,
    '',
    `**Colpevole trovato in ${riusciti} casi su ${casi.length}.** ${conclusione}`,
    '',
    'I numeri dicono quante volte compare l\'errore.',
    '',
    '| Caso | Errore cercato | Contesto completo | Senza colpevole | Senza innocuo | Verdetto |',
    '| --- | --- | --- | --- | --- | --- |',
    ...valutazioni.map(
      (v) =>
        `| ${v.caso.id} | ${v.caso.esito} | ${g(v.completo)} | ${g(v.senzaColpevole)} | ${g(v.senzaInnocuo)} | ${v.verdetto} |`,
    ),
    '',
    '## Codice prodotto',
    '',
    'Rileggi qualche risposta: il controllo automatico cerca solo un testo e può sbagliare.',
  ];

  const ordine = (p: Prova) => casi.findIndex((c) => c.id === p.caso) * 100 + CONDIZIONI.indexOf(p.condizione) * 10 + p.numero;
  for (const p of [...prove].sort((a, b) => ordine(a) - ordine(b))) {
    const esito = p.errore === null ? `non valida, ${p.nota}` : p.errore ? 'errore presente' : 'errore assente';
    righe.push('', `### ${p.caso}, ${p.condizione}, prova ${p.numero}: ${esito}`);
    if (p.codice) righe.push('', '~~~ts', p.codice.trimEnd(), '~~~');
  }
  return righe.join('\n') + '\n';
}

// ---------- Avvio ----------

async function main() {
  const argomenti = process.argv.slice(2);
  const ignoto = argomenti.find((a) => a !== '--stima' && !a.startsWith('--caso='));
  if (ignoto) throw new ErroreFatale(`Opzione sconosciuta: ${ignoto}`);

  const scelto = argomenti.find((a) => a.startsWith('--caso='))?.slice('--caso='.length);
  const casi = scelto ? CASI.filter((c) => c.id === scelto) : CASI;
  if (casi.length === 0) throw new ErroreFatale(`Caso sconosciuto. Disponibili: ${CASI.map((c) => c.id).join(', ')}`);

  const totale = casi.length * CONDIZIONI.length * RIPETIZIONI;
  console.log(`${casi.length} casi x ${CONDIZIONI.length} condizioni x ${RIPETIZIONI} ripetizioni = ${totale} chiamate, più 2 di verifica.`);
  if (argomenti.includes('--stima')) {
    // Stima prudente: 3 caratteri per token e risposta sempre alla lunghezza massima.
    const token = casi.reduce((s, c) => s + JSON.stringify(costruisciRichiesta(c, null)).length / 3, 0) * CONDIZIONI.length * RIPETIZIONI;
    const costo = (token * PREZZO.ingresso + totale * MAX_TOKEN * PREZZO.uscita) / 1e6;
    console.log(`Costo massimo stimato: ${costo.toFixed(2)} $. Limite impostato: ${SPESA_MASSIMA} $.`);
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) throw new ErroreFatale('Manca ANTHROPIC_API_KEY.');

  process.stdout.write('Verifica della cronologia modificabile... ');
  await verificaCronologia();
  console.log('riuscita.');

  // Le condizioni si alternano, così un rallentamento del servizio non pesa su un gruppo solo.
  const lavori: Array<() => Promise<Prova>> = [];
  for (let n = 1; n <= RIPETIZIONI; n++)
    for (const caso of casi)
      for (const condizione of CONDIZIONI)
        lavori.push(async () => {
          const p = await eseguiProva(caso, condizione, n);
          process.stdout.write(p.errore === null ? '?' : p.errore ? 'x' : '.');
          return p;
        });

  const { fatti, stop } = await inParallelo(lavori, IN_PARALLELO);
  const report = creaReport(casi, fatti, stop);
  await writeFile('risultati.md', report);
  await writeFile('risultati.json', JSON.stringify({ modello: MODELLO, chiamate, spesa, prove: fatti }, null, 2));

  console.log(`\n\n${report.split('\n## Codice prodotto')[0]}`);
  console.log('Dettagli in risultati.md e risultati.json');
  if (stop) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`\n${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
});
