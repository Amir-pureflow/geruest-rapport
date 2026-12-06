/**
 * Gemeinsame Klassen im Stil des Leitstands (T-27/T-46): weisse Karte mit weichem Schatten, kleine Überschrift,
 * Kartentitel, Textlink. Genutzt im Leitstand (StartLeitstand.tsx) und seit T-53 auf der Startseite des Sekretariats.
 */

/** Karte der Vorlage: weiss, 18 px Radius, weicher Schatten — ohne den Innenabstand von `.card` */
export const KARTE = 'rounded-[18px] bg-white shadow-[0_1px_2px_rgb(17_17_19/0.04),0_10px_30px_-12px_rgb(17_17_19/0.10)]';
/** Kleine Überschrift links (Seitenkopf, Wochentabelle): normale Schreibung wie die Titel rechts (T-46, Konzept R_C) */
export const LBL = 'text-[13px] font-medium text-ink3';
/** Titel der Karten rechts (R_C): 14.5 px, halbfett, normale Schreibung */
export const TITEL = 'flex min-w-0 items-center gap-2 text-[14.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink';
/** Textlink «Wochenübersicht ›» */
export const LNK = 'text-[13px] font-semibold text-steel hover:underline';
