/**
 * Zusatzfunktionen je Firma (Migration 0061, Leitstand 0070, Hintergrund 0072): die acht Schalter `funk_*` in `firma` stellt bei echten Firmen nur
 * PureFlow per SQL ein. Das Büro der Demo-Firma (`ist_demo`) darf sie umlegen, Chefmonteur und Monteur nie, eine fremde
 * Firma nie. Gegen die LOKALE Supabase, angemeldet so, wie die App schreibt.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';

const SPALTEN = ['funk_unterschrift', 'funk_nachtrag', 'funk_material', 'funk_serien', 'funk_chat', 'funk_standort', 'funk_leitstand', 'funk_hintergrund_alt'] as const;
type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8' }).trim();
const firmaId = (f: Firma): string => F[f].firma;
/** Die acht Schalter einer Firma (0061 + funk_leitstand aus 0070 + funk_hintergrund_alt aus 0072), wie sie in der Datenbank stehen: «tfffffff». */
const stand = (f: Firma) => sql(`select ${SPALTEN.map((s) => `(case when ${s} then 't' else 'f' end)`).join('||')} from firma where id='${firmaId(f)}';`);
const allesAus = () => sql(`update firma set ${SPALTEN.map((s) => `${s}=false`).join(',')} where id in ('${F.A.firma}','${F.B.firma}');`);
const demo = (f: Firma, an: boolean) => sql(`update firma set ist_demo=${an} where id='${firmaId(f)}';`);

async function anmelden(f: Firma, rolle: Rolle): Promise<SupabaseClient> {
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  return c;
}

/** So schreibt die App (`funktionSetzen`): eine Spalte, mit Rückgabe der geänderten Zeilen. */
const umlegen = (c: SupabaseClient, f: Firma, spalte: string, an: boolean) =>
  c.from('firma').update({ [spalte]: an }).eq('id', firmaId(f)).select('id');

const c = {} as Record<`${Firma}.${Rolle}`, SupabaseClient>;

beforeAll(async () => {
  await testdatenAnlegen();
  for (const f of ['A', 'B'] as const) for (const r of ['buero', 'chef', 'monteur'] as const) c[`${f}.${r}`] = await anmelden(f, r);
}, 120_000);

beforeEach(() => {
  allesAus();
  demo('A', false);
  demo('B', false);
});

afterAll(() => {
  allesAus();
  demo('A', false);
  demo('B', false);
});

describe('Spalten und Standard', () => {
  it('acht Spalten (0061 + 0070 + 0072), boolean, nicht leer, Standard aus', () => {
    const zeilen = sql(`select column_name||':'||data_type||':'||is_nullable||':'||column_default from information_schema.columns
      where table_schema='public' and table_name='firma' and column_name like 'funk\\_%' order by column_name;`).split('\n');
    expect(zeilen).toEqual([...SPALTEN].sort().map((s) => `${s}:boolean:NO:false`));
  });

  it('eine neue Firma hat alles aus', () => {
    const id = 'cccccccc-0000-4000-8000-000000000061';
    sql(`delete from firma where id='${id}'; insert into firma (id, name) values ('${id}', 'Testbau C AG');`);
    try {
      expect(sql(`select ${SPALTEN.join('::int+')}::int from firma where id='${id}';`)).toBe('0');
    } finally {
      sql(`delete from firma where id='${id}';`);
    }
  });

  it('0072 hat den klassischen Hintergrund nur bei der Gerüst GmbH eingeschaltet', () => {
    expect(sql(`select string_agg(name, ',' order by name) from firma where funk_hintergrund_alt;`)).toBe('Gerüst GmbH');
  });

  it('das Büro liest den Hintergrund-Schalter über die API', async () => {
    sql(`update firma set funk_hintergrund_alt=true where id='${F.A.firma}';`);
    const { data, error } = await c['A.buero'].from('firma').select('funk_hintergrund_alt').eq('id', F.A.firma).single();
    expect(error).toBeNull();
    expect(data).toEqual({ funk_hintergrund_alt: true });
  });

  it('die Büros lesen ihre eigenen Schalter über die API', async () => {
    sql(`update firma set funk_chat=true where id='${F.A.firma}';`);
    const { data, error } = await c['A.buero'].from('firma').select(SPALTEN.join(',')).eq('id', F.A.firma).single();
    expect(error).toBeNull();
    expect(data).toMatchObject({ funk_chat: true, funk_material: false });
  });
});

describe('Echte Firma: nur PureFlow per SQL', () => {
  it.each(SPALTEN)('Büro kann %s nicht einschalten — die Datenbank lehnt ab', async (spalte) => {
    const { error } = await umlegen(c['A.buero'], 'A', spalte, true);
    expect(error?.code).toBe('42501');
    expect(error?.message).toMatch(/nur PureFlow/);
    expect(stand('A')).toBe('ffffffff');
  });

  it('Büro kann eine eingeschaltete Funktion nicht ausschalten', async () => {
    sql(`update firma set funk_material=true where id='${F.A.firma}';`);
    const { error } = await umlegen(c['A.buero'], 'A', 'funk_material', false);
    expect(error?.code).toBe('42501');
    expect(stand('A')).toBe('fftfffff');
  });

  it('Büro ändert die übrigen Einstellungen weiter (gleicher Auslöser)', async () => {
    const { data, error } = await c['A.buero'].from('firma').update({ normaltag_min: 492 }).eq('id', F.A.firma).select('normaltag_min');
    expect(error).toBeNull();
    expect(data).toEqual([{ normaltag_min: 492 }]);
    sql(`update firma set normaltag_min=504 where id='${F.A.firma}';`);
  });

  it('Name, Mail-Domain und Status bleiben wie in 0041 gesperrt', async () => {
    for (const w of [{ name: 'X' }, { mail_domain: 'x.test' }, { aktiv: false }, { ist_demo: true }]) {
      const { error } = await c['A.buero'].from('firma').update(w).eq('id', F.A.firma).select('id');
      expect(error?.code, JSON.stringify(w)).toBe('42501');
    }
    expect(sql(`select name||'|'||aktiv||'|'||ist_demo from firma where id='${F.A.firma}';`)).toBe('Testbau A AG|true|false');
  });

  it('PureFlow per SQL darf', () => {
    sql(`update firma set funk_serien=true, funk_standort=true where id='${F.A.firma}';`);
    expect(stand('A')).toBe('ffftftff');
  });
});

describe('Demo-Firma: das Büro darf umschalten', () => {
  it.each(SPALTEN)('Büro der Demo-Firma schaltet %s ein und wieder aus', async (spalte) => {
    demo('A', true);
    const ein = await umlegen(c['A.buero'], 'A', spalte, true);
    expect(ein.error).toBeNull();
    expect(ein.data).toHaveLength(1);
    expect(sql(`select ${spalte} from firma where id='${F.A.firma}';`)).toBe('t');
    const aus = await umlegen(c['A.buero'], 'A', spalte, false);
    expect(aus.error).toBeNull();
    expect(stand('A')).toBe('ffffffff');
  });

  it('auch in der Demo bleiben Name und Demo-Kennzeichen gesperrt', async () => {
    demo('A', true);
    const { error } = await c['A.buero'].from('firma').update({ ist_demo: false }).eq('id', F.A.firma).select('id');
    expect(error?.code).toBe('42501');
    expect(sql(`select ist_demo from firma where id='${F.A.firma}';`)).toBe('t');
  });
});

describe('Chefmonteur und Monteur: nie', () => {
  for (const rolle of ['chef', 'monteur'] as const) {
    for (const istDemo of [false, true]) {
      it(`${rolle} ${istDemo ? 'der Demo-Firma' : 'einer echten Firma'} ändert nichts`, async () => {
        demo('A', istDemo);
        for (const spalte of SPALTEN) {
          const { data, error } = await umlegen(c[`A.${rolle}`], 'A', spalte, true);
          // Die Regel firma_rolle_aendern lässt keine Zeile durch — mit oder ohne Fehlermeldung, geändert wird nichts
          expect(error === null ? data : [], spalte).toEqual([]);
        }
        expect(stand('A')).toBe('ffffffff');
      });
    }
  }
});

describe('Fremde Firma: nie', () => {
  it('Büro B ändert die Schalter von Firma A nicht — auch nicht, wenn A oder B die Demo ist', async () => {
    for (const [demoA, demoB] of [[false, false], [true, false], [false, true], [true, true]]) {
      demo('A', demoA);
      demo('B', demoB);
      for (const spalte of SPALTEN) {
        const { data, error } = await umlegen(c['B.buero'], 'A', spalte, true);
        expect(error === null ? data : [], `${spalte} demoA=${demoA} demoB=${demoB}`).toEqual([]);
      }
      expect(stand('A')).toBe('ffffffff');
    }
  });

  it('Büro B sieht die Schalter von Firma A nicht', async () => {
    sql(`update firma set funk_chat=true where id='${F.A.firma}';`);
    const { data } = await c['B.buero'].from('firma').select('id,funk_chat').eq('id', F.A.firma);
    expect(data ?? []).toEqual([]);
  });

  it('ohne Anmeldung: nichts', async () => {
    const anon = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await umlegen(anon, 'A', 'funk_chat', true);
    expect(error === null ? data : [], 'anon').toEqual([]);
    expect(stand('A')).toBe('ffffffff');
  });
});
