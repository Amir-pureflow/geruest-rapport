import { describe, expect, it } from 'vitest';
import { fristAbgelaufen, naechsteSchritte, regieKachel, stufeVon, stufenZaehlen, zusatzUebersicht, type AuftragStand, type RapportBeimKunden } from './zusatzuebersicht';

const HEUTE = '2026-12-03';

function auftrag(teil: Partial<AuftragStand> & { id: string; stand: string }): AuftragStand {
  return {
    bestellt_am: '2026-11-20T08:00:00Z',
    taetigkeit: 'versetzen',
    baustelle_bezeichnung: `Baustelle ${teil.id}`,
    konto_nr: '903673',
    kunde_name: 'Kunde AG',
    gemeldet_am: null,
    regierapport_id: null,
    regierapport_status: null,
    ...teil,
  };
}

describe('Stufen der Zusatzaufträge', () => {
  it('fasst die fünf Stände zu drei Stufen zusammen, «erledigt ohne Regie» zählt nirgends', () => {
    expect(stufeVon('bestellt')).toBe('offen');
    expect(stufeVon('gemeldet')).toBe('offen');
    expect(stufeVon('im_regierapport')).toBe('offen');
    expect(stufeVon('beim_kunden')).toBe('beim_kunden');
    expect(stufeVon('bestaetigt')).toBe('bestaetigt');
    expect(stufeVon('erledigt_ohne_regie')).toBeNull();
  });

  it('zählt je Stufe', () => {
    const n = stufenZaehlen([
      auftrag({ id: 'a', stand: 'bestellt' }),
      auftrag({ id: 'b', stand: 'gemeldet' }),
      auftrag({ id: 'c', stand: 'im_regierapport' }),
      auftrag({ id: 'd', stand: 'beim_kunden' }),
      auftrag({ id: 'e', stand: 'bestaetigt' }),
      auftrag({ id: 'f', stand: 'bestaetigt' }),
      auftrag({ id: 'g', stand: 'erledigt_ohne_regie' }),
    ]);
    expect(n).toEqual({ offen: 3, beim_kunden: 1, bestaetigt: 2 });
  });

  it('ohne Aufträge alles 0', () => {
    expect(stufenZaehlen([])).toEqual({ offen: 0, beim_kunden: 0, bestaetigt: 0 });
  });
});

describe('Frist abgelaufen', () => {
  it('Stand der Datenbank oder versendet mit Frist vor heute', () => {
    expect(fristAbgelaufen('frist_abgelaufen', null, HEUTE)).toBe(true);
    expect(fristAbgelaufen('versendet', '2026-12-02', HEUTE)).toBe(true);
    expect(fristAbgelaufen('versendet', HEUTE, HEUTE)).toBe(false); // am letzten Tag noch nicht
    expect(fristAbgelaufen('versendet', null, HEUTE)).toBe(false);
    expect(fristAbgelaufen('rueckfrage', '2026-11-01', HEUTE)).toBe(false); // Rückfrage ist ein eigener Schritt
  });
});

describe('Kachel «Regie»', () => {
  const rapporte: RapportBeimKunden[] = [
    { id: 'r1', status: 'versendet', betrag_rappen: 150000, frist_bis: '2026-12-10' },
    { id: 'r2', status: 'versendet', betrag_rappen: 121960, frist_bis: '2026-11-30' },
    { id: 'r3', status: 'rueckfrage', betrag_rappen: null, frist_bis: null },
    { id: 'r4', status: 'frist_abgelaufen', betrag_rappen: 5000, frist_bis: '2026-11-01' },
    { id: 'r5', status: 'bestaetigt', betrag_rappen: 99900, frist_bis: null },
    { id: 'r6', status: 'entwurf', betrag_rappen: 1000, frist_bis: null },
  ];
  it('Betrag und Zahl nur der Rapporte beim Kunden, Fristen gezählt', () => {
    expect(regieKachel(rapporte, HEUTE)).toEqual({ anzahl: 4, rappen: 276960, fristAbgelaufen: 2 });
  });
  it('leer = 0', () => {
    expect(regieKachel([], HEUTE)).toEqual({ anzahl: 0, rappen: 0, fristAbgelaufen: 0 });
  });
});

describe('Nächste Schritte', () => {
  // Rapporte beim Kunden, die zu den Aufträgen unten gehören — liefern nur die Fristen, keine eigenen Zeilen
  const rv: RapportBeimKunden = { id: 'rv', status: 'versendet', betrag_rappen: 1000, frist_bis: '2026-11-25', zusatzauftrag_id: 'frist' };
  const fristen: RapportBeimKunden[] = [{ id: 'rl', status: 'versendet', betrag_rappen: 1000, frist_bis: '2026-12-20', zusatzauftrag_id: 'k' }];

  it('je Stand der richtige Satz und der richtige Ort', () => {
    const s = naechsteSchritte([
      auftrag({ id: 'frist', stand: 'beim_kunden', regierapport_id: 'rv', regierapport_status: 'versendet', bestellt_am: '2026-11-25T08:00:00Z' }),
      auftrag({ id: 'rf', stand: 'beim_kunden', regierapport_id: 'rr', regierapport_status: 'rueckfrage', bestellt_am: '2026-11-26T08:00:00Z' }),
      auftrag({ id: 'gem', stand: 'gemeldet', taetigkeit: 'teilabbau', gemeldet_am: '2026-12-01', bestellt_am: '2026-11-10T08:00:00Z' }),
    ], [...fristen, rv], HEUTE);
    expect(s).toEqual([
      { id: 'frist', titel: 'Baustelle frist', text: 'Frist abgelaufen — beim Kunden nachfragen', zu: '/regie/rv', dringend: true },
      { id: 'rf', titel: 'Baustelle rf', text: 'Rückfrage des Kunden — beantworten', zu: '/regie/rr', dringend: true },
      { id: 'gem', titel: 'Baustelle gem', text: 'Teilabbau — Rapport erstellen', zu: '/cockpit?woche=2026-12-01&tag=2026-12-01', dringend: false },
    ]);
  });

  it('Entwurf → «Rapport senden»; kleine Tätigkeit wird gross geschrieben', () => {
    const s = naechsteSchritte([
      auftrag({ id: 'e', stand: 'im_regierapport', regierapport_id: 'x', regierapport_status: 'entwurf' }),
      auftrag({ id: 'g', stand: 'gemeldet', taetigkeit: 'versetzen', gemeldet_am: '2026-12-02', bestellt_am: '2026-11-21T08:00:00Z' }),
    ], fristen, HEUTE);
    expect(s.map((x) => x.text)).toEqual(['Rapport senden', 'Versetzen — Rapport erstellen']);
    expect(s[0].zu).toBe('/regie/x');
  });

  it('nichts zu tun: bestellt, beim Kunden mit laufender Frist, bestätigt, erledigt ohne Regie', () => {
    expect(naechsteSchritte([
      auftrag({ id: 'b', stand: 'bestellt' }),
      auftrag({ id: 'k', stand: 'beim_kunden', regierapport_id: 'rl', regierapport_status: 'versendet' }),
      auftrag({ id: 'ok', stand: 'bestaetigt', regierapport_id: 'y', regierapport_status: 'bestaetigt' }),
      auftrag({ id: 'eo', stand: 'erledigt_ohne_regie' }),
    ], fristen, HEUTE)).toEqual([]);
  });

  it('Fristen und Rückfragen zuerst, dann die ältesten — höchstens drei', () => {
    const s = naechsteSchritte([
      auftrag({ id: 'neu', stand: 'im_regierapport', regierapport_id: 'a', bestellt_am: '2026-11-30T08:00:00Z' }),
      auftrag({ id: 'alt', stand: 'im_regierapport', regierapport_id: 'b', bestellt_am: '2026-11-01T08:00:00Z' }),
      auftrag({ id: 'mittel', stand: 'im_regierapport', regierapport_id: 'c', bestellt_am: '2026-11-15T08:00:00Z' }),
      auftrag({ id: 'dringend', stand: 'beim_kunden', regierapport_id: 'd', regierapport_status: 'frist_abgelaufen', bestellt_am: '2026-12-01T08:00:00Z' }),
    ], fristen, HEUTE);
    expect(s.map((x) => x.id)).toEqual(['dringend', 'alt', 'mittel']);
  });

  it('Titel: Baustelle, sonst Kunde, sonst Konto-Nr.', () => {
    const s = naechsteSchritte([
      auftrag({ id: '1', stand: 'im_regierapport', baustelle_bezeichnung: null, bestellt_am: '2026-11-01T08:00:00Z' }),
      auftrag({ id: '2', stand: 'im_regierapport', baustelle_bezeichnung: null, kunde_name: null, bestellt_am: '2026-11-02T08:00:00Z' }),
    ], fristen, HEUTE);
    expect(s.map((x) => x.titel)).toEqual(['Kunde AG', '903673']);
  });
});

describe('Übersicht', () => {
  it('nimmt die Fristen aus den Rapporten beim Kunden', () => {
    const u = zusatzUebersicht(
      [auftrag({ id: 'a', stand: 'beim_kunden', regierapport_id: 'r1', regierapport_status: 'versendet' })],
      [{ id: 'r1', status: 'versendet', betrag_rappen: 100, frist_bis: '2026-12-01' }],
      HEUTE,
    );
    expect(u.stufen).toEqual({ offen: 0, beim_kunden: 1, bestaetigt: 0 });
    expect(u.schritte.map((s) => s.text)).toEqual(['Frist abgelaufen — beim Kunden nachfragen']);
  });
});

describe('Regierapporte ohne Zusatzauftrag (Entscheid Lead 03.12.2026: jeder Hinweis der Kachel hat eine Zeile)', () => {
  const ohne = (teil: Partial<RapportBeimKunden> & { id: string; status: string }): RapportBeimKunden => ({
    betrag_rappen: 50000, frist_bis: null, nummer: 'RR-2026-0012', zusatzauftrag_id: null,
    versendet_am: '2026-11-20T08:00:00Z', erstellt_am: '2026-11-19T08:00:00Z',
    baustelle: { bezeichnung: 'Schulhaus Lorraine', konto_nr: '903091' }, ...teil,
  });

  it('Frist abgelaufen und Rückfrage erscheinen mit Nummer und führen zum Rapport', () => {
    const s = naechsteSchritte([], [
      ohne({ id: 'f', status: 'frist_abgelaufen' }),
      ohne({ id: 'r', status: 'rueckfrage', nummer: 'RR-2026-0013', versendet_am: '2026-11-21T08:00:00Z' }),
      ohne({ id: 'v', status: 'versendet', frist_bis: '2026-11-30', nummer: null, baustelle: null, versendet_am: '2026-11-22T08:00:00Z' }),
    ], HEUTE);
    expect(s).toEqual([
      { id: 'rapport-f', titel: 'Schulhaus Lorraine', text: 'Regierapport RR-2026-0012 · Frist abgelaufen — beim Kunden nachfragen', zu: '/regie/f', dringend: true },
      { id: 'rapport-r', titel: 'Schulhaus Lorraine', text: 'Regierapport RR-2026-0013 · Rückfrage des Kunden — beantworten', zu: '/regie/r', dringend: true },
      { id: 'rapport-v', titel: 'Baustelle', text: 'Regierapport · Frist abgelaufen — beim Kunden nachfragen', zu: '/regie/v', dringend: true },
    ]);
  });

  it('laufende Frist ohne Auftrag: keine Zeile', () => {
    expect(naechsteSchritte([], [ohne({ id: 'x', status: 'versendet', frist_bis: '2026-12-10' })], HEUTE)).toEqual([]);
  });

  it('Rapport eines gezeigten Auftrags erscheint nur einmal (beim Auftrag)', () => {
    const s = naechsteSchritte(
      [auftrag({ id: 'a', stand: 'beim_kunden', regierapport_id: 'r1', regierapport_status: 'rueckfrage' })],
      [ohne({ id: 'r1', status: 'rueckfrage', zusatzauftrag_id: 'a' })],
      HEUTE,
    );
    expect(s.map((x) => x.id)).toEqual(['a']);
  });

  it('Auftrag älter als der Zeitraum (nicht geladen): der Rapport bekommt trotzdem seine Zeile', () => {
    const s = naechsteSchritte([], [ohne({ id: 'alt', status: 'frist_abgelaufen', zusatzauftrag_id: 'ausserhalb' })], HEUTE);
    expect(s.map((x) => x.id)).toEqual(['rapport-alt']);
  });

  it('dringende Rapporte und Aufträge gemeinsam nach Alter, vor allem Nicht-Dringenden', () => {
    const s = naechsteSchritte(
      [
        auftrag({ id: 'entwurf', stand: 'im_regierapport', regierapport_id: 'e', bestellt_am: '2026-10-01T08:00:00Z' }),
        auftrag({ id: 'rf', stand: 'beim_kunden', regierapport_id: 'q', regierapport_status: 'rueckfrage', bestellt_am: '2026-11-25T08:00:00Z' }),
      ],
      [ohne({ id: 'f', status: 'frist_abgelaufen', versendet_am: '2026-11-10T08:00:00Z' })],
      HEUTE,
    );
    expect(s.map((x) => x.id)).toEqual(['rapport-f', 'rf', 'entwurf']);
  });

  it('jeder Hinweis der Kachel hat eine Zeile in der Karte (bis drei)', () => {
    const rapporte = [ohne({ id: 'f1', status: 'frist_abgelaufen' }), ohne({ id: 'f2', status: 'versendet', frist_bis: '2026-12-01' })];
    const k = regieKachel(rapporte, HEUTE);
    const u = zusatzUebersicht([], rapporte, HEUTE);
    expect(k.fristAbgelaufen).toBe(2);
    expect(u.schritte.filter((s) => s.text.includes('Frist abgelaufen'))).toHaveLength(2);
    expect(u.stufen).toEqual({ offen: 0, beim_kunden: 0, bestaetigt: 0 }); // Stufen zählen nur Zusatzaufträge
  });
});
