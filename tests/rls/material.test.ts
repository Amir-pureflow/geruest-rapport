/**
 * Materialliste und Rolle «Lagerist» (T-17, Migration 0064) gegen die LOKALE Supabase, je Rolle so angemeldet, wie die
 * App schreibt: Büro (Firmen-Zugang), Chefmonteur, Monteur, Lagerist (Konto über `konto_anlegen`), fremde Firma.
 *   - Chefmonteur meldet und ändert, bis das Lager abhakt; Monteur, Lagerist, Büro (ausser Demo) melden nicht.
 *   - Lagerist und Büro haken ab; Chefmonteur und Monteur nicht.
 *   - Lagerist liest keine Stunden, keine Regie, keine Personaldaten, keine Dateien.
 *   - Schalter `funk_material` aus → keine Liste, kein Abhaken, keine Favoriten, kein Lager-Konto; Demo-Firma ausgenommen.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8' }).trim();
const LAGER_PERSON = 'aaaaaaaa-0000-4000-8000-0000000000e9';
const LAGER_PERSON_B = 'bbbbbbbb-0000-4000-8000-0000000000e9';
const uuid = () => crypto.randomUUID();

function client(): SupabaseClient {
  return createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
}
async function anmelden(email: string, passwort = PASSWORT): Promise<SupabaseClient> {
  const c = client();
  const { error } = await c.auth.signInWithPassword({ email, password: passwort });
  if (error) throw error;
  return c;
}

const c = {} as Record<`${Firma}.${Rolle}` | 'A.lager', SupabaseClient>;
let heute = '';
const tagPlus = (n: number) => sql(`select (heute_ch() + ${n})::text;`);

const schalter = (f: Firma, an: boolean) => sql(`update firma set funk_material=${an} where id='${F[f].firma}';`);
const demo = (f: Firma, an: boolean) => sql(`update firma set ist_demo=${an} where id='${F[f].firma}';`);
const aufraeumen = () => sql(`delete from materialliste where firma_id in ('${F.A.firma}','${F.B.firma}');
  delete from material_favorit where firma_id in ('${F.A.firma}','${F.B.firma}');`);

function fassung(x: Partial<{ id: string; baustelle_id: string; team_id: string | null; tag: string; bemerkung: string | null; positionen: { id: string; bezeichnung: string; menge: string | null }[]; erstellt_von_name: string }> = {}) {
  return {
    id: uuid(), baustelle_id: F.A.baustelle, team_id: F.A.team, tag: heute, bemerkung: null,
    positionen: [{ id: uuid(), bezeichnung: 'Rahmen 2.0 m', menge: '20' }, { id: uuid(), bezeichnung: 'Belag 3.0 m', menge: '30' }],
    ...x,
  };
}
const speichern = (k: SupabaseClient, p: object) => k.rpc('materialliste_speichern', { p });
const haken = (k: SupabaseClient, liste: string, pos: string | null, an: boolean) => k.rpc('material_abhaken', { p_liste: liste, p_position: pos, p_erledigt: an });

beforeAll(async () => {
  await testdatenAnlegen();
  aufraeumen();
  schalter('A', true);
  schalter('B', false);
  demo('A', false);
  demo('B', false);
  heute = sql('select heute_ch()::text;');
  for (const f of ['A', 'B'] as const) for (const r of ['buero', 'chef', 'monteur'] as const) c[`${f}.${r}`] = await anmelden(konto(f, r));
  // Lagerist: Person + Konto über die Kontenverwaltung, wie das Büro es in der App anlegt
  sql(`insert into mitarbeiter (id, name, typ, funktion, sprache, aktiv, oev_standard, km_standard, firma_id) values
    ('${LAGER_PERSON}', 'Lager A Test', 'intern', 'monteur', 'de', true, false, 0, '${F.A.firma}'),
    ('${LAGER_PERSON_B}', 'Lager B Test', 'intern', 'monteur', 'de', true, false, 0, '${F.B.firma}');`);
  const { data: email, error } = await c['A.buero'].rpc('konto_anlegen', { p_mitarbeiter: LAGER_PERSON, p_benutzername: 'lager.a.test', p_passwort: 'Lager-Test-1234', p_ansicht: 'lager' });
  if (error) throw error;
  c['A.lager'] = await anmelden(email as string, 'Lager-Test-1234');
}, 120_000);

afterAll(() => {
  aufraeumen();
  schalter('A', false);
  demo('A', false);
  sql(`delete from auth.users where id in (select auth_user_id from benutzer where mitarbeiter_id in ('${LAGER_PERSON}','${LAGER_PERSON_B}'));
    delete from mitarbeiter where id in ('${LAGER_PERSON}','${LAGER_PERSON_B}');`);
});

describe('Rolle Lagerist: Konto und Rechte', () => {
  it('das Konto hat die Rolle «lager», die Datenbank kennt sie', async () => {
    const { data } = await c['A.lager'].rpc('aktuelle_rolle');
    expect(data).toBe('lager');
    expect(sql(`select ansicht from benutzer where mitarbeiter_id='${LAGER_PERSON}';`)).toBe('lager');
  });

  it('ohne Schalter kein Lager-Konto (Firma B) — weder über konto_anlegen noch per SQL', async () => {
    const { error } = await c['B.buero'].rpc('konto_anlegen', { p_mitarbeiter: LAGER_PERSON_B, p_benutzername: 'lager.b.test', p_passwort: 'Lager-Test-1234', p_ansicht: 'lager' });
    expect(error?.message).toMatch(/nur mit eingeschalteter Materialliste/);
    expect(() => sql(`update benutzer set ansicht='lager' where mitarbeiter_id='${F.B.monteur}';`)).toThrow(/nur mit eingeschalteter Materialliste/);
    expect(sql(`select ansicht from benutzer where mitarbeiter_id='${F.B.monteur}';`)).toBe('monteur');
  });

  it('Rolle ändern zu Lagerist ohne Schalter: abgelehnt', async () => {
    const { error } = await c['B.buero'].rpc('konto_rolle', { p_mitarbeiter: F.B.monteur, p_ansicht: 'lager' });
    expect(error?.message).toMatch(/nur mit eingeschalteter Materialliste/);
  });

  it('Lagerist, Chefmonteur und Monteur verwalten keine Konten', async () => {
    for (const k of [c['A.lager'], c['A.chef'], c['A.monteur']]) {
      const { error } = await k.rpc('konto_anlegen', { p_mitarbeiter: F.A.monteur2, p_benutzername: 'x.y', p_passwort: 'Lager-Test-1234', p_ansicht: 'lager' });
      expect(error?.message).toMatch(/Konten verwaltet das Büro/);
    }
    expect((await c['A.lager'].rpc('konten_der_firma')).error?.message).toMatch(/Konten verwaltet das Büro/);
  });

  it('Lagerist liest keine Stunden, keine Regie, keine Personaldaten', async () => {
    for (const t of ['tagesmeldung', 'zeiteintrag', 'regierapport', 'regie_position', 'zustellung_log', 'freigabe_log', 'foto', 'kunde', 'team_mitglied', 'jahresplan', 'abwesenheit', 'zusatzauftrag', 'posteingang']) {
      const { data, error } = await c['A.lager'].from(t).select('*').limit(5);
      expect(error, t).toBeNull();
      expect(data, t).toEqual([]);
    }
    // Sichten mit Beträgen (security_invoker) erben das
    expect((await c['A.lager'].from('regie_auswertung').select('*').limit(5)).data ?? []).toEqual([]);
  });

  it('Lagerist sieht von den Mitarbeitenden nur sich selbst', async () => {
    const { data } = await c['A.lager'].from('mitarbeiter').select('id,name');
    expect(data).toEqual([{ id: LAGER_PERSON, name: 'Lager A Test' }]);
  });

  it('Lagerist liest, was er braucht: Firma, Baustelle, Team', async () => {
    expect((await c['A.lager'].from('baustelle').select('id')).data).toEqual([{ id: F.A.baustelle }]);
    expect((await c['A.lager'].from('team').select('bezeichnung')).data).toEqual([{ bezeichnung: 'Team A1' }]);
    expect((await c['A.lager'].from('firma').select('funk_material')).data).toEqual([{ funk_material: true }]);
  });

  it('Lagerist holt keine Dateien aus dem Speicher (Fotos, Sprachnotizen, PDFs)', async () => {
    const { data, error } = await c['A.lager'].storage.from('anhaenge').download(`fotos/${F.A.meldungUuid}/foto-A.jpg`);
    expect(data).toBeNull();
    expect(error).not.toBeNull();
    const m = await c['A.monteur'].storage.from('anhaenge').download(`fotos/${F.A.meldungUuid}/foto-A.jpg`);
    expect(m.error).toBeNull(); // für die anderen Rollen unverändert
  });

  it('andere Rollen lesen unverändert (Monteur sieht weiter Stunden)', async () => {
    expect(((await c['A.monteur'].from('zeiteintrag').select('id')).data ?? []).length).toBe(3);
    expect(((await c['A.chef'].from('mitarbeiter').select('id')).data ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it('Lagerist schreibt nirgends direkt', async () => {
    const t = await c['A.lager'].from('tagesmeldung').insert({ client_uuid: uuid(), team_id: F.A.team, datum: heute, baustelle_id: F.A.baustelle, normalfall: true }).select('id');
    expect(t.error).not.toBeNull();
    const b = await c['A.lager'].from('baustelle').update({ bezeichnung: 'X' }).eq('id', F.A.baustelle).select('id');
    expect(b.data ?? []).toEqual([]);
    const l = await c['A.lager'].from('materialliste').insert({ id: uuid(), baustelle_id: F.A.baustelle, tag: heute }).select('id');
    expect(l.error).not.toBeNull();
  });
});

describe('Materialliste: melden je Rolle', () => {
  it('Chefmonteur meldet; dieselbe Fassung nochmals ändert nichts (Warteschlange, Regel #5)', async () => {
    const p = fassung({ bemerkung: '  Abholung 6:30 ' });
    const a = await speichern(c['A.chef'], p);
    expect(a.error).toBeNull();
    expect(a.data).toBe(p.id);
    const b = await speichern(c['A.chef'], p);
    expect(b.error).toBeNull();
    expect(sql(`select count(*) from materialliste where id='${p.id}';`)).toBe('1');
    expect(sql(`select string_agg(menge||' '||bezeichnung, ', ' order by reihenfolge) from materialposition where liste_id='${p.id}';`)).toBe('20 Rahmen 2.0 m, 30 Belag 3.0 m');
    expect(sql(`select firma_id||'|'||bemerkung||'|'||erstellt_von_name from materialliste where id='${p.id}';`)).toBe(`${F.A.firma}|Abholung 6:30|Chef A`);
  });

  it('Chefmonteur ändert: Position weg, neue dazu, Menge geändert, Tag morgen', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    const neu = { ...p, tag: tagPlus(1), positionen: [{ ...p.positionen[0], menge: '24' }, { id: uuid(), bezeichnung: 'Gerüstnetz', menge: null }] };
    expect((await speichern(c['A.chef'], neu)).error).toBeNull();
    expect(sql(`select string_agg(coalesce(menge,'-')||' '||bezeichnung, ', ' order by reihenfolge) from materialposition where liste_id='${p.id}';`)).toBe('24 Rahmen 2.0 m, - Gerüstnetz');
    expect(sql(`select tag::text from materialliste where id='${p.id}';`)).toBe(tagPlus(1));
  });

  it('mehrere Listen am selben Tag für dieselbe Baustelle', async () => {
    await speichern(c['A.chef'], fassung());
    await speichern(c['A.chef'], fassung());
    expect(Number(sql(`select count(*) from materialliste where firma_id='${F.A.firma}' and tag=heute_ch();`))).toBeGreaterThanOrEqual(2);
  });

  it.each(['A.monteur', 'A.lager', 'A.buero'] as const)('%s meldet keine Liste', async (k) => {
    const { error } = await speichern(c[k], fassung());
    expect(error?.code).toBe('42501');
  });

  it('fremde Firma: Baustelle von A gibt es für B nicht; ohne Schalter gar nichts', async () => {
    schalter('B', true);
    try {
      const { error } = await speichern(c['B.chef'], fassung());
      expect(error?.code).toBe('23503');
      const t = await speichern(c['B.chef'], fassung({ baustelle_id: F.B.baustelle, team_id: F.A.team }));
      expect(t.error?.code).toBe('23503');
    } finally { schalter('B', false); }
    const { error } = await speichern(c['B.chef'], fassung({ baustelle_id: F.B.baustelle, team_id: F.B.team }));
    expect(error?.code).toBe('42501');
    expect(error?.message).toMatch(/nicht eingeschaltet/);
  });

  it('fremde Firma überschreibt keine Liste von A (gleiche id)', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    schalter('B', true);
    try {
      const { error } = await speichern(c['B.chef'], { ...p, baustelle_id: F.B.baustelle, team_id: F.B.team });
      expect(error?.code).toBe('42501');
    } finally { schalter('B', false); }
    expect(sql(`select baustelle_id from materialliste where id='${p.id}';`)).toBe(F.A.baustelle);
  });

  it('nur heute bis in einer Woche; leere Liste und leere Position abgelehnt', async () => {
    expect((await speichern(c['A.chef'], fassung({ tag: tagPlus(10) }))).error?.code).toBe('22023');
    expect((await speichern(c['A.chef'], fassung({ tag: tagPlus(-5) }))).error?.code).toBe('22023');
    expect((await speichern(c['A.chef'], fassung({ positionen: [] }))).error?.code).toBe('22023');
    expect((await speichern(c['A.chef'], fassung({ positionen: [{ id: uuid(), bezeichnung: '   ', menge: null }] }))).error?.code).toBe('22023');
  });

  it('Name aus der Fassung gilt nur in der Demo-Firma', async () => {
    const p = fassung({ erstellt_von_name: 'Erfunden' });
    await speichern(c['A.chef'], p);
    expect(sql(`select erstellt_von_name from materialliste where id='${p.id}';`)).toBe('Chef A');
  });
});

describe('Lesen je Rolle', () => {
  let id = '';
  beforeAll(async () => { const p = fassung(); id = p.id; await speichern(c['A.chef'], p); });

  it.each(['A.buero', 'A.chef', 'A.monteur', 'A.lager'] as const)('%s liest Liste und Positionen der eigenen Firma', async (k) => {
    const { data, error } = await c[k].from('materialliste').select('id, positionen:materialposition(id), baustelle:baustelle_id(konto_nr)').eq('id', id);
    expect(error).toBeNull();
    expect(data).toHaveLength(1);
    expect((data![0] as unknown as { positionen: unknown[] }).positionen).toHaveLength(2);
  });

  it.each(['B.buero', 'B.chef', 'B.monteur'] as const)('%s sieht nichts von Firma A', async (k) => {
    expect((await c[k].from('materialliste').select('id').eq('id', id)).data).toEqual([]);
    expect((await c[k].from('materialposition').select('id').eq('liste_id', id)).data).toEqual([]);
  });
});

describe('Abhaken je Rolle', () => {
  it('Lagerist hakt eine Position ab; Chefmonteur ändert sie danach nicht mehr, zieht nicht mehr zurück', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    const a = await haken(c['A.lager'], p.id, p.positionen[0].id, true);
    expect(a.error).toBeNull();
    expect(a.data).toBeNull(); // Liste noch nicht ganz erledigt
    // Chefmonteur ändert die abgehakte Position und lässt sie weg — sie bleibt, wie sie war
    const r = await speichern(c['A.chef'], { ...p, positionen: [{ ...p.positionen[1], menge: '31' }, { id: uuid(), bezeichnung: 'Leiter', menge: '1' }] });
    expect(r.error).toBeNull();
    expect(sql(`select string_agg(menge||' '||bezeichnung||case when erledigt then ' ✓' else '' end, ', ' order by bezeichnung) from materialposition where liste_id='${p.id}';`))
      .toBe('31 Belag 3.0 m, 1 Leiter, 20 Rahmen 2.0 m ✓');
    expect((await c['A.chef'].rpc('materialliste_loeschen', { p_id: p.id })).error?.code).toBe('RPM01');
  });

  it('letzte Position abgehakt → Liste erledigt; Chefmonteur kann nicht mehr ändern (RPM01)', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    await haken(c['A.lager'], p.id, p.positionen[0].id, true);
    const b = await haken(c['A.lager'], p.id, p.positionen[1].id, true);
    expect(b.error).toBeNull();
    expect(b.data).not.toBeNull();
    expect(sql(`select erledigt_von from materialliste where id='${p.id}';`)).toBe('Lager A Test');
    const { error } = await speichern(c['A.chef'], p);
    expect(error?.code).toBe('RPM01');
  });

  it('Büro hakt die ganze Liste ab und öffnet sie wieder', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    expect((await haken(c['A.buero'], p.id, null, true)).error).toBeNull();
    expect(sql(`select (erledigt_am is not null)::text||'|'||(select count(*) from materialposition where liste_id='${p.id}' and erledigt) from materialliste where id='${p.id}';`)).toBe('true|2');
    expect((await haken(c['A.buero'], p.id, null, false)).error).toBeNull();
    expect(sql(`select (erledigt_am is null)::text||'|'||(select count(*) from materialposition where liste_id='${p.id}' and erledigt) from materialliste where id='${p.id}';`)).toBe('true|0');
  });

  it.each(['A.chef', 'A.monteur'] as const)('%s hakt nicht ab', async (k) => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    const { error } = await haken(c[k], p.id, null, true);
    expect(error?.code).toBe('42501');
    expect(sql(`select count(*) from materialposition where liste_id='${p.id}' and erledigt;`)).toBe('0');
  });

  it('direkt in die Tabelle abhaken geht nicht (nur über die Funktion)', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    for (const k of [c['A.lager'], c['A.buero'], c['A.chef']]) {
      const { data } = await k.from('materialposition').update({ erledigt: true }).eq('liste_id', p.id).select('id');
      expect(data ?? []).toEqual([]);
    }
    expect(sql(`select count(*) from materialposition where liste_id='${p.id}' and erledigt;`)).toBe('0');
  });

  it('fremde Firma hakt keine Liste von A ab', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    schalter('B', true);
    try {
      expect((await haken(c['B.buero'], p.id, null, true)).error?.code).toBe('P0002');
    } finally { schalter('B', false); }
    expect(sql(`select count(*) from materialposition where liste_id='${p.id}' and erledigt;`)).toBe('0');
  });

  it('Chefmonteur zieht eine unberührte Liste zurück', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    expect((await c['A.chef'].rpc('materialliste_loeschen', { p_id: p.id })).error).toBeNull();
    expect(sql(`select count(*) from materialliste where id='${p.id}';`)).toBe('0');
    expect((await c['A.chef'].rpc('materialliste_loeschen', { p_id: p.id })).error).toBeNull(); // nochmals: nichts passiert
    expect((await c['A.lager'].rpc('materialliste_loeschen', { p_id: p.id })).error?.code).toBe('42501');
  });
});

describe('Favoriten', () => {
  it('Büro pflegt sie; doppelt abgelehnt', async () => {
    const a = await c['A.buero'].from('material_favorit').insert({ bezeichnung: 'Rahmen 2.0 m', reihenfolge: 10 }).select('id,firma_id');
    expect(a.error).toBeNull();
    expect(a.data?.[0].firma_id).toBe(F.A.firma);
    const b = await c['A.buero'].from('material_favorit').insert({ bezeichnung: 'rahmen 2.0 m', reihenfolge: 20 });
    expect(b.error?.code).toBe('23505');
    const u = await c['A.buero'].from('material_favorit').update({ reihenfolge: 5 }).eq('id', a.data![0].id).select('id');
    expect(u.data).toHaveLength(1);
  });

  it.each(['A.chef', 'A.monteur', 'A.lager'] as const)('%s liest, schreibt aber nicht', async (k) => {
    expect(((await c[k].from('material_favorit').select('id')).data ?? []).length).toBeGreaterThan(0);
    expect((await c[k].from('material_favorit').insert({ bezeichnung: `X ${k}` })).error).not.toBeNull();
    expect((await c[k].from('material_favorit').delete().not('id', 'is', null).select('id')).data ?? []).toEqual([]);
  });

  it('fremde Firma sieht die Favoriten nicht; ohne Schalter legt ihr Büro keine an', async () => {
    expect((await c['B.buero'].from('material_favorit').select('id')).data).toEqual([]);
    expect((await c['B.buero'].from('material_favorit').insert({ bezeichnung: 'Y' })).error).not.toBeNull();
  });
});

describe('Schalter aus, Demo-Firma', () => {
  it('Schalter aus: keine neue Liste, kein Abhaken — Lesen bleibt', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    schalter('A', false);
    try {
      expect((await speichern(c['A.chef'], fassung())).error?.message).toMatch(/nicht eingeschaltet/);
      expect((await haken(c['A.lager'], p.id, null, true)).error?.message).toMatch(/nicht eingeschaltet/);
      expect((await c['A.buero'].from('material_favorit').insert({ bezeichnung: 'Z' })).error).not.toBeNull();
      expect((await c['A.lager'].from('materialliste').select('id').eq('id', p.id)).data).toHaveLength(1);
    } finally { schalter('A', true); }
  });

  it('Demo-Firma: Büro legt auch ohne Schalter Listen an (Demo laden), mit Name und vergangenem Tag, und löscht sie', async () => {
    schalter('A', false);
    demo('A', true);
    try {
      const p = fassung({ tag: tagPlus(-1), erstellt_von_name: 'Nuhi Vaiti' });
      expect((await speichern(c['A.buero'], p)).error).toBeNull();
      expect(sql(`select erstellt_von_name from materialliste where id='${p.id}';`)).toBe('Nuhi Vaiti');
      expect((await haken(c['A.buero'], p.id, null, true)).error).toBeNull();
      const d = await c['A.buero'].from('materialliste').delete().eq('id', p.id).select('id');
      expect(d.data).toHaveLength(1);
      // Der Chefmonteur darf in der Demo nicht mehr als sonst: löschen nur über die Funktion
      const q = fassung();
      await speichern(c['A.chef'], q);
      expect((await c['A.chef'].from('materialliste').delete().eq('id', q.id).select('id')).data ?? []).toEqual([]);
    } finally { demo('A', false); schalter('A', true); }
  });

  it('echte Firma: Büro löscht Listen nicht direkt', async () => {
    const p = fassung();
    await speichern(c['A.chef'], p);
    expect((await c['A.buero'].from('materialliste').delete().eq('id', p.id).select('id')).data ?? []).toEqual([]);
  });
});
