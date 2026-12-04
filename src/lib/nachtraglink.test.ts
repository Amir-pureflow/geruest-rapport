import { describe, expect, it } from 'vitest';
import { DANKE_ABLEHNUNG, DANKE_UNTERSCHRIFT, nachtragAntwort } from './nachtraglink';

describe('nachtragAntwort (Kundenlink /n/:token)', () => {
  it('unterschrieben: Dank, Name und Zeit vom Server', () => {
    expect(nachtragAntwort(200, { status: 'unterschrieben', unterschrieben_von: 'Marco Huber', unterschrieben_am: '2026-12-03T13:32:00Z' }, 'unterschreiben'))
      .toEqual({ art: 'unterschrieben', meldung: DANKE_UNTERSCHRIFT, von: 'Marco Huber', am: '2026-12-03T13:32:00Z' });
  });
  it('«Nicht so» zu einem schon unterschriebenen Nachtrag: kein «Rückmeldung angekommen»', () => {
    const e = nachtragAntwort(200, { status: 'unterschrieben', unterschrieben_von: 'Marco Huber' }, 'ablehnen');
    expect(e.art).toBe('unterschrieben');
    expect(e.meldung).toMatch(/bereits unterschrieben/);
  });
  it('abgelehnt', () => {
    expect(nachtragAntwort(200, { status: 'abgelehnt' }, 'ablehnen')).toEqual({ art: 'abgelehnt', meldung: DANKE_ABLEHNUNG });
  });
  it('200 ohne bekannten Stand: nicht als gespeichert ausgeben', () => {
    expect(nachtragAntwort(200, {}, 'unterschreiben').art).toBe('nochmals');
  });
  it('400 mit Feld: der Satz des Servers; ohne Netz: nochmals', () => {
    expect(nachtragAntwort(400, { fehler: 'Bitte den Namen in Druckschrift eintragen.', feld: 'name' }, 'unterschreiben'))
      .toEqual({ art: 'nochmals', meldung: 'Bitte den Namen in Druckschrift eintragen.' });
    expect(nachtragAntwort(null, null, 'unterschreiben').art).toBe('nochmals');
    expect(nachtragAntwort(500, { fehler: 'x' }, 'unterschreiben').art).toBe('nochmals');
  });
  it('404, 409, 410 sind endgültig — mit dem Satz des Servers', () => {
    expect(nachtragAntwort(404, null, 'unterschreiben')).toEqual({ art: 'endgueltig', meldung: 'Dieser Link ist ungültig.' });
    expect(nachtragAntwort(409, { fehler: 'Geändert.' }, 'unterschreiben')).toEqual({ art: 'endgueltig', meldung: 'Geändert.' });
    expect(nachtragAntwort(410, null, 'ablehnen').art).toBe('endgueltig');
  });
});
