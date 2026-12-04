/**
 * Live-Standort (Migration 0067, T-20): Schalter, Rollen, Arbeitszeit auf dem Server, kein Verlauf, Veraltung, Pause,
 * Aufräumen, Demo. Gegen die LOKALE Supabase, angemeldet so, wie die App sendet und liest.
 *
 * Die Arbeitszeit hängt an der Uhr. Die echte Prüfung (`standort_fenster_offen_intern` mit fester Zeit) läuft zuerst;
 * danach ersetzt der Test die Funktion kurz durch «offen» bzw. «zu» und stellt am Ende die Fassung aus der Datenbank wieder her.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8' }).trim();
const BERN = { lat: 46.948123, lon: 7.447391 };

async function anmelden(f: Firma, rolle: Rolle): Promise<SupabaseClient> {
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  return c;
}

const c = {} as Record<`${Firma}.${Rolle}`, SupabaseClient>;
let fensterEcht = '';
let ansichtRegel = '';

const melden = (k: SupabaseClient, team: string, p = BERN, genau: number | null = 23) =>
  k.rpc('standort_melden', { p_team: team, p_lat: p.lat, p_lon: p.lon, p_genau: genau, p_geraet: '11111111-1111-4111-8111-111111111111' });
const pausieren = (k: SupabaseClient, team: string) => k.rpc('standort_pausieren', { p_team: team, p_geraet: null });
const lesen = async (k: SupabaseClient) => {
  const { data, error } = await k.from('standort').select('team_id,lat,lon,genau_m,pausiert,zeit');
  return error ? [] : (data ?? []);
};
const zeilen = () => sql(`select count(*) from standort where firma_id in ('${F.A.firma}','${F.B.firma}');`);
const schalter = (f: Firma, an: boolean) => sql(`update firma set funk_standort=${an} where id='${F[f].firma}';`);
const demo = (f: Firma, an: boolean) => sql(`update firma set ist_demo=${an} where id='${F[f].firma}';`);
/** Fenster künstlich offen/zu (die echte Fassung ist oben gesichert und wird in afterAll zurückgespielt) */
const fenster = (offen: boolean) => sql(`create or replace function standort_fenster_offen_intern(p_firma uuid, p_jetzt timestamptz default now())
  returns boolean language sql stable security definer set search_path = public as $$ select ${offen} $$;`);

beforeAll(async () => {
  await testdatenAnlegen();
  fensterEcht = sql(`select pg_get_functiondef('standort_fenster_offen_intern(uuid, timestamptz)'::regprocedure);`);
  ansichtRegel = sql(`select pg_get_constraintdef(oid) from pg_constraint where conname='benutzer_ansicht_check';`);
  for (const f of ['A', 'B'] as const) for (const r of ['buero', 'chef', 'monteur'] as const) c[`${f}.${r}`] = await anmelden(f, r);
}, 120_000);

beforeEach(() => {
  sql(`delete from standort where firma_id in ('${F.A.firma}','${F.B.firma}');`);
  schalter('A', false); schalter('B', false); demo('A', false); demo('B', false);
  fenster(true);
});

afterAll(() => {
  sql(fensterEcht + ';');
  sql(`delete from standort where firma_id in ('${F.A.firma}','${F.B.firma}');
    update firma set funk_standort=false, ist_demo=false, feierabend_min=1080, arbeitsbeginn_min=420 where id in ('${F.A.firma}','${F.B.firma}');
    update baustelle set lat=null, lon=null, lage_quelle=null where id in ('${F.A.baustelle}','${F.B.baustelle}');`);
});

describe('Spalte, Tabelle, Arbeitszeit auf dem Server', () => {
  it('Feierabend: Standard 18:00, nur 15:00–22:00', () => {
    expect(sql(`select feierabend_min from firma where id='${F.A.firma}';`)).toBe('1080');
    expect(() => sql(`update firma set feierabend_min=800 where id='${F.A.firma}';`)).toThrow(/firma_feierabend_check/);
    expect(() => sql(`update firma set feierabend_min=1400 where id='${F.A.firma}';`)).toThrow(/firma_feierabend_check/);
  });

  it('echtes Fenster: Arbeitstag ab Arbeitsbeginn bis vor Feierabend (Zürcher Zeit), nie Wochenende/Feiertag', () => {
    sql(fensterEcht + ';');
    const offen = (zeit: string) => sql(`select standort_fenster_offen_intern('${F.A.firma}', '${zeit}'::timestamptz);`);
    expect(offen('2026-12-03 06:59 Europe/Zurich')).toBe('f');
    expect(offen('2026-12-03 07:00 Europe/Zurich')).toBe('t');
    expect(offen('2026-12-03 17:59 Europe/Zurich')).toBe('t');
    expect(offen('2026-12-03 18:00 Europe/Zurich')).toBe('f');
    expect(offen('2026-07-02 07:00 Europe/Zurich')).toBe('t'); // Sommerzeit
    expect(offen('2026-12-05 10:00 Europe/Zurich')).toBe('f'); // Samstag
    expect(offen('2026-12-25 10:00 Europe/Zurich')).toBe('f'); // Weihnachten
    expect(offen('2027-01-02 10:00 Europe/Zurich')).toBe('f'); // Berchtoldstag
    sql(`update firma set arbeitsbeginn_min=390, feierabend_min=1020 where id='${F.A.firma}';`);
    expect(offen('2026-12-03 06:30 Europe/Zurich')).toBe('t');
    expect(offen('2026-12-03 17:00 Europe/Zurich')).toBe('f');
    sql(`update firma set arbeitsbeginn_min=420, feierabend_min=1080 where id='${F.A.firma}';`);
    expect(sql(`select standort_fenster_offen_intern('00000000-0000-4000-8000-000000000000', now());`)).toBe('f');
  });

  it('Hilfen für die App antworten nur für die EIGENE Firma; die «_intern»-Fassungen erreicht die App nicht', async () => {
    schalter('A', true); schalter('B', true);
    const an = async (k: SupabaseClient, f: Firma) => (await k.rpc('standort_an', { p_firma: F[f].firma })).data;
    const offen = async (k: SupabaseClient, f: Firma) => (await k.rpc('standort_fenster_offen', { p_firma: F[f].firma })).data;
    expect(await an(c['A.buero'], 'A')).toBe(true);
    expect(await an(c['A.buero'], 'B')).toBe(false);
    expect(await an(c['B.chef'], 'A')).toBe(false);
    expect(await offen(c['A.chef'], 'A')).toBe(true);
    expect(await offen(c['A.chef'], 'B')).toBe(false);
    expect(await offen(c['B.buero'], 'A')).toBe(false);
    expect((await c['A.buero'].rpc('standort_an_intern', { p_firma: F.B.firma })).error).not.toBeNull();
    expect((await c['A.buero'].rpc('standort_fenster_offen_intern', { p_firma: F.B.firma })).error).not.toBeNull();
    const anon = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    expect((await anon.rpc('standort_an', { p_firma: F.A.firma })).data ?? false).toBe(false);
  });
});

describe('Migration 0067: Schalter beim ersten Lauf bei allen Firmen aus (E-13)', () => {
  it('erster Lauf schaltet überall aus (auch Demo), ein zweiter Lauf lässt einen bewusst eingeschalteten Schalter stehen', () => {
    const migration = readFileSync(new URL('../../supabase/migrations/0067_standort.sql', import.meta.url), 'utf8');
    // Alles in EINER Transaktion, die am Ende zurückgerollt wird: das geteilte Schema bleibt wie es war.
    // «Erster Lauf» nachgestellt: Spalte feierabend_min weg, wie vor 0067.
    const aus = execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-q', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      input: `begin;
        update firma set funk_standort = true, ist_demo = (id = '${F.A.firma}') where id in ('${F.A.firma}', '${F.B.firma}');
        alter table firma drop column feierabend_min cascade;
        ${migration}
        select 'ERSTER:' || count(*) filter (where funk_standort) || ':' || (select count(*) from information_schema.columns where table_name = 'firma' and column_name = 'feierabend_min') from firma;
        update firma set funk_standort = true where id = '${F.A.firma}';
        ${migration}
        select 'ZWEITER:' || string_agg(funk_standort::text, ',' order by (id = '${F.A.firma}') desc) from firma where id in ('${F.A.firma}', '${F.B.firma}');
        rollback;`,
    });
    const zeile = (k: string) => aus.split(/\r?\n/).find((l) => l.startsWith(k + ':'))?.slice(k.length + 1);
    expect(zeile('ERSTER')).toBe('0:1');           // keine Firma mehr an, Spalte wieder da
    expect(zeile('ZWEITER')).toBe('true,false');  // A bewusst wieder an → bleibt; B bleibt aus
    // zurückgerollt: Schema unverändert
    expect(sql(`select count(*) from information_schema.columns where table_name='firma' and column_name='feierabend_min';`)).toBe('1');
  });
});

describe('Schalter aus: die Datenbank lehnt ab', () => {
  it('Chefmonteur, Firmen-Zugang: kein Punkt, keine Pause', async () => {
    for (const k of [c['A.chef'], c['A.buero']]) {
      const r = await melden(k, F.A.team);
      expect(r.error?.code).toBe('42501');
      expect(r.error?.message).toMatch(/nicht eingeschaltet/);
      expect((await pausieren(k, F.A.team)).error?.code).toBe('42501');
    }
    expect(zeilen()).toBe('0');
  });
  it('Schalter aus → alle Punkte der Firma sofort weg; das Büro sieht nichts', async () => {
    schalter('A', true);
    expect((await melden(c['A.chef'], F.A.team)).error).toBeNull();
    expect(zeilen()).toBe('1');
    schalter('A', false);
    expect(zeilen()).toBe('0');
    expect(await lesen(c['A.buero'])).toEqual([]);
  });
});

describe('Schalter an: wer sendet, wer liest', () => {
  beforeEach(() => schalter('A', true));

  it('Chefmonteur sendet für sein Team — gerundet auf ~50 m, Genauigkeit auf 10 m', async () => {
    const r = await melden(c['A.chef'], F.A.team, BERN, 23);
    expect(r.error).toBeNull();
    expect(sql(`select lat||','||lon||','||genau_m||','||pausiert||','||(geraet is not null) from standort where team_id='${F.A.team}';`))
      .toBe('46.948,7.4475,20,false,true');
  });

  it('kein Verlauf: je Team genau ein Punkt, der letzte', async () => {
    await melden(c['A.chef'], F.A.team, BERN);
    await melden(c['A.chef'], F.A.team, { lat: 46.951, lon: 7.4401 });
    await melden(c['A.buero'], F.A.team, { lat: 46.9522, lon: 7.4389 });
    expect(zeilen()).toBe('1');
    expect(sql(`select lat||','||lon from standort where team_id='${F.A.team}';`)).toBe('46.952,7.439');
  });

  it('Firmen-Zugang (Teamgerät ohne Person) darf senden', async () => {
    expect((await melden(c['A.buero'], F.A.team)).error).toBeNull();
  });

  it('Monteur sendet nie; Bauführer mit eigenem Konto sendet nie (liest aber)', async () => {
    const m = await melden(c['A.monteur'], F.A.team);
    expect(m.error?.code).toBe('42501');
    sql(`update benutzer set ansicht='bauf' where mitarbeiter_id='${F.A.monteur}';`);
    try {
      const b = await melden(c['A.monteur'], F.A.team);
      expect(b.error?.code).toBe('42501');
      expect(b.error?.message).toMatch(/nur das Teamgerät/);
      await melden(c['A.chef'], F.A.team);
      expect((await lesen(c['A.monteur'])).map((x) => x.team_id)).toEqual([F.A.team]);
    } finally {
      sql(`update benutzer set ansicht='monteur' where mitarbeiter_id='${F.A.monteur}';`);
    }
    expect(zeilen()).toBe('1');
  });

  it('fremdes Team, fremde Firma, ohne Anmeldung: nie', async () => {
    expect((await melden(c['A.chef'], F.B.team)).error?.code).toBe('42501');
    schalter('B', true);
    expect((await melden(c['B.chef'], F.A.team)).error?.code).toBe('42501');
    expect((await melden(c['B.buero'], F.A.team)).error?.code).toBe('42501');
    const anon = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    expect((await melden(anon, F.A.team)).error).not.toBeNull();
    expect(zeilen()).toBe('0');
  });

  it('nicht in der Schweiz / ohne Ort / zu ungenau: abgelehnt', async () => {
    expect((await melden(c['A.chef'], F.A.team, { lat: 52.52, lon: 13.40 })).error).not.toBeNull();
    expect((await c['A.chef'].rpc('standort_melden', { p_team: F.A.team, p_lat: null, p_lon: 7.4 })).error).not.toBeNull();
    expect((await melden(c['A.chef'], F.A.team, BERN, 99_999)).error).toBeNull(); // Genauigkeit wird auf 2000 gekappt
    expect(sql(`select genau_m from standort where team_id='${F.A.team}';`)).toBe('2000');
  });

  it('lesen: nur das Büro der eigenen Firma — Chefmonteur, Monteur, fremdes Büro, ohne Anmeldung sehen nichts', async () => {
    await melden(c['A.chef'], F.A.team);
    expect((await lesen(c['A.buero'])).map((x) => x.team_id)).toEqual([F.A.team]);
    expect(await lesen(c['A.chef'])).toEqual([]);
    expect(await lesen(c['A.monteur'])).toEqual([]);
    schalter('B', true);
    expect(await lesen(c['B.buero'])).toEqual([]);
    const anon = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    expect(await lesen(anon)).toEqual([]);
  });

  it('andere Rolle (Lagerist aus 0064, falls lokal eingespielt) sieht nichts und sendet nichts', async (ctx) => {
    // Kein Eingriff ins Schema (geteilte Datenbank): nur prüfen, wenn die Rolle «lager» hier schon erlaubt ist
    if (!/'lager'/.test(ansichtRegel)) ctx.skip();
    await melden(c['A.chef'], F.A.team);
    sql(`update firma set funk_material=true where id='${F.A.firma}';`);
    try {
      sql(`update benutzer set ansicht='lager' where mitarbeiter_id='${F.A.monteur}';`);
      expect(sql(`select ansicht from benutzer where mitarbeiter_id='${F.A.monteur}';`)).toBe('lager');
      expect(await lesen(c['A.monteur'])).toEqual([]);
      expect((await melden(c['A.monteur'], F.A.team)).error?.code).toBe('42501');
    } finally {
      sql(`update benutzer set ansicht='monteur' where mitarbeiter_id='${F.A.monteur}'; update firma set funk_material=false where id='${F.A.firma}';`);
    }
  });

  it('direkt in die Tabelle schreibt niemand (auch nicht das Büro)', async () => {
    await melden(c['A.chef'], F.A.team);
    for (const k of [c['A.buero'], c['A.chef'], c['A.monteur']]) {
      const ins = await k.from('standort').insert({ team_id: F.A.team, firma_id: F.A.firma, lat: 46.9, lon: 7.4, pausiert: false });
      expect(ins.error).not.toBeNull();
      const upd = await k.from('standort').update({ lat: 47.0 }).eq('team_id', F.A.team).select('team_id');
      expect(upd.error === null ? upd.data : []).toEqual([]);
      const del = await k.from('standort').delete().eq('team_id', F.A.team).select('team_id');
      expect(del.error === null ? del.data : []).toEqual([]);
    }
    expect(sql(`select lat from standort where team_id='${F.A.team}';`)).toBe('46.948');
  });
});

describe('Veraltung, Pause, Feierabend, Aufräumen', () => {
  beforeEach(() => schalter('A', true));

  it('älter als 15 Minuten: das Büro sieht ihn nicht mehr, Aufräumen löscht ihn', async () => {
    await melden(c['A.chef'], F.A.team);
    sql(`update standort set zeit = now() - interval '14 minutes' where team_id='${F.A.team}';`);
    expect(await lesen(c['A.buero'])).toHaveLength(1);
    sql(`update standort set zeit = now() - interval '16 minutes' where team_id='${F.A.team}';`);
    expect(await lesen(c['A.buero'])).toEqual([]);
    sql(`select standort_aufraeumen();`);
    expect(zeilen()).toBe('0');
  });

  it('Pause: kein Ort mehr in der Datenbank, das Büro sieht «pausiert»; weiter senden hebt sie auf', async () => {
    await melden(c['A.chef'], F.A.team);
    expect((await pausieren(c['A.chef'], F.A.team)).error).toBeNull();
    expect(sql(`select coalesce(lat::text,'-')||','||pausiert from standort where team_id='${F.A.team}';`)).toBe('-,true');
    // auch eine Stunde später noch «pausiert» (am selben Tag) — nicht veraltet
    sql(`update standort set zeit = greatest(now() - interval '1 hour', date_trunc('day', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich') where team_id='${F.A.team}';`);
    expect((await lesen(c['A.buero'])).map((x) => x.pausiert)).toEqual([true]);
    sql(`select standort_aufraeumen();`);
    expect(zeilen()).toBe('1');
    await melden(c['A.chef'], F.A.team);
    expect(sql(`select pausiert from standort where team_id='${F.A.team}';`)).toBe('f');
    expect((await pausieren(c['A.monteur'], F.A.team)).error?.code).toBe('42501');
  });

  it('ausserhalb der Arbeitszeit: Senden abgelehnt (RPS01), Büro sieht nichts, Aufräumen leert', async () => {
    await melden(c['A.chef'], F.A.team);
    await pausieren(c['B.chef'], F.B.team); // B: Schalter aus → abgelehnt, bleibt leer
    fenster(false);
    const r = await melden(c['A.chef'], F.A.team);
    expect(r.error?.code).toBe('RPS01');
    expect((await pausieren(c['A.chef'], F.A.team)).error?.code).toBe('RPS01');
    expect(await lesen(c['A.buero'])).toEqual([]);
    sql(`select standort_aufraeumen();`);
    expect(zeilen()).toBe('0');
  });

  it('Punkte von gestern löscht das Aufräumen in jedem Fall (über Nacht leer)', async () => {
    await melden(c['A.chef'], F.A.team);
    await pausieren(c['A.chef'], F.A.team);
    sql(`update standort set zeit = now() - interval '1 day' where team_id='${F.A.team}';`);
    sql(`select standort_aufraeumen();`);
    expect(zeilen()).toBe('0');
  });

  it('Aufräumen läuft auch beim Senden mit', async () => {
    await melden(c['A.chef'], F.A.team);
    sql(`update standort set zeit = now() - interval '20 minutes' where team_id='${F.A.team}';`);
    schalter('B', true);
    await melden(c['B.chef'], F.B.team);
    expect(sql(`select count(*) from standort where team_id='${F.A.team}';`)).toBe('0');
  });

  it('Aufräumen und Zeitplan: nur postgres, nicht die App', async () => {
    const r = await c['A.buero'].rpc('standort_aufraeumen');
    expect(r.error).not.toBeNull();
    // Zeitplan nur, wo pg_cron da ist (live ja, lokal meist nicht)
    if (sql(`select count(*) from pg_extension where extname='pg_cron';`) === '1') {
      expect(sql(`select count(*) from cron.job where jobname='standort_aufraeumen';`)).toBe('1');
    }
  });
});

describe('Demo: Beispiel-Standorte', () => {
  beforeEach(() => {
    sql(`update baustelle set lat=46.9480, lon=7.4474, lage_quelle='von_hand' where id='${F.A.baustelle}';`);
  });

  it('nur in der Demo-Firma, nur mit Schalter, nur das Büro', async () => {
    schalter('A', true);
    expect((await c['A.buero'].rpc('standort_demo')).error?.code).toBe('42501'); // keine Demo-Firma
    demo('A', true);
    schalter('A', false);
    expect((await c['A.buero'].rpc('standort_demo')).error?.message).toMatch(/nicht eingeschaltet/);
    schalter('A', true);
    expect((await c['A.chef'].rpc('standort_demo')).error?.code).toBe('42501');
    const r = await c['A.buero'].rpc('standort_demo');
    expect(r.error).toBeNull();
    expect(r.data).toBe(1);
    const [p] = await lesen(c['A.buero']);
    expect(p.team_id).toBe(F.A.team);
    expect(Math.abs(p.lat! - 46.948)).toBeLessThan(0.002);
    expect(Math.abs(p.lon! - 7.4474)).toBeLessThan(0.002);
  });

  it('die Demo-Firma sieht ihre Beispielpunkte auch ausserhalb der Arbeitszeit; echte Firmen nicht', async () => {
    demo('A', true);
    schalter('A', true);
    await c['A.buero'].rpc('standort_demo');
    fenster(false);
    expect(await lesen(c['A.buero'])).toHaveLength(1);
    sql(`select standort_aufraeumen();`);
    expect(zeilen()).toBe('1'); // erst nach 15 Minuten weg
    // echte Firma B: selbst ein (von Hand eingefügter) Punkt ist ausserhalb der Arbeitszeit unsichtbar
    schalter('B', true);
    sql(`insert into standort (team_id, firma_id, lat, lon, pausiert) values ('${F.B.team}', '${F.B.firma}', 46.9, 7.4, false);`);
    expect(await lesen(c['B.buero'])).toEqual([]);
  });

  it('Demo laden (Teams löschen) nimmt die Punkte mit: Fremdschlüssel mit «on delete cascade»', () => {
    expect(sql(`select confdeltype from pg_constraint where conrelid='standort'::regclass and contype='f' order by conname;`).split(/\n/)).toEqual(['c', 'c']);
  });
});
