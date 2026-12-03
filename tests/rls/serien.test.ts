/**
 * Serien in der Planung (Migration 0065, Zusatzfunktion `funk_serien`). Gegen die LOKALE Supabase, angemeldet so, wie
 * die App schreibt: Anlegen/«alle folgenden» über die Funktionen, «nur dieser» über die Tabelle.
 *
 *  - Schalter aus → keine Serie (Funktion, Tabelle, auch PureFlow per SQL); bestehende Serien bleiben bedienbar
 *  - nur das Büro der eigenen Firma; Chefmonteur, Monteur, fremde Firma nie
 *  - Tage in SQL = Tage in der App (serie_tage ↔ serienTage), Feiertage nur auf Wunsch ausgelassen
 *  - «dieser und alle folgenden» in einer Transaktion, Terminhistorie, Verlauf mit Anlass, Überschreibschutz
 *  - vergangene Serien-Tage bleiben, wie sie waren — ausser beim Zurücksetzen der Demo-Firma
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';
import { serienTage, type SerienRegel } from '../../src/lib/serie';
import { addTage, ausIso, iso } from '../../src/lib/datum';

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8' }).trim();
const schalter = (f: Firma, an: boolean) => sql(`update firma set funk_serien=${an} where id='${F[f].firma}';`);
const demo = (f: Firma, an: boolean) => sql(`update firma set ist_demo=${an} where id='${F[f].firma}';`);
const aufraeumen = () => sql(`set session_replication_role = replica;
  delete from planaenderung where jahresplan_id in (select id from jahresplan where serie_id is not null and firma_id in ('${F.A.firma}','${F.B.firma}'));
  delete from jahresplan where serie_id is not null and firma_id in ('${F.A.firma}','${F.B.firma}');
  delete from plan_serie where firma_id in ('${F.A.firma}','${F.B.firma}');
  delete from plan_verlauf where firma_id in ('${F.A.firma}','${F.B.firma}');
  set session_replication_role = origin;`);

async function anmelden(f: Firma, rolle: Rolle): Promise<SupabaseClient> {
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  return c;
}

const c = {} as Record<`${Firma}.${Rolle}`, SupabaseClient>;
let heute = '';
/** Nächster Freitag ab morgen (nie heute — sonst hinge der Test an der Uhrzeit) */
let freitag = '';
const plus = (d: string, n: number) => iso(addTage(ausIso(d), n));

/** So ruft die App `serie_anlegen` auf (EinsatzDialog). */
const anlegen = (k: SupabaseClient, f: Firma, r: Partial<SerienRegel> & { ohne?: string[] } = {}) => k.rpc('serie_anlegen', {
  p_team: F[f].team, p_baustelle: F[f].baustelle, p_wochentage: r.wochentage ?? [5], p_intervall: r.intervall ?? 1,
  p_von: r.von ?? freitag, p_bis: r.bis ?? plus(freitag, 7 * 7), p_ohne: r.ohne ?? [],
  p_beginn_min: 420, p_treffpunkt: 'baustelle', p_hinweis: 'Kontrolle',
});
const zeilen = (serie: string) => sql(`select string_agg(von::text || '|' || team_id || '|' || baustelle_id || '|' || coalesce(treffpunkt,'-') || '|' || coalesce(beginn_min::text,'-'), ',' order by von) from jahresplan where serie_id='${serie}';`).split(',').filter(Boolean);
const idAm = (serie: string, tag: string) => sql(`select id from jahresplan where serie_id='${serie}' and von='${tag}';`);

beforeAll(async () => {
  await testdatenAnlegen();
  for (const f of ['A', 'B'] as const) for (const r of ['buero', 'chef', 'monteur'] as const) c[`${f}.${r}`] = await anmelden(f, r);
  heute = sql('select heute_ch();');
  const d = ausIso(heute);
  freitag = iso(addTage(d, ((5 - d.getDay() + 7) % 7) || 7));
  // Ein zweites Team und eine zweite Baustelle in Firma A (zum Umplanen)
  sql(`insert into team (id, bezeichnung, aktiv, firma_id) values ('aaaaaaaa-0000-4000-8000-0000000000a2', 'Team A2', true, '${F.A.firma}') on conflict (id) do nothing;
       insert into baustelle (id, konto_nr, bezeichnung, status, firma_id) values ('aaaaaaaa-0000-4000-8000-0000000000b2', '900002', 'Baustelle A2', 'aktiv', '${F.A.firma}') on conflict (id) do nothing;`);
}, 120_000);

beforeEach(() => {
  aufraeumen();
  schalter('A', true);
  schalter('B', false);
  demo('A', false);
  demo('B', false);
});

afterAll(() => {
  aufraeumen();
  sql(`delete from team where id='aaaaaaaa-0000-4000-8000-0000000000a2'; delete from baustelle where id='aaaaaaaa-0000-4000-8000-0000000000b2';`);
  schalter('A', false);
  schalter('B', false);
  demo('A', false);
  demo('B', false);
});

describe('Datenmodell', () => {
  it('Tabelle plan_serie, Spalten jahresplan.serie_id und plan_verlauf.anlass', () => {
    expect(sql(`select string_agg(table_name||'.'||column_name, ',' order by table_name, column_name) from information_schema.columns
      where table_schema='public' and ((table_name='jahresplan' and column_name='serie_id') or (table_name='plan_verlauf' and column_name='anlass')
        or (table_name='plan_serie' and column_name in ('wochentage','intervall','von','bis')));`))
      .toBe('jahresplan.serie_id,plan_serie.bis,plan_serie.intervall,plan_serie.von,plan_serie.wochentage,plan_verlauf.anlass');
  });

  it('SQL rechnet dieselben Tage wie die App (serie_tage ↔ serienTage)', () => {
    const regeln: SerienRegel[] = [
      { wochentage: [5], intervall: 1, von: '2026-12-11', bis: '2027-02-05' },
      { wochentage: [1, 5], intervall: 2, von: '2026-12-09', bis: '2027-03-10' },
      { wochentage: [4], intervall: 2, von: '2026-12-24', bis: '2027-12-24' },
      { wochentage: [6, 7, 1], intervall: 1, von: '2027-03-20', bis: '2027-04-05' },
      { wochentage: [1, 2, 3, 4, 5, 6, 7], intervall: 1, von: '2027-10-29', bis: '2027-11-02' },
      { wochentage: [7, 1], intervall: 2, von: '2028-01-31', bis: '2028-03-06' },
    ];
    for (const r of regeln) {
      const db = sql(`select coalesce(string_agg(t::text, ',' order by t), '') from serie_tage('{${r.wochentage.join(',')}}'::smallint[], ${r.intervall}::smallint, '${r.von}', '${r.bis}') t;`);
      expect(db, JSON.stringify(r)).toBe(serienTage(r).join(','));
    }
  });
});

describe('Schalter', () => {
  it('Schalter aus → das Büro legt keine Serie an', async () => {
    schalter('A', false);
    const { error } = await anlegen(c['A.buero'], 'A');
    expect(error?.code).toBe('42501');
    expect(error?.message).toMatch(/nicht eingeschaltet/);
    expect(sql(`select count(*) from plan_serie where firma_id='${F.A.firma}';`)).toBe('0');
  });

  it('Schalter aus → auch PureFlow per SQL legt keine an und hängt keinen Einsatz an eine Serie', () => {
    schalter('B', false);
    expect(() => sql(`insert into plan_serie (firma_id, wochentage, von, bis) values ('${F.B.firma}', '{5}', '${freitag}', '${freitag}');`)).toThrow(/nicht eingeschaltet/);
    // Serie in A (an), Einsatz in A mit Schalter aus → abgelehnt
    const s = sql(`insert into plan_serie (firma_id, wochentage, von, bis) values ('${F.A.firma}', '{5}', '${freitag}', '${freitag}') returning id;`).split('\n')[0];
    schalter('A', false);
    expect(() => sql(`insert into jahresplan (team_id, baustelle_id, von, bis, firma_id, serie_id) values ('${F.A.team}', '${F.A.baustelle}', '${freitag}', '${freitag}', '${F.A.firma}', '${s}');`)).toThrow(/nicht eingeschaltet/);
  });

  it('Schalter danach aus → bestehende Serie bleibt bedienbar (ändern, löschen)', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    schalter('A', false);
    const tag2 = plus(freitag, 7);
    const ae = await c['A.buero'].rpc('serie_aendern', { p_id: idAm(s, tag2), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle,
      p_team: F.A.team, p_baustelle: F.A.baustelle, p_beginn_min: 480, p_treffpunkt: 'werkhof', p_hinweis: 'Kontrolle', p_grund: null });
    expect(ae.error).toBeNull();
    expect(ae.data).toBe(7);
    const lo = await c['A.buero'].rpc('serie_loeschen', { p_id: idAm(s, plus(freitag, 42)), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle });
    expect(lo.error).toBeNull();
    expect(lo.data).toBe(2);
  });
});

describe('Anlegen', () => {
  it('Büro: echte Einzeleinsätze, je Tag eine Zeile, mit Einsatzfeldern und Serien-Kennung', async () => {
    const { data, error } = await anlegen(c['A.buero'], 'A');
    expect(error).toBeNull();
    const s = (data as { serie_id: string; anzahl: number }).serie_id;
    expect((data as { anzahl: number }).anzahl).toBe(8);
    const z = zeilen(s);
    expect(z).toHaveLength(8);
    expect(z[0]).toBe(`${freitag}|${F.A.team}|${F.A.baustelle}|baustelle|420`);
    expect(sql(`select count(*) from jahresplan where serie_id='${s}' and (von<>bis or extract(isodow from von)<>5 or hinweis<>'Kontrolle');`)).toBe('0');
    expect(sql(`select wochentage::text||'|'||intervall||'|'||von||'|'||bis from plan_serie where id='${s}';`)).toBe(`{5}|1|${freitag}|${plus(freitag, 49)}`);
  });

  it('ausgelassene Tage (Feiertag, Team schon woanders) fehlen — nur die, die das Büro auslässt', async () => {
    const ohne = [plus(freitag, 7), plus(freitag, 21)];
    const { data } = await anlegen(c['A.buero'], 'A', { ohne });
    const s = (data as { serie_id: string }).serie_id;
    const tage = zeilen(s).map((x) => x.split('|')[0]);
    expect(tage).toHaveLength(6);
    expect(tage).not.toContain(ohne[0]);
    expect(tage).not.toContain(ohne[1]);
  });

  it('alle 2 Wochen, mehrere Wochentage — dieselben Tage wie die Vorschau', async () => {
    const r = { wochentage: [1, 3], intervall: 2 as const, von: freitag, bis: plus(freitag, 60) };
    const { data } = await anlegen(c['A.buero'], 'A', r);
    expect(zeilen((data as { serie_id: string }).serie_id).map((x) => x.split('|')[0])).toEqual(serienTage(r));
  });

  it('Verlauf: jeder neue Einsatz trägt den Anlass «serie_anlegen» mit der Serie', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    expect(sql(`select count(*)||'|'||count(*) filter (where anlass->>'art'='serie_anlegen' and anlass->>'serie_id'='${s}' and aktion='neu')
      from plan_verlauf where firma_id='${F.A.firma}' and tabelle='jahresplan';`)).toBe('8|8');
  });

  it('Prüfungen: Enddatum höchstens 12 Monate, nicht rückwirkend, keine fremde Baustelle, nicht leer', async () => {
    expect((await anlegen(c['A.buero'], 'A', { bis: plus(plus(freitag, 366), 1) })).error?.code).toBe('23514');
    expect((await anlegen(c['A.buero'], 'A', { von: plus(heute, -7), bis: plus(heute, 30) })).error?.message).toMatch(/frühestens heute/);
    const fremd = await c['A.buero'].rpc('serie_anlegen', { p_team: F.A.team, p_baustelle: F.B.baustelle, p_wochentage: [5], p_intervall: 1, p_von: freitag, p_bis: plus(freitag, 14) });
    expect(fremd.error?.code).toBe('42501');
    expect((await anlegen(c['A.buero'], 'A', { bis: freitag, ohne: [freitag] })).error?.message).toMatch(/keinen einzigen/);
    expect(sql(`select count(*) from plan_serie where firma_id='${F.A.firma}';`)).toBe('0');
  });

  it('Chefmonteur, Monteur und fremde Firma legen nichts an; direkt in plan_serie schreibt niemand', async () => {
    schalter('B', true);
    for (const k of ['A.chef', 'A.monteur'] as const) {
      const { error } = await anlegen(c[k], 'A');
      expect(error?.code, k).toBe('42501');
    }
    // Büro B mit Team/Baustelle von A
    expect((await anlegen(c['B.buero'], 'A')).error?.code).toBe('42501');
    const direkt = await c['A.buero'].from('plan_serie').insert({ wochentage: [5], intervall: 1, von: freitag, bis: freitag }).select('id');
    expect(direkt.error).not.toBeNull();
    expect(sql(`select count(*) from plan_serie where firma_id in ('${F.A.firma}','${F.B.firma}');`)).toBe('0');
  });

  it('lesen: die eigene Firma ja, die fremde nicht', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    for (const k of ['A.buero', 'A.chef', 'A.monteur'] as const) {
      const r = await c[k].from('plan_serie').select('id').eq('id', s);
      expect(r.data, k).toHaveLength(1);
    }
    expect((await c['B.buero'].from('plan_serie').select('id').eq('id', s)).data ?? []).toEqual([]);
    expect((await c['B.buero'].from('jahresplan').select('id').eq('serie_id', s)).data ?? []).toEqual([]);
  });
});

describe('Ändern und löschen', () => {
  it('«dieser und alle folgenden»: ab dem gewählten Tag, frühere bleiben; Terminhistorie und Verlauf mit Anlass', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    const ab = plus(freitag, 14);
    sql(`delete from plan_verlauf where firma_id='${F.A.firma}';`);
    const { data: n, error } = await c['A.buero'].rpc('serie_aendern', {
      p_id: idAm(s, ab), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle,
      p_team: 'aaaaaaaa-0000-4000-8000-0000000000a2', p_baustelle: 'aaaaaaaa-0000-4000-8000-0000000000b2',
      p_beginn_min: 420, p_treffpunkt: 'werkhof', p_hinweis: 'Kontrolle', p_grund: null,
    });
    expect(error).toBeNull();
    expect(n).toBe(6);
    const z = zeilen(s);
    expect(z.slice(0, 2).every((x) => x.includes(`|${F.A.team}|${F.A.baustelle}|baustelle|`))).toBe(true);
    expect(z.slice(2).every((x) => x.includes('|aaaaaaaa-0000-4000-8000-0000000000a2|aaaaaaaa-0000-4000-8000-0000000000b2|werkhof|'))).toBe(true);
    // Terminhistorie wie in der App: Team, Baustelle, Treffpunkt — mit lesbaren Werten und Grund
    expect(sql(`select string_agg(distinct feld||':'||alt||'→'||neu, ' ; ' order by feld||':'||alt||'→'||neu) from planaenderung p join jahresplan j on j.id=p.jahresplan_id where j.serie_id='${s}';`))
      .toBe('baustelle:900001 Baustelle A→900002 Baustelle A2 ; team:Team A1→Team A2 ; treffpunkt:Baustelle→Werkhof');
    expect(sql(`select count(distinct jahresplan_id)||'|'||min(grund) from planaenderung p join jahresplan j on j.id=p.jahresplan_id where j.serie_id='${s}';`))
      .toMatch(/^6\|Serie: ab \d\d\.\d\d\. alle folgenden$/);
    expect(sql(`select count(*)||'|'||count(*) filter (where anlass->>'art'='serie_aendern' and anlass->>'umfang'='folgende' and anlass->>'ab'='${ab}')
      from plan_verlauf where firma_id='${F.A.firma}' and aktion='geaendert';`)).toBe('6|6');
  });

  it('«nur dieser» geht wie jeder Einsatz über die Tabelle — die anderen Tage bleiben', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    const id = idAm(s, plus(freitag, 7));
    const r = await c['A.buero'].from('jahresplan').update({ treffpunkt: 'werkhof' }).match({ id, team_id: F.A.team, baustelle_id: F.A.baustelle }).select('id,serie_id');
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ id, serie_id: s }]);
    expect(zeilen(s).filter((x) => x.includes('|werkhof|'))).toHaveLength(1);
  });

  it('Überschreibschutz: steht der Einsatz nicht mehr so da, ändert sich nichts (RPS01)', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    const vorher = zeilen(s).join(',');
    const r = await c['A.buero'].rpc('serie_aendern', {
      p_id: idAm(s, freitag), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: 'aaaaaaaa-0000-4000-8000-0000000000b2',
      p_team: F.A.team, p_baustelle: F.A.baustelle, p_beginn_min: 600, p_treffpunkt: null, p_hinweis: null, p_grund: null,
    });
    expect(r.error?.code).toBe('RPS01');
    expect(zeilen(s).join(',')).toBe(vorher);
  });

  it('«dieser und alle folgenden» löschen: ab dem Tag weg, frühere bleiben, Verlauf mit Anlass', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    const { data: n, error } = await c['A.buero'].rpc('serie_loeschen', { p_id: idAm(s, plus(freitag, 21)), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle });
    expect(error).toBeNull();
    expect(n).toBe(5);
    expect(zeilen(s).map((x) => x.split('|')[0])).toEqual([freitag, plus(freitag, 7), plus(freitag, 14)]);
    expect(sql(`select count(*) from plan_verlauf where firma_id='${F.A.firma}' and aktion='geloescht' and anlass->>'art'='serie_loeschen';`)).toBe('5');
  });

  it('Chefmonteur, Monteur und fremde Firma ändern und löschen nichts', async () => {
    const { data } = await anlegen(c['A.buero'], 'A');
    const s = (data as { serie_id: string }).serie_id;
    const vorher = zeilen(s).join(',');
    for (const k of ['A.chef', 'A.monteur', 'B.buero'] as const) {
      const a = await c[k].rpc('serie_aendern', { p_id: idAm(s, freitag), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle,
        p_team: F.A.team, p_baustelle: F.A.baustelle, p_beginn_min: 600, p_treffpunkt: null, p_hinweis: null, p_grund: null });
      expect(a.error, k).not.toBeNull();
      const l = await c[k].rpc('serie_loeschen', { p_id: idAm(s, freitag), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle });
      expect(l.error, k).not.toBeNull();
    }
    expect(zeilen(s).join(',')).toBe(vorher);
  });
});

describe('Vergangene Serien-Tage', () => {
  /** Serie, die vor drei Wochen begann (wie nach ein paar Wochen Betrieb) — per SQL, mit eingeschaltetem Schalter */
  function laufendeSerie(): string {
    const von = plus(freitag, -21);
    const s = sql(`insert into plan_serie (firma_id, wochentage, von, bis) values ('${F.A.firma}', '{5}', '${von}', '${plus(freitag, 14)}') returning id;`).split('\n')[0];
    sql(`insert into jahresplan (team_id, baustelle_id, von, bis, firma_id, serie_id)
         select '${F.A.team}', '${F.A.baustelle}', t, t, '${F.A.firma}', '${s}' from serie_tage('{5}', 1::smallint, '${von}', '${plus(freitag, 14)}') t;`);
    return s;
  }

  it('die App ändert und löscht keinen vergangenen Serien-Tag', async () => {
    const s = laufendeSerie();
    const alt = idAm(s, plus(freitag, -14));
    const u = await c['A.buero'].from('jahresplan').update({ hinweis: 'nachträglich' }).eq('id', alt).select('id');
    expect(u.error?.code).toBe('42501');
    const d = await c['A.buero'].from('jahresplan').delete().eq('id', alt).select('id');
    expect(d.error?.code).toBe('42501');
    const f = await c['A.buero'].rpc('serie_aendern', { p_id: alt, p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle,
      p_team: F.A.team, p_baustelle: F.A.baustelle, p_beginn_min: 600, p_treffpunkt: null, p_hinweis: null, p_grund: null });
    expect(f.error?.message).toMatch(/bleiben, wie sie waren/);
    expect(sql(`select count(*) from jahresplan where serie_id='${s}' and hinweis is not null;`)).toBe('0');
  });

  it('«alle folgenden» ab einem künftigen Tag lässt die vergangenen stehen', async () => {
    const s = laufendeSerie();
    const n = await c['A.buero'].rpc('serie_loeschen', { p_id: idAm(s, freitag), p_umfang: 'folgende', p_stand_team: F.A.team, p_stand_baustelle: F.A.baustelle });
    expect(n.error).toBeNull();
    expect(n.data).toBe(3);
    expect(zeilen(s).map((x) => x.split('|')[0])).toEqual([plus(freitag, -21), plus(freitag, -14), plus(freitag, -7)]);
  });

  it('Demo-Firma: «Alles leeren» darf auch vergangene Serien-Tage und die Regel löschen; echte Firma nicht', async () => {
    const s = laufendeSerie();
    const echt = await c['A.buero'].from('plan_serie').delete().eq('id', s).select('id');
    expect(echt.data ?? []).toEqual([]);
    demo('A', true);
    const d = await c['A.buero'].from('jahresplan').delete().eq('serie_id', s).select('id');
    expect(d.error).toBeNull();
    expect(d.data).toHaveLength(6);
    const r = await c['A.buero'].from('plan_serie').delete().eq('id', s).select('id');
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  });
});
