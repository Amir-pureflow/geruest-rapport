/**
 * Nachtrag (T-9, Migration 0063): Bauführer erfasst, Kunde unterschreibt vor der Arbeit — gegen die LOKALE Supabase mit
 * lokal laufenden Functions (`nachtrag-senden` mit Anmeldung, `nachtrag` ohne). Mails gehen an «…@kunde.test» und werden
 * nur simuliert; es geht nichts hinaus (tests/sperre.ts).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';
import { alsDataUrl, png, pngBild } from '../hilfen/png';
import { pdfText } from '../hilfen/pdftext';

const FN = process.env.RAPPORTO_FN_URL ?? `${URL_LOKAL}/functions/v1`;
const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-At'], { input: t, encoding: 'utf8' }).trim();
const sqlStreng = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();

type Firma = 'A' | 'B';
type Rolle = 'buero' | 'chef' | 'monteur';
async function anmelden(f: Firma, rolle: Rolle): Promise<SupabaseClient> {
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  return c;
}
const jwt = async (c: SupabaseClient) => (await c.auth.getSession()).data.session?.access_token ?? '';

const schalter = (f: Firma, an: boolean, regie = true) =>
  sql(`update firma set funk_nachtrag = ${an}, modus_erfassung = '${regie ? 'regie' : 'wochenblatt'}' where id='${F[f].firma}';`);

/** So legt die App an (Zusatzauftrag.tsx → nachtrag_anlegen) */
const anlegen = (c: SupabaseClient, f: Firma, o: Partial<{ text: string; email: string; uuid: string }> = {}) => c.rpc('nachtrag_anlegen', {
  p_client_uuid: o.uuid ?? crypto.randomUUID(), p_baustelle: F[f].baustelle, p_besteller: 'Marco Huber', p_besteller_rolle: 'Bauleitung',
  p_kanal: 'telefon', p_taetigkeit: 'ergaenzen', p_geplant: '2026-12-10', p_text: o.text ?? 'Konsole Ostseite für den Dachdecker, 3 Felder',
  p_email: o.email ?? `kunde-${f.toLowerCase()}@kunde.test`,
});

const senden = async (c: SupabaseClient, id: string, kunde_email?: string) => {
  const r = await fetch(`${FN}/nachtrag-senden`, {
    method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${await jwt(c)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ zusatzauftrag_id: id, ...(kunde_email ? { kunde_email } : {}) }),
  });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const holen = async (token: string) => {
  const r = await fetch(`${FN}/nachtrag?token=${encodeURIComponent(token)}`, { headers: { apikey: ANON } });
  return { status: r.status, body: await r.json().catch(() => null), text: '' };
};
/** Fassung, die der Kunde gerade sieht (= versendet_am, wie im GET) — ohne den Link zu öffnen («angesehen» bleibt). */
const fassungVon = (tok: unknown) => typeof tok === 'string' && /^[0-9a-f-]{36}$/i.test(tok)
  ? sql(`select to_json(versendet_am)#>>'{}' from nachtrag where token='${tok}';`) || undefined : undefined;
/** Antwort des Kunden. Wie die Seite schickt sie die gesehene Fassung mit — ausser der Test setzt `fassung` selbst. */
const antworten = async (b: Record<string, unknown>) => {
  const mit = 'fassung' in b ? b : { ...b, fassung: fassungVon(b.token) };
  const r = await fetch(`${FN}/nachtrag`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify(mit) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

const UNTERSCHRIFT = alsDataUrl(png(360, 140));
const token = (id: string) => sql(`select token from nachtrag where zusatzauftrag_id='${id}';`);
/** Stand so, wie ihn das Büro der Firma sieht (zusatzauftrag_nachtrag() rechnet nur für die eigene Firma). */
const stand = (id: string) => sql(`begin;
  select set_config('request.jwt.claims', json_build_object('sub', u.id, 'role', 'authenticated')::text, true)
    from auth.users u join zusatzauftrag z on z.id='${id}' join firma f on f.id = z.firma_id
   where u.email = case when f.id='${F.A.firma}' then '${konto('A', 'buero')}' else '${konto('B', 'buero')}' end;
  set local role authenticated;
  select stand||'|'||coalesce(nachtrag_stand,'-') from zusatzauftrag_stand where id='${id}';
  commit;`).split(/\r?\n/).filter((z) => z.includes('|')).pop() ?? '';

/** APP_URL braucht der Versand — nur für die Dauer eines Tests, nur wenn es fehlt (die lokale DB teilen sich Prüfer). */
async function mitAppUrl<T>(f: () => Promise<T>): Promise<T> {
  const da = sql(`select count(*) from konfiguration where schluessel='APP_URL';`) === '1';
  if (!da) sql(`insert into konfiguration (schluessel, wert) values ('APP_URL','http://127.0.0.1:5173') on conflict do nothing;`);
  try { return await f(); } finally { if (!da) sql(`delete from konfiguration where schluessel='APP_URL' and wert='http://127.0.0.1:5173';`); }
}

/** Büro A legt an und sendet (Schalter an) — gibt Kennung und Token zurück. */
async function gesendet(): Promise<{ id: string; tok: string; buero: SupabaseClient }> {
  schalter('A', true);
  const buero = await anmelden('A', 'buero');
  const { data: id, error } = await anlegen(buero, 'A');
  if (error) throw error;
  const s = await mitAppUrl(() => senden(buero, id as string));
  if (s.status !== 200) throw new Error('Senden: ' + JSON.stringify(s.body));
  return { id: id as string, tok: token(id as string), buero };
}

beforeEach(async () => { await testdatenAnlegen(); }, 120_000);

describe('Ohne Schalter bleibt alles wie heute', () => {
  it('Anlegen gesperrt (Schalter aus, oder an ohne Regie) — Zusatzaufträge gehen weiter normal', async () => {
    const buero = await anmelden('A', 'buero');
    schalter('A', false);
    expect((await anlegen(buero, 'A')).error?.message).toMatch(/nicht eingeschaltet/);
    schalter('A', true, false);
    expect((await anlegen(buero, 'A')).error?.message).toMatch(/nicht eingeschaltet/);
    expect(sql(`select count(*) from zusatzauftrag where firma_id='${F.A.firma}';`)).toBe('0');
    // Ein normaler Zusatzauftrag: Stand «bestellt» wie bisher, kein Nachtrag
    const { error } = await buero.from('zusatzauftrag').insert({ client_uuid: crypto.randomUUID(), baustelle_id: F.A.baustelle, besteller_name: 'M. Huber', kanal: 'telefon', taetigkeit: 'versetzen', status: 'offen' });
    expect(error).toBeNull();
    expect(stand(sql(`select id from zusatzauftrag where firma_id='${F.A.firma}';`))).toBe('bestellt|-');
  });

  it('Schalter nach dem Versand ausgeschaltet: Senden 403, Kundenlink gilt nicht mehr (404)', async () => {
    const { id, tok, buero } = await gesendet();
    schalter('A', false);
    expect((await mitAppUrl(() => senden(buero, id))).status).toBe(403);
    const g = await holen(tok);
    expect(g.status).toBe(404);
    expect(JSON.stringify(g.body)).not.toMatch(/Konsole|Baustelle A/);
    expect((await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT })).status).toBe(404);
    expect(sql(`select coalesce(unterschrieben_von,'-') from nachtrag where zusatzauftrag_id='${id}';`)).toBe('-');
  });
});

describe('Rechte je Rolle', () => {
  it('nur das Büro legt an; Chefmonteur und Monteur nicht', async () => {
    schalter('A', true);
    for (const r of ['chef', 'monteur'] as const) {
      const { error } = await anlegen(await anmelden('A', r), 'A');
      expect(error?.message, r).toMatch(/Büro/);
    }
    const { data, error } = await anlegen(await anmelden('A', 'buero'), 'A');
    expect(error).toBeNull();
    expect(stand(data as string)).toBe('wartet_unterschrift|entwurf');
  });

  it('zweimal anlegen mit derselben client_uuid = derselbe Auftrag', async () => {
    schalter('A', true);
    const buero = await anmelden('A', 'buero');
    const uuid = crypto.randomUUID();
    const a = await anlegen(buero, 'A', { uuid });
    const b = await anlegen(buero, 'A', { uuid });
    expect(a.data).toBe(b.data);
    expect(sql(`select count(*) from nachtrag where firma_id='${F.A.firma}';`)).toBe('1');
  });

  it('Pflichtangaben: Text und gültige Mail', async () => {
    schalter('A', true);
    const buero = await anmelden('A', 'buero');
    expect((await anlegen(buero, 'A', { text: '  ' })).error?.message).toMatch(/beschreiben/);
    expect((await anlegen(buero, 'A', { email: 'kein-mail' })).error?.message).toMatch(/E-Mail/);
  });

  it('Token und Kundendaten liest nur das Büro; der Chefmonteur sieht nur den Stand', async () => {
    const { id } = await gesendet();
    for (const r of ['chef', 'monteur'] as const) {
      const c = await anmelden('A', r);
      const { data } = await c.from('nachtrag').select('token, kunde_email');
      expect(data ?? [], r).toEqual([]);
      const { data: v } = await c.from('zusatzauftrag_stand').select('stand, nachtrag_stand').eq('id', id);
      expect(v, r).toEqual([{ stand: 'wartet_unterschrift', nachtrag_stand: 'wartet' }]);
    }
    const { data } = await (await anmelden('A', 'buero')).from('nachtrag').select('token').eq('zusatzauftrag_id', id);
    expect(data?.length).toBe(1);
  });

  it('fremde Firma: sieht nichts, senden geht nicht (404)', async () => {
    const { id } = await gesendet();
    const b = await anmelden('B', 'buero');
    schalter('B', true);
    expect((await b.from('nachtrag').select('token')).data).toEqual([]);
    expect((await b.from('zusatzauftrag_stand').select('id').eq('id', id)).data).toEqual([]);
    expect((await mitAppUrl(() => senden(b, id))).status).toBe(404);
  });

  it('Chefmonteur darf nicht senden (403), ohne Anmeldung 401', async () => {
    const { id } = await gesendet();
    const chef = await anmelden('A', 'chef');
    expect((await mitAppUrl(() => senden(chef, id))).status).toBe(403);
    const r = await fetch(`${FN}/nachtrag-senden`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${ANON}`, 'content-type': 'application/json' }, body: JSON.stringify({ zusatzauftrag_id: id }) });
    expect(r.status).toBe(401);
  });

  it('Büro kann den Nachtrag nicht direkt ändern (nur über Functions)', async () => {
    const { id, buero } = await gesendet();
    const { data } = await buero.from('nachtrag').update({ kunde_email: 'x@kunde.test', unterschrieben_am: new Date().toISOString(), unterschrieben_von: 'Gefälscht', unterschrift_pfad: `nachtraege/${id}/unterschrift-x.png` }).eq('zusatzauftrag_id', id).select('zusatzauftrag_id');
    expect(data ?? []).toEqual([]);
    expect(sql(`select coalesce(unterschrieben_von,'-')||'|'||kunde_email from nachtrag where zusatzauftrag_id='${id}';`)).toBe('-|kunde-a@kunde.test');
    const { error } = await buero.from('nachtrag').insert({ zusatzauftrag_id: id, kunde_email: 'x@kunde.test' });
    expect(error).not.toBeNull();
  });
});

describe('Senden', () => {
  it('Mail simuliert (…@kunde.test), Inhalt festgehalten, Stand «wartet»', async () => {
    const { id } = await gesendet();
    expect(stand(id)).toBe('wartet_unterschrift|wartet');
    const v = JSON.parse(sql(`select verlauf from nachtrag where zusatzauftrag_id='${id}';`));
    expect(v[0]).toMatchObject({ ereignis: 'gesendet', an: 'kunde-a@kunde.test', simuliert: true, von: 'buero A' });
    expect(sql(`select inhalt->>'text'||'|'||(inhalt->>'baustelle')||'|'||versendet_von from nachtrag where zusatzauftrag_id='${id}';`)).toBe('Konsole Ostseite für den Dachdecker, 3 Felder|Baustelle A|buero A');
  });

  it('nicht an fremde Adressen (403); gleiche Domain wie der Kunde geht, neue Adresse = neuer Token', async () => {
    const { id, tok, buero } = await gesendet();
    const fremd = await mitAppUrl(() => senden(buero, id, 'jemand@anders.test'));
    expect(fremd.status).toBe(403);
    expect(fremd.body.feld).toBe('kunde_email');
    const ok = await mitAppUrl(() => senden(buero, id, 'bauleitung@kunde.test'));
    expect(ok.status).toBe(200);
    const neu = token(id);
    expect(neu).not.toBe(tok);
    expect((await holen(tok)).status).toBe(404);
    expect((await holen(neu)).status).toBe(200);
  });

  it('ohne APP_URL kein Versand (Link nie aus der Anfrage)', async () => {
    schalter('A', true);
    const buero = await anmelden('A', 'buero');
    const { data: id } = await anlegen(buero, 'A');
    if (sql(`select count(*) from konfiguration where schluessel='APP_URL';`) === '0') {
      const r = await senden(buero, id as string);
      expect(r.status).toBe(500);
      expect(JSON.stringify(r.body)).not.toMatch(/APP_URL|konfiguration/);   // nur allgemeiner Text, Einzelheiten ins Log
      expect(stand(id as string)).toBe('wartet_unterschrift|entwurf');
    }
  });
});

describe('Kundenlink: was er zeigt', () => {
  it('Inhalt ohne Token, Mail-Adressen oder Kennungen; markiert «angesehen»', async () => {
    const { id, tok } = await gesendet();
    const g = await holen(tok);
    expect(g.status).toBe(200);
    expect(g.body).toMatchObject({ status: 'offen', baustelle: 'Baustelle A', taetigkeit: 'Gerüst ergänzen', text: 'Konsole Ostseite für den Dachdecker, 3 Felder', besteller_name: 'Marco Huber' });
    expect(JSON.stringify(g.body)).not.toMatch(new RegExp(`${tok}|${id}|kunde-a@|${F.A.firma}`));
    expect(sql(`select angesehen_am is not null from nachtrag where zusatzauftrag_id='${id}';`)).toBe('t');
  });

  it('falsche, erratene oder kaputte Tokens: 404', async () => {
    await gesendet();
    for (const t of [crypto.randomUUID(), '1', "' or 1=1 --", '', 'aaaaaaaa-0000-4000-8000-00000000aaaa']) {
      const g = await holen(t);
      expect(g.status, t).toBe(404);
      expect(JSON.stringify(g.body)).not.toMatch(/Konsole/);
    }
  });

  it('nie versendet → 404; 61 Tage nach Versand → 410 (auch Unterschreiben)', async () => {
    schalter('A', true);
    const buero = await anmelden('A', 'buero');
    const { data: id } = await anlegen(buero, 'A');
    expect((await holen(token(id as string))).status).toBe(404);
    const g = await gesendet();
    sql(`update nachtrag set versendet_am = now() - interval '61 days' where zusatzauftrag_id='${g.id}';`);
    expect((await holen(g.tok)).status).toBe(410);
    expect((await antworten({ token: g.tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT })).status).toBe(410);
  });
});

describe('Kunde unterschreibt', () => {
  it('Unterschrift + Name → freigegeben («bestellt»), PDF mit Unterschrift, Mail simuliert, Posteingang', async () => {
    const { id, tok, buero } = await gesendet();
    const r = await antworten({ token: tok, aktion: 'unterschreiben', name: '  Marco   Huber ', unterschrift: UNTERSCHRIFT });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'unterschrieben', unterschrieben_von: 'Marco Huber' });
    expect(stand(id)).toBe('bestellt|unterschrieben');
    const pfad = sql(`select pdf_pfad from nachtrag where zusatzauftrag_id='${id}';`);
    expect(pfad).toMatch(new RegExp(`^nachtraege/${id}/nachtrag-[0-9a-f-]{36}\\.pdf$`));
    // Das Büro lädt das PDF (anhang_gehoert_firma: nachtraege/ nur Büro)
    const { data: datei, error } = await buero.storage.from('anhaenge').download(pfad);
    expect(error).toBeNull();
    const text = pdfText(new Uint8Array(await datei!.arrayBuffer()));
    expect(text).toContain('Nachtrag');
    expect(text).toContain('Unterschrieben durch');
    expect(text).toContain('Marco Huber');
    expect(text).toContain('Konsole Ostseite');
    expect(text).not.toMatch(/Fr\.|CHF/);
    const v = JSON.parse(sql(`select verlauf from nachtrag where zusatzauftrag_id='${id}';`)) as { ereignis: string; simuliert?: boolean }[];
    expect(v.map((e) => e.ereignis)).toEqual(['gesendet', 'unterschrieben', 'pdf', 'pdf_gesendet']);
    expect(v[3].simuliert).toBe(true);
    expect(sql(`select inhalt->>'ergebnis'||'|'||(inhalt->>'von') from posteingang where bezug_id='${id}' and art='nachtrag';`)).toBe('unterschrieben|Marco Huber');
    // Der Kundenlink zeigt jetzt Name, Zeit und das PDF
    const g = await holen(tok);
    expect(g.body.status).toBe('unterschrieben');
    expect(g.body.pdf_url).toContain('nachtrag-');
    // Chefmonteur liest die Datei nicht
    const { error: e2 } = await (await anmelden('A', 'chef')).storage.from('anhaenge').download(pfad);
    expect(e2).not.toBeNull();
  });

  it('PNG-Prüfung und Name: kaputt, kein PNG, zu gross, leerer Name → 400 mit Feld, nichts gespeichert', async () => {
    const { id, tok } = await gesendet();
    const faelle: [unknown, unknown, string][] = [
      ['Marco Huber', 'data:image/png;base64,AAAA', 'unterschrift'],
      ['Marco Huber', alsDataUrl(png(), 'image/jpeg'), 'unterschrift'],
      ['Marco Huber', alsDataUrl(png(1200, 500, true)), 'unterschrift'],
      ['Marco Huber', null, 'unterschrift'],
      ['', UNTERSCHRIFT, 'name'],
      ['1', UNTERSCHRIFT, 'name'],
    ];
    for (const [name, unterschrift, feld] of faelle) {
      const r = await antworten({ token: tok, aktion: 'unterschreiben', name, unterschrift });
      expect(r.status, feld).toBe(400);
      expect(r.body.feld).toBe(feld);
    }
    expect(stand(id)).toBe('wartet_unterschrift|wartet');
  });

  it('doppelt unterschreiben ist harmlos: Zeit und Name bleiben die ersten', async () => {
    const { id, tok } = await gesendet();
    await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT });
    const erst = sql(`select unterschrieben_am||'|'||unterschrieben_von||'|'||unterschrift_pfad from nachtrag where zusatzauftrag_id='${id}';`);
    const r = await antworten({ token: tok, aktion: 'unterschreiben', name: 'Jemand Anders', unterschrift: UNTERSCHRIFT });
    expect(r.status).toBe(200);
    expect(r.body.unterschrieben_von).toBe('Marco Huber');
    expect(sql(`select unterschrieben_am||'|'||unterschrieben_von||'|'||unterschrift_pfad from nachtrag where zusatzauftrag_id='${id}';`)).toBe(erst);
    // Ablehnen danach ändert nichts
    const a = await antworten({ token: tok, aktion: 'ablehnen', text: 'doch nicht' });
    expect(a.body.status).toBe('unterschrieben');
    expect(sql(`select abgelehnt_am is null from nachtrag where zusatzauftrag_id='${id}';`)).toBe('t');
  });

  it('inzwischen neu gesendet (andere Fassung) → 409', async () => {
    const { tok } = await gesendet();
    const r = await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT, fassung: '2020-01-01T00:00:00Z' });
    expect(r.status).toBe(409);
  });

  it('E-7: leeres Unterschriftsfeld (durchsichtiges PNG) und ein Punkt → 400, nichts gespeichert, Auftrag wartet weiter', async () => {
    const { id, tok } = await gesendet();
    const leer = alsDataUrl(pngBild(360, 140, () => [Math.floor(Math.random() * 256), 40, 90, 0]));
    const punkt = alsDataUrl(pngBild(360, 140, (x, y) => [0, 0, 0, Math.abs(x - 180) < 3 && Math.abs(y - 70) < 3 ? 255 : 0]));
    for (const unterschrift of [leer, punkt]) {
      const r = await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift });
      expect(r.status).toBe(400);
      expect(r.body).toMatchObject({ feld: 'unterschrift' });
      expect(r.body.fehler).toMatch(/leer oder zu kurz/);
    }
    expect(stand(id)).toBe('wartet_unterschrift|wartet');
    expect(sql(`select coalesce(unterschrift_pfad,'-') from nachtrag where zusatzauftrag_id='${id}';`)).toBe('-');
    expect(sql(`select count(*) from storage.objects where bucket_id='anhaenge' and name like 'nachtraege/${id}/%';`)).toBe('0');
  });

  it('E-8: Text zwischen Öffnen und Unterschreiben geändert → 409; unterschrieben wird nur, was der Kunde gesehen hat', async () => {
    const { id, tok, buero } = await gesendet();
    const alt = await holen(tok);
    expect(alt.body.text).toBe('Konsole Ostseite für den Dachdecker, 3 Felder');
    // Das Büro ändert den Text und sendet neu (gleiche Adresse, gleicher Link)
    expect((await buero.from('zusatzauftrag').update({ notiz: 'NEUER TEXT: Konsole rundherum, 9 Felder' }).eq('id', id)).error).toBeNull();
    expect((await mitAppUrl(() => senden(buero, id))).status).toBe(200);
    // Unterschrift mit der alten Fassung (Seite nicht neu geladen) oder ganz ohne Fassung → 409, nichts unterschrieben
    for (const fassung of [alt.body.fassung, undefined]) {
      const r = await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT, fassung });
      expect(r.status).toBe(409);
    }
    expect((await antworten({ token: tok, aktion: 'ablehnen', text: 'zu viel', fassung: alt.body.fassung })).status).toBe(409);
    expect(stand(id)).toBe('wartet_unterschrift|wartet');
    // Neu geladen: der neue Text — erst jetzt unterschrieben, und genau dieser Text steht im Beleg
    const neu = await holen(tok);
    expect(neu.body.text).toBe('NEUER TEXT: Konsole rundherum, 9 Felder');
    expect((await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT, fassung: neu.body.fassung })).status).toBe(200);
    const pdf = await buero.storage.from('anhaenge').download(sql(`select pdf_pfad from nachtrag where zusatzauftrag_id='${id}';`));
    const text = pdfText(new Uint8Array(await pdf.data!.arrayBuffer()));
    expect(text).toContain('NEUER TEXT');
    expect(text).not.toContain('3 Felder');
  });

  it('E-8: Inhalt, Adresse oder Link ändern sich nie ohne neue Fassung — auch nicht am Server vorbei', async () => {
    const { id } = await gesendet();
    const vorher = sql(`select md5(inhalt::text)||token||kunde_email||versendet_am from nachtrag where zusatzauftrag_id='${id}';`);
    for (const aenderung of [
      `inhalt = jsonb_set(inhalt, '{text}', '"UNGESEHEN"')`,
      `token = gen_random_uuid()`,
      `kunde_email = 'andere@kunde.test'`,
    ]) {
      expect(() => sqlStreng(`update nachtrag set ${aenderung} where zusatzauftrag_id='${id}';`)).toThrow(/nur mit einem neuen Versand/);
      expect(() => sqlStreng(`begin; set local role service_role; update nachtrag set ${aenderung} where zusatzauftrag_id='${id}'; commit;`)).toThrow(/nur mit einem neuen Versand/);
    }
    expect(sql(`select md5(inhalt::text)||token||kunde_email||versendet_am from nachtrag where zusatzauftrag_id='${id}';`)).toBe(vorher);
  });
});

describe('Kunde lehnt ab («Nicht so — bitte melden»)', () => {
  it('Text Pflicht; danach «abgelehnt», Posteingang; Unterschreiben geht erst nach erneutem Senden', async () => {
    const { id, tok, buero } = await gesendet();
    expect((await antworten({ token: tok, aktion: 'ablehnen', text: '  ' })).body.feld).toBe('text');
    const r = await antworten({ token: tok, aktion: 'ablehnen', text: 'Bitte nur 2 Felder, nicht 3.' });
    expect(r.status).toBe(200);
    expect(stand(id)).toBe('abgelehnt|abgelehnt');
    expect(sql(`select inhalt->>'text'||'|'||(erledigt_am is null) from posteingang where bezug_id='${id}' and art='nachtrag';`)).toBe('Bitte nur 2 Felder, nicht 3.|true');
    expect((await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT })).status).toBe(409);
    // Büro ändert den Text (vor der Unterschrift erlaubt) und sendet neu → wartet wieder, Ablehnung im Posteingang erledigt
    expect((await buero.from('zusatzauftrag').update({ notiz: 'Konsole Ostseite, 2 Felder' }).eq('id', id)).error).toBeNull();
    expect((await mitAppUrl(() => senden(buero, id))).status).toBe(200);
    expect(stand(id)).toBe('wartet_unterschrift|wartet');
    expect(sql(`select (erledigt_am is not null)::text from posteingang where bezug_id='${id}' and art='nachtrag';`)).toBe('true');
    const g = await holen(tok);
    expect(g.body.text).toBe('Konsole Ostseite, 2 Felder');
    expect((await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT, fassung: g.body.fassung })).status).toBe(200);
    const v = JSON.parse(sql(`select verlauf from nachtrag where zusatzauftrag_id='${id}';`)) as { ereignis: string; text?: string }[];
    expect(v.find((e) => e.ereignis === 'abgelehnt')?.text).toBe('Bitte nur 2 Felder, nicht 3.');
  });
});

describe('Fälschungsschutz und Sperren', () => {
  it('Büro lädt keine Datei in nachtraege/ hoch (Unterschrift, PDF, anderes)', async () => {
    const { id, buero } = await gesendet();
    for (const name of [`nachtraege/${id}/unterschrift-x.png`, `nachtraege/${id}/nachtrag-${crypto.randomUUID()}.pdf`, `nachtraege/${id}/irgendwas.png`]) {
      const { error } = await buero.storage.from('anhaenge').upload(name, new Uint8Array(png()), { contentType: 'image/png' });
      expect(error, name).not.toBeNull();
    }
  });

  it('nach der Unterschrift gesperrt — auch für die Datenbank selbst; Auftrag nicht mehr änderbar, nicht löschbar', async () => {
    const { id, tok, buero } = await gesendet();
    await antworten({ token: tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT });
    expect(() => sqlStreng(`update nachtrag set unterschrieben_von = 'Anders' where zusatzauftrag_id='${id}';`)).toThrow(/gesperrt/);
    expect(() => sqlStreng(`update nachtrag set inhalt = '{}' where zusatzauftrag_id='${id}';`)).toThrow(/gesperrt/);
    const e1 = await buero.from('zusatzauftrag').update({ notiz: 'anders' }).eq('id', id);
    expect(e1.error?.message).toMatch(/unterschrieben/);
    // Der Tag bleibt planbar
    expect((await buero.from('zusatzauftrag').update({ geplant_fuer: '2026-12-11' }).eq('id', id)).error).toBeNull();
    const e2 = await buero.from('zusatzauftrag').delete().eq('id', id);
    expect(e2.error?.message).toMatch(/Beleg/);
    expect(sql(`select count(*) from nachtrag where zusatzauftrag_id='${id}';`)).toBe('1');
  });

  it('kein Rapport auf einen Nachtrag ohne Unterschrift oder abgelehnt — App, direkt und umhängen; unterschrieben geht', async () => {
    const SPERRE = /nicht vom Kunden unterschrieben/;
    const rpc = (c: SupabaseClient, z: string | null) => c.rpc('regierapport_anlegen', { p_meldung: null, p_baustelle: F.A.baustelle, p_zusatzauftrag: z, p_positionen: [] });
    const direkt = (z: string) => () => sqlStreng(`insert into regierapport (baustelle_id, zusatzauftrag_id, firma_id, betrag_rappen) values ('${F.A.baustelle}', '${z}', '${F.A.firma}', 0);`);
    const umhaengen = (r: string, z: string) => () => sqlStreng(`update regierapport set zusatzauftrag_id='${z}' where id='${r}';`);
    const anzahl = (z: string) => sql(`select count(*) from regierapport where zusatzauftrag_id='${z}';`);

    // wartet auf die Unterschrift
    const { id, tok, buero } = await gesendet();
    expect((await rpc(buero, id)).error?.message).toMatch(SPERRE);
    expect(direkt(id)).toThrow(SPERRE);
    const { data: leer, error: e0 } = await rpc(buero, null);   // Rapport ohne Auftrag geht wie bisher
    expect(e0).toBeNull();
    expect(umhaengen(leer as string, id)).toThrow(SPERRE);
    // abgelehnt
    expect((await antworten({ token: tok, aktion: 'ablehnen', text: 'Bitte nur 2 Felder.' })).status).toBe(200);
    expect((await rpc(buero, id)).error?.message).toMatch(SPERRE);
    expect(umhaengen(leer as string, id)).toThrow(SPERRE);
    expect(anzahl(id)).toBe('0');

    // unterschrieben → freigegeben, Rapport geht (App und umhängen)
    const b = await gesendet();
    expect((await antworten({ token: b.tok, aktion: 'unterschreiben', name: 'Marco Huber', unterschrift: UNTERSCHRIFT })).status).toBe(200);
    const { error: e1 } = await rpc(b.buero, b.id);
    expect(e1).toBeNull();
    expect(umhaengen(leer as string, b.id)).not.toThrow();
    expect(anzahl(b.id)).toBe('2');
  });

  it('nicht unterschrieben: Auftrag löschen geht (Nachtrag geht mit)', async () => {
    const { id, buero } = await gesendet();
    expect((await buero.from('zusatzauftrag').delete().eq('id', id)).error).toBeNull();
    expect(sql(`select count(*) from nachtrag where zusatzauftrag_id='${id}';`)).toBe('0');
  });

  it('Prüfregeln: Unterschrift nur vollständig, Pfade nur im eigenen Ordner', async () => {
    const { id } = await gesendet();
    expect(() => sqlStreng(`set session_replication_role = replica; update nachtrag set unterschrieben_von = 'Nur Name' where zusatzauftrag_id='${id}';`)).toThrow(/nachtrag_unterschrift_drei/);
    expect(() => sqlStreng(`set session_replication_role = replica; update nachtrag set unterschrieben_am = now(), unterschrieben_von = 'Max', unterschrift_pfad = 'nachtraege/${F.B.baustelle}/unterschrift-x.png' where zusatzauftrag_id='${id}';`)).toThrow(/nachtrag_pfade_ordner/);
  });

  it('Demo-Firma: «Demo laden» darf Nachträge in allen Ständen direkt anlegen', async () => {
    sql(`update firma set ist_demo = true where id='${F.A.firma}';`);
    try {
      schalter('A', true);
      const buero = await anmelden('A', 'buero');
      const zid = crypto.randomUUID();
      expect((await buero.from('zusatzauftrag').insert({ id: zid, client_uuid: crypto.randomUUID(), baustelle_id: F.A.baustelle, besteller_name: 'M. Huber', kanal: 'telefon', taetigkeit: 'versetzen', status: 'offen' })).error).toBeNull();
      const pfad = `nachtraege/${zid}/unterschrift-demo.png`;
      expect((await buero.storage.from('anhaenge').upload(pfad, new Uint8Array(png()), { contentType: 'image/png' })).error).toBeNull();
      const { error } = await buero.from('nachtrag').insert({ zusatzauftrag_id: zid, kunde_email: 'm.huber@demo.example', versendet_am: new Date().toISOString(), unterschrieben_am: new Date().toISOString(), unterschrieben_von: 'Marco Huber', unterschrift_pfad: pfad });
      expect(error).toBeNull();
      expect(stand(zid)).toBe('bestellt|unterschrieben');
    } finally {
      sql(`update firma set ist_demo = false where id='${F.A.firma}';`);
    }
  });
});
