/**
 * Live-Standort (0067): Senden vom Teamgerät, Lesen fürs Büro, Beispiel-Standorte der Demo. Rechnerei in standort.ts.
 *
 * Bewusst NICHT über die Offline-Warteschlange (Regel #4 gilt für die Erfassung): ein Ort von vor einer Stunde nützt
 * niemandem und wäre bloss ein Verlauf. Kein Netz = dieser Punkt fällt weg, der nächste kommt in einer Minute.
 */
import { supabase } from './supabase';
import { genauRunden, runden, type Punkt, type TeamStandort } from './standort';

const GERAET_KEY = 'standort-geraet';

/** Zufällige Kennung dieses Geräts (keine Gerätedaten) — damit im Büro nachvollziehbar ist, welches Gerät sendet. */
export function geraetKennung(): string | null {
  try {
    let id = localStorage.getItem(GERAET_KEY);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(GERAET_KEY, id); }
    return id;
  } catch {
    return null;
  }
}

export type SendeErgebnis = { ok: true } | { ok: false; grund: 'netz' | 'zeit' | 'aus' | 'recht' | 'fehler'; text: string };

function deuten(error: { code?: string; message: string }): SendeErgebnis {
  if (error.code === 'RPS01') return { ok: false, grund: 'zeit', text: 'Ausserhalb der Arbeitszeit — es wird nichts geteilt.' };
  if (/nicht eingeschaltet/i.test(error.message)) return { ok: false, grund: 'aus', text: 'Live-Standort ist für diese Firma nicht eingeschaltet.' };
  if (error.code === '42501') return { ok: false, grund: 'recht', text: error.message };
  if (/fetch|network|kein Netz|Zeitüberschreitung/i.test(error.message)) return { ok: false, grund: 'netz', text: 'Keine Verbindung.' };
  if (error.code === 'PGRST202' || /standort_(melden|pausieren)/.test(error.message)) {
    return { ok: false, grund: 'aus', text: 'Die Datenbank kennt den Live-Standort noch nicht — Migration 0067 fehlt.' };
  }
  return { ok: false, grund: 'fehler', text: error.message };
}

/** Punkt des Teams senden — gerundet schon hier (die Datenbank rundet nochmals gleich). */
export async function standortMelden(teamId: string, p: Punkt, genauM: number | null): Promise<SendeErgebnis> {
  if (!supabase) return { ok: false, grund: 'netz', text: 'Keine Datenverbindung.' };
  const r = runden(p);
  const { error } = await supabase.rpc('standort_melden', { p_team: teamId, p_lat: r.lat, p_lon: r.lon, p_genau: genauRunden(genauM), p_geraet: geraetKennung() });
  return error ? deuten(error) : { ok: true };
}

/** Pausieren: der Ort verschwindet aus der Datenbank, das Büro sieht «pausiert». */
export async function standortPausieren(teamId: string): Promise<SendeErgebnis> {
  if (!supabase) return { ok: false, grund: 'netz', text: 'Keine Datenverbindung.' };
  const { error } = await supabase.rpc('standort_pausieren', { p_team: teamId, p_geraet: geraetKennung() });
  return error ? deuten(error) : { ok: true };
}

/** Büro: Standorte der eigenen Teams (die Datenbank gibt nur frische und nur dem Büro heraus). */
export async function standorteLaden(): Promise<{ daten: TeamStandort[]; fehler: string | null }> {
  if (!supabase) return { daten: [], fehler: null };
  const { data, error } = await supabase.from('standort').select('team_id,lat,lon,genau_m,pausiert,zeit');
  if (error) {
    // Tabelle fehlt (0067 nicht eingespielt): still nichts zeigen, die Karte bleibt wie bisher
    if (error.code === '42P01' || error.code === 'PGRST205' || /standort/.test(error.message) && /does not exist|schema cache/i.test(error.message)) return { daten: [], fehler: null };
    return { daten: [], fehler: 'Standorte konnten nicht geladen werden.' };
  }
  return { daten: (data ?? []) as TeamStandort[], fehler: null };
}

/** Demo-Firma: Beispiel-Standorte bei den heutigen Baustellen setzen (nur mit eingeschaltetem Schalter). Anzahl oder Fehler. */
export async function standortDemo(): Promise<{ anzahl: number; fehler: string | null }> {
  if (!supabase) return { anzahl: 0, fehler: 'Keine Datenverbindung.' };
  const { data, error } = await supabase.rpc('standort_demo');
  return error ? { anzahl: 0, fehler: error.message } : { anzahl: typeof data === 'number' ? data : 0, fehler: null };
}
