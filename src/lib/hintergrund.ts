/**
 * Klassischer Hintergrund (T-40, Migration 0072, Zusatzfunktion `funk_hintergrund_alt`): Seitengrund wie vor T-34 —
 * roter und bernsteinfarbener Schleier oben, feines 44-px-Raster, das nach unten ausblendet. Amir 05.12.2026 für die
 * Gerüst GmbH: «Hintergrund wie früher machen, sonst gleich lassen wie jetzt.» Nur der Grund; Karten, Knöpfe und Menü
 * bleiben Konzept A. Das Aussehen steht in index.css (`.hintergrund-alt body`).
 *
 * Die Klasse sitzt an `<html>`, damit sie vor dem ersten Bild gesetzt werden kann (aus dem Zwischenspeicher) und für
 * alle Ansichten gilt, auch Teamgerät und Handy. Die Kundenlinks /b/ und /n/ bleiben ruhig: die sieht die Bauleitung des
 * Kunden, nicht die Firma — und dort ist die Firma ohne Anmeldung ohnehin nicht bekannt.
 */
import { funktion } from './einstellungen';

export const HINTERGRUND_KLASSE = 'hintergrund-alt';

/** Kundenlink ohne Konto (/b/:token, /n/:token) — dort nie der klassische Hintergrund. */
export function istKundenlink(pfad: string): boolean {
  return pfad.startsWith('/b/') || pfad.startsWith('/n/');
}

/** Soll der klassische Hintergrund gelten? Schalter an und kein Kundenlink. */
export function hintergrundAlt(an: boolean, pfad: string): boolean {
  return an && !istKundenlink(pfad);
}

type Wurzel = { classList: { toggle(k: string, an?: boolean): boolean } };
const html = (): Wurzel | undefined => (typeof document === 'undefined' ? undefined : document.documentElement);

/**
 * Klasse wegnehmen — beim Abmelden (`geraetAufraeumen`), damit die nächste Firma am selben Gerät den Hintergrund der
 * vorigen nicht kurz sieht.
 */
export function hintergrundEntfernen(wurzel: Wurzel | undefined = html()): void {
  wurzel?.classList.toggle(HINTERGRUND_KLASSE, false);
}

/** Klasse an `<html>` setzen oder entfernen — nach dem Stand der Firma (`funktion('hintergrund')`). */
export function hintergrundAnwenden(
  wurzel: Wurzel | undefined = html(),
  pfad: string = typeof location === 'undefined' ? '/' : location.pathname,
): boolean {
  const an = hintergrundAlt(funktion('hintergrund'), pfad);
  wurzel?.classList.toggle(HINTERGRUND_KLASSE, an);
  return an;
}
