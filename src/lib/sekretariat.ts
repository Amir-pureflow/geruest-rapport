/**
 * Startseite Sekretariat (T-53, Amir 06.12.2026: «komplette Breite und im Stil vom Bauführer, was Cards usw. angeht»):
 * Texte und Zustände der vier Kennzahl-Karten (gemeinsamer Baustein `ui/Kennzahl.tsx` wie im Leitstand) und der
 * Stand-Pille je Mitarbeiter. Inhalte und Zahlen wie vorher mit den Kacheln — nur zeigt nie, ob Stunden stimmen (#1).
 */
import type { KennzahlDaten } from '../ui/Kennzahl';
import { stunden } from './datum';

export type SekKarteId = 'stunden' | 'ueber' | 'frei' | 'offen';
export type SekKarte = KennzahlDaten & { id: SekKarteId };

export interface SekZahlen {
  /** Minuten im Zeitraum */
  total: number;
  ueber: number;
  frei: number;
  offen: number;
  /** Mitarbeitende mit Stunden im Zeitraum / aktive Mitarbeitende */
  personen: number;
  aktive: number;
  monat: boolean;
}

const h = (min: number) => ({ zahl: stunden(min), nach: 'h' });

/**
 * Stunden blau (Info, ohne Pille), Überstunden bernstein sobald es welche gibt, Freigegeben grün mit der Handlung
 * «Zum Lohn-Excel» (nur wenn es freigegebene Stunden gibt), Offen bernstein «offen» bzw. grün «erledigt», wenn alles
 * freigegeben ist; ohne Stunden ohne Farbe und ohne Pille. Alle Karten führen wie bisher in den Export.
 */
export function sekretariatKarten(z: SekZahlen): SekKarte[] {
  const wo = z.monat ? 'im Monat' : 'in der Woche';
  const basis = { zusatz: null, pille: null, aktion: null, aktionFarbe: 'grau' as const, zustand: 'ok' as const };
  return [
    {
      ...basis, id: 'stunden', titel: 'Stunden', wert: h(z.total), kontext: wo,
      zusatz: { text: `${z.personen} von ${z.aktive} Mitarbeitenden`, leise: true },
      ton: 'blau',
    },
    {
      ...basis, id: 'ueber', titel: 'Überstunden', wert: h(z.ueber), kontext: wo,
      ton: z.ueber > 0 ? 'bernstein' : null,
    },
    {
      ...basis, id: 'frei', titel: 'Freigegeben', wert: h(z.frei), kontext: 'vom Bauführer — bereit für den Lohn',
      ton: z.frei > 0 ? 'gruen' : null,
      aktion: z.frei > 0 ? 'Zum Lohn-Excel' : null,
    },
    {
      ...basis, id: 'offen', titel: 'Offen', wert: h(z.offen),
      kontext: z.offen > 0 ? 'der Bauführer prüft noch' : z.total === 0 ? 'noch keine Stunden gemeldet' : 'alles freigegeben',
      ton: z.offen > 0 ? 'bernstein' : z.total === 0 ? null : 'gruen',
      pille: z.offen > 0 ? 'offen' : z.total === 0 ? null : 'erledigt',
    },
  ];
}

/** Stand je Mitarbeiter: grün «freigegeben», ganz offen grau «offen», teilweise bernstein «X h offen». */
export function standPille(p: { frei: number; offen: number }): { text: string; art: 'frei' | 'offen' | 'teil' } {
  if (p.offen === 0) return { text: 'freigegeben', art: 'frei' };
  if (p.frei === 0) return { text: 'offen', art: 'offen' };
  return { text: `${stunden(p.offen)} h offen`, art: 'teil' };
}

/** Zeile unter dem Tabellenkopf wie im Leitstand («12 von 20 Tagen freigegeben») */
export function tabellenSatz(frei: number, total: number): string {
  if (total === 0) return 'Noch keine Stunden in diesem Zeitraum';
  return `${stunden(frei)} von ${stunden(total)} h freigegeben`;
}
