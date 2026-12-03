import { describe, expect, it } from 'vitest';
import { kundenAntwort } from './kundenlink';

// Statuscodes und Texte wie in supabase/functions/bestaetigung/index.ts (POST)
const UEBERARBEITET = 'Dieser Rapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.';
const ABGELAUFEN = 'Dieser Link ist abgelaufen. Bitte melden Sie sich beim Absender, wenn Sie den Regierapport nochmals brauchen.';

describe('kundenAntwort', () => {
  it('bestätigt → fertig, Dank', () => {
    expect(kundenAntwort(200, { status: 'bestaetigt' }, 'bestaetigt')).toEqual({ art: 'fertig', meldung: 'Besten Dank — der Regierapport ist bestätigt.' });
  });

  it('Rückfrage gespeichert → fertig', () => {
    expect(kundenAntwort(200, { status: 'rueckfrage' }, 'rueckfrage')).toEqual({ art: 'fertig', meldung: 'Ihre Rückfrage ist angekommen — wir melden uns.' });
  });

  it('Rückfrage, aber schon bestätigt (Function antwortet idempotent «bestaetigt») → nicht «Rückfrage angekommen»', () => {
    const e = kundenAntwort(200, { status: 'bestaetigt' }, 'rueckfrage');
    expect(e.art).toBe('fertig');
    expect(e.meldung).toBe('Dieser Regierapport wurde bereits bestätigt. Vielen Dank!');
  });

  it('409 überarbeitet → endgültig mit dem Text der Function, kein «nochmals versuchen»', () => {
    expect(kundenAntwort(409, { fehler: UEBERARBEITET }, 'bestaetigt')).toEqual({ art: 'endgueltig', meldung: UEBERARBEITET });
    // Antwort ohne lesbaren Text (Gateway): eigener Satz, auch endgültig
    expect(kundenAntwort(409, null, 'bestaetigt')).toEqual({ art: 'endgueltig', meldung: 'Dieser Regierapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.' });
  });

  it('410 abgelaufen → endgültig', () => {
    expect(kundenAntwort(410, { fehler: ABGELAUFEN }, 'rueckfrage')).toEqual({ art: 'endgueltig', meldung: ABGELAUFEN });
    expect(kundenAntwort(410, null, 'rueckfrage')).toEqual({ art: 'endgueltig', meldung: 'Dieser Link ist abgelaufen. Bitte melden Sie sich beim Absender.' });
  });

  it('404 ungültig → endgültig', () => {
    expect(kundenAntwort(404, { fehler: 'Dieser Link ist ungültig.' }, 'bestaetigt').art).toBe('endgueltig');
  });

  it('keine Verbindung, 500, 400 oder 200 ohne Stand → nochmals versuchen', () => {
    for (const [s, b] of [[null, null], [500, { fehler: 'x' }], [400, { fehler: 'token fehlt' }], [200, {}]] as const) {
      expect(kundenAntwort(s, b, 'bestaetigt').art).toBe('nochmals');
    }
  });
});
