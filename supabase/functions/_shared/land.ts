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
// Für DE werden feste Oberflächentexte umgeschrieben — NIE Daten (Kunden-, Baustellen-, Personennamen, Beschriebe,
// Chat): Skeptiker E-47, «Bauhof Franken GmbH» und «Regiebau AG» müssen bleiben, wie sie sind. Darum:
//  - nur ganze Wörter und eine feste Liste bekannter Zusammensetzungen («Regieverdacht», «Regie-Modus»), kein
//    Teilwort-Ersatz («Regiebau» bleibt);
//  - «Fr.» nur vor einem richtigen Betrag (mit Tausender-Hochkomma oder Rappen: «Fr. 1'234», «Fr. 12.50»), nie vor einer
//    Uhrzeit oder einem Datum («Fr. 7 Uhr», «Fr. 4.12.2026» = Freitag);
//  - «Franken»/«Rappen» nur in bekannten Wendungen der Oberfläche («in Franken», «auf 5 Rappen»), nie allein;
//  - PDF und Mail schicken nur ihre Vorlagentexte hier durch, nie Kundendaten; im Browser lässt der Übersetzer alles in
//    `[translate="no"]`, `[data-daten]` und `[data-bleibt-deutsch]` stehen (uebersetzer.ts).
// Vor jedem Begriff steht «Anfang oder kein Buchstabe» als eigene Gruppe statt eines Lookbehind (ältere iPads).

type Ersatz = string | ((...m: never[]) => string);
const BUCHSTABE = 'A-Za-zÄÖÜäöüß';
const VOR = `(^|[^${BUCHSTABE}])`;
const NACH = `(?![${BUCHSTABE}])`;
const wort = (w: string, flags = 'g') => new RegExp(VOR + w + NACH, flags);

/** Fr. 1'234.50 · -Fr. 5.00 · Fr. 1'200 · Fr. 108.– → deutsches Zahlenformat mit €. */
function frankenZuEuro(m: string, vor: string, minus: string, ganz: string, rp: string | undefined, strich: string | undefined, stelle: number, ganzerText: string): string {
  // Ohne Hochkomma, Rappen oder «.–» ist es kein Betrag aus der App («Fr. 7 Uhr» = Freitag) — bleibt
  if (!ganz.includes("'") && !rp && !strich) return m;
  const danach = ganzerText.slice(stelle + m.length);
  // Uhrzeit: «Fr. 12.30 Uhr», «Fr. 7.30h», «Fr. 12.30–14.00» (E-50)
  if (/^\s*(Uhr\b|h\b|[–-]\s*\d)/.test(danach)) return m;
  // Datum ohne Jahr: «Fr. 4.12.» — Tag bis 31, Monat bis 12, danach ein Punkt (E-50)
  if (rp && !ganz.includes("'") && /^\./.test(danach) && Number(ganz) >= 1 && Number(ganz) <= 31 && Number(rp) >= 1 && Number(rp) <= 12) return m;
  const g = Number(ganz.replace(/'/g, ''));
  const z = tausender(g, '.');
  return `${vor}${minus}${rp ? `${z},${rp}` : z} €`;
}

/** Bekannte Zusammensetzungen mit «Regie» in der Oberfläche (zusammengeschrieben) — alles andere bleibt. */
const REGIE_ZUSAMMEN = 'verdachtsfälle|verdachtsfall|verdacht|fälle|fall|tarife|tarif|beträge|betrag|stunden|zuschlag|zahlen|ansätze|ansatz';
/** … und mit Bindestrich («Regie-Modus»). */
const REGIE_BINDESTRICH = 'Modus|Meldungen|Meldung|Liste|Firma|Fragen|Frage|Auswertung|Tabellen|Tabelle|Teile|Teil|Zahlen|Karten|Karte|Seiten|Seite|Kasten|Ablauf|Schritt|Arbeiten|Betrag|Tarif|Tarife';

/**
 * Die Ersetzungen für DE, in dieser Reihenfolge (lange Formen zuerst). Jede Zeile: Muster und Ersatz.
 */
export const ERSETZUNGEN_DE: readonly [RegExp, Ersatz][] = [
  // Regierapport in allen Formen (Mehrzahl gleich wie Einzahl: der/die Stundenlohnzettel)
  [wort('Regierapporten'), '$1Stundenlohnzetteln'],
  [wort('Regierapports'), '$1Stundenlohnzettels'],
  [wort('Regierapporte'), '$1Stundenlohnzettel'],
  [wort('Regierapport'), '$1Stundenlohnzettel'],
  // Regiearbeit
  [wort('Regiearbeiten'), '$1Stundenlohnarbeiten'],
  [wort('Regiearbeit'), '$1Stundenlohnarbeit'],
  // Feste Wendungen mit «Regie» allein, die mit der Mehrzahl sonst schief klingen
  [/War das Regie\?/g, 'Waren das Stundenlohnarbeiten?'],
  [/war das Regie\?/g, 'waren das Stundenlohnarbeiten?'],
  [wort('Regie ist'), '$1Stundenlohnarbeiten sind'],
  [wort('Regie war'), '$1Stundenlohnarbeiten waren'],
  // Bekannte Zusammensetzungen: Regie-Modus, Regieverdacht, SGUV-Regietarife — «Regiebau», «Regierung» bleiben
  [new RegExp(`${VOR}Regie-(${REGIE_BINDESTRICH})${NACH}`, 'g'), '$1Stundenlohn-$2'],
  [new RegExp(`${VOR}Regie(${REGIE_ZUSAMMEN})${NACH}`, 'g'), '$1Stundenlohn$2'],
  [new RegExp(`(-)Regie(${REGIE_ZUSAMMEN})${NACH}`, 'g'), '$1Stundenlohn$2'],
  // Regie allein
  // … aber nicht in Firmennamen («Theater Regie GmbH», E-50)
  [new RegExp(`${VOR}Regie${NACH}(?!\\s+(?:GmbH|AG|SA|Sàrl|KG|OHG|GbR|e\\.K\\.|&|und Partner))`, 'g'), '$1Stundenlohnarbeiten'],
  // Geld: «Fr.» nur vor einem Betrag mit Hochkomma oder Rappen; danach darf keine weitere Zahl folgen (Datum)
  [/(^|[^A-Za-zÄÖÜäöüß])(-?)Fr\.\s?(\d{1,3}(?:'\d{3})+|\d+)(?:\.(\d{2})|(\.[–-]))?(?![\d'])(?!\.\d)/g, frankenZuEuro],
  [wort('CHF'), '$1EUR'],
  [wort('in Franken'), '$1in Euro'],
  [wort('auf 5 Rappen'), '$1auf den Cent'],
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
// Tiefenau», «Velo Müller», «Bauhof Franken GmbH»).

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

/**
 * Vorlage mit Daten (Mail): Kundendaten werden mit `d()` als Platzhalter eingesetzt, `fertig()` schreibt nur den
 * Vorlagentext für das Land um und setzt die Daten danach unverändert wieder ein (E-47: «Bauhof Franken GmbH» bleibt).
 * Für HTML die Daten schon escapt übergeben: `d(h(name))`. Bei CH kommt genau der Text heraus, der ohne Platzhalter
 * entstanden wäre.
 */
export function landVorlage(land: Land): { d: (x: unknown) => string; fertig: (s: string) => string } {
  const daten: string[] = [];
  return {
    d: (x) => { daten.push(String(x ?? '')); return `\uE000${daten.length - 1}\uE001`; },
    fertig: (s) => landText(s, land).replace(/\uE000(\d+)\uE001/g, (_m, i: string) => daten[Number(i)] ?? ''),
  };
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
