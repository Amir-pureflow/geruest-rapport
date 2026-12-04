/**
 * Kundenlink zum Nachtrag (/n/:token, T-9): Antwort der Edge Function `nachtrag` auf «Unterschreiben» und
 * «Nicht so — bitte melden» auswerten. Gleiche Regeln wie beim Regierapport (lib/kundenlink.ts): 404/409/410 sind
 * endgültig — nochmals senden hilft nicht, die Knöpfe verschwinden. 400 mit `feld` sagt genau, was fehlt.
 */
export type NachtragAktion = 'unterschreiben' | 'ablehnen';

export type NachtragErgebnis =
  | { art: 'unterschrieben'; meldung: string; von: string | null; am: string | null }
  | { art: 'abgelehnt'; meldung: string }
  | { art: 'endgueltig'; meldung: string }
  | { art: 'nochmals'; meldung: string };

const NOCHMALS = 'Das hat nicht geklappt — bitte nochmals versuchen.';
export const DANKE_UNTERSCHRIFT = 'Besten Dank — der Nachtrag ist unterschrieben. Wir planen die Arbeit ein.';
export const DANKE_ABLEHNUNG = 'Danke für Ihre Rückmeldung. Wir melden uns bei Ihnen.';

/** `status` = HTTP-Status oder null (keine Verbindung); `body` = gelesene JSON-Antwort (oder null). */
export function nachtragAntwort(status: number | null, body: unknown, aktion: NachtragAktion): NachtragErgebnis {
  if (status == null) return { art: 'nochmals', meldung: NOCHMALS };
  const b = (body ?? {}) as { status?: unknown; fehler?: unknown; feld?: unknown; unterschrieben_von?: unknown; unterschrieben_am?: unknown };
  const fehler = typeof b.fehler === 'string' && b.fehler ? b.fehler : null;
  if (status >= 200 && status < 300) {
    if (b.status === 'unterschrieben') {
      return {
        art: 'unterschrieben',
        // «Nicht so» zu einem schon unterschriebenen Nachtrag: nicht so tun, als wäre die Rückmeldung angekommen
        meldung: aktion === 'unterschreiben' ? DANKE_UNTERSCHRIFT : 'Dieser Nachtrag ist bereits unterschrieben.',
        von: typeof b.unterschrieben_von === 'string' ? b.unterschrieben_von : null,
        am: typeof b.unterschrieben_am === 'string' ? b.unterschrieben_am : null,
      };
    }
    if (b.status === 'abgelehnt') return { art: 'abgelehnt', meldung: DANKE_ABLEHNUNG };
    return { art: 'nochmals', meldung: NOCHMALS };
  }
  if (status === 400 && fehler && b.feld) return { art: 'nochmals', meldung: fehler };
  if (status === 404) return { art: 'endgueltig', meldung: fehler ?? 'Dieser Link ist ungültig.' };
  if (status === 409) return { art: 'endgueltig', meldung: fehler ?? 'Der Nachtrag wurde inzwischen geändert. Bitte die Seite neu laden.' };
  if (status === 410) return { art: 'endgueltig', meldung: fehler ?? 'Dieser Link ist abgelaufen. Bitte melden Sie sich beim Absender.' };
  return { art: 'nochmals', meldung: NOCHMALS };
}
