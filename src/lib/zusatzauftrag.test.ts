import { describe, expect, it } from 'vitest';
import { auftragTermin, auftragTitel, auftragUnterzeile, kurzName, listenSchritt, meldungHinweis, standAnzeige } from './zusatzauftrag';

describe('auftragTermin (eine Stelle für Termine in der Tabelle)', () => {
  const heute = '2026-12-04';
  it('heute, Wochentag mit Datum, anderes Jahr, ohne Termin', () => {
    expect(auftragTermin('2026-12-04', null, heute)).toBe('heute');
    expect(auftragTermin('2026-12-07', undefined, heute)).toBe('Mo 7.12.');
    expect(auftragTermin('2026-12-03', null, heute)).toBe('Do 3.12.');
    expect(auftragTermin('2027-01-05', null, heute)).toBe('Di 5.1.2027');
    expect(auftragTermin(null, null, heute)).toBe('ohne Termin');
    expect(auftragTermin('', null, heute)).toBe('ohne Termin');
  });
  it('mehrere Tage (T-25): von – bis, über den Jahreswechsel wie terminText', () => {
    expect(auftragTermin('2026-12-08', '2026-12-11', heute)).toBe('Di 8.12. – Fr 11.12.');
    expect(auftragTermin('2026-12-04', '2026-12-09', heute)).toBe('Fr 4.12. – Mi 9.12.');
    expect(auftragTermin('2026-12-28', '2027-01-08', heute)).toBe('Mo 28.12.2026 – Fr 8.1.2027');
    expect(auftragTermin('2026-12-08', '2026-12-08', heute)).toBe('Di 8.12.');
  });
});

describe('standAnzeige (Spalte «Stand»)', () => {
  it('Nachtrag vor der Unterschrift: Etikett, Balken leer', () => {
    expect(standAnzeige('wartet_unterschrift', 'wartet', true)).toEqual({ text: 'wartet auf Unterschrift', punkt: 'steel', stufe: -1 });
    expect(standAnzeige('wartet_unterschrift', 'entwurf', true).text).toBe('noch nicht gesendet');
    expect(standAnzeige('abgelehnt', 'abgelehnt', true)).toEqual({ text: 'Kunde: nicht so', punkt: 'amber', stufe: -1 });
  });
  it('unterschrieben = bestellt, grün, erste Stufe', () => {
    expect(standAnzeige('bestellt', 'unterschrieben', true)).toEqual({ text: 'unterschrieben', punkt: 'good', stufe: 0 });
    expect(standAnzeige('bestellt', null, true)).toEqual({ text: 'bestellt', punkt: 'amber', stufe: 0 });
  });
  it('fünf Stufen bis bestätigt', () => {
    expect(standAnzeige('gemeldet', null, true).stufe).toBe(1);
    expect(standAnzeige('im_regierapport', null, true).stufe).toBe(2);
    expect(standAnzeige('beim_kunden', null, true)).toEqual({ text: 'Rapport beim Kunden', punkt: 'amber', stufe: 3 });
    expect(standAnzeige('bestaetigt', null, true)).toEqual({ text: 'bestätigt', punkt: 'good', stufe: 4 });
  });
  it('ohne Regie: kein Balken, «erledigt»', () => {
    expect(standAnzeige('bestellt', null, false).stufe).toBeNull();
    expect(standAnzeige('gemeldet', null, false).stufe).toBeNull();
    expect(standAnzeige('erledigt_ohne_regie', null, false)).toEqual({ text: 'erledigt', punkt: 'grau', stufe: null });
    expect(standAnzeige('erledigt_ohne_regie', null, true).text).toBe('erledigt ohne Regie');
  });
});

describe('Spalte «Auftrag»', () => {
  it('Text fett, darunter «Nachtrag · Tätigkeit»', () => {
    expect(auftragTitel('Konsole Ostseite, 3 Felder', 'ergaenzen')).toBe('Konsole Ostseite, 3 Felder');
    expect(auftragUnterzeile('Konsole Ostseite, 3 Felder', 'ergaenzen', true)).toBe('Nachtrag · ergänzen');
  });
  it('ohne Text: die Tätigkeit als Titel, keine doppelte Unterzeile', () => {
    expect(auftragTitel(null, 'versetzen')).toBe('Versetzen');
    expect(auftragTitel('  ', 'teilabbau')).toBe('Teilabbau');
    expect(auftragUnterzeile(null, 'versetzen', false)).toBe('');
    expect(auftragUnterzeile('Ecke Süd', 'versetzen', false)).toBe('versetzen');
  });
});

describe('kurzName (Spalte «Unterschrift»)', () => {
  it('Vorname abgekürzt, Rest bleibt', () => {
    expect(kurzName('Marco Huber')).toBe('M. Huber');
    expect(kurzName('  sandra Gerber Lüthi ')).toBe('S. Gerber Lüthi');
    expect(kurzName('Huber')).toBe('Huber');
  });
});

describe('meldungHinweis (E-25: dieselbe Quelle wie die Handy-Karte)', () => {
  const normal = { datum: '2026-12-03', team: 'Team A1' };
  it('normal gemeldet → ruhiger Hinweis, nicht «keine Meldung», auch wenn ohne_meldung gesetzt ist', () => {
    expect(meldungHinweis('bestellt', true, normal)).toEqual({
      text: 'normal gemeldet 3.12.', titel: 'Team A1 hat am 3.12. hier gemeldet — ohne Überstunden', warn: false,
    });
    expect(meldungHinweis('bestellt', false, normal)?.warn).toBe(false);
  });
  it('«keine Meldung» nur, wenn wirklich keine Meldung da ist', () => {
    expect(meldungHinweis('bestellt', true, undefined)).toEqual({ text: 'keine Meldung', titel: 'Geplanter Tag vorbei, noch keine Meldung vom Team', warn: true });
    expect(meldungHinweis('bestellt', true, null, true)?.titel).toBe('Geplante Tage vorbei, noch keine Meldung vom Team');
    expect(meldungHinweis('bestellt', false, undefined)).toBeNull();
  });
  it('E-28: solange die Meldungen nicht geladen sind, gar kein Hinweis (weder «keine Meldung» noch «normal gemeldet»)', () => {
    expect(meldungHinweis('bestellt', true, undefined, false, false)).toBeNull();
    expect(meldungHinweis('bestellt', false, normal, false, false)).toBeNull();
    expect(meldungHinweis('bestellt', true, undefined, false, true)?.text).toBe('keine Meldung');
  });
  it('normale Meldung zählt nur bei «bestellt» (bei «gemeldet» steht die Überstunden-Meldung schon im Stand)', () => {
    expect(meldungHinweis('gemeldet', false, normal)).toBeNull();
  });
});

describe('listenSchritt (E-27: Pfeiltasten in den Auswahllisten)', () => {
  it('runter/hoch mit Umlauf', () => {
    expect(listenSchritt('ArrowDown', -1, 3)).toBe(0);
    expect(listenSchritt('ArrowDown', 0, 3)).toBe(1);
    expect(listenSchritt('ArrowDown', 2, 3)).toBe(0);
    expect(listenSchritt('ArrowUp', -1, 3)).toBe(2);
    expect(listenSchritt('ArrowUp', 0, 3)).toBe(2);
  });
  it('Pos1/Ende, fremde Tasten und leere Liste', () => {
    expect(listenSchritt('Home', 2, 3)).toBe(0);
    expect(listenSchritt('End', 0, 3)).toBe(2);
    expect(listenSchritt('a', 0, 3)).toBeNull();
    expect(listenSchritt('ArrowDown', -1, 0)).toBeNull();
  });
});
