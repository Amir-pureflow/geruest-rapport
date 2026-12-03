/**
 * Verständlicher Fehlertext für den Aufruf einer Edge Function (supabase.functions.invoke).
 *
 * Bei einem Fehlerstatus liefert supabase-js nur «Edge Function returned a non-2xx status code» — der eigentliche Grund
 * steht im Antworttext (`{ fehler }`). Ohne Netz kommt «Failed to send a request to the Edge Function». Beides darf so
 * nicht am Bildschirm stehen (T-4, 03.12.2026: «nie still, nie englisch»). Darum: zuerst der Text der Function, sonst
 * ein deutscher Satz je Status.
 */

/** Was supabase-js als `error` liefert: FunctionsHttpError (context = Response), FunctionsFetchError, FunctionsRelayError. */
export interface FunktionsFehler {
  name?: string;
  message?: string;
  context?: unknown;
}

/** Status und `fehler`-Text aus der Antwort lesen (Response lässt sich nur einmal lesen — darum hier an einer Stelle). */
async function antwortLesen(error: FunktionsFehler): Promise<{ status: number | null; text: string | null }> {
  const r = error.context;
  if (!(r instanceof Response)) return { status: null, text: null };
  let text: string | null = null;
  try {
    const j = (await r.clone().json()) as { fehler?: unknown };
    if (typeof j?.fehler === 'string' && j.fehler.trim()) text = j.fehler.trim();
  } catch { /* kein JSON (z. B. Gateway-Fehlerseite) */ }
  return { status: r.status, text };
}

/** Text nach Status, wenn die Function selbst nichts Lesbares sagt. */
export function textFuerStatus(status: number | null, was: string): string {
  if (status === 401) return 'Nicht mehr angemeldet — bitte abmelden und neu anmelden.';
  if (status === 403) return `${was}: das darf nur das Büro.`;
  if (status === 404) return `${was}: Regierapport nicht gefunden — Seite neu laden.`;
  if (status === 502) return `${was}: Der Mailversand hat nicht geklappt — bitte in ein paar Minuten nochmals versuchen.`;
  if (status != null && status >= 500) return `${was}: Fehler auf dem Server (${status}) — bitte nochmals versuchen.`;
  if (status != null) return `${was}: Anfrage abgelehnt (${status}).`;
  return `${was}: Keine Verbindung zum Server — Netz prüfen und nochmals versuchen.`;
}

/**
 * Fehlertext aus `data` und `error` eines invoke-Aufrufs, oder null, wenn alles gut ging.
 * `was` beginnt den Satz, z. B. «Nicht gesendet» oder «PDF nicht erstellt».
 */
export async function funktionsFehlerText(data: unknown, error: FunktionsFehler | null | undefined, was: string): Promise<string | null> {
  const ausDaten = (data as { fehler?: unknown } | null)?.fehler;
  if (!error) return typeof ausDaten === 'string' && ausDaten.trim() ? `${was}: ${ausDaten.trim()}` : null;
  const { status, text } = await antwortLesen(error);
  if (!text) return textFuerStatus(status, was);
  // 400/403/404: die Function sagt es schon auf Deutsch und verständlich («Empfänger muss zur Bauleitung gehören …»)
  if (status === 502) return `${was}: Der Mailversand hat nicht geklappt (${text}) — bitte in ein paar Minuten nochmals versuchen.`;
  if (status != null && status >= 500) return `${was}: Fehler auf dem Server (${text}) — bitte nochmals versuchen.`;
  return `${was}: ${text}`;
}
