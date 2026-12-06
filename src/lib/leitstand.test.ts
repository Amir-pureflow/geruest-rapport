/**
 * Leitstand (T-27) und die gemeinsamen Freigabe-Regeln (lib/freigabe.ts): Zellenstand, Stunden je Team und Tag,
 * welche Einträge «N freigeben» erwischt — dieselbe Auswahl wie «ohne Hinweis freigeben» in der Wochenübersicht.
 * Ohne «Gelb markieren ab» (Standard) ist jede Überstunde gelb.
 */
import { describe, expect, it, vi } from 'vitest';
import { ausIso } from './datum';
import { hinweisKontext, ohneHinweis, teamTage, zeitFreigeben, zellStatus, type FreigabeEintrag } from './freigabe';
import { franken, freigabeUnter, kennzahlKarten, leitstand, nochNicht, sammelLeiste, wenigTeams, zeilenKnoepfe, zeilenMarke, zellArt, zellStand, type KartenEingabe, type LeitTeam } from './leitstand';

const MO = '2026-11-30';
const HEUTE = '2026-12-04'; // Freitag

let n = 0;
function e(teil: { team?: string | null; datum: string; person?: string; normal?: number; ueber?: number; status?: string; abweichung?: string | null; wer?: string | null; normalfall?: boolean; baustelle?: string; rapport?: boolean; entscheid?: string | null }): FreigabeEintrag {
  n += 1;
  return {
    id: `z${n}`,
    normal_min: teil.normal ?? 504,
    ueber_min: teil.ueber ?? 0,
    status: teil.status ?? 'offen',
    mitarbeiter: { id: teil.person ?? `p${n}` },
    tagesmeldung: {
      id: `m-${teil.team}-${teil.datum}-${teil.baustelle ?? 'b1'}`,
      datum: teil.datum,
      normalfall: teil.normalfall ?? true,
      abweichung_typ: teil.abweichung ?? null,
      wer_hats_gewollt: teil.wer ?? null,
      team: teil.team === null ? null : { id: teil.team ?? 't1' },
      baustelle: { id: teil.baustelle ?? 'b1' },
      regierapport: teil.rapport ? [{ id: 'r1' }] : [],
      regie_entscheid: teil.entscheid ?? null,
    },
  };
}

const TEAMS: LeitTeam[] = [
  { id: 't2', bezeichnung: 'Team 2', aktiv: true, chef: 'Mathieu Rochat' },
  { id: 't10', bezeichnung: 'Team 10', aktiv: true, chef: null },
  { id: 't1', bezeichnung: 'Team 1', aktiv: true, chef: 'Sandro Meier' },
  { id: 'alt', bezeichnung: 'Team Alt', aktiv: false, chef: null },
];

describe('zellStatus (Regel der Wochenübersicht)', () => {
  it('alles freigegeben = frei, auch mit Überstunden', () => {
    const l = [e({ datum: MO, ueber: 90, status: 'freigegeben' })];
    expect(zellStatus(l, hinweisKontext(l, false))).toBe('frei');
  });
  it('offen ohne Überstunden = gruen; mit Überstunden = gelb', () => {
    const a = [e({ datum: MO })];
    const b = [e({ datum: MO, ueber: 60 })];
    expect(zellStatus(a, hinweisKontext(a, false))).toBe('gruen');
    expect(zellStatus(b, hinweisKontext(b, false))).toBe('gelb');
  });
  it('Abweichung (alte Daten) = gelb, «länger» ohne Kunde nicht', () => {
    const a = [e({ datum: MO, abweichung: 'warten', normalfall: false })];
    const b = [e({ datum: MO, abweichung: 'laenger', wer: 'chef', normalfall: false })];
    expect(zellStatus(a, hinweisKontext(a, false))).toBe('gelb');
    expect(zellStatus(b, hinweisKontext(b, false))).toBe('gruen');
  });
  it('über 10 h ohne Erklärung = gelb — über alle Teams der Person gezählt', () => {
    const woche = [e({ team: 't1', datum: MO, person: 'x', normal: 400 }), e({ team: 't2', datum: MO, person: 'x', normal: 300 })];
    const k = hinweisKontext(woche, false);
    expect(zellStatus([woche[0]], k)).toBe('gelb');
    expect(zellStatus([woche[0]], hinweisKontext([woche[0]], false))).toBe('gruen');
  });
  it('Regie-Modus: Überstunden mit Rapport auf demselben Team-Tag und derselben Baustelle sind erledigt', () => {
    const woche = [e({ datum: MO, ueber: 60, baustelle: 'b1' }), e({ datum: MO, rapport: true, baustelle: 'b1', normalfall: false, abweichung: 'zusaetzlich' })];
    expect(zellStatus([woche[0]], hinweisKontext(woche, true))).toBe('gruen');
    expect(zellStatus([woche[0]], hinweisKontext(woche, false))).toBe('gelb');
    // andere Baustelle: weiter offen
    const anders = [e({ datum: MO, ueber: 60, baustelle: 'b2' }), woche[1]];
    expect(zellStatus([anders[0]], hinweisKontext(anders, true))).toBe('gelb');
  });
});

describe('teamTage und ohneHinweis', () => {
  it('Stunden je Team und Tag = Normal + Über aller Personen; schlechtester Stand zählt', () => {
    const woche = [e({ datum: MO, normal: 510 }), e({ datum: MO, normal: 480, ueber: 30 })];
    const tt = teamTage(woche, [MO], hinweisKontext(woche, false)).get('t1')!;
    expect(tt[0].min).toBe(1020);
    expect(tt[0].status).toBe('gelb');
  });
  it('ohneHinweis gibt nur offene Einträge der grünen Tage zurück', () => {
    const woche = [
      e({ datum: MO }), e({ datum: MO, status: 'freigegeben' }), // grün mit einem schon freien Eintrag
      e({ datum: '2026-12-01', ueber: 60 }), // gelb
    ];
    const tt = teamTage(woche, [MO, '2026-12-01'], hinweisKontext(woche, false)).get('t1')!;
    expect(ohneHinweis(tt).map((x) => x.id)).toEqual([woche[0].id]);
  });
});

describe('zellArt', () => {
  it('Stand und Datum ergeben die Zelle', () => {
    expect(zellArt('frei', MO, HEUTE)).toBe('frei');
    expect(zellArt('gruen', MO, HEUTE)).toBe('wartet');
    expect(zellArt('gelb', MO, HEUTE)).toBe('notiz');
    expect(zellArt('leer', HEUTE, HEUTE)).toBe('abends');
    expect(zellArt('leer', MO, HEUTE)).toBe('leer');
    expect(zellArt('leer', '2026-12-05', HEUTE)).toBe('spaeter');
  });
});

describe('leitstand', () => {
  const woche = [
    e({ team: 't1', datum: MO, status: 'freigegeben' }),
    e({ team: 't1', datum: '2026-12-01' }),
    e({ team: 't2', datum: MO }),
    e({ team: 't2', datum: '2026-12-01', ueber: 60 }),
    e({ team: 'alt', datum: MO }), // inaktives Team mit Stunden: bekommt eine Zeile
    e({ team: null, datum: '2026-12-02' }), // alte Meldung ohne Team
  ];
  const l = leitstand(woche, TEAMS, ausIso(MO), HEUTE, false);

  it('Mo–Fr; Samstag nur mit Meldungen', () => {
    expect(l.tage).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    const mitSa = leitstand([...woche, e({ team: 't1', datum: '2026-12-05' })], TEAMS, ausIso(MO), HEUTE, false);
    expect(mitSa.tage).toHaveLength(6);
  });

  it('Zeilen: aktive Teams, inaktive mit Stunden, «ohne Team» — nach Nummer sortiert', () => {
    expect(l.zeilen.map((z) => z.team)).toEqual(['ohne Team', 'Team 1', 'Team 2', 'Team 10', 'Team Alt']);
    expect(l.zeilen.find((z) => z.team === 'Team 1')!.chef).toBe('Sandro Meier');
  });

  it('Zellen, Links und Zähler', () => {
    const t1 = l.zeilen.find((z) => z.teamId === 't1')!;
    expect(t1.zellen.map((c) => c.art)).toEqual(['frei', 'wartet', 'leer', 'leer', 'abends']);
    expect(t1.zellen[1]).toMatchObject({ min: 504, zu: '/cockpit?woche=2026-11-30&tag=2026-12-01&team=t1' });
    const t2 = l.zeilen.find((z) => z.teamId === 't2')!;
    expect(t2.zellen.map((c) => c.art).slice(0, 2)).toEqual(['wartet', 'notiz']);
    expect(t2.freigebbarTage).toBe(1);
    expect(t2.hinweisTage).toBe(1);
    expect(l.gesamtTage).toBe(6);
    expect(l.freiTage).toBe(1);
    expect(l.offenTage).toBe(5);
    expect(l.hinweisTage).toBe(1);
    // alle ohne Hinweis: t1 Di, t2 Mo, alt Mo, ohne Team Mi
    expect(l.freigebbarTage).toBe(4);
    expect(l.freigebbar.map((x) => x.id).sort()).toEqual([woche[1].id, woche[2].id, woche[4].id, woche[5].id].sort());
  });

  it('Link ohne Team bekommt keinen &team', () => {
    const ohne = l.zeilen.find((z) => z.team === 'ohne Team')!;
    expect(ohne.zellen[2].zu).toBe('/cockpit?woche=2026-11-30&tag=2026-12-02');
  });
});

describe('freigabeUnter', () => {
  const k = (zuPruefen: number, aelterOffen = 0, wocheMeldungen = 5) => ({ zuPruefen, aelterOffen, wocheMeldungen });
  it('nichts offen', () => {
    expect(freigabeUnter(k(0), null)).toBe('alles freigegeben');
    expect(freigabeUnter(k(0, 0, 0), null)).toBe('noch keine Meldungen');
  });
  it('die Tabelle deckt alles Offene: mit oder ohne Hinweis', () => {
    expect(freigabeUnter(k(15), { offenTage: 15, hinweisTage: 0 })).toBe('alle ohne Hinweis');
    expect(freigabeUnter(k(15), { offenTage: 15, hinweisTage: 3 })).toBe('3 mit Überstunden');
  });
  it('mehr offen als die Tabelle zeigt: Hinweis auf die Vorwoche', () => {
    expect(freigabeUnter(k(15, 4), { offenTage: 11, hinweisTage: 0 })).toBe('4 aus der Vorwoche');
  });
});

describe('zeitFreigeben', () => {
  it('nur offene Einträge an zeit_freigeben; Fehlertext zurück', async () => {
    const rpc = vi.fn().mockResolvedValue({ error: null });
    const c = { rpc } as unknown as Parameters<typeof zeitFreigeben>[0];
    expect(await zeitFreigeben(c, [{ id: 'a', status: 'offen' }, { id: 'b', status: 'freigegeben' }], 'u1')).toBeNull();
    expect(rpc).toHaveBeenCalledWith('zeit_freigeben', { p_ids: ['a'], p_wer: 'u1', p_grund: null });
    rpc.mockResolvedValue({ error: { message: 'kaputt', code: 'XX000' } });
    expect(await zeitFreigeben(c, [{ id: 'a', status: 'offen' }], 'u1')).toBe('kaputt');
  });
  it('ohne RPC (vor 0009): Zeile ändern und ins freigabe_log', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn(() => ({ in: vi.fn().mockResolvedValue({ error: null }) }));
    const c = {
      rpc: vi.fn().mockResolvedValue({ error: { message: 'Could not find the function', code: 'PGRST202' } }),
      from: (t: string) => (t === 'zeiteintrag' ? { update } : { insert }),
    } as unknown as Parameters<typeof zeitFreigeben>[0];
    expect(await zeitFreigeben(c, [{ id: 'a', status: 'offen' }], 'u1')).toBeNull();
    expect(update).toHaveBeenCalledWith({ status: 'freigegeben' });
    expect(insert).toHaveBeenCalledWith([{ zeiteintrag_id: 'a', wer: 'u1', feld: 'status', alt: 'offen', neu: 'freigegeben' }]);
  });
  it('nichts Offenes: kein Aufruf', async () => {
    const rpc = vi.fn();
    expect(await zeitFreigeben({ rpc } as unknown as Parameters<typeof zeitFreigeben>[0], [{ id: 'a', status: 'freigegeben' }], 'u1')).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('Kennzahl-Karten (T-32, Konzept B)', () => {
  const ZU = { teams: '/heute', planung: '/planung', freigabe: '/cockpit?woche=2026-11-30', ueber: '/cockpit?woche=2026-11-23', regie: '/regie' };
  const werktag: KartenEingabe = {
    k: { teamsGemeldet: 4, teams: 5, zuPruefen: 6, aelterOffen: 0, wocheMeldungen: 18, ueberOffen: 2 },
    l: { offenTage: 6, hinweisTage: 2 },
    fehlend: ['Team 3'],
    frei: null,
    regie: true,
    regieKachel: { rappen: 421260, anzahl: 3, fristAbgelaufen: 1 },
    regieFehler: false,
    darfFreigeben: true,
    zu: ZU,
  };
  const ruhig: KartenEingabe = {
    ...werktag,
    k: { teamsGemeldet: 0, teams: 5, zuPruefen: 0, aelterOffen: 0, wocheMeldungen: 24, ueberOffen: 0 },
    l: { offenTage: 0, hinweisTage: 0 },
    fehlend: null,
    frei: { grund: 'Wochenende', tag: 'Montag', teams: 3 },
    regieKachel: { rappen: 183515, anzahl: 2, fristAbgelaufen: 0 },
  };

  it('Werktag wie K_B: Texte, Zahlen, Farben, Handlungen', () => {
    const [t, f, u, r] = kennzahlKarten(werktag);
    expect(t).toMatchObject({ titel: 'Teams heute', wert: { zahl: '4', nach: 'von 5' }, kontext: 'gemeldet', zusatz: { text: 'Team 3 noch nicht', leise: true }, ton: 'blau', aktion: null, zu: '/heute' });
    expect(f).toMatchObject({ titel: 'Zur Freigabe', wert: { zahl: '6', nach: 'Tage' }, kontext: '2 mit Überstunden', ton: 'bernstein', pille: 'offen', aktion: 'Freigeben', aktionFarbe: 'gruen' });
    expect(u).toMatchObject({ titel: 'Überstunden Vorwoche', wert: { zahl: '2', nach: 'Tage' }, kontext: 'mit Notiz, noch offen', ton: 'bernstein', pille: 'offen', aktion: 'Notiz lesen', aktionFarbe: 'grau' });
    expect(r).toMatchObject({ titel: 'Regie beim Kunden', wert: { vor: 'Fr.', zahl: "4'212", nach: '.60' }, kontext: '3 Rapporte', zusatz: { text: '1 Frist abgelaufen', leise: false }, ton: 'rot', pille: 'Frist!', aktion: 'Kunde nachfragen', aktionFarbe: 'rot' });
    expect(t).toMatchObject({ pille: null });
  });

  it('ruhig (Wochenende): «Nächster Einsatz» blau ohne Pille, sonst grün «erledigt»/«in der Frist», keine Handlung', () => {
    const k = kennzahlKarten(ruhig);
    expect(k[0]).toMatchObject({ titel: 'Nächster Einsatz', wert: { zahl: '3', nach: 'Teams' }, kontext: 'Montag geplant', zusatz: { text: 'heute Wochenende', leise: true }, ton: 'blau', pille: null, zu: '/planung' });
    expect(k.slice(1).map((c) => c.ton)).toEqual(['gruen', 'gruen', 'gruen']);
    expect(k.slice(1).map((c) => c.pille)).toEqual(['erledigt', 'erledigt', 'in der Frist']);
    expect(k.map((c) => c.aktion)).toEqual([null, null, null, null]);
    expect(k.map((c) => c.kontext)).toEqual(['Montag geplant', 'alles freigegeben', 'alles erledigt', '2 Rapporte, alle in der Frist']);
  });

  it('freier Tag ohne Planung: «–» und «noch nichts geplant»; ein Team in der Einzahl', () => {
    expect(kennzahlKarten({ ...ruhig, frei: { grund: 'Wochenende', tag: 'Montag', teams: 0 } })[0]).toMatchObject({ wert: null, kontext: 'Montag noch nichts geplant' });
    expect(kennzahlKarten({ ...ruhig, frei: { grund: 'Weihnachten', tag: 'Montag', teams: 1 } })[0]).toMatchObject({ wert: { zahl: '1', nach: 'Team' }, zusatz: { text: 'heute Weihnachten' } });
  });

  it('Teams heute: alle, keiner, mehrere fehlen', () => {
    const k = (g: number, fehlend: string[] | null) => kennzahlKarten({ ...werktag, k: { ...werktag.k, teamsGemeldet: g }, fehlend })[0];
    expect(k(5, [])).toMatchObject({ kontext: 'alle haben gemeldet', zusatz: null, ton: 'blau', pille: null });
    expect(k(0, ['Team 1', 'Team 2', 'Team 3', 'Team 4', 'Team 5'])).toMatchObject({ kontext: 'melden am Abend', zusatz: null });
    expect(k(3, ['Team 3', 'Team 5']).zusatz?.text).toBe('Team 3, 5 noch nicht');
    expect(k(2, ['Team 1', 'Team 3', 'Team 5']).zusatz?.text).toBe('3 noch nicht');
    expect(k(3, null).zusatz?.text).toBe('2 noch nicht');
  });

  it('nochNicht kürzt sinnvoll', () => {
    expect(nochNicht(['Team Nord'], 1)).toBe('Team Nord noch nicht');
    expect(nochNicht(['Team 10', 'Team 2'], 2)).toBe('Team 10, 2 noch nicht');
    expect(nochNicht(['Team Nord', 'Team 2 alt'], 2)).toBe('2 noch nicht');
    expect(nochNicht([], 1)).toBe('1 noch nicht');
  });

  it('ohne Regie nur drei Karten', () => {
    expect(kennzahlKarten({ ...werktag, regie: false }).map((c) => c.id)).toEqual(['teams', 'freigabe', 'ueber']);
  });

  it('Regie: lädt, Ladefehler (ohne Farbe), Einzahl, keine beim Kunden', () => {
    const r = (x: Partial<KartenEingabe>) => kennzahlKarten({ ...werktag, ...x })[3];
    expect(r({ regieKachel: null })).toMatchObject({ zustand: 'laedt', wert: null, ton: null, pille: null, aktion: null });
    expect(r({ regieKachel: null, regieFehler: true })).toMatchObject({ zustand: 'fehler', wert: null, kontext: 'Konnte nicht laden', ton: null, pille: null });
    expect(r({ regieKachel: { rappen: 61240, anzahl: 1, fristAbgelaufen: 0 } })).toMatchObject({ kontext: '1 Rapport, in der Frist', ton: 'gruen', pille: 'in der Frist', aktion: null });
    expect(r({ regieKachel: { rappen: 0, anzahl: 0, fristAbgelaufen: 0 } })).toMatchObject({ wert: { zahl: '0', nach: '.00' }, kontext: 'keine Rapporte beim Kunden', ton: 'gruen', pille: 'erledigt' });
    expect(r({ regieKachel: { rappen: 300000, anzahl: 4, fristAbgelaufen: 2 } }).zusatz?.text).toBe('2 Fristen abgelaufen');
    // Ein alter Stand bleibt bei einem Fehler stehen
    expect(r({ regieFehler: true }).zustand).toBe('ok');
  });

  it('Zur Freigabe: offen ohne Hinweis ist Handlungsbedarf; ohne Recht keine Handlung; ein Tag', () => {
    const f = (x: Partial<KartenEingabe>) => kennzahlKarten({ ...werktag, ...x })[1];
    expect(f({ k: { ...werktag.k, zuPruefen: 15 }, l: { offenTage: 15, hinweisTage: 0 } })).toMatchObject({ kontext: 'alle ohne Hinweis', ton: 'bernstein', aktion: 'Freigeben' });
    expect(f({ darfFreigeben: false })).toMatchObject({ ton: 'bernstein', pille: 'offen', aktion: null });
    expect(f({ k: { ...werktag.k, zuPruefen: 1 }, l: { offenTage: 1, hinweisTage: 0 } })).toMatchObject({ wert: { zahl: '1', nach: 'Tag' }, kontext: 'ohne Hinweis' });
    expect(f({ k: { ...werktag.k, zuPruefen: 0, wocheMeldungen: 0 } })).toMatchObject({ kontext: 'noch keine Meldungen', ton: null, pille: null, aktion: null });
    expect(f({ k: { ...werktag.k, zuPruefen: 0 } })).toMatchObject({ kontext: 'alles freigegeben', ton: 'gruen', pille: 'erledigt', aktion: null });
  });

  it('Überstunden Vorwoche: ein Tag offen (bernstein), nichts offen = grün «erledigt»', () => {
    const u = (n: number) => kennzahlKarten({ ...werktag, k: { ...werktag.k, ueberOffen: n } })[2];
    expect(u(1)).toMatchObject({ wert: { zahl: '1', nach: 'Tag' }, ton: 'bernstein', pille: 'offen' });
    expect(u(0)).toMatchObject({ kontext: 'alles erledigt', ton: 'gruen', pille: 'erledigt', aktion: null });
  });

  it('Rot nur bei abgelaufener Frist (T-33)', () => {
    const rot = (x: Partial<KartenEingabe>) => kennzahlKarten({ ...werktag, ...x }).filter((c) => c.ton === 'rot').map((c) => c.id);
    expect(rot({})).toEqual(['regie']);
    expect(rot({ regieKachel: { rappen: 100, anzahl: 1, fristAbgelaufen: 0 } })).toEqual([]);
    expect(rot({ regie: false })).toEqual([]);
  });

  it('franken mit Hochkomma', () => {
    expect(franken(421260)).toEqual({ franken: "4'212", rappen: '60' });
    expect(franken(9999995)).toEqual({ franken: "99'999", rappen: '95' });
    expect(franken(5)).toEqual({ franken: '0', rappen: '05' });
  });
});

describe('Wochentabelle «Aktion beim Hover» (T-32)', () => {
  const zelle = (art: 'frei' | 'wartet' | 'notiz' | 'leer') => ({ datum: MO, art, min: 480, zu: '/x' });
  it('Marke rechts: offen vor Notiz vor alles frei', () => {
    expect(zeilenMarke({ freigebbarTage: 4, hinweisTage: 1, zellen: [] })).toEqual({ art: 'offen', text: '4 offen' });
    expect(zeilenMarke({ freigebbarTage: 0, hinweisTage: 1, zellen: [] })).toEqual({ art: 'notiz', text: '1 Notiz' });
    expect(zeilenMarke({ freigebbarTage: 0, hinweisTage: 2, zellen: [] })).toEqual({ art: 'notiz', text: '2 Notizen' });
    expect(zeilenMarke({ freigebbarTage: 0, hinweisTage: 0, zellen: [zelle('frei'), zelle('leer')] })).toEqual({ art: 'frei', text: 'alles frei' });
    expect(zeilenMarke({ freigebbarTage: 0, hinweisTage: 0, zellen: [zelle('leer')] })).toEqual({ art: 'nichts', text: '' });
  });
  it('Sammelleiste wie W_B, Einzahl, nur Notizen, nichts offen', () => {
    expect(sammelLeiste({ freigebbarTage: 13, hinweisTage: 1 })).toEqual({ fett: '13 Tage ohne Hinweis', text: 'warten auf dich', rest: '1 Tag mit Notiz bleibt offen', knopf: 'Alle 13 freigeben' });
    expect(sammelLeiste({ freigebbarTage: 1, hinweisTage: 2 })).toEqual({ fett: '1 Tag ohne Hinweis', text: 'wartet auf dich', rest: '2 Tage mit Notiz bleiben offen', knopf: '1 freigeben' });
    expect(sammelLeiste({ freigebbarTage: 5, hinweisTage: 0 })?.rest).toBeNull();
    expect(sammelLeiste({ freigebbarTage: 0, hinweisTage: 1 })).toMatchObject({ knopf: null, rest: '1 Tag mit Notiz bleibt offen' });
    expect(sammelLeiste({ freigebbarTage: 0, hinweisTage: 0 })).toBeNull();
  });
  it('Zählung der Leiste = Summe der Zeilen (dieselben Tage wie «N freigeben»)', () => {
    const l = leitstand([
      e({ team: 't1', datum: MO }), e({ team: 't1', datum: '2026-12-01', ueber: 60 }),
      e({ team: 't2', datum: MO }), e({ team: 't2', datum: '2026-12-01' }), e({ team: 't2', datum: '2026-12-02', status: 'freigegeben' }),
    ], TEAMS, ausIso(MO), HEUTE, false);
    expect(l.freigebbarTage).toBe(3);
    expect(l.hinweisTage).toBe(1);
    expect(l.zeilen.map((z) => zeilenMarke(z).text)).toEqual(['1 offen', '2 offen', '']);
    expect(sammelLeiste(l)?.knopf).toBe('Alle 3 freigeben');
  });
  it('Ein Team mit offenen Tagen (T-48): kein doppelter Knopf, Sammelknopf ohne «Alle»', () => {
    // nur Team 1 hat Tage ohne Hinweis — Sammelknopf und Zeilenknopf meinten dieselben Tage
    const eins = leitstand([e({ team: 't1', datum: MO }), e({ team: 't1', datum: '2026-12-01' }), e({ team: 't1', datum: '2026-12-02', ueber: 60 })], TEAMS, ausIso(MO), HEUTE, false);
    expect(zeilenKnoepfe(eins.zeilen)).toBe(false);
    expect(sammelLeiste(eins)).toEqual({ fett: '2 Tage ohne Hinweis', text: 'warten auf dich', rest: '1 Tag mit Notiz bleibt offen', knopf: '2 Tage freigeben' });
    expect(sammelLeiste({ ...eins, freigebbarTage: 1, zeilen: [{ freigebbarTage: 1 }] })?.knopf).toBe('1 Tag freigeben');
    // zwei Teams mit offenen Tagen: wie bisher
    const zwei = leitstand([e({ team: 't1', datum: MO }), e({ team: 't2', datum: MO })], TEAMS, ausIso(MO), HEUTE, false);
    expect(zeilenKnoepfe(zwei.zeilen)).toBe(true);
    expect(sammelLeiste(zwei)?.knopf).toBe('Alle 2 freigeben');
    expect(zeilenKnoepfe([])).toBe(false);
  });
  it('Wenig Teams (T-48): bis zwei Zeilen rückt die Regie-/Einsatz-Karte unter die Tabelle', () => {
    expect(wenigTeams([1])).toBe(true);
    expect(wenigTeams([1, 2])).toBe(true);
    expect(wenigTeams([1, 2, 3])).toBe(false);
    expect(wenigTeams([1, 2, 3, 4, 5])).toBe(false);
  });
  it('Stand in Worten für jede Zelle', () => {
    expect(['frei', 'wartet', 'notiz', 'abends', 'spaeter', 'leer'].map((a) => zellStand(a as never))).toEqual([
      'freigegeben', 'wartet auf Freigabe', 'Team meldet einen Hinweis — Notiz lesen', 'meldet am Abend', 'noch nicht', 'kein Einsatz',
    ]);
  });
});
