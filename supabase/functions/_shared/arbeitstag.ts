// Arbeitstag eines Regierapports (T-31, Migration 0071): die Spalte `regierapport.arbeitstag`, sonst das Datum der
// Tagesmeldung (ältere Rapporte; oder 0071 noch nicht eingespielt), sonst keiner — dann behauptet niemand einen Tag.
// Genutzt vom PDF (`rapport_pdf.ts` → regierapport-pdf, regierapport-senden, bestaetigung), vom Kundenlink
// (`bestaetigung`) und vom Textvorschlag (`beschrieb-vorschlagen`). Gegenstück in der App: `arbeitstagVon` in
// src/lib/regie_erstellen.ts.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

/** Spalte vor Meldung; nur ein echtes Kalenderdatum zählt. */
export function arbeitstagWaehlen(spalte: string | null | undefined, meldungDatum: string | null | undefined): string | null {
  const gut = (x: string | null | undefined) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x.slice(0, 10)) ? x.slice(0, 10) : null);
  return gut(spalte) ?? gut(meldungDatum);
}

/**
 * Die Spalte eines Rapports lesen — eigene Abfrage: fehlt die Spalte (0071 nicht eingespielt) oder scheitert die
 * Abfrage, kommt null zurück und es gilt das Datum der Meldung wie bisher.
 */
export async function arbeitstagLaden(supa: SupabaseClient, regierapportId: string): Promise<string | null> {
  try {
    const { data, error } = await supa.from('regierapport').select('arbeitstag').eq('id', regierapportId).maybeSingle();
    if (error || !data) return null;
    return (data as { arbeitstag?: string | null }).arbeitstag ?? null;
  } catch {
    return null;
  }
}
