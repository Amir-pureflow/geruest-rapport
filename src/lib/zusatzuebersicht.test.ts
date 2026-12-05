import { describe, expect, it } from 'vitest';
import { fristAbgelaufen, naechsteSchritte, regieKachel, regieZustand, stufenZaehlen, zusatzUebersicht, type AuftragStand, type RapportZeile } from './zusatzuebersicht';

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

const rapport = (teil: Partial<RapportZeile> & { id: string; status: string }): RapportZeile => ({ betrag_rappen: 1000, frist_bis: null, ...teil });

describe('Stufen (Entscheid Lead E-3: dieselben Zahlen wie Kachel und Regie-Liste)', () => {
  it('Offen = Aufträge ohne Rapport + Entwürfe; Beim Kunden und Bestätigt = Rapporte', () => {
    const n = stufenZaehlen(
      [
        auftrag({ id: 'a', stand: 'bestellt' }),
        auftrag({ id: 'b', stand: 'gemeldet' }),
        auftrag({ id: 'c', stand: 'im_regierapport', regierapport_id: 'rc' }), // zählt über den Entwurf rc
        auftrag({ id: 'd', stand: 'beim_kunden', regierapport_id: 'rd' }), // zählt über rd
        auftrag({ id: 'e', stand: 'bestaetigt', regierapport_id: 're' }),
        auftrag({ id: 'g', stand: 'erledigt_ohne_regie' }), // zählt nirgends
      ],
      [
        rapport({ id: 'rc', status: 'entwurf', zusatzauftrag_id: 'c' }),
        rapport({ id: 'x', status: 'entwurf' }), // Entwurf ohne Auftrag
        rapport({ id: 'rd', status: 'versendet', zusatzauftrag_id: 'd' }),
        rapport({ id: 'y', status: 'rueckfrage' }),
        rapport({ id: 'z', status: 'frist_abgelaufen' }),
        rapport({ id: 're', status: 'bestaetigt', zusatzauftrag_id: 'e' }),
      ],
    );
    expect(n).toEqual({ offen: 4, beim_kunden: 3, bestaetigt: 1, offenAuftraege: 2, wartetUnterschrift: 0 });
  });

  it('«Beim Kunden» der Karte = Anzahl der Kachel', () => {
    const rapporte = [rapport({ id: '1', status: 'versendet' }), rapport({ id: '2', status: 'rueckfrage' }), rapport({ id: '3', status: 'frist_abgelaufen' }), rapport({ id: '4', status: 'entwurf' })];
    expect(stufenZaehlen([], rapporte).beim_kunden).toBe(regieKachel(rapporte, HEUTE).anzahl);
  });

  it('ohne Aufträge und Rapporte alles 0', () => {
    expect(stufenZaehlen([], [])).toEqual({ offen: 0, beim_kunden: 0, bestaetigt: 0, offenAuftraege: 0, wartetUnterschrift: 0 });
  });
});

describe('Anzeige bei Fehlern (Einwand E-2)', () => {
  it('Platzhalter, Daten, alter Stand mit Hinweis, Fehler', () => {
    expect(regieZustand(false, '')).toBe('laedt');
    expect(regieZustand(true, '')).toBe('daten');
    expect(regieZustand(true, 'Netzwerkfehler')).toBe('veraltet');
    expect(regieZustand(false, 'Netzwerkfehler')).toBe('fehler');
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
  const rapporte: RapportZeile[] = [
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
  const rv: RapportZeile = { id: 'rv', status: 'versendet', betrag_rappen: 1000, frist_bis: '2026-11-25', zusatzauftrag_id: 'frist' };
  const fristen: RapportZeile[] = [{ id: 'rl', status: 'versendet', betrag_rappen: 1000, frist_bis: '2026-12-20', zusatzauftrag_id: 'k' }];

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
    expect(u.stufen).toEqual({ offen: 0, beim_kunden: 1, bestaetigt: 0, offenAuftraege: 0, wartetUnterschrift: 0 });
    expect(u.schritte.map((s) => s.text)).toEqual(['Frist abgelaufen — beim Kunden nachfragen']);
  });
});

describe('Regierapporte ohne Zusatzauftrag (Entscheid Lead 03.12.2026: jeder Hinweis der Kachel hat eine Zeile)', () => {
  const ohne = (teil: Partial<RapportZeile> & { id: string; status: string }): RapportZeile => ({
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

  it('Entwurf ohne Auftrag → «Rapport senden», nicht dringend', () => {
    const s = naechsteSchritte([], [ohne({ id: 'e', status: 'entwurf', nummer: 'RR-2026-0036', versendet_am: null })], HEUTE);
    expect(s).toEqual([{ id: 'rapport-e', titel: 'Schulhaus Lorraine', text: 'Regierapport RR-2026-0036 · Rapport senden', zu: '/regie/e', dringend: false }]);
  });

  it('bestätigter Rapport ohne Auftrag: keine Zeile', () => {
    expect(naechsteSchritte([], [ohne({ id: 'b', status: 'bestaetigt' })], HEUTE)).toEqual([]);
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
    expect(u.stufen.beim_kunden).toBe(k.anzahl); // gleiche Zahl in Kachel und Karte (E-3)
  });
});

describe('Nachtrag (T-9, 0063): erst mit Unterschrift freigegeben', () => {
  it('wartet auf die Unterschrift: nicht offen, kein Schritt — nur gezählt', () => {
    const a = [auftrag({ id: 'n1', stand: 'wartet_unterschrift', nachtrag_stand: 'wartet' }), auftrag({ id: 'n2', stand: 'wartet_unterschrift', nachtrag_stand: 'entwurf' })];
    const u = zusatzUebersicht(a, [], HEUTE);
    expect(u.stufen).toEqual({ offen: 0, beim_kunden: 0, bestaetigt: 0, offenAuftraege: 0, wartetUnterschrift: 2 });
    expect(u.schritte).toEqual([]);
  });
  it('unterschrieben: offen fürs Team und Schritt «einplanen» in die Woche des gewünschten Tags', () => {
    const u = zusatzUebersicht([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-12-10' })], [], HEUTE);
    expect(u.stufen.offen).toBe(1);
    expect(u.schritte).toEqual([{ id: 'n1', titel: 'Baustelle n1', text: 'Nachtrag unterschrieben — einplanen', zu: '/planung?woche=2026-12-07', dringend: false }]);
  });
  it('unterschrieben, ohne Tag: diese Woche; Tag vorbei oder gemeldet: kein Schritt mehr', () => {
    expect(naechsteSchritte([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben' })], [], HEUTE)[0].zu).toBe('/planung?woche=2026-11-30');
    expect(naechsteSchritte([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-12-01' })], [], HEUTE)).toEqual([]);
    expect(naechsteSchritte([auftrag({ id: 'n1', stand: 'gemeldet', nachtrag_stand: 'unterschrieben', gemeldet_am: '2026-12-02' })], [], HEUTE)[0].text).toMatch(/Rapport erstellen/);
  });
  it('mehrere Tage (0069): Schritt bis zum letzten Tag, mit Zeitraum; läuft er schon, Woche von heute', () => {
    const vorbeiErster = naechsteSchritte([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-12-01', geplant_bis: '2026-12-08' })], [], HEUTE);
    expect(vorbeiErster[0]).toMatchObject({ text: 'Nachtrag unterschrieben — einplanen · 1.12.–8.12.', zu: '/planung?woche=2026-11-30' });
    const spaeter = naechsteSchritte([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-12-07', geplant_bis: '2026-12-11' })], [], HEUTE);
    expect(spaeter[0].zu).toBe('/planung?woche=2026-12-07');
    expect(naechsteSchritte([auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-11-25', geplant_bis: '2026-12-02' })], [], HEUTE)).toEqual([]);
  });
  it('abgelehnt: dringend «Kunde anrufen», zuerst', () => {
    const s = naechsteSchritte([
      auftrag({ id: 'a', stand: 'im_regierapport', regierapport_id: 'r', bestellt_am: '2026-11-01T08:00:00Z' }),
      auftrag({ id: 'n1', stand: 'abgelehnt', nachtrag_stand: 'abgelehnt' }),
    ], [], HEUTE);
    expect(s[0]).toEqual({ id: 'n1', titel: 'Baustelle n1', text: 'Nachtrag abgelehnt — Kunde anrufen', zu: '/zusatzauftrag?auftrag=n1', dringend: true });
  });
  it('ohne Nachtrag (bestellt, nachtrag_stand null): wie bisher kein Schritt', () => {
    expect(naechsteSchritte([auftrag({ id: 'a', stand: 'bestellt', nachtrag_stand: null })], [], HEUTE)).toEqual([]);
  });
});

describe('brauchtDich (Leitstand, T-27)', () => {
  it('Fristen und Rückfragen direkt von den Rapporten, Nachträge aus den Aufträgen; rot zuerst', async () => {
    const { brauchtDich } = await import('./zusatzuebersicht');
    const liste = brauchtDich(
      [
        auftrag({ id: 'n1', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-12-07', geplant_bis: '2026-12-09', baustelle_bezeichnung: 'Ittigen Talmatt', bestellt_am: '2026-11-01T08:00:00Z' }),
        auftrag({ id: 'n2', stand: 'bestellt', nachtrag_stand: 'unterschrieben', geplant_fuer: '2026-11-20' }), // vorbei
        auftrag({ id: 'n3', stand: 'bestellt' }), // kein Nachtrag: das Team ist dran
        auftrag({ id: 'n4', stand: 'abgelehnt', baustelle_bezeichnung: 'Wankdorf' }),
      ],
      [
        rapport({ id: 'r1', status: 'versendet', frist_bis: '2026-12-01', nummer: 'RR-2026-0032', betrag_rappen: 61240, baustelle: { bezeichnung: 'Brünnenpark, Haus B', konto_nr: '1' }, versendet_am: '2026-11-10' }),
        rapport({ id: 'r2', status: 'versendet', frist_bis: '2026-12-10' }), // Frist läuft noch
        rapport({ id: 'r3', status: 'rueckfrage', nummer: 'RR-7' }),
      ],
      HEUTE,
    );
    expect(liste.map((b) => b.id)).toEqual(expect.arrayContaining(['rapport-r1', 'rapport-r3', 'n4', 'n1']));
    expect(liste).toHaveLength(4);
    expect(liste[liste.length - 1].id).toBe('n1');
    expect(liste.slice(0, 3).every((b) => b.dringend)).toBe(true);
    const r1 = liste.find((b) => b.id === 'rapport-r1')!;
    expect(r1).toMatchObject({ titel: 'Frist abgelaufen: RR-2026-0032', unter: "Brünnenpark, Haus B · Fr. 612.40", aktion: 'Kunde nachfragen', zu: '/regie/r1' });
    expect(liste.find((b) => b.id === 'n1')).toMatchObject({ titel: 'Nachtrag unterschrieben', aktion: 'Einplanen', zu: '/planung?woche=2026-12-07' });
    expect(liste.find((b) => b.id === 'n1')!.unter).toMatch(/^Ittigen Talmatt · 7\.12\.–9\.12\.$/);
  });

  it('Frist-Zahl stimmt mit der Zahlenleiste überein', async () => {
    const { brauchtDich } = await import('./zusatzuebersicht');
    const rapporte = [rapport({ id: 'a', status: 'frist_abgelaufen' }), rapport({ id: 'b', status: 'versendet', frist_bis: '2026-11-01' })];
    expect(brauchtDich([], rapporte, HEUTE).length).toBe(regieKachel(rapporte, HEUTE).fristAbgelaufen);
  });
});
