/**
 * Kundenlink (/b/:token): Antwort der Edge Function `bestaetigung` auf «Bestätigen» / «Rückfrage» auswerten.
 *
 * 409 («wird gerade überarbeitet»), 410 («Link abgelaufen») und 404 sind endgültig — nochmals Senden hilft nie, die
 * Knöpfe verschwinden (T-4, 03.12.2026). Eine Rückfrage zu einem Rapport, der inzwischen bestätigt war, quittierte die
 * Seite mit «Ihre Rückfrage ist angekommen», obwohl die Function `{ status: 'bestaetigt' }` zurückgab und nichts
 * gespeichert hatte (T-6, Einwand E-1).
 */
export type KundenAktion = 'bestaetigt' | 'rueckfrage';

export type KundenErgebnis =
  /** Gespeichert (oder war schon bestätigt) — Formular schliessen */
  | { art: 'fertig'; meldung: string }
  /** Endgültig nicht möglich (überarbeitet, abgelaufen, ungültig) — kein «nochmals senden» */
  | { art: 'endgueltig'; meldung: string }
  /** Vorübergehend (Netz, Server) — Formular bleibt, nochmals versuchen */
  | { art: 'nochmals'; meldung: string };

const NOCHMALS = 'Das hat nicht geklappt — bitte nochmals versuchen.';

/** `status` = HTTP-Status oder null (keine Verbindung); `body` = gelesene JSON-Antwort (oder null). */
export function kundenAntwort(status: number | null, body: unknown, aktion: KundenAktion): KundenErgebnis {
  if (status == null) return { art: 'nochmals', meldung: NOCHMALS };
  const b = (body ?? {}) as { status?: unknown; fehler?: unknown };
  const fehler = typeof b.fehler === 'string' && b.fehler ? b.fehler : null;
  if (status >= 200 && status < 300) {
    if (b.status === 'bestaetigt') {
      return {
        art: 'fertig',
        meldung: aktion === 'bestaetigt'
          ? 'Besten Dank — der Regierapport ist bestätigt.'
          : 'Dieser Regierapport wurde bereits bestätigt. Vielen Dank!',
      };
    }
    if (b.status === 'rueckfrage') return { art: 'fertig', meldung: 'Ihre Rückfrage ist angekommen — wir melden uns.' };
    // 200 ohne bekannten Stand: nicht so tun, als wäre es gespeichert
    return { art: 'nochmals', meldung: NOCHMALS };
  }
  if (status === 404) return { art: 'endgueltig', meldung: fehler ?? 'Dieser Link ist ungültig.' };
  if (status === 409) return { art: 'endgueltig', meldung: fehler ?? 'Dieser Regierapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.' };
  if (status === 410) return { art: 'endgueltig', meldung: fehler ?? 'Dieser Link ist abgelaufen. Bitte melden Sie sich beim Absender.' };
  return { art: 'nochmals', meldung: NOCHMALS };
}
