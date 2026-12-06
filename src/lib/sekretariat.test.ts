import { describe, expect, it } from 'vitest';
import { nameTrifft, PRO_SEITE, seiteBegrenzen, seitenAnzahl, seitenAusschnitt, seitenNummern, seitenText, sekretariatKarten, standPille, tabellenSatz } from './sekretariat';

const basis = { total: 600, ueber: 60, frei: 360, offen: 240, personen: 3, aktive: 5, monat: false };
const karte = (z: Partial<typeof basis>, id: string) => sekretariatKarten({ ...basis, ...z }).find((k) => k.id === id)!;

describe('sekretariatKarten (T-53)', () => {
  it('vier Karten in der Reihenfolge der Kacheln, Zahlen mit kleiner Einheit', () => {
    const k = sekretariatKarten(basis);
    expect(k.map((x) => x.titel)).toEqual(['Stunden', 'Überstunden', 'Freigegeben', 'Offen']);
    expect(k[0].wert).toEqual({ zahl: '10.0', nach: 'h' });
    expect(k[0].kontext).toBe('in der Woche');
    expect(k[0].zusatz?.text).toBe('3 von 5 Mitarbeitenden');
    expect(k[0].ton).toBe('blau');
    expect(k[0].pille).toBeNull();
  });
  it('Monat statt Woche', () => {
    expect(karte({ monat: true }, 'ueber').kontext).toBe('im Monat');
  });
  it('Überstunden bernstein nur, wenn es welche gibt', () => {
    expect(karte({}, 'ueber').ton).toBe('bernstein');
    expect(karte({ ueber: 0 }, 'ueber').ton).toBeNull();
  });
  it('Freigegeben grün mit Handlung nur bei freigegebenen Stunden', () => {
    expect(karte({}, 'frei')).toMatchObject({ ton: 'gruen', aktion: 'Zum Lohn-Excel' });
    expect(karte({ frei: 0 }, 'frei')).toMatchObject({ ton: null, aktion: null });
  });
  it('Offen: Pille offen / erledigt / ohne Stunden nichts', () => {
    expect(karte({}, 'offen')).toMatchObject({ ton: 'bernstein', pille: 'offen', kontext: 'der Bauführer prüft noch' });
    expect(karte({ offen: 0 }, 'offen')).toMatchObject({ ton: 'gruen', pille: 'erledigt', kontext: 'alles freigegeben' });
    expect(karte({ offen: 0, total: 0 }, 'offen')).toMatchObject({ ton: null, pille: null, kontext: 'noch keine Stunden gemeldet' });
  });
  it('kein Rot auf den Karten', () => {
    for (const k of sekretariatKarten(basis)) {
      expect(k.ton).not.toBe('rot');
      expect(k.aktionFarbe).not.toBe('rot');
    }
  });
});

describe('standPille', () => {
  it('freigegeben, offen, teilweise offen', () => {
    expect(standPille({ frei: 60, offen: 0 })).toEqual({ text: 'freigegeben', art: 'frei' });
    expect(standPille({ frei: 0, offen: 60 })).toEqual({ text: 'offen', art: 'offen' });
    expect(standPille({ frei: 60, offen: 90 })).toEqual({ text: '1.5 h offen', art: 'teil' });
  });
});

describe('tabellenSatz', () => {
  it('wie im Leitstand «N von M freigegeben»', () => {
    expect(tabellenSatz(360, 600)).toBe('6.0 von 10.0 h freigegeben');
    expect(tabellenSatz(0, 0)).toBe('Noch keine Stunden in diesem Zeitraum');
  });
});

describe('Seiten der Tabelle', () => {
  const liste = Array.from({ length: 70 }, (_, i) => i + 1);
  it('20 Zeilen je Seite, 70 Leute = 4 Seiten', () => {
    expect(PRO_SEITE).toBe(20);
    expect(seitenAnzahl(70)).toBe(4);
    expect(seitenAnzahl(0)).toBe(1);
    expect(seitenAnzahl(20)).toBe(1);
    expect(seitenAusschnitt(liste, 1)).toEqual(liste.slice(0, 20));
    expect(seitenAusschnitt(liste, 4)).toEqual(liste.slice(60, 70));
  });
  it('Seite wird begrenzt (Liste kürzer)', () => {
    expect(seiteBegrenzen(4, 15)).toBe(1);
    expect(seiteBegrenzen(0, 70)).toBe(1);
    expect(seitenAusschnitt(liste, 9)).toEqual(liste.slice(60, 70));
  });
  it('«1–20 von 70»', () => {
    expect(seitenText(1, 70)).toBe('1–20 von 70');
    expect(seitenText(4, 70)).toBe('61–70 von 70');
    expect(seitenText(1, 7)).toBe('1–7 von 7');
    expect(seitenText(1, 0)).toBe('0 von 0');
  });
  it('Seitennummern mit Lücken erst ab 8 Seiten', () => {
    expect(seitenNummern(1, 4)).toEqual([1, 2, 3, 4]);
    expect(seitenNummern(1, 12)).toEqual([1, 2, 3, 4, '…', 12]);
    expect(seitenNummern(6, 12)).toEqual([1, '…', 5, 6, 7, '…', 12]);
    expect(seitenNummern(12, 12)).toEqual([1, '…', 9, 10, 11, 12]);
  });
  it('Name suchen: ohne Gross/Klein und Akzente, alle Wörter', () => {
    expect(nameTrifft('João Gonçalves', 'joao')).toBe(true);
    expect(nameTrifft('Łukasz Kamiński', 'kaminski')).toBe(true);
    expect(nameTrifft('Adrian Roth', 'roth adr')).toBe(true);
    expect(nameTrifft('Adrian Roth', 'rothx')).toBe(false);
    expect(nameTrifft('Adrian Roth', '  ')).toBe(true);
  });
});
