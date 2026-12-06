import { describe, expect, it } from 'vitest';
import { sekretariatKarten, standPille, tabellenSatz } from './sekretariat';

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
