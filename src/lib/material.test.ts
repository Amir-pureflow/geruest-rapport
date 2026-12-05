import { describe, expect, it } from 'vitest';
import {
  abhakenLokal, adresseZeile, alphabetisch, bestellZeit, betreff, boardSpalten, handyStartTag, handyTage, tagTitel, zusammenfassung, favoritEinfuegen, favoritenSortieren, fehlerDeuten, fortschritt, mailLink,
  mitWarteschlange, nachTagUndBaustelle, positionenBereinigen, positionText, stand, tagKurz, tagWahl, tagWort, teilenText,
  verschieben, whatsappLink, zurueckziehbar, type Materialliste,
} from './material';
import { erzeugeDemoMaterial, DEMO_FAVORITEN } from './demo_material';
import { erzeugeDemoBetrieb } from './demo';

const B = { id: 'b1', konto_nr: '903673', bezeichnung: 'Fassade Monbijoustrasse', strasse: 'Monbijoustrasse 55', plz: '3007', ort: 'Bern' };

function liste(x: Partial<Materialliste> = {}): Materialliste {
  return {
    id: 'l1', baustelle_id: 'b1', team_id: 't1', tag: '2026-12-08', bemerkung: null, erledigt_am: null,
    baustelle: B, team: { bezeichnung: 'Team 3' }, erstellt_am: '2026-12-07T15:00:00Z',
    positionen: [
      { id: 'p1', bezeichnung: 'Rahmen 2.0 m', menge: '20', erledigt: false },
      { id: 'p2', bezeichnung: 'Gerüstnetz', menge: '2 Rollen', erledigt: false },
      { id: 'p3', bezeichnung: 'Bordbretter', menge: null, erledigt: true },
    ],
    ...x,
  };
}

describe('Tage', () => {
  it('Montag: heute und morgen', () => {
    expect(tagWahl(new Date(2026, 11, 7, 9))).toEqual([{ tag: '2026-12-07', wort: 'Heute' }, { tag: '2026-12-08', wort: 'Morgen' }]);
  });
  it('Freitag: heute und Montag', () => {
    expect(tagWahl(new Date(2026, 11, 4, 9))).toEqual([{ tag: '2026-12-04', wort: 'Heute' }, { tag: '2026-12-07', wort: 'Montag' }]);
  });
  it('Samstag: nur der nächste Arbeitstag', () => {
    expect(tagWahl(new Date(2026, 11, 5, 9))).toEqual([{ tag: '2026-12-07', wort: 'Montag' }]);
  });
  it('vor Weihnachten: Feiertage übersprungen', () => {
    expect(tagWahl(new Date(2026, 11, 24, 9))[1]).toEqual({ tag: '2026-12-28', wort: 'Montag' });
  });
  it('Wörter und kurze Daten', () => {
    const h = new Date(2026, 11, 7, 9);
    expect(tagWort('2026-12-07', h)).toBe('Heute');
    expect(tagWort('2026-12-08', h)).toBe('Morgen');
    expect(tagWort('2026-12-06', h)).toBe('Gestern');
    expect(tagWort('2026-12-10', h)).toBe('Do 10.12.');
    expect(tagKurz('2026-12-08')).toBe('Di 8.12.');
  });
});

describe('Positionen', () => {
  it('bereinigen: Leerraum, leere Zeilen weg, Länge begrenzt', () => {
    expect(positionenBereinigen([
      { id: 'a', bezeichnung: '  Rahmen   2.0 m ', menge: ' 20 ' },
      { id: 'b', bezeichnung: '   ', menge: '5' },
      { id: 'c', bezeichnung: 'x'.repeat(200), menge: '' },
    ])).toEqual([
      { id: 'a', bezeichnung: 'Rahmen 2.0 m', menge: '20' },
      { id: 'c', bezeichnung: 'x'.repeat(120), menge: null },
    ]);
  });
  it('leere Liste → null', () => {
    expect(positionenBereinigen([{ id: 'a', bezeichnung: ' ', menge: null }])).toBeNull();
  });
  it('höchstens 80 Positionen', () => {
    const viele = Array.from({ length: 90 }, (_, i) => ({ id: String(i), bezeichnung: `P${i}`, menge: null }));
    expect(positionenBereinigen(viele)).toHaveLength(80);
  });
  it('Favorit: neu hinten, schon da → keine Doppelung', () => {
    const a = favoritEinfuegen([{ id: 'p1', bezeichnung: 'Rahmen 2.0 m', menge: '20' }], 'Belag 3.0 m', () => 'neu');
    expect(a.neu).toBe(true);
    expect(a.liste.map((x) => x.bezeichnung)).toEqual(['Rahmen 2.0 m', 'Belag 3.0 m']);
    const b = favoritEinfuegen(a.liste, '  rahmen 2.0 M ', () => 'nie');
    expect(b).toMatchObject({ neu: false, id: 'p1' });
    expect(b.liste).toHaveLength(2);
  });
  it('Text: Zahl mit ×, sonst wie getippt', () => {
    expect(positionText({ bezeichnung: 'Rahmen', menge: '20' })).toBe('20 × Rahmen');
    expect(positionText({ bezeichnung: 'Rahmen', menge: '2,5' })).toBe('2,5 × Rahmen');
    expect(positionText({ bezeichnung: 'Gerüstnetz', menge: '2 Rollen' })).toBe('2 Rollen Gerüstnetz');
    expect(positionText({ bezeichnung: 'Leiter', menge: null })).toBe('Leiter');
  });
});

describe('Stand', () => {
  it('offen / angefangen / erledigt', () => {
    expect(stand(liste({ positionen: [{ id: 'a', bezeichnung: 'x', menge: null, erledigt: false }] }))).toBe('offen');
    expect(stand(liste())).toBe('angefangen');
    expect(stand(liste({ erledigt_am: '2026-12-08T06:00:00Z' }))).toBe('erledigt');
    expect(fortschritt(liste())).toEqual({ erledigt: 1, total: 3 });
  });
  it('zurückziehen nur, solange nichts abgehakt ist', () => {
    expect(zurueckziehbar(liste())).toBe(false);
    expect(zurueckziehbar(liste({ positionen: [{ id: 'a', bezeichnung: 'x', menge: null, erledigt: false }] }))).toBe(true);
  });
  it('abhaken am Bildschirm rechnet wie material_abhaken', () => {
    const jetzt = '2026-12-08T06:10:00Z';
    const eine = abhakenLokal(liste(), 'p1', true, jetzt);
    expect(eine.erledigt_am).toBeNull();
    expect(eine.positionen[0]).toMatchObject({ erledigt: true, erledigt_am: jetzt });
    const alle = abhakenLokal(eine, 'p2', true, jetzt);
    expect(alle.erledigt_am).toBe(jetzt);
    const wieder = abhakenLokal(alle, 'p3', false, jetzt);
    expect(wieder.erledigt_am).toBeNull();
    const ganz = abhakenLokal(liste(), null, true, jetzt);
    expect(ganz.positionen.every((p) => p.erledigt)).toBe(true);
    expect(ganz.erledigt_am).toBe(jetzt);
    expect(abhakenLokal(ganz, null, false, jetzt).positionen.some((p) => p.erledigt)).toBe(false);
  });
});

describe('Lager: nach Tag und Baustelle', () => {
  const l = (id: string, tag: string, b: string, nr: string, am: string) =>
    liste({ id, tag, baustelle_id: b, baustelle: { id: b, konto_nr: nr, bezeichnung: b }, erstellt_am: am });
  const alle = [
    l('a', '2026-12-08', 'B2', '903700', '2026-12-07T10:00:00Z'),
    l('b', '2026-12-07', 'B1', '903673', '2026-12-07T06:00:00Z'),
    l('c', '2026-12-08', 'B1', '903673', '2026-12-07T09:00:00Z'),
    l('d', '2026-12-08', 'B2', '903700', '2026-12-07T08:00:00Z'),
  ];
  it('offen: frühester Tag zuerst, Konto-Nr. aufsteigend, Eingang', () => {
    const g = nachTagUndBaustelle(alle);
    expect(g.map((x) => x.tag)).toEqual(['2026-12-07', '2026-12-08']);
    expect(g[1].baustellen.map((b) => b.baustelle?.konto_nr)).toEqual(['903673', '903700']);
    expect(g[1].baustellen[1].listen.map((x) => x.id)).toEqual(['d', 'a']);
  });
  it('erledigt: neuester Tag zuerst', () => {
    expect(nachTagUndBaustelle(alle, 'ab').map((x) => x.tag)).toEqual(['2026-12-08', '2026-12-07']);
  });
});

describe('Teilen', () => {
  it('Text mit Kopf, Baustelle, Adresse, Haken und Bemerkung — deutsch', () => {
    expect(teilenText(liste({ bemerkung: 'Abholung 6:30' }))).toBe([
      'Material für Di 8.12. — Team 3',
      '903673 Fassade Monbijoustrasse',
      'Monbijoustrasse 55, 3007 Bern',
      '',
      '☐ 20 × Rahmen 2.0 m',
      '☐ 2 Rollen Gerüstnetz',
      '☑ Bordbretter',
      '',
      'Bemerkung: Abholung 6:30',
    ].join('\n'));
  });
  it('ohne Adresse keine leere Zeile zu viel', () => {
    const t = teilenText(liste({ baustelle: { id: 'b1', konto_nr: '903673', bezeichnung: 'X' } }));
    expect(t.startsWith('Material für Di 8.12. — Team 3\n903673 X\n\n☐')).toBe(true);
  });
  it('Mail- und WhatsApp-Link sind kodiert', () => {
    expect(betreff(liste())).toBe('Material Di 8.12. — 903673 Fassade Monbijoustrasse');
    expect(mailLink(liste())).toMatch(/^mailto:\?subject=Material%20Di%208\.12\.%20%E2%80%94%20903673/);
    expect(mailLink(liste())).toContain('&body=Material%20f%C3%BCr');
    expect(whatsappLink(liste())).toMatch(/^https:\/\/wa\.me\/\?text=Material%20f%C3%BCr%20Di%208\.12\./);
    expect(decodeURIComponent(whatsappLink(liste()).split('text=')[1])).toBe(teilenText(liste()));
  });
  it('Adresszeile', () => {
    expect(adresseZeile(B)).toBe('Monbijoustrasse 55, 3007 Bern');
    expect(adresseZeile({ id: 'x', konto_nr: '1', bezeichnung: null, ort: 'Thun' })).toBe('Thun');
    expect(adresseZeile(null)).toBe('');
  });
});

describe('Favoriten', () => {
  const f = [
    { id: 'a', bezeichnung: 'Spindel', reihenfolge: 20 },
    { id: 'b', bezeichnung: 'Belag', reihenfolge: 10 },
    { id: 'c', bezeichnung: 'Anker', reihenfolge: 20 },
  ];
  it('nach Reihenfolge, gleiche alphabetisch', () => {
    expect(favoritenSortieren(f).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
  it('A–Z nummeriert neu', () => {
    expect(alphabetisch(f)).toEqual([{ id: 'c', reihenfolge: 10 }, { id: 'b', reihenfolge: 20 }, { id: 'a', reihenfolge: 30 }]);
  });
  it('verschieben, am Rand nichts', () => {
    const s = favoritenSortieren(f);
    expect(verschieben(s, 'a', -1).map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(verschieben(s, 'b', -1).map((x) => x.id)).toEqual(['b', 'c', 'a']);
  });
});

describe('Warteschlange über dem Serverstand', () => {
  const baustellen = new Map([['b9', { id: 'b9', konto_nr: '904000', bezeichnung: 'Neu' }]]);
  it('neue Liste offline erscheint als «wartet»', () => {
    const r = mitWarteschlange([], [{ art: 'speichern', id: 'n1', fassung: { id: 'n1', baustelle_id: 'b9', team_id: 't1', tag: '2026-12-08', bemerkung: null, positionen: [{ id: 'q', bezeichnung: 'Leiter', menge: null }] } }], baustellen, new Map([['t1', 'Team 3']]));
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'n1', lokal: true, baustelle: { konto_nr: '904000' }, team: { bezeichnung: 'Team 3' } });
  });
  it('Änderung behält abgehakte Positionen, zurückgezogen verschwindet', () => {
    const r = mitWarteschlange([liste()], [{ art: 'speichern', id: 'l1', fassung: { id: 'l1', baustelle_id: 'b1', team_id: 't1', tag: '2026-12-08', bemerkung: 'neu', positionen: [{ id: 'p1', bezeichnung: 'Rahmen 2.0 m', menge: '24' }] } }], baustellen, new Map());
    expect(r[0].positionen.map((p) => `${p.id}:${p.menge}:${p.erledigt}`)).toEqual(['p3:null:true', 'p1:24:false']);
    expect(mitWarteschlange([liste()], [{ art: 'loeschen', id: 'l1' }], baustellen, new Map())).toEqual([]);
  });
});

describe('Fehler', () => {
  it('Lager war schneller → endgültig', () => {
    expect(fehlerDeuten({ code: 'RPM01', message: 'x' })).toMatchObject({ endgueltig: true });
    expect(fehlerDeuten({ code: '42501', message: 'Die Materialliste ist für eure Firma nicht eingeschaltet.' }).endgueltig).toBe(true);
    expect(fehlerDeuten({ code: 'PGRST202', message: 'Could not find the function public.materialliste_speichern' }).endgueltig).toBe(false);
  });
});

describe('Demo', () => {
  const d = erzeugeDemoBetrieb({ baustellen: Array.from({ length: 40 }, (_, i) => ({ id: `b${i}`, konto_nr: String(903000 + i), bezeichnung: `Baustelle ${i}` })), heute: new Date(2026, 11, 7, 9), userId: 'u', umfang: 'klein' });
  let n = 0;
  const l = erzeugeDemoMaterial(d, new Date(2026, 11, 7, 9), () => `id-${++n}`);
  it('Listen in allen Stadien, nur Baustellen aus dem Plan', () => {
    expect(new Set(l.map((x) => x.haken))).toEqual(new Set(['offen', 'angefangen', 'erledigt']));
    for (const x of l) expect(d.baustellen.some((b) => b.id === x.fassung.baustelle_id) || d.jahresplan.some((j) => j.baustelle_id === x.fassung.baustelle_id)).toBe(true);
    expect(l.some((x) => x.fassung.tag === '2026-12-06')).toBe(true);
    expect(l.some((x) => x.fassung.bemerkung)).toBe(true);
    expect(l.every((x) => x.fassung.erstellt_von_name)).toBe(true);
  });
  it('Favoriten ohne Doppel', () => {
    expect(new Set(DEMO_FAVORITEN.map((x) => x.toLowerCase())).size).toBe(DEMO_FAVORITEN.length);
  });
});

describe('Lager: Board, Tagesplan, Kopf (T-29)', () => {
  const h = new Date(2026, 11, 7, 9); // Montag
  const pos = (n: number, fertig: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, bezeichnung: `X${i}`, menge: '1', erledigt: i < fertig }));
  const alle = [
    liste({ id: 'ueb2', tag: '2026-12-04', erstellt_am: '2026-12-03T15:00:00Z', positionen: pos(3, 2) }),
    liste({ id: 'ueb1', tag: '2026-12-03', erstellt_am: '2026-12-03T16:00:00Z', positionen: pos(1, 0) }),
    liste({ id: 'h2', tag: '2026-12-07', erstellt_am: '2026-12-07T06:40:00Z', positionen: pos(5, 0) }),
    liste({ id: 'h1', tag: '2026-12-07', erstellt_am: '2026-12-07T06:12:00Z', positionen: pos(6, 4) }),
    liste({ id: 'm1', tag: '2026-12-08', erstellt_am: '2026-12-07T15:48:00Z', positionen: pos(7, 0) }),
    liste({ id: 'w1', tag: '2026-12-10', erstellt_am: '2026-12-07T16:00:00Z', positionen: pos(2, 0) }),
    liste({ id: 'e1', tag: '2026-12-04', erledigt_am: '2026-12-04T10:00:00Z', positionen: pos(2, 2) }),
  ];
  const offen = alle.filter((l) => !l.erledigt_am);

  it('Tagesüberschrift ohne doppeltes Datum', () => {
    expect(tagTitel('2026-12-07', h)).toEqual({ wort: 'Heute', datum: 'Mo 7.12.' });
    expect(tagTitel('2026-12-08', h)).toEqual({ wort: 'Morgen', datum: 'Di 8.12.' });
    expect(tagTitel('2026-12-04', h)).toEqual({ wort: 'Freitag', datum: '4.12.' });
    expect(tagTitel('2026-12-10', h)).toEqual({ wort: 'Donnerstag', datum: '10.12.' });
    for (const t of ['2026-12-04', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-10']) {
      const x = tagTitel(t, h);
      expect(x.wort).not.toBe(x.datum);
      expect(x.wort.includes('.')).toBe(false);
    }
  });

  it('Board: Überfällig zuerst (alle Tage vor heute), dann je Tag aufsteigend, darin nach Bestellzeit', () => {
    const s = boardSpalten(offen, h, 'offen');
    expect(s.map((x) => x.schluessel)).toEqual(['ueberfaellig', '2026-12-07', '2026-12-08', '2026-12-10']);
    expect(s[0]).toMatchObject({ ueberfaellig: true, tage: ['2026-12-03', '2026-12-04'], erledigt: 2, total: 4 });
    expect(s[0].listen.map((l) => l.id)).toEqual(['ueb1', 'ueb2']);
    expect(s[1].listen.map((l) => l.id)).toEqual(['h1', 'h2']);
    expect(s[1]).toMatchObject({ erledigt: 4, total: 11 });
  });

  it('Board: keine Überfällig-Spalte, wenn nichts überfällig ist', () => {
    const s = boardSpalten(offen.filter((l) => l.tag >= '2026-12-07'), h, 'offen');
    expect(s.some((x) => x.ueberfaellig)).toBe(false);
    expect(s[0].schluessel).toBe('2026-12-07');
  });

  it('Board erledigt: neuester Tag zuerst, nie überfällig', () => {
    const s = boardSpalten([...alle.filter((l) => l.erledigt_am), liste({ id: 'e2', tag: '2026-12-07', erledigt_am: 'x' })], h, 'erledigt');
    expect(s.map((x) => x.schluessel)).toEqual(['2026-12-07', '2026-12-04']);
    expect(s.every((x) => !x.ueberfaellig)).toBe(true);
  });

  it('Kopf zählt nur offene Listen', () => {
    expect(zusammenfassung(alle, h)).toEqual({ listen: 6, erledigt: 6, total: 24, ueberfaellig: 2 });
    expect(zusammenfassung([], h)).toEqual({ listen: 0, erledigt: 0, total: 0, ueberfaellig: 0 });
  });

  it('Handy: Tage mit Listen, heute immer dabei, vorbei = überfällig; Start bei heute', () => {
    const t = handyTage(offen, h, 'offen');
    expect(t).toEqual([
      { tag: '2026-12-03', anzahl: 1, ueberfaellig: true },
      { tag: '2026-12-04', anzahl: 1, ueberfaellig: true },
      { tag: '2026-12-07', anzahl: 2, ueberfaellig: false },
      { tag: '2026-12-08', anzahl: 1, ueberfaellig: false },
      { tag: '2026-12-10', anzahl: 1, ueberfaellig: false },
    ]);
    expect(handyStartTag(t, h)).toBe('2026-12-07');
    const leer = handyTage([], h, 'offen');
    expect(leer).toEqual([{ tag: '2026-12-07', anzahl: 0, ueberfaellig: false }]);
    const erl = handyTage(alle.filter((l) => l.erledigt_am), h, 'erledigt');
    expect(erl).toEqual([{ tag: '2026-12-04', anzahl: 1, ueberfaellig: false }]);
    expect(handyStartTag(erl, h)).toBe('2026-12-04');
  });

  it('Bestellzeit: heute nur Uhrzeit, sonst mit Wochentag', () => {
    expect(bestellZeit(new Date(2026, 11, 7, 6, 12).toISOString(), h)).toBe('06:12');
    expect(bestellZeit(new Date(2026, 11, 4, 15, 31).toISOString(), h)).toBe('Fr 15:31');
    expect(bestellZeit(null, h)).toBe('');
  });
});
