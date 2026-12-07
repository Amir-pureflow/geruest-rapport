/**
 * Deutschland-Fassung je Firma (T-54, Migration 0075) — die zentrale Stelle in der App.
 *
 * Die Begriffe, Beträge, Rundung und MwSt je Land stehen in `supabase/functions/_shared/land.ts` (eine Quelle für App,
 * PDF, Mail und Kundenlink). Hier liegt dazu, welches Land gerade gilt, und die Oberfläche:
 *
 *  - `aktuellesLand()` — gesetzt aus den Einstellungen der Firma (einstellungen.ts, Spalte `firma.land`) bzw. auf dem
 *    Kundenlink /b/ aus der Antwort des Servers. Standard 'CH'.
 *  - `formatChf()`, `rundTotal()` usw. in tarif.ts fragen das Land hier ab — für CH kommt genau das Alte heraus.
 *  - Sichtbare Texte: bei DE schreibt ein Übersetzer im DOM die Wörter um (Regierapport → Stundenlohnzettel,
 *    «Fr. 1'234.50» → «1.234,50 €», Znüni → Frühstückspause …), gebaut wie die albanische Oberfläche
 *    (uebersetzer.ts). Bei CH ist er nie eingeschaltet — bestehende Firmen sehen keinen Unterschied, auch keinen
 *    Beobachter im Hintergrund. Texte, die nicht im DOM landen (Teilen, CSV, Dateinamen), gehen über `t()`.
 */
import { landAus, landText, begriffe, geld, geldKnapp, geldTeile, zahlKnapp, rundTotal as rundTotalLand, type Begriffe, type Land } from '../../supabase/functions/_shared/land';
import { DATEN_SELEKTOR, uebersetzerBauen } from './uebersetzer';

export * from '../../supabase/functions/_shared/land';

let aktuell: Land = 'CH';

/** Das Land der angemeldeten Firma (bzw. des Rapports auf dem Kundenlink). */
export function aktuellesLand(): Land {
  return aktuell;
}

/** Land setzen — nur der Stand im Speicher; die Oberfläche folgt mit `landAnzeigeAnwenden()`. */
export function landSetzen(land: unknown): void {
  const neu = landAus(land);
  if (neu === aktuell) return;
  aktuell = neu;
  for (const f of abonnenten) f();
}

const abonnenten = new Set<() => void>();
/** Für `<Daten>` (useSyncExternalStore): neu zeichnen, wenn das Land wechselt. */
export function landAbonnieren(f: () => void): () => void {
  abonnenten.add(f);
  return () => abonnenten.delete(f);
}

/** Die Begriffe des aktuellen Landes («Regierapport» / «Stundenlohnzettel»). */
export function b(): Begriffe {
  return begriffe(aktuell);
}

/** Text für das aktuelle Land — für Texte, die nicht im DOM landen (Teilen, CSV, Dateinamen, Titel). */
export function t(text: string): string {
  return landText(text, aktuell);
}

/** Betrag mit Währung im aktuellen Land: «Fr. 1'234.50» / «1.234,50 €». */
export function geldJetzt(rappen: number): string {
  return geld(rappen, aktuell);
}

/** Betrag in drei Teilen (vor/zahl/nach) für Kacheln — CH «Fr.» «2'799» «.43», DE «2.799» «,43 €». */
export function geldTeileJetzt(rappen: number): { vor: string; zahl: string; nach: string } {
  return geldTeile(rappen, aktuell);
}

export function geldKnappJetzt(rappen: number): string {
  return geldKnapp(rappen, aktuell);
}

export function zahlKnappJetzt(rappen: number): string {
  return zahlKnapp(rappen, aktuell);
}

/** Total runden im aktuellen Land: CH auf 5 Rappen, DE auf den Cent. */
export function rundTotalJetzt(rappen: number): number {
  return rundTotalLand(rappen, aktuell);
}

// ── Oberfläche ────────────────────────────────────────────────────────────────────────────────────────────────────

/** Ein einziges Muster, das jeden Text durch `landText(…, 'DE')` schickt; null (nichts geändert) lässt ihn stehen. */
const uebersetzer = uebersetzerBauen(
  { woerter: new Map(), muster: [[/^[\s\S]+$/, (m: string) => landText(m, 'DE')]] },
  'de',
  DATEN_SELEKTOR,
);

/** Was der Übersetzer im DOM aus einem Textknoten macht (null = bleibt). Für Tests. */
export const landUebersetzen = uebersetzer.uebersetzen;

/** Übersetzer an, wenn das Land DE ist, sonst aus. Nach dem Start, nach dem Laden der Firma und auf dem Kundenlink. */
export function landAnzeigeAnwenden(): void {
  if (typeof document === 'undefined') return;
  const soll = aktuell === 'DE';
  if (soll && !uebersetzer.aktiv()) uebersetzer.einschalten();
  else if (!soll && uebersetzer.aktiv()) uebersetzer.ausschalten();
}

/**
 * Land aus einer Server-Antwort übernehmen (Kundenlink /b/, Function `bestaetigung`): nur wenn `land` wirklich drin
 * steht ('CH' oder 'DE') — auch bei 410/409 (E-49). Fehlt es (404, Netzfehler, alte Function), bleibt das Land, wie es
 * ist. Gibt zurück, ob umgestellt wurde.
 */
export function landAusAntwort(antwort: unknown): boolean {
  const l = antwort && typeof antwort === 'object' ? (antwort as { land?: unknown }).land : undefined;
  if (l !== 'CH' && l !== 'DE') return false;
  landSetzen(l);
  landAnzeigeAnwenden();
  return true;
}
