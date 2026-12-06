import { describe, expect, it } from 'vitest';
import { auswertungsMonat, erstelltVersand, fristSpalte, fristTeile, fristVerstrichen, zeile2, type RapportStand } from './regie_liste';

const r = (p: Partial<RapportStand>): RapportStand => ({ status: 'versendet', frist_bis: null, erstellt_am: '2026-11-24T08:00:00', versendet_am: null, bestaetigt_am: null, ...p });
const HEUTE = '2026-12-04';

describe('Regierapporte-Liste (T-30)', () => {
  it('Erstellt · Versand: ohne Versand ein Strich', () => {
    expect(erstelltVersand(r({ erstellt_am: '2026-12-04T09:00:00' }))).toBe('4.12. · —');
    expect(erstelltVersand(r({ versendet_am: '2026-11-27T10:00:00' }))).toBe('24.11. · 27.11.');
  });
  it('Frist: Entwurf ohne Frist, bestätigt mit Datum', () => {
    expect(fristSpalte(r({ status: 'entwurf' }), 'entwurf', HEUTE)).toEqual({ text: '—', warn: null });
    expect(fristSpalte(r({ status: 'bestaetigt', bestaetigt_am: '2026-12-01T10:00:00' }), 'bestaetigt', HEUTE)).toEqual({ text: 'bestätigt 1.12.', warn: null });
  });
  it('Frist beim Kunden: verstrichen rot, heute gelb, sonst Tage', () => {
    expect(fristSpalte(r({ frist_bis: '2026-11-30' }), 'kunde', HEUTE)).toEqual({ text: 'Frist verstrichen · 30.11.', warn: 'rot' });
    expect(fristSpalte(r({ status: 'frist_abgelaufen', frist_bis: '2026-12-10' }), 'kunde', HEUTE).warn).toBe('rot');
    expect(fristSpalte(r({ frist_bis: HEUTE }), 'kunde', HEUTE)).toEqual({ text: 'Frist heute', warn: 'gelb' });
    expect(fristSpalte(r({ frist_bis: '2026-12-06' }), 'kunde', HEUTE)).toEqual({ text: 'noch 2 Tage', warn: null });
  });
  it('offene Rückfrage geht vor der Frist', () => {
    expect(fristSpalte(r({ frist_bis: '2026-11-30' }), 'kunde', HEUTE, '2026-12-04T07:00:00')).toEqual({ text: 'Rückfrage · 4.12.', warn: 'gelb' });
    // Zurück auf Entwurf, Rückfrage noch nicht beantwortet
    expect(fristSpalte(r({ status: 'entwurf' }), 'entwurf', HEUTE, '2026-12-03T07:00:00').warn).toBe('gelb');
  });
  it('Handy-Zeile bleibt wie bisher', () => {
    expect(zeile2(r({ status: 'rueckfrage' }), 'kunde', HEUTE)).toEqual({ text: 'Rückfrage des Kunden', warn: 'gelb' });
    expect(zeile2(r({ versendet_am: '2026-11-27T10:00:00' }), 'kunde', HEUTE)).toEqual({ text: 'verschickt 27.11.', warn: null });
  });
  it('Frist verstrichen nach Status oder Datum, nur beim Kunden (T-35, E-44 c)', () => {
    expect(fristVerstrichen(r({ frist_bis: '2026-11-30' }), HEUTE)).toBe(true);
    expect(fristVerstrichen(r({ status: 'frist_abgelaufen', frist_bis: '2026-12-10' }), HEUTE)).toBe(true);
    expect(fristVerstrichen(r({ frist_bis: HEUTE }), HEUTE)).toBe(false);
    expect(fristVerstrichen(r({ status: 'rueckfrage', frist_bis: '2026-11-30' }), HEUTE)).toBe(false);
    expect(fristVerstrichen(r({ status: 'bestaetigt', frist_bis: '2026-11-30' }), HEUTE)).toBe(false);
  });
  it('Monat wie die Sicht regie_auswertung: Versand, sonst Erstellung', () => {
    expect(auswertungsMonat({ erstellt_am: '2026-11-28T09:00:00', versendet_am: '2026-12-01T10:00:00' })).toBe('2026-12-01');
    expect(auswertungsMonat({ erstellt_am: '2026-11-28T09:00:00', versendet_am: null })).toBe('2026-11-01');
  });
  it('Frist-Text in Wort und Datum geteilt (E-44)', () => {
    expect(fristTeile('Frist verstrichen · 22.11.')).toEqual({ wort: 'Frist verstrichen', datum: '22.11.' });
    expect(fristTeile('Rückfrage · 4.12.')).toEqual({ wort: 'Rückfrage', datum: '4.12.' });
    expect(fristTeile('Frist heute')).toEqual({ wort: 'Frist heute', datum: null });
    expect(fristTeile('bestätigt 1.12.')).toEqual({ wort: 'bestätigt 1.12.', datum: null });
  });
});
