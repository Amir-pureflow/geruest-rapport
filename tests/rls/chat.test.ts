/**
 * Baustellen-Chat und Unterlagen (T-19, Migration 0066) — gegen die LOKALE Supabase. Prüft je Rolle, was die Datenbank
 * zulässt: Büro und Chefmonteur (nur eigene Baustellen), Monteur und Lagerist nichts, fremde Firma nichts; Schalter aus →
 * nichts Neues; nichts löschen, nur zurückziehen; Dateien im Speicher; Posteingang und Benachrichtigung; Demo-Ausnahme.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';

const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';
const sitzungen = new Map<string, SupabaseClient>();
async function als(f: Firma, rolle: Rolle): Promise<SupabaseClient> {
  const k = `${f}.${rolle}`;
  if (sitzungen.has(k)) return sitzungen.get(k)!;
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  sitzungen.set(k, c);
  return c;
}
const uid = (f: Firma, rolle: Rolle) => sql(`select id from auth.users where email='${konto(f, rolle)}';`);

const A = F.A as { firma: string; team: string; baustelle: string; chef: string };
const B = F.B as { firma: string; team: string; baustelle: string; chef: string };
/** Zweite Baustelle von A, auf der Team A nie war */
const A2 = 'aaaaaaaa-0000-4000-8000-0000000000b2';

const schalter = (f: Firma, an: boolean) => sql(`update firma set funk_chat = ${an} where id='${F[f].firma}';`);
const leeren = () => sql(`set session_replication_role = replica;
  delete from chat_gelesen where baustelle_id in ('${A.baustelle}','${B.baustelle}','${A2}');
  delete from baustelle_unterlage where firma_id in ('${A.firma}','${B.firma}');
  delete from chat_nachricht where firma_id in ('${A.firma}','${B.firma}');
  delete from posteingang where firma_id in ('${A.firma}','${B.firma}') and art = 'chat';
  delete from push_ausgang where firma_id in ('${A.firma}','${B.firma}') and art = 'chat';
  delete from push_abo where endpoint like 'https://push.test/chat-%';
  set session_replication_role = origin;
  update firma set ist_demo = false where id in ('${A.firma}','${B.firma}');`);

const text = (c: SupabaseClient, o: Record<string, unknown> = {}) => {
  const id = crypto.randomUUID();
  return c.from('chat_nachricht').insert({ id, baustelle_id: A.baustelle, seite: 'buero', art: 'text', text: 'Kran kommt um 7:30', ...o }).select().single()
    .then((r) => ({ ...r, id }));
};
const zeile = (id: string) => sql(`select row_to_json(n) from chat_nachricht n where id='${id}';`);
const pdf = new TextEncoder().encode('%PDF-1.4\n%%EOF\n');

beforeAll(async () => {
  await testdatenAnlegen();
  sql(`insert into baustelle (id, konto_nr, bezeichnung, status, firma_id) values ('${A2}', '900002', 'Baustelle A2', 'aktiv', '${A.firma}') on conflict (id) do nothing;`);
}, 60000);
beforeEach(() => { leeren(); schalter('A', true); schalter('B', true); });
afterAll(() => {
  leeren(); schalter('A', false); schalter('B', false);
  sql(`set session_replication_role = replica; delete from baustelle where id='${A2}'; set session_replication_role = origin;`);
});

describe('Schalter', () => {
  it('aus: keine neue Nachricht, keine Unterlage — auch nicht für das Büro', async () => {
    schalter('A', false);
    const r = await text(await als('A', 'buero'));
    expect(r.error?.code).toBe('RPC10');
    const u = crypto.randomUUID();
    const r2 = await (await als('A', 'buero')).from('baustelle_unterlage').insert({ id: u, baustelle_id: A.baustelle, titel: 'Plan', datei_pfad: `baustellen/${A.baustelle}/unterlagen/${u}.pdf`, datei_name: 'p.pdf', datei_groesse: 10 });
    expect(r2.error?.code).toBe('RPC10');
    const up = await (await als('A', 'buero')).storage.from('anhaenge').upload(`baustellen/${A.baustelle}/unterlagen/${u}.pdf`, pdf, { contentType: 'application/pdf' });
    expect(up.error).not.toBeNull();
  });
});

describe('Büro und Chefmonteur', () => {
  it('Büro schreibt: Absender und Zeit vom Server, nicht vom Gerät', async () => {
    const r = await text(await als('A', 'buero'), { absender_name: 'Gefälscht', absender_konto: uid('B', 'buero'), erstellt_am: '2020-01-01T00:00:00Z', geschrieben_am: '2020-01-01T00:00:00Z', zurueckgezogen_am: '2020-01-01T00:00:00Z' });
    expect(r.error).toBeNull();
    const n = JSON.parse(zeile(r.id));
    expect(n.absender_konto).toBe(uid('A', 'buero'));
    expect(n.absender_name).toBeNull();
    expect(n.zurueckgezogen_am).toBeNull();
    expect(Date.now() - new Date(n.erstellt_am).getTime()).toBeLessThan(60000);
    // geschrieben höchstens 7 Tage zurück
    expect(Date.now() - new Date(n.geschrieben_am).getTime()).toBeLessThanOrEqual(7 * 86400000 + 60000);
    expect(n.firma_id).toBe(A.firma);
  });

  it('Chefmonteur schreibt als sein Team, nie als Büro, und liest', async () => {
    const chef = await als('A', 'chef');
    const r = await text(chef, { seite: 'team', team_id: A.team, absender_name: 'Jemand' });
    expect(r.error).toBeNull();
    const n = JSON.parse(zeile(r.id));
    expect(n.team_name).toBe('Team A1');
    expect(n.absender_name).toBe('Chef A Test');
    expect(n.absender_person).toBe(A.chef);
    expect((await text(chef, { seite: 'buero' })).error?.code).toBe('42501');
    expect((await text(chef, { seite: 'team', team_id: null })).error).not.toBeNull();
    const { data } = await chef.from('chat_nachricht').select('id').eq('baustelle_id', A.baustelle);
    expect(data?.map((x) => x.id)).toContain(r.id);
  });

  it('Chefmonteur sieht nur Baustellen seines Teams — das Büro alle', async () => {
    const buero = await als('A', 'buero');
    const r = await text(buero, { baustelle_id: A2 });
    expect(r.error).toBeNull();
    const chef = await als('A', 'chef');
    expect((await chef.from('chat_nachricht').select('id').eq('baustelle_id', A2)).data).toEqual([]);
    expect((await text(chef, { baustelle_id: A2, seite: 'team', team_id: A.team })).error).not.toBeNull();
    const liste = (await chef.rpc('chat_uebersicht', { p_team: A.team })).data as { baustelle_id: string }[];
    expect(liste.map((z) => z.baustelle_id)).toEqual([A.baustelle]);
    // Teamgerät (Firmen-Zugang) darf als Team schreiben, aber nur wo das Team ist oder war
    expect((await text(buero, { seite: 'team', team_id: A.team })).error).toBeNull();
    expect((await text(buero, { baustelle_id: A2, seite: 'team', team_id: A.team })).error?.code).toBe('42501');
  });

  it('nichts ändern, nichts löschen', async () => {
    const buero = await als('A', 'buero');
    const r = await text(buero);
    const u = await buero.from('chat_nachricht').update({ text: 'anders' }).eq('id', r.id).select();
    expect(u.error?.code ?? (u.data?.length === 0 ? 'leer' : null)).toBeTruthy();
    const d = await buero.from('chat_nachricht').delete().eq('id', r.id).select();
    expect(d.error?.code ?? (d.data?.length === 0 ? 'leer' : null)).toBeTruthy();
    expect(JSON.parse(zeile(r.id)).text).toBe('Kran kommt um 7:30');
  });
});

describe('Zurückziehen', () => {
  it('nur der Absender, nur 5 Minuten, Inhalt bleibt', async () => {
    const buero = await als('A', 'buero');
    const chef = await als('A', 'chef');
    const r = await text(buero);
    expect((await chef.rpc('chat_zurueckziehen', { p_id: r.id })).error?.code).toBe('42501');
    expect((await buero.rpc('chat_zurueckziehen', { p_id: r.id })).error).toBeNull();
    const n = JSON.parse(zeile(r.id));
    expect(n.zurueckgezogen_am).not.toBeNull();
    expect(n.text).toBe('Kran kommt um 7:30');

    const alt = await text(buero);
    sql(`set session_replication_role = replica; update chat_nachricht set erstellt_am = now() - interval '6 minutes' where id='${alt.id}'; set session_replication_role = origin;`);
    expect((await buero.rpc('chat_zurueckziehen', { p_id: alt.id })).error?.code).toBe('RPC11');
    // Fremde Firma findet die Nachricht nicht
    expect((await (await als('B', 'buero')).rpc('chat_zurueckziehen', { p_id: alt.id })).error?.code).toBe('P0002');
  });
});

describe('Monteur, Lagerist, fremde Firma: nichts', () => {
  it('Monteur liest und schreibt nichts', async () => {
    await text(await als('A', 'buero'));
    const m = await als('A', 'monteur');
    expect((await m.from('chat_nachricht').select('id')).data).toEqual([]);
    expect((await text(m)).error).not.toBeNull();
    expect((await text(m, { seite: 'team', team_id: A.team })).error).not.toBeNull();
    expect((await m.rpc('chat_uebersicht', { p_team: A.team })).data).toEqual([]);
    expect((await m.rpc('chat_uebersicht')).data).toEqual([]);
    expect((await m.rpc('chat_gelesen_setzen', { p_baustelle: A.baustelle })).error?.code).toBe('42501');
  });

  it('fremde Firma liest nichts und schreibt nicht auf fremde Baustellen', async () => {
    await text(await als('A', 'buero'));
    const b = await als('B', 'buero');
    expect((await b.from('chat_nachricht').select('id')).data).toEqual([]);
    expect((await text(b)).error).not.toBeNull();
    // B sieht in der Liste nur seine eigene Baustelle (heute eingeplant), nie die von A
    expect(((await b.rpc('chat_uebersicht')).data as { baustelle_id: string }[]).map((z) => z.baustelle_id)).toEqual([B.baustelle]);
  });

  it('Lagerist (Rolle aus 0064) sieht nichts — auch wenn die Rolle erst später dazukommt', async () => {
    await text(await als('A', 'buero'));
    const chef = uid('A', 'chef');
    const aus = sql(`begin;
      alter table benutzer drop constraint if exists benutzer_ansicht_check;
      -- ohne Auslöser (0064 verlangt sonst die eingeschaltete Materialliste) — alles in dieser Transaktion, danach zurück
      set local session_replication_role = replica;
      update benutzer set ansicht = 'lager' where auth_user_id = '${chef}';
      set local session_replication_role = origin;
      select set_config('request.jwt.claims', json_build_object('sub', '${chef}', 'role', 'authenticated')::text, true);
      set local role authenticated;
      select 'rolle=' || aktuelle_rolle();
      select 'n=' || count(*) from chat_nachricht;
      select 'darf=' || chat_darf('${A.baustelle}');
      select 'datei=' || anhang_gehoert_firma('baustellen/${A.baustelle}/chat/${crypto.randomUUID()}/x.jpg');
      select 'liste=' || count(*) from chat_uebersicht('${A.team}');
      rollback;`);
    expect(aus).toContain('rolle=lager');
    expect(aus).toContain('n=0');
    expect(aus).toContain('darf=false');
    expect(aus).toContain('datei=false');
    expect(aus).toContain('liste=0');
  });
});

describe('Unterlagen und Dateien', () => {
  it('Büro legt ab, Chefmonteur liest; ausgeblendete sieht das Team nicht', async () => {
    const buero = await als('A', 'buero');
    const chef = await als('A', 'chef');
    const id = crypto.randomUUID();
    const pfad = `baustellen/${A.baustelle}/unterlagen/${id}.pdf`;
    expect((await buero.storage.from('anhaenge').upload(pfad, pdf, { contentType: 'application/pdf' })).error).toBeNull();
    const ins = await buero.from('baustelle_unterlage').insert({ id, baustelle_id: A.baustelle, titel: ' Plan Nord ', datei_pfad: pfad, datei_name: 'plan.pdf', datei_typ: 'application/pdf', datei_groesse: pdf.byteLength, von_name: 'Fake' });
    expect(ins.error).toBeNull();
    expect(sql(`select titel || '|' || coalesce(von_name,'-') from baustelle_unterlage where id='${id}';`)).toBe('Plan Nord|-');
    // falscher Pfad
    const id2 = crypto.randomUUID();
    expect((await buero.from('baustelle_unterlage').insert({ id: id2, baustelle_id: A.baustelle, titel: 'X', datei_pfad: pfad, datei_name: 'x.pdf', datei_groesse: 5 })).error?.code).toBe('42501');

    expect((await chef.from('baustelle_unterlage').select('id')).data?.map((x) => x.id)).toEqual([id]);
    expect((await chef.storage.from('anhaenge').download(pfad)).error).toBeNull();
    // Chefmonteur legt keine Unterlage ab, weder Zeile noch Datei
    const id3 = crypto.randomUUID();
    expect((await chef.storage.from('anhaenge').upload(`baustellen/${A.baustelle}/unterlagen/${id3}.pdf`, pdf, { contentType: 'application/pdf' })).error).not.toBeNull();
    expect((await chef.from('baustelle_unterlage').insert({ id: id3, baustelle_id: A.baustelle, titel: 'X', datei_pfad: `baustellen/${A.baustelle}/unterlagen/${id3}.pdf`, datei_name: 'x.pdf', datei_groesse: 5 })).error).not.toBeNull();

    // nur ausblenden geht — Titel bleibt
    expect((await buero.from('baustelle_unterlage').update({ titel: 'Anders' }).eq('id', id)).error?.code).toBe('42501');
    expect((await buero.from('baustelle_unterlage').update({ ausgeblendet_am: new Date().toISOString() }).eq('id', id)).error).toBeNull();
    expect((await chef.from('baustelle_unterlage').select('id')).data).toEqual([]);
    expect((await buero.from('baustelle_unterlage').select('id')).data?.length).toBe(1);
    expect((await chef.from('baustelle_unterlage').update({ ausgeblendet_am: null }).eq('id', id).select()).data ?? []).toEqual([]);
    const d = await buero.from('baustelle_unterlage').delete().eq('id', id).select();
    expect(d.error?.code ?? (d.data?.length === 0 ? 'leer' : null)).toBeTruthy();

    // Monteur und fremde Firma lesen die Datei nicht
    expect((await (await als('A', 'monteur')).storage.from('anhaenge').download(pfad)).error).not.toBeNull();
    expect((await (await als('B', 'buero')).storage.from('anhaenge').download(pfad)).error).not.toBeNull();
  });

  it('Datei im Chat: nur im Ordner der Nachricht, Chefmonteur darf hochladen', async () => {
    const chef = await als('A', 'chef');
    const id = crypto.randomUUID();
    const pfad = `baustellen/${A.baustelle}/chat/${id}/${crypto.randomUUID()}.pdf`;
    expect((await chef.storage.from('anhaenge').upload(pfad, pdf, { contentType: 'application/pdf' })).error).toBeNull();
    const r = await chef.from('chat_nachricht').insert({ id, baustelle_id: A.baustelle, seite: 'team', team_id: A.team, art: 'datei', datei_pfad: pfad, datei_name: 'Plan.pdf', datei_typ: 'application/pdf', datei_groesse: pdf.byteLength });
    expect(r.error).toBeNull();
    // fremder Ordner, zu flacher Pfad, fremde Baustelle
    const id2 = crypto.randomUUID();
    expect((await chef.from('chat_nachricht').insert({ id: id2, baustelle_id: A.baustelle, seite: 'team', team_id: A.team, art: 'datei', datei_pfad: pfad, datei_name: 'x.pdf', datei_groesse: 5 })).error?.code).toBe('42501');
    expect((await chef.storage.from('anhaenge').upload(`baustellen/${A.baustelle}/chat/x.pdf`, pdf, { contentType: 'application/pdf' })).error).not.toBeNull();
    expect((await chef.storage.from('anhaenge').upload(`baustellen/${A2}/chat/${id2}/x.pdf`, pdf, { contentType: 'application/pdf' })).error).not.toBeNull();
    expect((await chef.storage.from('anhaenge').upload(`baustellen/${B.baustelle}/chat/${id2}/x.pdf`, pdf, { contentType: 'application/pdf' })).error).not.toBeNull();
    // Inhalt muss sein: ohne Text und ohne Datei geht nichts
    expect((await chef.from('chat_nachricht').insert({ id: crypto.randomUUID(), baustelle_id: A.baustelle, seite: 'team', team_id: A.team, art: 'text', text: null })).error).not.toBeNull();
    // zu gross
    expect((await chef.from('chat_nachricht').insert({ id: id2, baustelle_id: A.baustelle, seite: 'team', team_id: A.team, art: 'datei', datei_pfad: `baustellen/${A.baustelle}/chat/${id2}/a.pdf`, datei_name: 'a.pdf', datei_groesse: 20971521 })).error).not.toBeNull();
  });
});

describe('Posteingang, Benachrichtigung, gelesen', () => {
  it('Büro schreibt → Team bekommt ein Bündel und eine Benachrichtigung (höchstens eine pro Minute)', async () => {
    sql(`insert into push_abo (firma_id, konto, team_id, endpoint, p256dh, auth) values
      ('${A.firma}', '${uid('A', 'chef')}', '${A.team}', 'https://push.test/chat-${crypto.randomUUID()}', '${'x'.repeat(87)}', '${'y'.repeat(22)}');`);
    const buero = await als('A', 'buero');
    await text(buero, { text: 'Erste' });
    await text(buero, { text: 'Zweite' });
    expect(sql(`select an || '|' || (inhalt->>'anzahl') || '|' || (inhalt->>'text') from posteingang where firma_id='${A.firma}' and art='chat';`)).toBe('team|2|Zweite');
    expect(sql(`select count(*) || '|' || min(ziel) from push_ausgang where team_id='${A.team}' and art='chat';`)).toBe(`1|/chat/${A.baustelle}`);
  });

  it('Team schreibt → Büro-Bündel; gelesen schliesst es, ungelesen stimmt', async () => {
    const chef = await als('A', 'chef');
    const buero = await als('A', 'buero');
    await text(chef, { seite: 'team', team_id: A.team, text: 'Belag fehlt' });
    expect(sql(`select an || '|' || (inhalt->>'von') from posteingang where firma_id='${A.firma}' and art='chat';`)).toBe('buero|Team A1');
    let liste = (await buero.rpc('chat_uebersicht')).data as { baustelle_id: string; ungelesen: number; letzte_text: string }[];
    expect(liste.find((z) => z.baustelle_id === A.baustelle)).toMatchObject({ ungelesen: 1, letzte_text: 'Belag fehlt' });
    // eigene Nachricht zählt für das Team nicht als ungelesen
    expect(((await chef.rpc('chat_uebersicht', { p_team: A.team })).data as { ungelesen: number }[])[0].ungelesen).toBe(0);

    expect((await buero.rpc('chat_gelesen_setzen', { p_baustelle: A.baustelle })).error).toBeNull();
    liste = (await buero.rpc('chat_uebersicht')).data as typeof liste;
    expect(liste.find((z) => z.baustelle_id === A.baustelle)?.ungelesen).toBe(0);
    expect(sql(`select count(*) from posteingang_gelesen g join posteingang p on p.id = g.eintrag_id where p.firma_id='${A.firma}' and p.art='chat';`)).toBe('1');
    // die nächste Nachricht beginnt ein neues Bündel
    await text(chef, { seite: 'team', team_id: A.team, text: 'Jetzt da' });
    expect(sql(`select count(*) from posteingang where firma_id='${A.firma}' and art='chat' and an='buero';`)).toBe('2');
    // chef darf nicht als Büro «gelesen» setzen
    expect((await chef.rpc('chat_gelesen_setzen', { p_baustelle: A.baustelle })).error?.code).toBe('42501');
    expect((await chef.rpc('chat_gelesen_setzen', { p_baustelle: A.baustelle, p_team: A.team })).error).toBeNull();
    // chat_gelesen liest jeder nur für sich
    expect((await buero.from('chat_gelesen').select('leser')).data).toEqual([{ leser: 'buero' }]);
  });
});

describe('Demo-Firma', () => {
  it('Büro darf Absender und Zeit setzen und den Chat leeren — sonst nirgends', async () => {
    const buero = await als('A', 'buero');
    expect((await buero.rpc('chat_demo_leeren')).error?.code).toBe('42501');
    sql(`update firma set ist_demo = true where id='${A.firma}';`);
    const vor = new Date(Date.now() - 2 * 86400000).toISOString();
    const r = await text(buero, { seite: 'team', team_id: A.team, absender_name: 'Nuhi Berisha', absender_konto: null, erstellt_am: vor, geschrieben_am: vor });
    expect(r.error).toBeNull();
    const n = JSON.parse(zeile(r.id));
    expect(n.absender_name).toBe('Nuhi Berisha');
    expect(new Date(n.erstellt_am).toISOString()).toBe(vor);
    // alte Zeit → keine Benachrichtigung
    expect(sql(`select count(*) from push_ausgang where team_id='${A.team}' and art='chat';`)).toBe('0');
    expect((await buero.rpc('chat_demo_leeren')).error).toBeNull();
    expect(sql(`select count(*) from chat_nachricht where firma_id='${A.firma}';`)).toBe('0');
    expect(sql(`select count(*) from posteingang where firma_id='${A.firma}' and art='chat';`)).toBe('0');
    // auch in der Demo: Schalter aus → nichts Neues
    schalter('A', false);
    expect((await text(buero)).error?.code).toBe('RPC10');
  });
});
