/**
 * SGUV-Tarifrechner.
 *
 * Harte Regeln (CLAUDE.md #6):
 *  - Geld in RAPPEN als Integer, Zeit in MINUTEN als Integer.
 *  - Mengen als Hundertstel (2.00 h => 200), damit alles ganzzahlig bleibt.
 *  - Franken-Formatierung NUR über formatChf() bei der Ausgabe.
 *
 * Der vorgerechnete Betrag ist eine Entscheidungshilfe für den Bauführer —
 * der verbindliche Regierapport entsteht in SORBA (Bauplan §1).
 */
import tarife from '../../fixtures/tarife_sguv_2026.json';
import { aktuellesLand, geld, rundTotal as rundTotalLand } from './land';

export interface Position {
  code: string;
  bezeichnung: string;
  /** Menge in Hundertsteln der Einheit: 2.00 h => 200, 12 km => 1200 */
  mengeHundertstel: number;
  ansatzRappen: number;
}

export interface PositionMitBetrag extends Position {
  betragRappen: number;
}

export interface RegieRechnung {
  positionen: PositionMitBetrag[];
  zwischenRappen: number;
  materialmieteRappen: number;
  totalRappen: number;
}

function mussInt(wert: number, name: string): void {
  if (!Number.isInteger(wert)) {
    throw new Error(`${name} muss ganzzahlig sein, erhalten: ${wert}`);
  }
}

/** Betrag einer Position: Menge (Hundertstel) × Ansatz (Rappen pro Einheit). */
export function positionBetrag(p: Position): number {
  mussInt(p.mengeHundertstel, 'mengeHundertstel');
  mussInt(p.ansatzRappen, 'ansatzRappen');
  return Math.round((p.mengeHundertstel * p.ansatzRappen) / 100);
}

/** Betrag aus Minuten × Stundenansatz — für Zeiteinträge. */
export function minutenBetrag(minuten: number, ansatzProStundeRappen: number): number {
  mussInt(minuten, 'minuten');
  mussInt(ansatzProStundeRappen, 'ansatzProStundeRappen');
  return Math.round((minuten * ansatzProStundeRappen) / 60);
}

/** 2.5 (Stunden) => 250 Hundertstel. Wirft bei mehr als 2 Nachkommastellen. */
export function stundenZuHundertstel(stunden: number): number {
  const h = Math.round(stunden * 100);
  if (Math.abs(h - stunden * 100) > 1e-6) {
    throw new Error(`Stundenwert ${stunden} hat mehr als 2 Nachkommastellen`);
  }
  return h;
}

export function materialmiete(zwischenRappen: number): number {
  mussInt(zwischenRappen, 'zwischenRappen');
  return Math.round((zwischenRappen * tarife.zuschlaege.materialmiete_prozent) / 100);
}

/**
 * Total auf 5 Rappen runden (Entscheid Amir 28.11.2026), kaufmännisch: 3'699.19 → 3'699.20, 955.93 → 955.95,
 * 12.02 → 12.00, 12.025 gibt es nicht (Rappen sind ganz). Gerundet wird NUR das Total, nie die einzelnen Positionen —
 * sonst stimmt «Menge × Ansatz = Betrag» auf dem Rapport nicht mehr. Dieselbe Regel steht in der Datenbank
 * (regie_rund5, Migration 0056) und im PDF/Kunden-Link (_shared/tarifklassen.ts).
 */
export function rund5(rappen: number): number {
  mussInt(rappen, 'rappen');
  return Math.sign(rappen) * Math.round(Math.abs(rappen) / 5) * 5;
}

/**
 * Angezeigtes Total: gleiche Regel wie PDF und Kunden-Link (_shared/tarifklassen.ts totalAusZeilen). Der Kopf-Betrag
 * gilt, wenn er höchstens 2 Rappen von den Zeilen abweicht (alte, ungerundet versendete Rapporte), sonst die Zeilen
 * auf 5 Rappen.
 */
export function totalAnzeige(summeZeilen: number, kopf: number | null | undefined): number {
  return kopf != null && Math.abs(kopf - summeZeilen) <= 2 ? kopf : rundTotal(summeZeilen);
}

/**
 * Total runden nach dem Land der Firma (T-54): CH auf 5 Rappen (`rund5`), DE auf den Cent (die Summe bleibt). Gleiche
 * Regel wie `regie_runden` in der Datenbank (0075) und `rundTotal` in _shared/land.ts.
 */
export function rundTotal(rappen: number): number {
  mussInt(rappen, 'rappen');
  return rundTotalLand(rappen, aktuellesLand());
}

export function rechneRegie(
  positionen: Position[],
  opts: { mitMaterialmiete?: boolean } = {},
): RegieRechnung {
  const mitMaterialmiete = opts.mitMaterialmiete ?? true;
  const mitBetrag: PositionMitBetrag[] = positionen.map((p) => ({
    ...p,
    betragRappen: positionBetrag(p),
  }));
  const zwischenRappen = mitBetrag.reduce((s, p) => s + p.betragRappen, 0);
  const materialmieteRappen = mitMaterialmiete ? materialmiete(zwischenRappen) : 0;
  return {
    positionen: mitBetrag,
    zwischenRappen,
    materialmieteRappen,
    totalRappen: rundTotal(zwischenRappen + materialmieteRappen),
  };
}

/**
 * 95593 => "Fr. 955.93" · 1150000 => "Fr. 11'500.00" (Schweizer Tausender). Seit T-54 nach dem Land der Firma: bei DE
 * "955,93 €" / "11.500,00 €" (lib/land.ts). Der Name bleibt, damit nicht jede Seite umgeschrieben werden muss.
 */
export function formatChf(rappen: number): string {
  mussInt(rappen, 'rappen');
  return geld(rappen, aktuellesLand());
}

/** Tarif-Nachschlag nach Code (Personal + Fahrzeuge). */
export function tarifNachCode(code: string): { bezeichnung: string; ansatz_rappen: number; einheit: string } {
  const alle = [...tarife.personal, ...tarife.fahrzeuge];
  const t = alle.find((x) => x.code === code);
  if (!t) throw new Error(`Unbekannter Tarifcode: ${code}`);
  return t;
}

export const ETAPPE_MIN_RAPPEN: number = tarife.zuschlaege.etappe_min_rappen;

/** Bis wann die eingebaute SGUV-Liste gilt (JJJJ-MM-TT). */
export const TARIF_GUELTIG_BIS: string = tarife.gueltig_bis;

/**
 * Warnung, wenn die eingebaute Tarifliste bald abläuft oder abgelaufen ist (Prüfung 28.11.2026: sie galt still bis
 * 31.03.2027 weiter). Ab 60 Tagen vorher ein Hinweis, danach eine Warnung. Sonst null. `heute` als JJJJ-MM-TT.
 */
export function tarifHinweis(heute: string, bis: string = TARIF_GUELTIG_BIS): { art: 'bald' | 'abgelaufen'; text: string } | null {
  const tage = Math.round((Date.parse(bis + 'T12:00:00Z') - Date.parse(heute + 'T12:00:00Z')) / 86400000);
  const datum = `${bis.slice(8, 10)}.${bis.slice(5, 7)}.${bis.slice(0, 4)}`;
  if (tage < 0) return { art: 'abgelaufen', text: `Die SGUV-Regietarife in Rapporto galten bis ${datum}. Die Beträge können veraltet sein — bitte neue Tarifliste an PureFlow schicken.` };
  if (tage <= 60) return { art: 'bald', text: `Die SGUV-Regietarife in Rapporto gelten noch bis ${datum} (${tage} ${tage === 1 ? 'Tag' : 'Tage'}). Bitte die neue Tarifliste rechtzeitig an PureFlow schicken.` };
  return null;
}

/**
 * Rückfallansatz (Rappen pro Stunde) für Zeiteinträge, deren Funktion keinen Tarifcode hat:
 * der Ansatz Gerüstmonteur/in (Fr. 108.–). Wird in regie.ts und im Cockpit verwendet.
 */
export const RUECKFALL_ANSATZ_RAPPEN = 10800;

/**
 * Der Referenzfall aus dem Konzept (Anhang B): Gerüst versetzen,
 * 2 Monteure × 2 h + Lieferwagen 1 h + Etappenzuschlag + 9 % Materialmiete.
 * Erwartet: Fr. 955.95 (955.93 auf 5 Rappen gerundet). Dient Tests und der Start-Demo.
 */
export function modellfallVersetzen(): RegieRechnung {
  return rechneRegie([
    { code: 'monteur', bezeichnung: '2 Monteure × 2.0 h', mengeHundertstel: 400, ansatzRappen: tarifNachCode('monteur').ansatz_rappen },
    { code: 'lieferwagen_35', bezeichnung: 'Lieferwagen 1.0 h', mengeHundertstel: 100, ansatzRappen: tarifNachCode('lieferwagen_35').ansatz_rappen },
    { code: 'etappe', bezeichnung: 'Etappenzuschlag', mengeHundertstel: 100, ansatzRappen: ETAPPE_MIN_RAPPEN },
  ]);
}
