import { describe, it, expect } from 'vitest';
import { beginnText, kurzOrt, liveStatus, punktPasst, punkteAm, teamKarten, wegeAm } from './karte';
import { teamKurz, teamTon, TEAM_TOENE } from './teamStil';

const B1 = { id: 'b1', konto_nr: '901675', bezeichnung: 'Wohnüberbauung Brünnenpark, Haus B', strasse: 'Brünnenstrasse 120', plz: '3018', ort: 'Bern', lat: 46.94, lon: 7.39 };
const B2 = { id: 'b2', konto_nr: '902583', bezeichnung: 'Fassade Monbijoustrasse 55', strasse: null, plz: null, ort: null, lat: null, lon: null };
const teams = new Map([['t1', { name: 'Team 1', chef: 'Sandro Meier' }], ['t2', { name: 'Team 2', chef: 'Mathieu Rochat' }], ['t10', { name: 'Team 10', chef: null }]]);

describe('punkteAm — ein Punkt je Baustelle', () => {
  it('zwei Teams auf derselben Baustelle: ein Punkt, Leute zusammen; ohne Ort in eigener Liste', () => {
    const r = punkteAm({
      einsaetze: [
        { team_id: 't2', baustelle: B1, soll_leute: 3, beginn_min: null },
        { team_id: 't1', baustelle: B1, soll_leute: 4, beginn_min: 390 },
        { team_id: 't10', baustelle: B2 },
      ],
      teams, leute: new Map([['t1', 3], ['t2', 2], ['t10', 4]]),
    });
    expect(r.mitOrt).toHaveLength(1);
    expect(r.mitOrt[0].leute).toBe(5);
    expect(r.mitOrt[0].teams.map((t) => `${t.team} ${t.leute}/${t.soll}`)).toEqual(['Team 1 3/4', 'Team 2 2/3']);
    expect(r.ohneOrt.map((p) => p.baustelle.id)).toEqual(['b2']);
  });
  it('dasselbe Team zweimal auf derselben Baustelle zählt einmal; inaktive Teams fallen weg', () => {
    const r = punkteAm({ einsaetze: [{ team_id: 't1', baustelle: B1 }, { team_id: 't1', baustelle: B1 }, { team_id: 'tX', baustelle: B1 }], teams, leute: new Map([['t1', 3]]) });
    expect(r.mitOrt[0].teams).toHaveLength(1);
    expect(r.mitOrt[0].leute).toBe(3);
  });
  it('Reihenfolge nach Team, numerisch (Team 2 vor Team 10)', () => {
    const B3 = { ...B1, id: 'b3' };
    const r = punkteAm({ einsaetze: [{ team_id: 't10', baustelle: B3 }, { team_id: 't2', baustelle: B1 }], teams, leute: new Map() });
    expect(r.mitOrt.map((p) => p.teams[0].team)).toEqual(['Team 2', 'Team 10']);
  });
});

describe('punktPasst — Suche auf der Karte', () => {
  const p = { baustelle: B1, teams: [{ teamId: 't1', team: 'Team 1', chef: 'Sandro Meier', leute: 3, soll: 4, beginn_min: null }], leute: 3 };
  it('findet nach Team, Chef, Baustelle, Konto und Ort; alle Wörter müssen passen', () => {
    expect(punktPasst(p, '')).toBe(true);
    expect(punktPasst(p, 'sandro')).toBe(true);
    expect(punktPasst(p, '901675')).toBe(true);
    expect(punktPasst(p, 'brünnen bern')).toBe(true);
    expect(punktPasst(p, 'team 2')).toBe(false);
  });
});

describe('Team auf mehreren Baustellen (21.11.2026)', () => {
  const teams = new Map([['t1', { name: 'Team 1', chef: null }], ['t2', { name: 'Team 2', chef: null }]]);
  const A = { id: 'a', konto_nr: '1', bezeichnung: 'A', lat: 46.95, lon: 7.45 };
  const B = { id: 'b', konto_nr: '2', bezeichnung: 'B', lat: 46.96, lon: 7.46 };
  it('nummeriert nach Beginn, nicht nach Reihenfolge in der Datenbank', () => {
    const r = punkteAm({ einsaetze: [{ team_id: 't1', baustelle: B, beginn_min: 780 }, { team_id: 't1', baustelle: A, beginn_min: 420 }, { team_id: 't2', baustelle: A }], teams, leute: new Map([['t1', 2]]) });
    const tA = r.mitOrt.find((p) => p.baustelle.id === 'a')!.teams.find((t) => t.teamId === 't1')!;
    const tB = r.mitOrt.find((p) => p.baustelle.id === 'b')!.teams[0];
    expect([tA.reihe, tB.reihe, tA.stopps]).toEqual([1, 2, 2]);
    expect(r.mitOrt.find((p) => p.baustelle.id === 'a')!.teams.find((t) => t.teamId === 't2')!.reihe).toBeUndefined();
    const w = wegeAm(r.mitOrt);
    expect(w).toHaveLength(1);
    expect(w[0].halte.map((h) => h.punkt.baustelle.id)).toEqual(['a', 'b']);
  });
  it('ohne Uhrzeit kommt zuletzt', () => {
    const r = punkteAm({ einsaetze: [{ team_id: 't1', baustelle: A }, { team_id: 't1', baustelle: B, beginn_min: 600 }], teams, leute: new Map() });
    expect(r.mitOrt.find((p) => p.baustelle.id === 'b')!.teams[0].reihe).toBe(1);
  });
});

describe('Teamkarten neben der Karte (T-23, Konzept C)', () => {
  const r = punkteAm({
    einsaetze: [
      { team_id: 't2', beginn_min: 390, baustelle: B1 },
      { team_id: 't1', beginn_min: null, baustelle: B1 },
      { team_id: 't10', beginn_min: null, baustelle: B2 },
    ],
    teams, leute: new Map([['t1', 3], ['t2', 2], ['t10', 1]]),
  });

  it('eine Karte je Team, nach Teamnummer', () => {
    const k = teamKarten([...r.mitOrt, ...r.ohneOrt]);
    expect(k.map((x) => x.team.team)).toEqual(['Team 1', 'Team 2', 'Team 10']);
    expect(k[1].punkt.baustelle.id).toBe('b1');
    expect(new Set(k.map((x) => x.key)).size).toBe(3);
  });

  it('Beginn: eigener des Einsatzes, sonst Arbeitsbeginn der Firma — nie «–»', () => {
    expect(beginnText(390, 420)).toBe('Beginn 6:30');
    expect(beginnText(null, 420)).toBe('Beginn 7:00');
    expect(beginnText(undefined, 450)).toBe('Beginn 7:30');
    for (const b of [null, 0, 390, 780]) expect(beginnText(b, 420)).not.toMatch(/–|-/);
  });

  it('Live-Status: ohne Schalter nichts, sonst «gerade eben» / «vor n Min.» / «pausiert» / «kein Standort»', () => {
    const jetzt = Date.parse('2026-12-04T09:00:00Z');
    const s = (min: number, x: Partial<{ pausiert: boolean; lat: number | null; lon: number | null }> = {}) =>
      ({ pausiert: false, lat: 46.9, lon: 7.4, zeit: new Date(jetzt - min * 60_000).toISOString(), ...x });
    expect(liveStatus(false, s(0), jetzt)).toBeNull();
    expect(liveStatus(true, s(0), jetzt)).toEqual({ art: 'live', text: 'gerade eben' });
    expect(liveStatus(true, s(4), jetzt)).toEqual({ art: 'live', text: 'vor 4 Min.' });
    expect(liveStatus(true, s(2, { pausiert: true, lat: null, lon: null }), jetzt)).toEqual({ art: 'pause', text: 'pausiert' });
    expect(liveStatus(true, undefined, jetzt)).toEqual({ art: 'aus', text: 'kein Standort' });
    expect(liveStatus(true, s(16), jetzt)).toEqual({ art: 'aus', text: 'kein Standort' }); // veraltet
  });

  it('Standorte nicht geladen (offline, Fehler, noch am Laden): kein Status — nie «kein Standort» für alle (E-19)', () => {
    const jetzt = Date.parse('2026-12-04T09:00:00Z');
    expect(liveStatus(true, undefined, jetzt, false)).toBeNull();
    expect(liveStatus(true, { pausiert: false, lat: 46.9, lon: 7.4, zeit: new Date(jetzt).toISOString() }, jetzt, false)).toBeNull();
    expect(liveStatus(true, undefined, jetzt, true)).toEqual({ art: 'aus', text: 'kein Standort' });
  });

  it('Teamfarbe wie im Konzept (Team 2 blau … Team 5 lila), Kürzel «T2»', () => {
    expect(['Team 2', 'Team 3', 'Team 4', 'Team 5'].map(teamTon)).toEqual(['#2b6cb0', '#1f9d55', '#d9930f', '#7c5cc4']);
    expect(TEAM_TOENE).toContain(teamTon('Montage Nord'));
    expect(teamTon('Montage Nord')).toBe(teamTon('Montage Nord'));
    expect(teamKurz('Team 12')).toBe('T12');
    expect(teamKurz('Montage Nord')).toBe('MN');
  });

  it('Ort kurz für die Fahne', () => {
    expect(kurzOrt({ strasse: 'Monbijoustrasse 55', bezeichnung: 'x', konto_nr: '1' })).toBe('Monbijoustr.');
    expect(kurzOrt({ strasse: 'Kramgasse 41', bezeichnung: null, konto_nr: '1' })).toBe('Kramgasse');
    expect(kurzOrt({ strasse: null, bezeichnung: 'Fassade Monbijoustrasse 55', konto_nr: '1' })).toBe('Monbijoustr.');
    expect(kurzOrt({ strasse: null, bezeichnung: 'Siedlung Holenacker, Etappe 2', konto_nr: '1' })).toBe('Holenacker');
    expect(kurzOrt({ strasse: null, bezeichnung: 'Neubau Wankdorffeld, Baufeld C', konto_nr: '1' })).toBe('Wankdorffeld');
    expect(kurzOrt({ strasse: '', bezeichnung: '', konto_nr: '902424' })).toBe('902424');
  });
});
