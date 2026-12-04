/**
 * Leitstand (T-27) und die gemeinsamen Freigabe-Regeln (lib/freigabe.ts): Zellenstand, Stunden je Team und Tag,
 * welche Einträge «N freigeben» erwischt — dieselbe Auswahl wie «ohne Hinweis freigeben» in der Wochenübersicht.
 * Ohne «Gelb markieren ab» (Standard) ist jede Überstunde gelb.
 */
import { describe, expect, it, vi } from 'vitest';
import { ausIso } from './datum';
import { hinweisKontext, ohneHinweis, teamTage, zeitFreigeben, zellStatus, type FreigabeEintrag } from './freigabe';
import { freigabeUnter, leitstand, zellArt, type LeitTeam } from './leitstand';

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
