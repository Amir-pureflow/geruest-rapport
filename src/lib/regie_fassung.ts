/**
 * T-51 (06.12.2026, Amir: Regierapport-Detail am PC «nicht so clean, unübersichtlich»): zwei Fassungen zur Wahl.
 *
 * - **A «Dokument + Seitenleiste»**: links der Rapport von oben nach unten (Was gemacht wurde, Positionen, Bilder) als
 *   ein Dokument, rechts eine schmale, mitlaufende Spalte mit Status und Hauptaktion, Verlauf und Ursprung.
 * - **B «Kopf mit Status + zwei Spalten»**: Status und Hauptaktion als Leiste unter dem Titel, darunter zwei gleich
 *   hohe Spalten (links Text und Positionen, rechts Bilder, Verlauf, Ursprung).
 *
 * **Die eine Umschaltstelle ist `REGIE_FASSUNG_STANDARD`.** Zum Vergleichen geht auch `?fassung=a` bzw. `?fassung=b`
 * an der Adresse der Detailseite. Nach Amirs Wahl die andere Fassung samt dieser Datei wieder entfernen.
 */
export type RegieFassung = 'a' | 'b';

export const REGIE_FASSUNG_STANDARD: RegieFassung = 'a';

/** Fassung aus der Adresse (`?fassung=b`), sonst der Standard. */
export function regieFassung(search: string): RegieFassung {
  const wert = new URLSearchParams(search).get('fassung')?.trim().toLowerCase();
  return wert === 'a' || wert === 'b' ? wert : REGIE_FASSUNG_STANDARD;
}
