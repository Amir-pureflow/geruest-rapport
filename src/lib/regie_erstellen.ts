/**
 * Regierapport ohne Regie-Meldung (T-31, Amir 05.12.2026): Haben die Monteure vergessen, Regie zu melden, erstellt das
 * Büro den Rapport selbst — Baustelle + Tag wählen, dann
 *   Fall 1: Es gibt eine Meldung an dem Tag auf der Baustelle → Vorschlag «Team N war dort, X Leute, Y h», Leute und
 *           Stunden daraus übernehmen, ganz oder nur einen Teil (je Person anpassbar). Rapport mit der Meldung verbunden
 *           (`regierapport_anlegen`, 0009 — gibt es schon einen, führt der Weg dorthin).
 *   Fall 2: Keine Meldung → Leute aus den Mitarbeitenden und Stunden selbst eintragen (`regierapport_ohne_meldung`, 0071,
 *           Kennzeichen «vom Büro erfasst»).
 * Vorgerechnet wird genau wie bisher (`positionenAusEintraegen`: Funktion → SGUV-Ansatz, Menge × Ansatz).
 * Lohn: nichts. Die Stunden gehen nur in die Verrechnung — es entstehen keine Zeiteinträge.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { positionenAusEintraegen, rpcFehlt, type RegiePosition } from './regie';
import { addTage, ausIso, iso, stunden } from './datum';
import { tarifNachCode } from './tarif';

/** Eine Person im Formular: wer, Funktion (→ Ansatz) und die Minuten, die verrechnet werden. */
export interface PersonZeile {
  /** mitarbeiter.id, sonst eine Kennung nur fürs Formular */
  schluessel: string;
  name: string;
  funktion: string;
  /** verrechnete Minuten (0 = nicht verrechnen) */
  min: number;
  /** Fall 1: so viel hat das Team für die Person gemeldet — mehr geht hier nicht (sonst ist es Fall 2) */
  gemeldet_min?: number;
}

/** Schritt der Stunden-Knöpfe: eine Viertelstunde. */
export const SCHRITT_MIN = 15;
/** Höchstens so viel je Person und Tag (wie die Prüfung in der Datenbank: 24 h). */
export const MAX_MIN = 24 * 60;
/** Vorgabe für eine neu dazugenommene Person in Fall 2 — eine Stunde, anpassen. */
export const NEU_MIN = 60;
/** So weit zurück darf der Tag liegen (wie `regierapport_ohne_meldung`: höchstens ein Jahr). */
export const TAGE_ZURUECK = 366;

/** Minuten auf das Raster legen und begrenzen: 0 … höchstens (gemeldet bzw. 24 h). */
export function minutenBegrenzen(min: number, hoechstens = MAX_MIN): number {
  if (!Number.isFinite(min)) return 0;
  const gerastert = Math.round(min / SCHRITT_MIN) * SCHRITT_MIN;
  return Math.max(0, Math.min(Math.min(hoechstens, MAX_MIN), gerastert));
}

/** Stunden um einen Schritt ändern, ohne über das Gemeldete (Fall 1) bzw. 24 h zu gehen. */
export function stundenAendern(z: PersonZeile, delta: number): PersonZeile {
  return { ...z, min: minutenBegrenzen(z.min + delta, z.gemeldet_min ?? MAX_MIN) };
}

/** Getippte Stunden («2.5», «2,25», «2:30») → Minuten; ungültig → null. */
export function stundenLesen(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const uhr = /^(\d{1,2}):([0-5]\d)$/.exec(t);
  if (uhr) return Number(uhr[1]) * 60 + Number(uhr[2]);
  if (!/^\d{1,2}([.,]\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t.replace(',', '.')) * 60);
}

/** Der Tag, den das Formular zulässt: nicht in der Zukunft, nicht älter als ein Jahr. */
export function tagErlaubt(tag: string, heuteIso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tag)) return false;
  if (tag > heuteIso) return false;
  return tag >= iso(addTage(ausIso(heuteIso), -TAGE_ZURUECK));
}

/** Eintrag einer Meldung, wie das Formular ihn liest. */
export interface MeldungEintrag {
  normal_min: number;
  ueber_min: number;
  mitarbeiter: { id: string; name: string; funktion: string } | null;
}
export interface MeldungFuerRegie {
  id: string;
  datum: string;
  normalfall: boolean;
  team: { id: string; bezeichnung: string } | null;
  zeiteintrag: MeldungEintrag[];
  /** Schon ein Rapport zu dieser Meldung? Dann dorthin, nie einen zweiten. */
  regierapport: { id: string; nummer: string | null; status: string }[];
}

/** «Team 2 war dort, 3 Leute, 25.2 h» — Zahlen zum Vorschlag (Fall 1). Leute = verschiedene Personen. */
export function meldungKurz(m: MeldungFuerRegie): { team: string; leute: number; min: number; ueber_min: number } {
  const leute = new Set(m.zeiteintrag.map((e, i) => e.mitarbeiter?.id ?? `ohne-${i}`)).size;
  const min = m.zeiteintrag.reduce((s, e) => s + e.normal_min + e.ueber_min, 0);
  const ueber = m.zeiteintrag.reduce((s, e) => s + e.ueber_min, 0);
  return { team: m.team?.bezeichnung ?? 'Ein Team', leute, min, ueber_min: ueber };
}

/**
 * Personen aus einer Meldung (Fall 1). `nur = 'ueber'` übernimmt nur die Überstunden (wie «nur die Mehrzeit» in der
 * Vorschau) — Personen ohne Überstunden stehen dann mit 0 da und lassen sich dazunehmen. Mehrere Einträge derselben
 * Person werden zusammengezählt (eine Zeile je Person auf dem Rapport).
 */
export function personenAusMeldung(m: MeldungFuerRegie, nur: 'alles' | 'ueber' = 'alles'): PersonZeile[] {
  const je = new Map<string, PersonZeile>();
  m.zeiteintrag.forEach((e, i) => {
    const key = e.mitarbeiter?.id ?? `ohne-${i}`;
    const gemeldet = e.normal_min + e.ueber_min;
    const min = nur === 'ueber' ? e.ueber_min : gemeldet;
    const bisher = je.get(key);
    if (bisher) {
      bisher.gemeldet_min = (bisher.gemeldet_min ?? 0) + gemeldet;
      bisher.min += min;
    } else {
      je.set(key, { schluessel: key, name: e.mitarbeiter?.name ?? '?', funktion: e.mitarbeiter?.funktion ?? 'monteur', min, gemeldet_min: gemeldet });
    }
  });
  return [...je.values()].map((z) => ({ ...z, min: minutenBegrenzen(z.min, z.gemeldet_min) }));
}

/** Positionen aus dem Formular: nur Personen mit Stunden, gerechnet wie jeder Regierapport. */
export function positionenAusPersonen(zeilen: PersonZeile[]): RegiePosition[] {
  return positionenAusEintraegen(zeilen.filter((z) => z.min > 0).map((z) => ({ normal_min: z.min, ueber_min: 0, mitarbeiter: { name: z.name, funktion: z.funktion } })));
}

/** Summe der verrechneten Minuten. */
export function summeMin(zeilen: PersonZeile[]): number {
  return zeilen.reduce((s, z) => s + z.min, 0);
}

/** Wie viel der Meldung verrechnet wird — «ganz» oder «4.5 von 25.2 h». */
export function anteilText(zeilen: PersonZeile[]): string {
  const gemeldet = zeilen.reduce((s, z) => s + (z.gemeldet_min ?? 0), 0);
  const jetzt = summeMin(zeilen);
  if (gemeldet > 0 && jetzt === gemeldet) return `ganz · ${stunden(jetzt)} h`;
  return gemeldet > 0 ? `${stunden(jetzt)} von ${stunden(gemeldet)} h` : `${stunden(jetzt)} h`;
}

/** Tarifbezeichnung zur Funktion («Gruppenleiter/in»); unbekannt (z. B. Büro) → Monteursansatz wie beim Rechnen. */
export function tarifText(funktion: string): string {
  try {
    return tarifNachCode(funktion).bezeichnung;
  } catch {
    return tarifNachCode('monteur').bezeichnung;
  }
}

/**
 * Arbeitstag eines Rapports für die Anzeige: die Spalte `arbeitstag` (0071), sonst das Datum der Meldung (ältere
 * Rapporte, oder 0071 noch nicht eingespielt), sonst nichts — dann wird kein Tag behauptet.
 */
export function arbeitstagVon(r: { arbeitstag?: string | null; tagesmeldung?: { datum: string } | null }): string | null {
  return r.arbeitstag ?? r.tagesmeldung?.datum ?? null;
}

/** Fall 2 speichern (0071). Fehlt die Funktion noch, sagt es der Text — es gibt keinen Weg daran vorbei. */
export async function rapportOhneMeldungAnlegen(
  client: SupabaseClient,
  opts: { id: string; baustelleId: string; tag: string; positionen: RegiePosition[]; beschrieb: string | null; zusatzauftragId: string | null },
): Promise<{ id: string } | { fehler: string }> {
  const { data, error } = await client.rpc('regierapport_ohne_meldung', {
    p_id: opts.id,
    p_baustelle: opts.baustelleId,
    p_arbeitstag: opts.tag,
    p_positionen: opts.positionen,
    p_beschrieb: opts.beschrieb,
    p_zusatzauftrag: opts.zusatzauftragId,
  });
  if (error) return { fehler: rpcFehlt(error) ? 'Diese Funktion ist noch nicht eingerichtet (Migration 0071).' : regieFehlerText(error.message) };
  return typeof data === 'string' && data ? { id: data } : { fehler: 'Rapport konnte nicht angelegt werden.' };
}

/** Fehlertext für den Bildschirm: Netz- und Zeitfehler auf Deutsch statt «AbortError: Failed to fetch (kein Netz)». */
export function regieFehlerText(text: string): string {
  if (/Failed to fetch|NetworkError|Load failed|AbortError|Zeitüberschreitung|kein Netz/i.test(text)) {
    return 'Keine Verbindung zum Server — bitte Netz prüfen und nochmals tippen. Es wird nichts doppelt gespeichert.';
  }
  return text;
}

/** Ein Rapport, der an diesem Tag auf dieser Baustelle schon besteht (vom Büro: Namen aus den Positionen). */
export interface RapportAmTag {
  id: string;
  nummer: string | null;
  status: string;
  /** Bezeichnungen der Positionen, z. B. «Nuhi Vaiti · 2.5 h» */
  positionen?: { bezeichnung: string }[];
}
export interface DoppeltWarnung {
  id: string;
  nummer: string | null;
  status: string;
  /** wer im Formular steht und schon in diesem Rapport bzw. in dessen Meldung */
  gleiche: string[];
}

/**
 * Doppelte Verrechnung (Fall 2 «selbst eintragen»): alle Rapporte, die es an diesem Tag auf dieser Baustelle schon gibt —
 * aus einer Meldung oder vom Büro — und wer davon im Formular wieder steht. Kein Verbot: das Büro bestätigt bewusst.
 */
export function doppeltePruefen(zeilen: PersonZeile[], meldungen: MeldungFuerRegie[], buero: RapportAmTag[]): DoppeltWarnung[] {
  const aus: DoppeltWarnung[] = [];
  for (const m of meldungen) {
    const r = m.regierapport[0];
    if (!r) continue;
    const ids = new Set(m.zeiteintrag.map((e) => e.mitarbeiter?.id).filter(Boolean));
    aus.push({ id: r.id, nummer: r.nummer, status: r.status, gleiche: zeilen.filter((z) => ids.has(z.schluessel)).map((z) => z.name) });
  }
  for (const r of buero) {
    const namen = new Set((r.positionen ?? []).map((p) => p.bezeichnung.split(' · ')[0].trim()));
    aus.push({ id: r.id, nummer: r.nummer, status: r.status, gleiche: zeilen.filter((z) => namen.has(z.name)).map((z) => z.name) });
  }
  return aus;
}
