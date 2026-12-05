/**
 * Regierapport ohne Regie-Meldung (T-31, Migration 0071) gegen die LOKALE Supabase, je Rolle so angemeldet, wie die App
 * schreibt:
 *   - `regierapport_ohne_meldung`: nur das Büro der eigenen Firma, nur im Regie-Modus, Tag nicht in der Zukunft und
 *     höchstens ein Jahr zurück, wiederholbar mit derselben id, keine Zeiteinträge (nicht in den Lohn).
 *   - Arbeitstag: aus der Meldung (auch über `regierapport_anlegen`), nach dem Versand fest; «vom Büro erfasst» fest.
 *   - Die Schutz-Auslöser bleiben wirksam (Positionen nur im Entwurf, Betrag aus den Zeilen auf 5 Rappen).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { positionenAusPersonen } from '../../src/lib/regie_erstellen';
import { rund5 } from '../../src/lib/tarif';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8' }).trim();
const LAGER_PERSON = 'aaaaaaaa-0000-4000-8000-0000000003e9';
const uuid = () => crypto.randomUUID();

async function anmelden(email: string, passwort = PASSWORT): Promise<SupabaseClient> {
  const k = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await k.auth.signInWithPassword({ email, password: passwort });
  if (error) throw error;
  return k;
}

const c = {} as Record<`${Firma}.${Rolle}` | 'A.lager', SupabaseClient>;
let heute = '';
const tag = (n: number) => sql(`select (heute_ch() + ${n})::text;`);
const modus = (f: Firma, m: 'regie' | 'wochenblatt') => sql(`update firma set modus_erfassung='${m}' where id='${F[f].firma}';`);
const demo = (f: Firma, an: boolean) => sql(`update firma set ist_demo=${an} where id='${F[f].firma}';`);
// Gruppenleiter 2.5 h + Monteur 2.5 h (wie im Formular, Fall 2)
const POS = positionenAusPersonen([
  { schluessel: 'a', name: 'Chef A Test', funktion: 'gruppe', min: 150 },
  { schluessel: 'b', name: 'Monteur A Test', funktion: 'monteur', min: 150 },
]);
const anlegen = (k: SupabaseClient, x: Partial<{ p_id: string; p_baustelle: string; p_arbeitstag: string; p_positionen: unknown; p_beschrieb: string | null }> = {}) =>
  k.rpc('regierapport_ohne_meldung', { p_id: uuid(), p_baustelle: F.A.baustelle, p_arbeitstag: tag(-2), p_positionen: POS, p_beschrieb: 'Gerüst versetzt (Test T-31)', p_zusatzauftrag: null, ...x });
const zeiteintraege = () => sql(`select count(*) from zeiteintrag where firma_id in ('${F.A.firma}','${F.B.firma}');`);

beforeAll(async () => {
  await testdatenAnlegen();
  modus('A', 'regie');
  modus('B', 'regie');
  demo('A', false);
  demo('B', false);
  heute = sql('select heute_ch()::text;');
  for (const f of ['A', 'B'] as const) for (const r of ['buero', 'chef', 'monteur'] as const) c[`${f}.${r}`] = await anmelden(konto(f, r));
  sql(`update firma set funk_material=true where id='${F.A.firma}';
    insert into mitarbeiter (id, name, typ, funktion, sprache, aktiv, oev_standard, km_standard, firma_id) values
    ('${LAGER_PERSON}', 'Lager T31 Test', 'intern', 'monteur', 'de', true, false, 0, '${F.A.firma}');`);
  const { data: email, error } = await c['A.buero'].rpc('konto_anlegen', { p_mitarbeiter: LAGER_PERSON, p_benutzername: 'lager.t31.test', p_passwort: 'Lager-Test-1234', p_ansicht: 'lager' });
  if (error) throw error;
  c['A.lager'] = await anmelden(email as string, 'Lager-Test-1234');
}, 120_000);

afterAll(() => {
  modus('A', 'regie');
  demo('A', false);
  sql(`update firma set funk_material=false where id='${F.A.firma}';
    delete from auth.users where id in (select auth_user_id from benutzer where mitarbeiter_id = '${LAGER_PERSON}');
    delete from mitarbeiter where id = '${LAGER_PERSON}';`);
  // Rapporte, Positionen und Meldungen der Testfirmen räumt testdatenAnlegen() beim nächsten Lauf ab
});

describe('Rechte je Rolle', () => {
  it('Büro A legt an: Entwurf, Arbeitstag, «vom Büro erfasst», Betrag aus den Zeilen auf 5 Rappen', async () => {
    const id = uuid();
    const { data, error } = await anlegen(c['A.buero'], { p_id: id });
    expect(error).toBeNull();
    expect(data).toBe(id);
    const z = sql(`select status||'|'||arbeitstag||'|'||erfasst_vom_buero||'|'||(tagesmeldung_id is null)||'|'||betrag_rappen||'|'||coalesce(beschrieb,'') from regierapport where id='${id}';`);
    const summe = POS.reduce((s, p) => s + p.betrag_rappen, 0);
    expect(z).toBe(`entwurf|${tag(-2)}|true|true|${rund5(summe)}|Gerüst versetzt (Test T-31)`);
    expect(sql(`select count(*) from regie_position where regierapport_id='${id}';`)).toBe('2');
    // Büro A sieht ihn mit Spalten über die App-Rechte
    const { data: r } = await c['A.buero'].from('regierapport').select('arbeitstag, erfasst_vom_buero').eq('id', id).single();
    expect(r).toEqual({ arbeitstag: tag(-2), erfasst_vom_buero: true });
  });

  it('Chefmonteur, Monteur und Lagerist dürfen nicht — und sehen nichts', async () => {
    for (const k of [c['A.chef'], c['A.monteur'], c['A.lager']]) {
      const { data, error } = await anlegen(k);
      expect(data).toBeNull();
      expect(error?.code).toBe('42501');
      const { data: liste } = await k.from('regierapport').select('id').eq('erfasst_vom_buero', true);
      expect(liste ?? []).toEqual([]);
    }
  });

  it('fremde Firma: Büro B kann nicht auf die Baustelle von A, sieht die Rapporte von A nicht', async () => {
    const { data, error } = await anlegen(c['B.buero']);
    expect(data).toBeNull();
    expect(error?.message).toMatch(/Baustelle nicht gefunden/);
    const { data: liste } = await c['B.buero'].from('regierapport').select('id').eq('firma_id', F.A.firma);
    expect(liste).toEqual([]);
  });

  it('nicht angemeldet: keine Ausführung', async () => {
    const anon = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await anlegen(anon);
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it('Wochenblatt-Firma (Gerüst GmbH): gibt es nicht', async () => {
    modus('A', 'wochenblatt');
    try {
      const { data, error } = await anlegen(c['A.buero']);
      expect(data).toBeNull();
      expect(error?.message).toMatch(/nur im Regie-Modus/);
    } finally {
      modus('A', 'regie');
    }
  });
});

describe('Eingaben', () => {
  it('Tag: nicht in der Zukunft, höchstens ein Jahr zurück; heute und vor 366 Tagen gehen', async () => {
    expect((await anlegen(c['A.buero'], { p_arbeitstag: tag(1) })).error?.message).toMatch(/Zukunft/);
    expect((await anlegen(c['A.buero'], { p_arbeitstag: tag(-367) })).error?.message).toMatch(/Jahr/);
    expect((await anlegen(c['A.buero'], { p_arbeitstag: heute })).error).toBeNull();
    expect((await anlegen(c['A.buero'], { p_arbeitstag: tag(-366) })).error).toBeNull();
  });

  it('Positionen: leer, zu viele Stunden, negativer Betrag → abgelehnt', async () => {
    expect((await anlegen(c['A.buero'], { p_positionen: [] })).error).not.toBeNull();
    expect((await anlegen(c['A.buero'], { p_positionen: [{ ...POS[0], menge_hundertstel: 2500 }] })).error).not.toBeNull();
    expect((await anlegen(c['A.buero'], { p_positionen: [{ ...POS[0], betrag_rappen: -100 }] })).error).not.toBeNull();
    expect((await anlegen(c['A.buero'], { p_beschrieb: 'x'.repeat(4001) })).error?.message).toMatch(/zu lang/);
  });

  it('wiederholbar: dieselbe id zweimal → ein Rapport, zwei Positionen', async () => {
    const id = uuid();
    expect((await anlegen(c['A.buero'], { p_id: id })).data).toBe(id);
    expect((await anlegen(c['A.buero'], { p_id: id })).data).toBe(id);
    expect(sql(`select count(*) from regierapport where id='${id}';`)).toBe('1');
    expect(sql(`select count(*) from regie_position where regierapport_id='${id}';`)).toBe('2');
  });

  it('nicht in den Lohn: es entstehen keine Zeiteinträge', async () => {
    const vorher = zeiteintraege();
    expect((await anlegen(c['A.buero'])).error).toBeNull();
    expect(zeiteintraege()).toBe(vorher);
  });
});

describe('Arbeitstag und Kennzeichen', () => {
  it('mit Meldung: Arbeitstag = Datum der Meldung (regierapport_anlegen), nicht vom Büro erfasst', async () => {
    // (Der Testrapport aus testdaten.mjs entsteht ohne Auslöser — bestehende Rapporte füllt der Nachtrag in 0071.)
    // neue Meldung ohne Rapport → über den bisherigen Weg (Fall 1)
    const m = uuid();
    sql(`insert into tagesmeldung (id, client_uuid, team_id, datum, baustelle_id, normalfall, firma_id) values
      ('${m}', '${uuid()}', '${F.A.team}', '${tag(-3)}', '${F.A.baustelle}', true, '${F.A.firma}');`);
    const { data: rid, error } = await c['A.buero'].rpc('regierapport_anlegen', { p_meldung: m, p_baustelle: F.A.baustelle, p_zusatzauftrag: null, p_positionen: POS });
    expect(error).toBeNull();
    expect(sql(`select arbeitstag||'|'||erfasst_vom_buero from regierapport where id='${rid}';`)).toBe(`${tag(-3)}|false`);
    // ein anderer Tag lässt sich bei einem Rapport mit Meldung nicht hinschreiben
    await c['A.buero'].from('regierapport').update({ arbeitstag: tag(-5) }).eq('id', rid as string);
    expect(sql(`select arbeitstag from regierapport where id='${rid}';`)).toBe(tag(-3));
  });

  it('«vom Büro erfasst» lässt sich nicht ändern; Arbeitstag im Entwurf ja, nach dem Versand nicht', async () => {
    const id = uuid();
    await anlegen(c['A.buero'], { p_id: id });
    expect((await c['A.buero'].from('regierapport').update({ erfasst_vom_buero: false }).eq('id', id)).error).not.toBeNull();
    expect((await c['A.buero'].from('regierapport').update({ arbeitstag: tag(-4) }).eq('id', id)).error).toBeNull();
    expect(sql(`select arbeitstag from regierapport where id='${id}';`)).toBe(tag(-4));
    sql(`update regierapport set status='versendet', versendet_am=now() where id='${id}';`);
    expect((await c['A.buero'].from('regierapport').update({ arbeitstag: tag(-6) }).eq('id', id)).error).not.toBeNull();
    expect(sql(`select arbeitstag||'|'||erfasst_vom_buero from regierapport where id='${id}';`)).toBe(`${tag(-4)}|true`);
  });

  it('Schutz-Auslöser bleiben wirksam: nach dem Versand keine Positionen mehr, Betrag nicht vom Browser', async () => {
    const id = uuid();
    await anlegen(c['A.buero'], { p_id: id });
    const betrag = sql(`select betrag_rappen from regierapport where id='${id}';`);
    await c['A.buero'].from('regierapport').update({ betrag_rappen: 1 }).eq('id', id);
    expect(sql(`select betrag_rappen from regierapport where id='${id}';`)).toBe(betrag);
    sql(`update regierapport set status='versendet', versendet_am=now() where id='${id}';`);
    const { error } = await c['A.buero'].from('regie_position').insert({ regierapport_id: id, tarif_code: 'monteur', bezeichnung: 'Nachher', menge_hundertstel: 100, ansatz_rappen: 10800, betrag_rappen: 10800 });
    expect(error).not.toBeNull();
    expect(sql(`select count(*) from regie_position where regierapport_id='${id}';`)).toBe('2');
  });

  it('direkt (am Formular vorbei): «vom Büro erfasst» nicht frei setzbar, Arbeitstag begrenzt — beim Anlegen und Ändern', async () => {
    const k = c['A.buero'];
    const neu = (x: object) => k.from('regierapport').insert({ id: uuid(), baustelle_id: F.A.baustelle, betrag_rappen: 0, ...x });
    expect((await neu({ arbeitstag: tag(-2), erfasst_vom_buero: true })).error?.message).toMatch(/nur über/);
    expect((await neu({ arbeitstag: tag(1) })).error?.message).toMatch(/Zukunft/);
    expect((await neu({ arbeitstag: tag(-367) })).error?.message).toMatch(/Jahr/);
    // im Rahmen und ohne Kennzeichen: geht wie bisher (z. B. ältere App-Fassung)
    const ok = uuid();
    expect((await k.from('regierapport').insert({ id: ok, baustelle_id: F.A.baustelle, betrag_rappen: 0, arbeitstag: tag(-2) })).error).toBeNull();
    expect(sql(`select erfasst_vom_buero from regierapport where id='${ok}';`)).toBe('f');
    // Ändern im Entwurf: in die Zukunft oder über ein Jahr zurück nicht
    const id = uuid();
    await anlegen(k, { p_id: id });
    expect((await k.from('regierapport').update({ arbeitstag: tag(1) }).eq('id', id)).error?.message).toMatch(/Zukunft/);
    expect((await k.from('regierapport').update({ arbeitstag: tag(-367) }).eq('id', id)).error?.message).toMatch(/Jahr/);
    expect(sql(`select arbeitstag from regierapport where id='${id}';`)).toBe(tag(-2));
    // der Schalter der RPC gilt nur für ihr eigenes Insert — danach ist er wieder aus
    expect((await neu({ arbeitstag: tag(-2), erfasst_vom_buero: true })).error).not.toBeNull();
  });

  it('Demo-Firma ausgenommen: das Kennzeichen lässt sich beim Zurücksetzen der Demo schreiben', async () => {
    const id = uuid();
    await anlegen(c['A.buero'], { p_id: id });
    demo('A', true);
    try {
      expect((await c['A.buero'].from('regierapport').update({ erfasst_vom_buero: false }).eq('id', id)).error).toBeNull();
      // «Demo laden» legt das Beispiel «vom Büro erfasst» direkt an
      expect((await c['A.buero'].from('regierapport').insert({ id: uuid(), baustelle_id: F.A.baustelle, betrag_rappen: 0, arbeitstag: tag(-2), erfasst_vom_buero: true })).error).toBeNull();
    } finally {
      demo('A', false);
    }
  });
});
