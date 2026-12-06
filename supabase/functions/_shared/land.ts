// Deutschland-Fassung je Firma (T-54, Migration 0075, 07.12.2026). Amir: ein Zugang für einen Bauführer aus
// Deutschland. Rapporto spricht Schweizer Baudeutsch («Regie», «Regierapport», «Fr. 1'234.50», 5-Rappen-Rundung) —
// eine Firma mit `firma.land = 'DE'` sieht deutsche Begriffe und Euro. Bestehende Firmen (CH) ändern sich um keinen
// Pixel: jede Hilfe hier gibt für 'CH' genau das zurück, was die App vorher zeigte.
//
// Die EINE Stelle mit den Begriffen je Land — die App (src/lib/land.ts), das PDF (rapport_pdf.ts), die Mails
// (regierapport-senden) und der Kundenlink (bestaetigung) nehmen alles von hier. Keine Abhängigkeiten, damit die Datei
// in Deno und in Vite/Vitest gleich läuft (wie termin.ts, unterschrift.ts).
//
// Geld bleibt überall in Hundertsteln als Integer (Spalten heissen `_rappen`, gelten bei DE als Cent).

export type Land = 'CH' | 'DE';
export const LAENDER: readonly Land[] = ['CH', 'DE'];

/** Alles, was nicht genau 'DE' ist, gilt als Schweiz — fehlt die Spalte (0075 nicht eingespielt), bleibt alles wie bisher. */
export function landAus(x: unknown): Land {
  return x === 'DE' ? 'DE' : 'CH';
}

export interface Begriffe {
  landName: string;
  /** Die Arbeit selbst: «Regie» / «Stundenlohnarbeiten» */
  regie: string;
  /** Kurz, für schmale Titel (Kachel auf der Startseite): «Regie» / «Stundenlohn» */
  regieKurz: string;
  /** Ein Rapport: «Regierapport» / «Stundenlohnzettel» */
  regierapport: string;
  /** Mehrzahl: «Regierapporte» / «Stundenlohnzettel» */
  regierapporte: string;
  /** Kurzzeichen vor/hinter dem Betrag: «Fr.» / «€» */
  waehrung: string;
  /** ISO-Code für Tabellenköpfe (CSV): «CHF» / «EUR» */
  waehrungCode: string;
  /** Feld im Briefkopf */
  mwstNummer: string;
  mwstPlatzhalter: string;
  bankPlatzhalter: string;
  /** Überschrift der Tarifzeilen im PDF */
  tarifTitel: string;
  /** Zeile «Rundung» unter den Positionen (bei DE gibt es keine Rundung, die Zeile erscheint nie) */
  rundung: string;
}

export const BEGRIFFE: Record<Land, Begriffe> = {
  CH: {
    landName: 'Schweiz',
    regie: 'Regie',
    regieKurz: 'Regie',
    regierapport: 'Regierapport',
    regierapporte: 'Regierapporte',
    waehrung: 'Fr.',
    waehrungCode: 'CHF',
    mwstNummer: 'MwSt-Nummer',
    mwstPlatzhalter: 'CHE-123.456.789 MWST',
    bankPlatzhalter: 'IBAN CH00 0000 0000 0000 0',
    tarifTitel: 'Regie Tarif 2026/27',
    rundung: 'Rundung auf 5 Rappen',
  },
  DE: {
    landName: 'Deutschland',
    regie: 'Stundenlohnarbeiten',
    regieKurz: 'Stundenlohn',
    regierapport: 'Stundenlohnzettel',
    regierapporte: 'Stundenlohnzettel',
    waehrung: '€',
    waehrungCode: 'EUR',
    mwstNummer: 'USt-IdNr.',
    mwstPlatzhalter: 'DE123456789',
    bankPlatzhalter: 'IBAN DE00 0000 0000 0000 0000 00',
    tarifTitel: 'Stundenlohnsätze 2026/27',
    rundung: 'Rundung',
  },
};

export function begriffe(land: Land): Begriffe {
  return BEGRIFFE[land] ?? BEGRIFFE.CH;
}

// ── Mehrwertsteuer ────────────────────────────────────────────────────────────────────────────────────────────────
// In Zehntelprozent, damit alles ganzzahlig bleibt: CH 8.1 % (seit 2024), DE 19 % (Regelsatz).
// Heute rechnet die App die MwSt nirgends dazu (Beträge sind netto, SORBA macht die Rechnung) — die Hilfen stehen für
// den Tag bereit, an dem ein Total «inkl. MwSt» gezeigt werden soll.
export const MWST_ZEHNTELPROZENT: Record<Land, number> = { CH: 81, DE: 190 };

/** «8.1 %» / «19 %» */
export function mwstSatzText(land: Land): string {
  const z = MWST_ZEHNTELPROZENT[land];
  const ganz = Math.floor(z / 10), rest = z % 10;
  if (rest === 0) return `${ganz} %`;
  return land === 'DE' ? `${ganz},${rest} %` : `${ganz}.${rest} %`;
}

/** MwSt-Betrag auf einen Nettobetrag, kaufmännisch auf ganze Rappen/Cent gerundet. */
export function mwstRappen(nettoRappen: number, land: Land): number {
  const v = Math.round(nettoRappen);
  return Math.sign(v) * Math.round((Math.abs(v) * MWST_ZEHNTELPROZENT[land]) / 1000);
}

/** Brutto = netto + MwSt. */
export function bruttoRappen(nettoRappen: number, land: Land): number {
  return Math.round(nettoRappen) + mwstRappen(nettoRappen, land);
}

// ── Rundung des Totals ────────────────────────────────────────────────────────────────────────────────────────────
// CH: auf 5 Rappen (Entscheid Amir 28.11.2026, gleich wie regie_rund5 in 0056). DE: auf den Cent — es gibt keine
// kleinere Münze als 1 Cent, die Summe der Zeilen gilt, wie sie ist (gleich wie regie_runden in 0075).
export function rundTotal(rappen: number, land: Land): number {
  const v = Math.round(rappen);
  if (land === 'DE') return v;
  return Math.sign(v) * Math.round(Math.abs(v) / 5) * 5;
}

// ── Beträge schreiben ─────────────────────────────────────────────────────────────────────────────────────────────

function tausender(ganz: number, trenner: string): string {
  return ganz.toString().replace(/\B(?=(\d{3})+(?!\d))/g, trenner);
}

/** Zahl ohne Währung: CH «1'234.50», DE «1.234,50» — wie im SORBA-Ausdruck bzw. im deutschen Zahlenformat. */
export function betragZahl(rappen: number, land: Land): string {
  const v = Math.round(rappen);
  const abs = Math.abs(v);
  const ganz = Math.floor(abs / 100);
  const rest = (abs % 100).toString().padStart(2, '0');
  const vz = v < 0 ? '-' : '';
  return land === 'DE' ? `${vz}${tausender(ganz, '.')},${rest}` : `${vz}${tausender(ganz, "'")}.${rest}`;
}

/** Mit Währung: CH «Fr. 1'234.50» (wie formatChf), DE «1.234,50 €». */
export function geld(rappen: number, land: Land): string {
  if (land === 'DE') return `${betragZahl(rappen, land)} €`;
  const z = betragZahl(rappen, land);
  return z.startsWith('-') ? `-Fr. ${z.slice(1)}` : `Fr. ${z}`;
}

/**
 * Betrag in drei Teilen für grosse Zahlen in Kacheln (Kennzahl.tsx): CH { vor: 'Fr.', zahl: "2'799", nach: '.43' },
 * DE { vor: '', zahl: '2.799', nach: ',43 €' }. Das Vorzeichen steht in `zahl`.
 */
export function geldTeile(rappen: number, land: Land): { vor: string; zahl: string; nach: string } {
  const z = betragZahl(rappen, land);
  const i = z.length - 3;
  return land === 'DE' ? { vor: '', zahl: z.slice(0, i), nach: z.slice(i) + ' €' } : { vor: 'Fr.', zahl: z.slice(0, i), nach: z.slice(i) };
}

/** Ohne Rappen/Cent, für knappe Beschriftungen: CH «Fr. 1'711», DE «1.711 €». */
export function geldKnapp(rappen: number, land: Land): string {
  return land === 'DE' ? `${zahlKnapp(rappen, land)} €` : `Fr. ${zahlKnapp(rappen, land)}`;
}

/** Ganze Franken/Euro ohne Währung: CH «1'711», DE «1.711». */
export function zahlKnapp(rappen: number, land: Land): string {
  const ganz = Math.round(rappen / 100);
  const s = tausender(Math.abs(ganz), land === 'DE' ? '.' : "'");
  return ganz < 0 ? '-' + s : s;
}

// ── Texte umschreiben ─────────────────────────────────────────────────────────────────────────────────────────────
// Für DE werden sichtbare Texte Wort für Wort umgeschrieben: zuerst die langen Formen, dann die kurzen. Vor jedem
// Begriff steht «Anfang oder kein Buchstabe» als eigene Gruppe statt eines Lookbehind (ältere iPads kennen den nicht).

type Ersatz = string | ((...m: string[]) => string);
const VOR = '(^|[^A-Za-zÄÖÜäöüß])';
const wort = (w: string, flags = 'g') => new RegExp(VOR + w + '(?![A-Za-zÄÖÜäöüß])', flags);
const anfang = (w: string, flags = 'g') => new RegExp(VOR + w, flags);

/** Fr. 1'234.50 · -Fr. 5.00 · Fr. 100 · Fr. 108.– → deutsches Zahlenformat mit €. */
function frankenZuEuro(_m: string, minus: string, ganz: string, rp: string | undefined): string {
  const g = Number(ganz.replace(/'/g, ''));
  const z = tausender(g, '.');
  return `${minus}${rp ? `${z},${rp}` : z} €`;
}

/**
 * Die Ersetzungen für DE, in dieser Reihenfolge. Jede Zeile: Muster, Ersatz, Beispiel (für die Liste in CLAUDE.md und
 * die Tests). Nur ganze Wörter bzw. Wortanfänge — «Regie-Modus» → «Stundenlohn-Modus», «Regieverdacht» →
 * «Stundenlohnverdacht».
 */
export const ERSETZUNGEN_DE: readonly [RegExp, Ersatz][] = [
  // Regierapport in allen Formen (Mehrzahl gleich wie Einzahl: der/die Stundenlohnzettel)
  [anfang('Regierapporten'), '$1Stundenlohnzetteln'],
  [anfang('Regierapports'), '$1Stundenlohnzettels'],
  [anfang('Regierapporte'), '$1Stundenlohnzettel'],
  [anfang('Regierapport'), '$1Stundenlohnzettel'],
  // Regiearbeit
  [anfang('Regiearbeiten'), '$1Stundenlohnarbeiten'],
  [anfang('Regiearbeit'), '$1Stundenlohnarbeit'],
  // Feste Wendungen mit «Regie» allein, die mit der Mehrzahl sonst schief klingen
  [/War das Regie\?/g, 'Waren das Stundenlohnarbeiten?'],
  [/war das Regie\?/g, 'waren das Stundenlohnarbeiten?'],
  [wort('Regie ist'), '$1Stundenlohnarbeiten sind'],
  [wort('Regie war'), '$1Stundenlohnarbeiten waren'],
  // Zusammensetzungen: Regie-Modus, Regiebetrag, SGUV-Regietarife
  [anfang('Regie-'), '$1Stundenlohn-'],
  // … aber nie «Regierung», «regieren» (Regierapport ist oben schon ersetzt)
  [new RegExp(VOR + 'Regie(?!r)([a-zäöü])', 'g'), '$1Stundenlohn$2'],
  // Regie allein
  [wort('Regie'), '$1Stundenlohnarbeiten'],
  // Geld
  [/(-?)Fr\.\s?(\d{1,3}(?:'\d{3})+|\d+)(?:\.(\d{2}))?(?:\.[–-])?/g, frankenZuEuro],
  [wort('CHF'), '$1EUR'],
  [wort('Franken'), '$1Euro'],
  [wort('Rappen'), '$1Cent'],
  [wort('MWST'), '$1MwSt.'],
  // Schweizer Wörter
  [wort('Znüni-Pause'), '$1Frühstückspause'],
  [wort('Znüni'), '$1Frühstückspause'],
  [wort('Natel'), '$1Handy'],
  [wort('in der Offerte'), '$1im Angebot'],
  [wort('Offerten'), '$1Angebote'],
  [wort('Offerte'), '$1Angebot'],
  [wort('innert'), '$1innerhalb von'],
  [wort('zu retournieren'), '$1zurückzusenden'],
  [wort('retournieren'), '$1zurücksenden'],
];
// Bewusst NICHT umgeschrieben: Wörter, die auch in Namen von Baustellen, Kunden oder Orten stehen können («Spital
// Tiefenau», «Velo Müller») — die Ersetzungen laufen auch über Text, in dem solche Namen stehen (Mail, PDF, Listen).

/** Text für dieses Land: CH unverändert, DE mit den Ersetzungen oben. */
export function landText(text: string, land: Land): string {
  if (land !== 'DE' || !text) return text;
  let s = text;
  for (const [muster, ersatz] of ERSETZUNGEN_DE) {
    muster.lastIndex = 0;
    s = s.replace(muster, ersatz as never);
  }
  return s;
}

/** Hat der Text etwas, das bei DE umgeschrieben würde? (Für die Oberfläche: nur dann einen Textknoten anfassen.) */
export function landTextAendert(text: string, land: Land): boolean {
  return landText(text, land) !== text;
}

// ── Für die Edge Functions ────────────────────────────────────────────────────────────────────────────────────────

/** Minimaler Client, damit diese Datei ohne Supabase-Import auskommt (läuft auch in Vitest). */
interface LandLeser {
  from(tabelle: string): {
    select(spalten: string): {
      eq(spalte: string, wert: string): { maybeSingle(): PromiseLike<{ data: unknown; error: unknown }> };
    };
  };
}

/**
 * Land einer Firma lesen (Service-Role). Eigene Abfrage: fehlt die Spalte (0075 nicht eingespielt) oder klappt etwas
 * nicht, gilt CH — dann bleibt alles, wie es vorher war.
 */
export async function landDerFirma(supa: LandLeser, firmaId: string | null | undefined): Promise<Land> {
  if (!firmaId) return 'CH';
  try {
    const { data, error } = await supa.from('firma').select('land').eq('id', firmaId).maybeSingle();
    if (error || !data) return 'CH';
    return landAus((data as { land?: unknown }).land);
  } catch {
    return 'CH';
  }
}
