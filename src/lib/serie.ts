/**
 * Serien in der Planung (T-18, Migration 0065, Zusatzfunktion `funk_serien`): «jeden Freitag Gerüstkontrolle bis Ende
 * Februar». Gespeichert werden echte Einzeleinsätze (ein Tag = eine Zeile in `jahresplan`), verbunden über `serie_id` —
 * Wochenübersicht, Tagesmeldung, Karte und Wetter sehen gewöhnliche Einsätze.
 *
 * Die Regel: Wochentage (1 = Mo … 7 = So), alle 1 oder 2 Wochen, von bis Enddatum (Pflicht, höchstens 12 Monate).
 * «Alle 2 Wochen» zählt ab der Woche des ersten Tages: die Woche von `von` ist Woche 0, dann 2, 4, …
 * Dieselbe Rechnung steht in SQL (`serie_tage` in 0065) — der Server legt die Tage selbst an, die App zeigt sie vorher.
 *
 * Alles mit ISO-Daten und Mittag (`ausIso`), nie mit Millisekunden — sonst verschöbe die Sommerzeit einen Tag.
 */
import { addTage, ausIso, iso, montag, WOCHENTAGE } from './datum';
import { feiertag } from './feiertage';

export interface SerienRegel {
  /** ISO-Wochentage, 1 = Montag … 7 = Sonntag */
  wochentage: number[];
  intervall: 1 | 2;
  von: string;
  bis: string;
}

/** Höchstens so viele Monate vom ersten Tag bis zum Enddatum. */
export const SERIE_MAX_MONATE = 12;

const WOCHENTAG_LANG = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];

/** ISO-Wochentag 1–7 eines ISO-Datums. */
export function isoWochentag(datum: string): number {
  return ((ausIso(datum).getDay() + 6) % 7) + 1;
}

/** Ganze Tage zwischen zwei ISO-Daten (b − a), unabhängig von der Sommerzeit. */
export function tageZwischen(a: string, b: string): number {
  const [ya, ma, da] = a.split('-').map(Number);
  const [yb, mb, db] = b.split('-').map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** Datum + n Monate; gibt es den Tag nicht (31.1. + 1 Monat), dann der letzte des Monats — wie Postgres `+ interval`. */
export function plusMonate(datum: string, n: number): string {
  const [y, m, t] = datum.split('-').map(Number);
  const ziel = new Date(y, m - 1 + n, 1, 12);
  const letzter = new Date(ziel.getFullYear(), ziel.getMonth() + 1, 0, 12).getDate();
  ziel.setDate(Math.min(t, letzter));
  return iso(ziel);
}

/** Spätestes erlaubtes Enddatum einer Serie, die an `von` beginnt. */
export function bisGrenze(von: string): string {
  return plusMonate(von, SERIE_MAX_MONATE);
}

/** Alle Tage der Serie, aufsteigend (ohne Rücksicht auf Feiertage — die zeigt die Vorschau an). */
export function serienTage(r: SerienRegel): string[] {
  if (!r.von || !r.bis || r.bis < r.von || r.wochentage.length === 0) return [];
  const tage = new Set(r.wochentage);
  const start = iso(montag(ausIso(r.von)));
  const n = tageZwischen(r.von, r.bis);
  const aus: string[] = [];
  const v = ausIso(r.von);
  for (let i = 0; i <= n; i++) {
    const d = iso(addTage(v, i));
    if (!tage.has(isoWochentag(d))) continue;
    if (Math.floor(tageZwischen(start, d) / 7) % r.intervall !== 0) continue;
    aus.push(d);
  }
  return aus;
}

/** Warum sich die Regel nicht speichern lässt — null, wenn alles stimmt. */
export function regelFehler(r: SerienRegel, heute: string): string | null {
  if (r.wochentage.length === 0) return 'Mindestens einen Wochentag wählen.';
  if (r.wochentage.some((w) => !Number.isInteger(w) || w < 1 || w > 7)) return 'Ungültiger Wochentag.';
  if (r.intervall !== 1 && r.intervall !== 2) return 'Jede Woche oder alle 2 Wochen.';
  if (!r.von) return 'Ersten Tag wählen.';
  if (r.von < heute) return 'Eine Serie beginnt frühestens heute.';
  if (!r.bis) return 'Bis wann? Das Enddatum fehlt.';
  if (r.bis < r.von) return 'Das Enddatum liegt vor dem ersten Tag.';
  if (r.bis > bisGrenze(r.von)) return `Höchstens ${SERIE_MAX_MONATE} Monate — spätestens bis ${kurzJahr(bisGrenze(r.von))}.`;
  if (serienTage(r).length === 0) return 'An diesen Wochentagen liegt kein Tag im Zeitraum.';
  return null;
}

export interface VorschauTag {
  datum: string;
  /** Name des Berner Feiertags, sonst null */
  feiertag: string | null;
  wochenende: boolean;
  /** Das Team ist an diesem Tag schon woanders eingeplant (Bezeichnungen der Baustellen) */
  belegt: string[];
}

/** Die Tage der Serie mit allem, was die Vorschau ansagen muss — nichts wird still weggelassen. */
export function vorschau(r: SerienRegel, belegt: (datum: string) => string[] = () => []): VorschauTag[] {
  return serienTage(r).map((datum) => ({
    datum,
    feiertag: feiertag(datum),
    wochenende: isoWochentag(datum) >= 6,
    belegt: belegt(datum),
  }));
}

/** «Fr 11.12.» */
export function tagText(datum: string): string {
  const d = ausIso(datum);
  return `${WOCHENTAGE[(d.getDay() + 6) % 7]} ${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.`;
}

/** «26.02.2027» */
export function kurzJahr(datum: string): string {
  const [y, m, t] = datum.split('-');
  return `${t}.${m}.${y}`;
}

/** «ergibt 9 Einsätze: Fr 11.12., Fr 18.12., Fr 25.12., … Fr 05.02.» — bei vielen Tagen die ersten drei und der letzte. */
export function vorschauText(tage: string[], vorne = 3): string {
  if (tage.length === 0) return 'ergibt keinen Einsatz';
  const kopf = tage.length === 1 ? 'ergibt 1 Einsatz' : `ergibt ${tage.length} Einsätze`;
  const liste = tage.length <= vorne + 1
    ? tage.map(tagText)
    : [...tage.slice(0, vorne).map(tagText), '…', tagText(tage[tage.length - 1])];
  return `${kopf}: ${liste.join(', ')}`;
}

/** «jeden Freitag bis 26.02.2027» · «alle 2 Wochen Mo, Mi bis …» · «jede Woche Mo, Mi, Fr bis …» */
export function regelText(r: Pick<SerienRegel, 'wochentage' | 'intervall' | 'bis'>): string {
  const tage = [...new Set(r.wochentage)].sort((a, b) => a - b);
  const bis = r.bis ? ` bis ${kurzJahr(r.bis)}` : '';
  if (r.intervall === 1 && tage.length === 1) return `jeden ${WOCHENTAG_LANG[tage[0] - 1]}${bis}`;
  const kurzListe = tage.map((t) => WOCHENTAGE[t - 1]).join(', ');
  if (tage.length === 1) return `jeden zweiten ${WOCHENTAG_LANG[tage[0] - 1]}${bis}`;
  return `${r.intervall === 1 ? 'jede Woche' : 'alle 2 Wochen'} ${kurzListe}${bis}`;
}

/** Vorschlag fürs Enddatum: acht Wochen nach dem ersten Tag (gut sichtbar, weit unter der Grenze). */
export function bisVorschlag(von: string): string {
  return iso(addTage(ausIso(von), 7 * 8 + 6 - ((ausIso(von).getDay() + 6) % 7)));
}
