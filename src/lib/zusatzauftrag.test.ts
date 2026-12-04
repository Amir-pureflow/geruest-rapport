import { describe, expect, it } from 'vitest';
import { auftragTermin, auftragTitel, auftragUnterzeile, kurzName, standAnzeige } from './zusatzauftrag';

describe('auftragTermin (eine Stelle für Termine in der Tabelle)', () => {
  const heute = '2026-12-04';
  it('heute, Wochentag mit Datum, anderes Jahr, ohne Termin', () => {
    expect(auftragTermin('2026-12-04', heute)).toBe('heute');
    expect(auftragTermin('2026-12-07', heute)).toBe('Mo 7.12.');
    expect(auftragTermin('2026-12-03', heute)).toBe('Do 3.12.');
    expect(auftragTermin('2027-01-05', heute)).toBe('Di 5.1.2027');
    expect(auftragTermin(null, heute)).toBe('ohne Termin');
    expect(auftragTermin('', heute)).toBe('ohne Termin');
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
