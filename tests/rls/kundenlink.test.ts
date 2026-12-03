/**
 * Phase 4 — Kunden-Link (/b/:token, Edge Function «bestaetigung») und PDF (Edge Function «regierapport-pdf»),
 * gegen die LOKALE Supabase mit lokal laufenden Functions (`npx supabase functions serve --workdir tests/lokal`).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
// @ts-expect-error — .mjs ohne Typen
import { ANON, F, PASSWORT, URL_LOKAL, konto, testdatenAnlegen } from '../lokal/testdaten.mjs';
import { alsDataUrl, png, pngBild } from '../hilfen/png';
import { pdfText } from '../hilfen/pdftext';

// RAPPORTO_FN_URL: Functions aus einer eigenen Laufzeit prüfen (z. B. wenn die Laufzeit der lokalen Supabase gerade
// eine andere Arbeitskopie bedient). Die Sperre (tests/sperre.ts) lässt ohnehin nur 127.0.0.1 zu.
const FN = process.env.RAPPORTO_FN_URL ?? `${URL_LOKAL}/functions/v1`;
const sql = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-At'], { input: t, encoding: 'utf8' }).trim();
/** Wie sql(), bricht aber beim ersten Fehler ab (wirft) — für «gesperrt»-Prüfungen */
const sqlStreng = (t: string) => execFileSync('docker', ['exec', '-i', 'supabase_db_lokal', 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-At'], { input: t, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
const holen = (token: string) => fetch(`${FN}/bestaetigung?token=${encodeURIComponent(token)}`, { headers: { apikey: ANON } });
const antworten = (body: unknown) => fetch(`${FN}/bestaetigung`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function anmelden(f: 'A' | 'B', rolle: string) {
  const c = createClient(URL_LOKAL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await c.auth.signInWithPassword({ email: konto(f, rolle), password: PASSWORT });
  if (error) throw error;
  return c;
}

beforeEach(async () => { await testdatenAnlegen(); }, 120_000);

describe('Kunden-Link: was er zeigt', () => {
  it('zeigt genau diesen einen Rapport, Betrag = Summe der Positionen', async () => {
    const r = await holen(F.A.token);
    const d = await r.json();
    expect(r.status).toBe(200);
    expect(d.nummer).toBe('A-1');
    expect(d.betrag_rappen).toBe(369919);
    expect(d.positionen.reduce((s: number, p: { betrag_rappen: number }) => s + p.betrag_rappen, 0)).toBe(369919);
    expect(JSON.stringify(d)).not.toMatch(/bbbbbbbb-|Baustelle B|Testbau B/);
  });

  it('erratene oder falsche Tokens zeigen nichts', async () => {
    for (const t of [crypto.randomUUID(), F.B.token.replace(/b$/, 'c'), '1', "' or 1=1 --", '', 'aaaaaaaa-0000-4000-8000-00000000aaa']) {
      const r = await holen(t);
      expect([400, 404, 500]).toContain(r.status);
      const text = await r.text();
      expect(text).not.toMatch(/betrag_rappen|positionen/);
    }
  });

  it('ungültiger Token (keine UUID) → 404 mit neutralem Text', async () => {
    const r = await holen('1');
    expect(r.status).toBe(404);
    expect(await r.text()).toMatch(/Link ist ungültig/);
  });

  it('Link zeigt nur Tarifklassen, keine Namen (Entscheid Amir, behoben 28.11.2026)', async () => {
    const d = await (await holen(F.A.token)).json();
    expect(JSON.stringify(d)).not.toMatch(/Chef A|Monteur A|Temp A/);
    expect(d.positionen.map((p: { bezeichnung: string }) => p.bezeichnung)).toEqual([
      'Gruppenleiter/in · 8.75 h', 'Gerüstmonteur/in · 17.50 h', 'Etappenzuschlag', 'Lieferwagen bis 3,5 t · 1.00 h', 'Materialmiete (9 % pro Monat)',
    ]);
    expect(d.positionen.map((p: { betrag_rappen: number }) => p.betrag_rappen)).toEqual([105875, 189000, 28000, 16500, 30544]);
  });

  it('Veralteter Kopf-Betrag: der Link rechnet aus den Zeilen, auf 5 Rappen (behoben 28.11.2026)', async () => {
    // Alter Stand aus der Zeit vor 0056 (Abbruch in RegieDetail.betragAktualisieren: Positionen neu, Kopf alt).
    // Heute verhindert die DB das — darum am Trigger vorbei (replica) nachstellen.
    sql(`set session_replication_role = replica; update regierapport set betrag_rappen = 339375 where id='${F.A.rapport}'; set session_replication_role = origin;`);
    expect(sql(`select betrag_rappen from regierapport where id='${F.A.rapport}';`)).toBe('339375');
    const d = await (await holen(F.A.token)).json();
    const summe = d.positionen.reduce((s: number, p: { betrag_rappen: number }) => s + p.betrag_rappen, 0);
    expect(summe).toBe(369919);
    expect(d.betrag_rappen).toBe(369920); // nicht der veraltete Kopf 339375
    expect(d.rundung_rappen).toBe(1);
  });

  it('ein Rapport, der gerade überarbeitet wird (Entwurf), zeigt über den alten Link KEINE Beträge (behoben 28.11.2026)', async () => {
    // Nach «Korrigieren» geht der Rapport zurück auf Entwurf, der Link bleibt gleich — er zeigt nur noch «wird überarbeitet»
    sql(`update regierapport set status='entwurf' where id='${F.A.rapport}';`);
    const d = await (await holen(F.A.token)).json();
    expect(d).toEqual({ status: 'entwurf', nummer: 'A-1' });
  });
});

describe('Kunden-Link läuft ab (Entscheid Amir 28.11.2026)', () => {
  it('61 Tage nach Versand: 410, keine Beträge; bestätigen geht nicht mehr', async () => {
    sql(`update regierapport set versendet_am = now() - interval '61 days' where id='${F.A.rapport}';`);
    const r = await holen(F.A.token);
    expect(r.status).toBe(410);
    expect(await r.text()).not.toMatch(/betrag_rappen|positionen|fotos/);
    expect((await antworten({ token: F.A.token, aktion: 'bestaetigt' })).status).toBe(410);
    expect(sql(`select status from regierapport where id='${F.A.rapport}';`)).toBe('versendet');
  });
  it('neu versendet (versendet_am frisch): wieder offen', async () => {
    sql(`update regierapport set versendet_am = now() - interval '59 days' where id='${F.A.rapport}';`);
    expect((await holen(F.A.token)).status).toBe(200);
  });
});

describe('Kunden-Link: was der Kunde tun kann', () => {
  it('Betrag lässt sich über die Antwort nicht ändern', async () => {
    const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', betrag_rappen: 1, status: 'entwurf' });
    expect(r.status).toBe(200);
    expect(sql(`select betrag_rappen||'/'||status from regierapport where id='${F.A.rapport}';`)).toBe('369919/bestaetigt');
    expect(sql(`select sum(betrag_rappen) from regie_position where regierapport_id='${F.A.rapport}';`)).toBe('369919');
  });

  it('zweimal bestätigen ist harmlos, Zeitpunkt bleibt der erste', async () => {
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    const erst = sql(`select bestaetigt_am from regierapport where id='${F.A.rapport}';`);
    await new Promise((r) => setTimeout(r, 1100));
    const r2 = await (await antworten({ token: F.A.token, aktion: 'bestaetigt' })).json();
    expect(r2.status).toBe('bestaetigt');
    expect(sql(`select bestaetigt_am from regierapport where id='${F.A.rapport}';`)).toBe(erst);
  });

  it('nach der Bestätigung kann der Kunde nicht mehr zurückfragen (Antwort sagt «bestätigt»)', async () => {
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    const r = await (await antworten({ token: F.A.token, aktion: 'rueckfrage', kommentar: 'doch nicht' })).json();
    expect(r.status).toBe('bestaetigt');
    expect(sql(`select status from regierapport where id='${F.A.rapport}';`)).toBe('bestaetigt');
  });

  it('im Entwurf (nach «Korrigieren») kann der Kunde nicht bestätigen', async () => {
    sql(`update regierapport set status='entwurf' where id='${F.A.rapport}';`);
    const r = await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    expect(r.status).toBe(409);
    expect(sql(`select status from regierapport where id='${F.A.rapport}';`)).toBe('entwurf');
  });

  it('der Token von A bestätigt nie den Rapport von B', async () => {
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    expect(sql(`select status from regierapport where id='${F.B.rapport}';`)).toBe('versendet');
  });

  it('nach der Bestätigung sind Betrag, Positionen und Stand gesperrt (behoben 28.11.2026)', async () => {
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    const c = await anmelden('A', 'buero');
    const e1 = await c.from('regie_position').update({ betrag_rappen: 999999 }).eq('regierapport_id', F.A.rapport).eq('tarif_code', 'etappe');
    const e2 = await c.from('regierapport').update({ betrag_rappen: 1000 }).eq('id', F.A.rapport);
    const e3 = await c.from('regierapport').update({ status: 'entwurf' }).eq('id', F.A.rapport);
    const e4 = await c.from('regie_position').delete().eq('regierapport_id', F.A.rapport);
    expect([e1.error, e2.error, e3.error, e4.error].every(Boolean)).toBe(true);
    expect(sql(`select betrag_rappen||'/'||status from regierapport where id='${F.A.rapport}';`)).toBe('369919/bestaetigt');
    expect(sql(`select sum(betrag_rappen) from regie_position where regierapport_id='${F.A.rapport}';`)).toBe('369919');
  });

  it('der bestätigte Betrag wird festgehalten: am Rapport und im Zustellnachweis (behoben 28.11.2026)', async () => {
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    expect(sql(`select bestaetigt_betrag_rappen from regierapport where id='${F.A.rapport}';`)).toBe('369919');
    const log = sql(`select coalesce(detail::text,'') from zustellung_log where regierapport_id='${F.A.rapport}' and ereignis='bestaetigt';`);
    expect(log).toMatch(/369919/);
  });
});

describe('PDF-Function: nur das eigene Büro', () => {
  const pdf = async (c: ReturnType<typeof createClient> | null, id: string) => {
    const token = c ? (await c.auth.getSession()).data.session?.access_token : ANON;
    return fetch(`${FN}/regierapport-pdf`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ regierapport_id: id }) });
  };

  it('Büro A bekommt kein PDF vom Rapport von B (404), Chefmonteur gar keins (403), ohne Anmeldung 401', async () => {
    expect((await pdf(await anmelden('A', 'buero'), F.B.rapport)).status).toBe(404);
    expect((await pdf(await anmelden('A', 'chef'), F.A.rapport)).status).toBe(403);
    expect((await pdf(null, F.A.rapport)).status).toBe(401);
  });

  it('Büro A bekommt sein eigenes PDF — vor dem Versand rapporte/<id>.pdf, danach eine neue Datei (E-4)', async () => {
    sql(`update regierapport set versendet_am = null where id='${F.A.rapport}';`);
    const r = await pdf(await anmelden('A', 'buero'), F.A.rapport);
    const d = await r.json();
    expect(r.status, JSON.stringify(d)).toBe(200);
    // rapporte/<id>.pdf entsteht höchstens einmal (E-6); gibt es ihn schon (frühere Testläufe), eine Fassung
    expect(d.pfad).toMatch(new RegExp(`^rapporte/${F.A.rapport}(\.pdf|/fassung-[0-9a-f-]{36}\.pdf)$`));
    // Versendet: der Beleg rapporte/<id>.pdf bleibt, das Büro bekommt eine neue Fassung
    sql(`update regierapport set versendet_am = now() where id='${F.A.rapport}';`);
    const d2 = await (await pdf(await anmelden('A', 'buero'), F.A.rapport)).json();
    expect(d2.pfad).toMatch(new RegExp(`^rapporte/${F.A.rapport}/fassung-[0-9a-f-]{36}\\.pdf$`));
  });
});

// ── Unterschrift im Kundenlink (T-8, Migration 0062) ─────────────────────────────────────────────────────────────────
describe('Unterschrift: nur mit Schalter der Firma des Rapports', () => {
  const schalter = (an: boolean, modus = 'regie') => sql(`update firma set funk_unterschrift = ${an}, modus_erfassung = '${modus}' where id='${F.A.firma}';`);
  const stand = () => sql(`select status||'|'||coalesce(unterschrieben_von,'-')||'|'||coalesce(unterschrift_pfad,'-') from regierapport where id='${F.A.rapport}';`);
  const UNTERSCHRIFT = alsDataUrl(png(360, 140));
  // Dateien bleiben im Speicher (Regel #8, auch zwischen Testläufen) — gezählt wird nur, was dieser Test angelegt hat
  let start = '';
  beforeEach(() => { start = sql(`select now();`); });
  const neueDateien = (muster: string) => sql(`select count(*) from storage.objects where name like '${muster}' and created_at >= '${start}';`);

  it('ohne Schalter: kein Feld verlangt, Bestätigen per Klick wie bisher (mitgeschickte Unterschrift wird ignoriert)', async () => {
    schalter(false);
    const d = await (await holen(F.A.token)).json();
    expect(d.unterschrift_verlangt).toBe(false);
    const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Max Muster', unterschrift: UNTERSCHRIFT });
    expect(r.status).toBe(200);
    expect(stand()).toBe('bestaetigt|-|-');
    expect(neueDateien(`rapporte/${F.A.rapport}/unterschrift%`)).toBe('0');
  });

  it('Schalter an, aber Firma ohne Regie: keine Unterschrift verlangt', async () => {
    schalter(true, 'wochenblatt');
    expect((await (await holen(F.A.token)).json()).unterschrift_verlangt).toBe(false);
    expect((await antworten({ token: F.A.token, aktion: 'bestaetigt' })).status).toBe(200);
    expect(stand()).toBe('bestaetigt|-|-');
  });

  it('Schalter an: der Link sagt «verlangt»; nur Firma A — B bleibt ohne', async () => {
    schalter(true);
    expect((await (await holen(F.A.token)).json()).unterschrift_verlangt).toBe(true);
    expect((await (await holen(F.B.token)).json()).unterschrift_verlangt).toBe(false);
  });

  it('Schalter an: ohne Unterschrift, ohne Namen oder mit zu kurzem Namen → 400, Rapport bleibt beim Kunden', async () => {
    schalter(true);
    const faelle: [unknown, string][] = [
      [{ token: F.A.token, aktion: 'bestaetigt' }, 'name'],
      [{ token: F.A.token, aktion: 'bestaetigt', unterschrift: UNTERSCHRIFT }, 'name'],
      [{ token: F.A.token, aktion: 'bestaetigt', name: ' M ', unterschrift: UNTERSCHRIFT }, 'name'],
      [{ token: F.A.token, aktion: 'bestaetigt', name: 'Max Muster' }, 'unterschrift'],
    ];
    for (const [body, feld] of faelle) {
      const r = await antworten(body);
      expect(r.status).toBe(400);
      expect((await r.json()).feld).toBe(feld);
    }
    expect(stand()).toBe('versendet|-|-');
    expect(sql(`select count(*) from zustellung_log where regierapport_id='${F.A.rapport}' and ereignis='bestaetigt';`)).toBe('0');
  });

  it('Schalter an: ungültiges PNG (JPEG, SVG, falscher Typ, kaputt) oder über 200 KB → 400, nichts gespeichert', async () => {
    schalter(true);
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(500, 1), Buffer.from([0xff, 0xd9])]);
    const kaputt = png();
    for (const unterschrift of [
      alsDataUrl(jpeg), alsDataUrl(jpeg, 'image/jpeg'), alsDataUrl(Buffer.from('<svg>' + ' '.repeat(300) + '</svg>'), 'image/svg+xml'),
      alsDataUrl(png(), 'image/gif'), alsDataUrl(kaputt.subarray(0, kaputt.length - 20)), 'data:image/png;base64,%%%',
      alsDataUrl(png(400, 300, true)),
    ]) {
      const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Max Muster', unterschrift });
      expect(r.status).toBe(400);
      expect((await r.json()).feld).toBe('unterschrift');
    }
    expect(stand()).toBe('versendet|-|-');
    expect(neueDateien(`rapporte/${F.A.rapport}/unterschrift%`)).toBe('0');
  });

  it('Schalter an: mit Unterschrift und Namen → bestätigt, Bild im Ordner des Rapports, Name im Verlauf und im Link', async () => {
    schalter(true);
    const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: '  Sandra   Gerber ', unterschrift: UNTERSCHRIFT });
    expect(r.status).toBe(200);
    const [st, von, pfad] = stand().split('|');
    expect([st, von]).toEqual(['bestaetigt', 'Sandra Gerber']);
    expect(pfad).toMatch(new RegExp(`^rapporte/${F.A.rapport}/unterschrift-[0-9a-f-]{36}\\.png$`));
    expect(sql(`select metadata->>'mimetype' from storage.objects where bucket_id='anhaenge' and name='${pfad}';`)).toBe('image/png');
    expect(sql(`select bestaetigt_betrag_rappen from regierapport where id='${F.A.rapport}';`)).toBe('369919');
    const log = sql(`select detail::text from zustellung_log where regierapport_id='${F.A.rapport}' and ereignis='bestaetigt';`);
    expect(log).toMatch(/"unterschrieben_von": "Sandra Gerber"/);
    expect(log).toMatch(/"unterschrift": true/);
    const d = await (await holen(F.A.token)).json();
    expect(d.unterschrieben_von).toBe('Sandra Gerber');
    expect(d.bestaetigt_am).toBeTruthy();
  });

  it('doppelt bestätigen: die erste Unterschrift bleibt (Name, Bild, Zeit)', async () => {
    schalter(true);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    const erst = sql(`select bestaetigt_am||'|'||unterschrift_pfad from regierapport where id='${F.A.rapport}';`);
    const r2 = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Jemand Anders', unterschrift: alsDataUrl(png(200, 80)) });
    expect((await r2.json()).status).toBe('bestaetigt');
    expect(sql(`select bestaetigt_am||'|'||unterschrift_pfad from regierapport where id='${F.A.rapport}';`)).toBe(erst);
    expect(stand()).toMatch(/^bestaetigt\|Sandra Gerber\|/);
  });

  it('fremder Pfad aus der Anfrage wird nicht übernommen — gespeichert wird immer im eigenen Ordner', async () => {
    schalter(true);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Max Muster', unterschrift: UNTERSCHRIFT, unterschrift_pfad: `rapporte/${F.B.rapport}/unterschrift.png`, pfad: '../x' });
    expect(stand().split('|')[2]).toMatch(new RegExp(`^rapporte/${F.A.rapport}/unterschrift-`));
    expect(neueDateien(`rapporte/${F.B.rapport}/%`)).toBe('0');
  });

  it('Rückfrage geht mit Schalter wie bisher — ohne Unterschrift', async () => {
    schalter(true);
    const r = await antworten({ token: F.A.token, aktion: 'rueckfrage', kommentar: 'Zwei Mann nötig?' });
    expect(r.status).toBe(200);
    expect(stand()).toBe('rueckfrage|-|-');
  });

  it('Büro sieht die Unterschrift (signierter Link), Chefmonteur und fremde Firma nicht; PDF des Büros geht', async () => {
    schalter(true);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    const pfad = stand().split('|')[2];
    const buero = await anmelden('A', 'buero');
    const { data: z } = await buero.from('regierapport').select('unterschrieben_von, unterschrift_pfad').eq('id', F.A.rapport).single();
    expect(z).toEqual({ unterschrieben_von: 'Sandra Gerber', unterschrift_pfad: pfad });
    const { data: s, error } = await buero.storage.from('anhaenge').createSignedUrl(pfad, 60);
    expect(error).toBeNull();
    expect(s?.signedUrl).toBeTruthy();
    for (const c of [await anmelden('A', 'chef'), await anmelden('B', 'buero')]) {
      const { data } = await c.storage.from('anhaenge').download(pfad);
      expect(data).toBeNull();
      const { data: zeile } = await c.from('regierapport').select('unterschrieben_von').eq('id', F.A.rapport).maybeSingle();
      expect(zeile).toBeNull();
    }
    const token = (await buero.auth.getSession()).data.session?.access_token;
    const p = await fetch(`${FN}/regierapport-pdf`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ regierapport_id: F.A.rapport }) });
    expect(p.status).toBe(200);
  });
});

describe('Unterschriebenes PDF automatisch nach der Unterschrift (Entscheid Lead T-8)', () => {
  const schalter = (an: boolean) => sql(`update firma set funk_unterschrift = ${an}, modus_erfassung = 'regie' where id='${F.A.firma}';`);
  const UNTERSCHRIFT = alsDataUrl(png(360, 140));
  const pdfPfad = () => sql(`select coalesce(pdf_pfad,'-') from regierapport where id='${F.A.rapport}';`);
  const objekt = (name: string) => sql(`select coalesce(max(updated_at)::text,'-') from storage.objects where bucket_id='anhaenge' and name='${name}';`);
  const PDF_NEU = new RegExp(`^rapporte/${F.A.rapport}/bestaetigt-[0-9a-f-]{36}\\.pdf$`);
  const bueroPdf = async () => {
    const buero = await anmelden('A', 'buero');
    const token = (await buero.auth.getSession()).data.session?.access_token;
    return fetch(`${FN}/regierapport-pdf`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ regierapport_id: F.A.rapport }) });
  };
  const herunterladen = async (name: string) => {
    const buero = await anmelden('A', 'buero');
    const { data } = await buero.storage.from('anhaenge').download(name);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  };
  /** Der «versandte» Beleg: PDF vor dem Versand (rapporte/<id>.pdf, gibt es den schon: eine Fassung), danach versendet */
  const versandBeleg = async () => {
    sql(`update regierapport set versendet_am = null where id='${F.A.rapport}';`);
    expect((await bueroPdf()).status).toBe(200);
    sql(`update regierapport set versendet_am = now() where id='${F.A.rapport}';`);
  };
  const md5 = async (name: string) => createHash('md5').update((await herunterladen(name))!).digest('hex');

  it('Unterschrift → neues PDF im Ordner des Rapports, pdf_pfad zeigt darauf, das versandte PDF bleibt unverändert', async () => {
    schalter(true);
    await versandBeleg(); // «versandte» Fassung
    const alt = pdfPfad();
    const altStand = objekt(alt);
    expect(altStand).not.toBe('-');
    const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    expect(r.status).toBe(200);
    expect((await r.json()).unterschrieben_von).toBe('Sandra Gerber');
    const neu = pdfPfad();
    expect(neu).toMatch(PDF_NEU);
    expect(sql(`select metadata->>'mimetype' from storage.objects where bucket_id='anhaenge' and name='${neu}';`)).toBe('application/pdf');
    expect(objekt(alt)).toBe(altStand); // nichts überschrieben, nichts gelöscht (Regel #8)
    const text = pdfText((await herunterladen(neu))!);
    expect(text).toContain('Bestätigt durch');
    expect(text).toContain('Sandra Gerber');
    expect(text).not.toContain('Unterschrift Auftraggeber');
    // Im Verlauf steht, welche Datei es ist
    expect(sql(`select detail->>'pdf' from zustellung_log where regierapport_id='${F.A.rapport}' and ereignis='bestaetigt';`)).toBe(neu);
    // Der Kundenlink bietet jetzt die unterschriebene Fassung zum Herunterladen an
    const d = await (await holen(F.A.token)).json();
    expect(d.pdf_url).toContain(`bestaetigt-`);
  });

  it('Sachbearbeiter im unterschriebenen PDF = wer versendet hat (versendet_von); ohne Wert die Firma wie bisher', async () => {
    schalter(true);
    sql(`update regierapport set versendet_von = 'Petra Keller' where id='${F.A.rapport}';`);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    expect(pdfText((await herunterladen(pdfPfad()))!)).toMatch(/Sachbearbeiter:\nPetra Keller/);
  });

  it('ohne versendet_von (alte Rapporte): Zeile wie bisher mit der Firma', async () => {
    schalter(true);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    expect(pdfText((await herunterladen(pdfPfad()))!)).toMatch(/Sachbearbeiter:\nTestbau A/);
  });

  it('Versand speichert den Namen des Sachbearbeiters aus der Sitzung (simulierte Mail an …@kunde.test)', async () => {
    const vorher = sql(`select string_agg(schluessel, ',') from konfiguration where schluessel in ('RESEND_API_KEY','APP_URL');`);
    expect(vorher, 'lokale konfiguration hat schon Mail-Schlüssel — Test würde sie überschreiben').toBe('');
    sql(`insert into konfiguration (schluessel, wert) values ('RESEND_API_KEY','re_nur_lokal_nie_benutzt'), ('APP_URL','http://127.0.0.1:5173');`);
    try {
      const buero = await anmelden('A', 'buero');
      const token = (await buero.auth.getSession()).data.session?.access_token;
      const r = await fetch(`${FN}/regierapport-senden`, { method: 'POST', headers: { apikey: ANON, authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ regierapport_id: F.A.rapport }) });
      const d = await r.json();
      expect(r.status, JSON.stringify(d)).toBe(200);
      expect(d.resend_id).toBe('simuliert');
      expect(sql(`select versendet_von from regierapport where id='${F.A.rapport}';`)).toBe('buero A');
    } finally {
      sql(`delete from konfiguration where schluessel in ('RESEND_API_KEY','APP_URL');`);
    }
  });

  it('ohne Schalter: kein neues PDF, pdf_pfad bleibt', async () => {
    schalter(false);
    await versandBeleg();
    const beleg = pdfPfad();
    await antworten({ token: F.A.token, aktion: 'bestaetigt' });
    expect(pdfPfad()).toBe(beleg);
  });

  it('PDF scheitert → Bestätigung mit Unterschrift bleibt gültig, Fehler im Verlauf, das Büro erzeugt es danach', async () => {
    schalter(true);
    // Nur in diesem Test: das Speichern von bestaetigt-….pdf lässt die lokale Datenbank scheitern
    sqlStreng(`create or replace function t8_test_pdf_sperre() returns trigger language plpgsql as $$ begin
        if new.name like 'rapporte/%/bestaetigt-%' then raise exception 'Test: PDF-Speicher gesperrt'; end if; return new; end $$;
      drop trigger if exists t8_pdf_sperre on storage.objects;
      create trigger t8_pdf_sperre before insert on storage.objects for each row execute function t8_test_pdf_sperre();`);
    try {
      const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
      expect(r.status).toBe(200);
      expect((await r.json()).status).toBe('bestaetigt');
    } finally {
      sqlStreng(`drop trigger if exists t8_pdf_sperre on storage.objects; drop function if exists t8_test_pdf_sperre();`);
    }
    expect(sql(`select status||'|'||unterschrieben_von from regierapport where id='${F.A.rapport}';`)).toBe('bestaetigt|Sandra Gerber');
    expect(pdfPfad()).not.toMatch(PDF_NEU);
    expect(sql(`select detail->>'pdf_fehler' from zustellung_log where regierapport_id='${F.A.rapport}' and ereignis='bestaetigt';`)).toMatch(/nicht gespeichert/);
    // Wie bisher: «PDF mit Unterschrift» im Büro
    const p = await bueroPdf();
    expect(p.status).toBe(200);
    expect(pdfPfad()).toMatch(PDF_NEU);
    expect(pdfText((await herunterladen(pdfPfad()))!)).toContain('Sandra Gerber');
  });

  it('E-6: selbst wenn versendet_am leer wäre, überschreibt das Büro-PDF den Beleg nicht (md5 vorher = nachher)', async () => {
    await versandBeleg();
    const beleg = pdfPfad();
    const vorher = await md5(beleg);
    const stand = objekt(beleg);
    // Datenbank-Verwaltung (am Schutz vorbei) leert versendet_am — die Function darf trotzdem nicht überschreiben
    sqlStreng(`update regierapport set versendet_am = null where id='${F.A.rapport}';`);
    expect((await bueroPdf()).status).toBe(200);
    expect(pdfPfad()).toMatch(new RegExp(`^rapporte/${F.A.rapport}/fassung-[0-9a-f-]{36}\\.pdf$`));
    expect(await md5(beleg)).toBe(vorher);
    expect(objekt(beleg)).toBe(stand);
  });

  it('E-4: «PDF» und «PDF mit Unterschrift» im Büro überschreiben den versandten Beleg nie (md5 vorher = nachher)', async () => {
    schalter(true);
    await versandBeleg();
    const beleg = pdfPfad();
    const vorher = await md5(beleg);
    const stand = objekt(beleg);
    // Versendet, noch nicht bestätigt: Büro holt das PDF → neue Fassung
    expect((await bueroPdf()).status).toBe(200);
    expect(pdfPfad()).toMatch(new RegExp(`^rapporte/${F.A.rapport}/fassung-[0-9a-f-]{36}\\.pdf$`));
    // Kunde unterschreibt → bestaetigt-…; Büro drückt zweimal «PDF mit Unterschrift» → je eine weitere neue Datei
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: UNTERSCHRIFT });
    const nachUnterschrift = pdfPfad();
    expect(nachUnterschrift).toMatch(PDF_NEU);
    expect((await bueroPdf()).status).toBe(200);
    const buero1 = pdfPfad();
    expect((await bueroPdf()).status).toBe(200);
    const buero2 = pdfPfad();
    expect(new Set([nachUnterschrift, buero1, buero2]).size).toBe(3);
    for (const p of [buero1, buero2]) expect(p).toMatch(PDF_NEU);
    // Der versandte Beleg: gleicher Inhalt, nie neu geschrieben
    expect(await md5(beleg)).toBe(vorher);
    expect(objekt(beleg)).toBe(stand);
    expect(await md5(nachUnterschrift)).not.toBe(vorher);
  });
});

describe('Beleg-Schutz: versendet_von und pdf_pfad (Einwand E-5, 0062)', () => {
  const wert = () => sql(`select coalesce(versendet_von,'-')||'|'||coalesce(pdf_pfad,'-') from regierapport where id='${F.A.rapport}';`);
  const eigene = `rapporte/${F.A.rapport}/${Date.now()}-eigen.pdf`;

  it('Büro: versendet_von nie selbst setzen — weder vor noch nach dem Versand, auch nicht beim Anlegen', async () => {
    const buero = await anmelden('A', 'buero');
    const { error } = await buero.from('regierapport').update({ versendet_von: 'Gefälscht' }).eq('id', F.A.rapport);
    expect(error?.code).toBe('42501');
    sql(`update regierapport set status='entwurf', versendet_am=null where id='${F.A.rapport}';`);
    const { error: e2 } = await buero.from('regierapport').update({ versendet_von: 'Gefälscht' }).eq('id', F.A.rapport);
    expect(e2?.code).toBe('42501');
    const { error: e3 } = await buero.from('regierapport').insert({ id: crypto.randomUUID(), baustelle_id: F.A.baustelle, firma_id: F.A.firma, status: 'entwurf', betrag_rappen: 0, versendet_von: 'Gefälscht' });
    expect(e3?.code).toBe('42501');
    expect(wert()).toBe('-|-');
  });

  it('Büro: pdf_pfad nach dem Versand gesperrt (versendet, nach «Korrigieren», bestätigt); vor dem Versand wie bisher', async () => {
    const buero = await anmelden('A', 'buero');
    const setzen = (p: string) => buero.from('regierapport').update({ pdf_pfad: p }).eq('id', F.A.rapport);
    expect((await setzen(eigene)).error?.code).toBe('42501'); // versendet
    // «Korrigieren» (Entwurf, versendet_am bleibt): weiterhin gesperrt — der versandte Beleg bleibt der Beleg
    sqlStreng(`update regierapport set status='entwurf' where id='${F.A.rapport}';`);
    expect((await setzen(eigene)).error?.code).toBe('42501');
    expect(wert()).toBe('-|-');
    // Nie versendet: wie bisher erlaubt
    sqlStreng(`update regierapport set versendet_am=null where id='${F.A.rapport}';`);
    expect((await setzen(eigene)).error).toBeNull();
    expect(wert()).toBe(`-|${eigene}`);
    // Versendet und bestätigt: gesperrt
    sqlStreng(`update regierapport set status='versendet', versendet_am=now() where id='${F.A.rapport}';
      update regierapport set status='bestaetigt', bestaetigt_am=now() where id='${F.A.rapport}';`);
    expect((await setzen(`rapporte/${F.A.rapport}.pdf`)).error).not.toBeNull();
    expect(wert()).toBe(`-|${eigene}`);
  });

  it('E-6: Büro kann versendet_am weder leeren noch ändern noch beim Anlegen setzen (versendet und bestätigt)', async () => {
    const buero = await anmelden('A', 'buero');
    const vorher = sql(`select versendet_am from regierapport where id='${F.A.rapport}';`);
    for (const w of [null, '2020-01-01T00:00:00Z', new Date().toISOString()]) {
      const { error } = await buero.from('regierapport').update({ versendet_am: w }).eq('id', F.A.rapport);
      expect(error?.code, String(w)).toBe('42501');
    }
    sqlStreng(`update regierapport set status='bestaetigt', bestaetigt_am=now() where id='${F.A.rapport}';`);
    expect((await buero.from('regierapport').update({ versendet_am: null }).eq('id', F.A.rapport)).error).not.toBeNull();
    expect(sql(`select versendet_am from regierapport where id='${F.A.rapport}';`)).toBe(vorher);
    const { error: e3 } = await buero.from('regierapport').insert({ id: crypto.randomUUID(), baustelle_id: F.A.baustelle, firma_id: F.A.firma, status: 'entwurf', betrag_rappen: 0, versendet_am: new Date().toISOString() });
    expect(e3?.code).toBe('42501');
    for (const [f, rolle] of [['A', 'chef'], ['A', 'monteur'], ['B', 'buero']] as const) {
      const c = await anmelden(f, rolle);
      await c.from('regierapport').update({ versendet_am: null }).eq('id', F.A.rapport);
      expect(sql(`select versendet_am from regierapport where id='${F.A.rapport}';`), `${f}/${rolle}`).toBe(vorher);
    }
  });

  it('Chefmonteur, Monteur und fremdes Büro: ändern nichts (0 Zeilen oder gesperrt)', async () => {
    for (const [f, rolle] of [['A', 'chef'], ['A', 'monteur'], ['B', 'buero']] as const) {
      let c;
      try { c = await anmelden(f, rolle); } catch { continue; } // Rolle nicht in den Testdaten
      await c.from('regierapport').update({ versendet_von: 'Gefälscht', pdf_pfad: eigene }).eq('id', F.A.rapport);
      expect(wert(), `${f}/${rolle}`).toBe('-|-');
    }
  });

  // Server (Service-Role) darf: geprüft über die echten Functions — «Versand speichert den Namen …» (versendet_von)
  // und die PDF-Tests oben (pdf_pfad nach Unterschrift und aus dem Büro).

  it('Demo-Firma (ist_demo, wie 0060): «Demo laden» bleibt frei — anlegen, versendet, mit Pfad und Namen', async () => {
    sql(`update firma set ist_demo = true where id='${F.A.firma}';`);
    try {
      const buero = await anmelden('A', 'buero');
      const id = crypto.randomUUID();
      const { error: e1 } = await buero.from('regierapport').insert({ id, baustelle_id: F.A.baustelle, firma_id: F.A.firma, status: 'versendet', betrag_rappen: 10000, versendet_am: new Date().toISOString(), empfaenger_email: 'demo@kunde.test' });
      expect(e1).toBeNull();
      const { error: e2 } = await buero.from('regierapport').update({ versendet_von: 'Demo Büro', pdf_pfad: `rapporte/${id}.pdf` }).eq('id', id);
      expect(e2).toBeNull();
      expect(sql(`select versendet_von||'|'||pdf_pfad from regierapport where id='${id}';`)).toBe(`Demo Büro|rapporte/${id}.pdf`);
    } finally {
      sql(`update firma set ist_demo = false where id='${F.A.firma}';`);
    }
  });
});

describe('Kundenlink: Antworten ohne interne Fehlertexte (Härtung T-8)', () => {
  it('ungültiges JSON oder kein Objekt → 400 «Ungültige Anfrage.»', async () => {
    for (const body of ['{kaputt', '[]', 'null', '"text"']) {
      const r = await fetch(`${FN}/bestaetigung`, { method: 'POST', headers: { apikey: ANON, 'content-type': 'application/json' }, body });
      expect(r.status, body).toBe(400);
      expect((await r.json()).fehler, body).toBe('Ungültige Anfrage.');
    }
    expect(sql(`select status from regierapport where id='${F.A.rapport}';`)).toBe('versendet');
  });

  it('leeres Unterschriftsfeld (gültiges PNG ohne Tinte) und ein Punkt → 400, nichts gespeichert', async () => {
    sql(`update firma set funk_unterschrift = true, modus_erfassung = 'regie' where id='${F.A.firma}';`);
    const leer = alsDataUrl(pngBild(360, 140, () => [Math.floor(Math.random() * 256), 40, 90, 0]));
    const punkt = alsDataUrl(pngBild(360, 140, (x, y) => (Math.abs(x - 180) < 3 && Math.abs(y - 70) < 3 ? [0, 0, 0, 255] : [0, 0, 0, 0])));
    for (const unterschrift of [leer, punkt]) {
      const r = await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift });
      expect(r.status).toBe(400);
      const d = await r.json();
      expect(d.feld).toBe('unterschrift');
      expect(d.fehler).toMatch(/leer oder zu kurz/);
    }
    expect(sql(`select status||'|'||coalesce(unterschrieben_von,'-') from regierapport where id='${F.A.rapport}';`)).toBe('versendet|-');
    // Ein echter Strich im Format des Browsers (RGBA, Filter wie Chrome) geht
    const strich = alsDataUrl(pngBild(360, 140, (x, y) => (Math.abs(y - Math.round((x * 139) / 359)) <= 1 ? [23, 36, 42, 255] : [0, 0, 0, 0]), { filter: 'wechselnd' }));
    expect((await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: strich })).status).toBe(200);
  });

  it('Abfrage des Schalters scheitert (nicht wegen fehlender Spalte) → 503, nicht ohne Unterschrift bestätigt', async () => {
    sql(`update firma set funk_unterschrift = true, modus_erfassung = 'regie' where id='${F.A.firma}';`);
    // Nur in diesem Test: Lesen der Firma scheitert für die Service-Role (Rechte weg), danach zurück
    sqlStreng(`revoke select on table firma from service_role;`);
    try {
      const r = await antworten({ token: F.A.token, aktion: 'bestaetigt' });
      expect(r.status).toBe(503);
      expect((await r.json()).fehler).toBe('Bitte später nochmals versuchen.');
      const g = await holen(F.A.token);
      expect(g.status).toBe(503);
    } finally {
      sqlStreng(`grant select on table firma to service_role;`);
    }
    expect(sql(`select status from regierapport where id='${F.A.rapport}';`)).toBe('versendet');
  });
});

describe('Unterschrift: das Büro kann sie weder setzen noch fälschen (0062)', () => {
  it('Name/Pfad am Rapport setzen → gesperrt (vor und nach der Bestätigung)', async () => {
    const buero = await anmelden('A', 'buero');
    const e1 = await buero.from('regierapport').update({ unterschrieben_von: 'Gefälscht', unterschrift_pfad: `rapporte/${F.A.rapport}/unterschrift-x.png` }).eq('id', F.A.rapport);
    expect(e1.error).not.toBeNull();
    // Auch zusammen mit «bestätigt» nicht: das Büro bestätigt nicht im Namen des Kunden mit Unterschrift
    const e2 = await buero.from('regierapport').update({ status: 'bestaetigt', unterschrieben_von: 'Gefälscht', unterschrift_pfad: `rapporte/${F.A.rapport}/unterschrift-x.png` }).eq('id', F.A.rapport);
    expect(e2.error).not.toBeNull();
    expect(sql(`select status||'|'||coalesce(unterschrieben_von,'-') from regierapport where id='${F.A.rapport}';`)).toBe('versendet|-');
  });

  it('Datei «unterschrift…» in den Rapport-Ordner hochladen → gesperrt; eigenes Dokument daneben geht weiter (0042)', async () => {
    const buero = await anmelden('A', 'buero');
    const bild = new Uint8Array(png());
    for (const name of [`rapporte/${F.A.rapport}/unterschrift.png`, `rapporte/${F.A.rapport}/unterschrift-${crypto.randomUUID()}.png`, `rapporte/${F.A.rapport}/Unterschrift-x.png`, `rapporte/${F.B.rapport}/unterschrift-x.png`]) {
      const { error } = await buero.storage.from('anhaenge').upload(name, bild, { contentType: 'image/png' });
      expect(error, name).not.toBeNull();
    }
    // Auch kein «unterschriebenes PDF» (rapporte/<id>/bestaetigt-….pdf, T-8) — das legt nur der Kundenlink an
    for (const name of [`rapporte/${F.A.rapport}/bestaetigt-${crypto.randomUUID()}.pdf`, `rapporte/${F.A.rapport}/Bestaetigt-x.pdf`]) {
      const { error } = await buero.storage.from('anhaenge').upload(name, new Uint8Array([37, 80, 68, 70]), { contentType: 'application/pdf' });
      expect(error, name).not.toBeNull();
    }
    const { error } = await buero.storage.from('anhaenge').upload(`rapporte/${F.A.rapport}/${Date.now()}-sorba.pdf`, new Uint8Array([37, 80, 68, 70]), { contentType: 'application/pdf' });
    expect(error).toBeNull();
  });

  it('nach der Bestätigung: Name und Bild gesperrt — auch für die Datenbank selbst', async () => {
    sql(`update firma set funk_unterschrift = true, modus_erfassung = 'regie' where id='${F.A.firma}';`);
    await antworten({ token: F.A.token, aktion: 'bestaetigt', name: 'Sandra Gerber', unterschrift: alsDataUrl(png()) });
    expect(() => sqlStreng(`update regierapport set unterschrieben_von = 'Anders' where id='${F.A.rapport}';`)).toThrow(/gesperrt/);
    expect(() => sqlStreng(`update regierapport set unterschrift_pfad = null, unterschrieben_von = null where id='${F.A.rapport}';`)).toThrow(/gesperrt/);
    expect(sql(`select unterschrieben_von from regierapport where id='${F.A.rapport}';`)).toBe('Sandra Gerber');
  });

  it('Prüfregeln: nur beides oder nichts, Pfad nur im eigenen Ordner', async () => {
    expect(() => sqlStreng(`set session_replication_role = replica; update regierapport set unterschrieben_von = 'Nur Name' where id='${F.A.rapport}';`)).toThrow(/regierapport_unterschrift_paar/);
    expect(() => sqlStreng(`set session_replication_role = replica; update regierapport set unterschrieben_von = 'Max', unterschrift_pfad = 'rapporte/${F.B.rapport}/unterschrift-x.png' where id='${F.A.rapport}';`)).toThrow(/regierapport_unterschrift_pfad_ordner/);
  });

  it('Demo-Firma: «Demo laden» darf bestätigte Rapporte mit Beispiel-Unterschrift anlegen (wie 0060)', async () => {
    sql(`update firma set ist_demo = true where id='${F.A.firma}'; update regierapport set status='bestaetigt', bestaetigt_am=now() where id='${F.A.rapport}';`);
    try {
      const buero = await anmelden('A', 'buero');
      const pfad = `rapporte/${F.A.rapport}/unterschrift-demo-${Date.now()}.png`;
      const { error: e1 } = await buero.storage.from('anhaenge').upload(pfad, new Uint8Array(png()), { contentType: 'image/png' });
      expect(e1).toBeNull();
      const { error: e2 } = await buero.from('regierapport').update({ unterschrieben_von: 'Marco Huber', unterschrift_pfad: pfad }).eq('id', F.A.rapport);
      expect(e2).toBeNull();
      expect(sql(`select unterschrieben_von from regierapport where id='${F.A.rapport}';`)).toBe('Marco Huber');
    } finally {
      sql(`update firma set ist_demo = false where id='${F.A.firma}';`);
    }
  });
});
