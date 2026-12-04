// Kundenlink zum Nachtrag (T-9, Migration 0063) — bewusst OHNE JWT (verify_jwt false), wie `bestaetigung`: der Kunde
// hat kein Konto. Zugang ist der unerratbare Token (UUID, unique auf nachtrag).
//
// GET  ?token=…  → was der Kunde unterschreibt (der beim Versand festgehaltene Inhalt), Stand, nach der Unterschrift
//                  Name, Zeit und das PDF (signierter Link, 1 h). Kein Preis, keine Mail-Adressen, keine Kennungen.
// POST { token, aktion: 'unterschreiben', name, unterschrift, fassung? }
//      → Unterschrift (PNG, echt geprüft wie T-8) + Name in Druckschrift. Erst damit ist der Auftrag freigegeben.
//        Danach sofort das PDF (nachtraege/<id>/nachtrag-<…>.pdf) und eine Mail mit dem PDF an den Kunden (bei
//        reservierten Domains nur simuliert). Scheitert PDF oder Mail, bleibt die Unterschrift gültig (Verlauf sagt es).
// POST { token, aktion: 'ablehnen', text, fassung? }  → «Nicht so — bitte melden» mit Text; das Büro meldet sich.
//
// Regeln: Nur wenn die Firma DES NACHTRAGS Regie + `funk_nachtrag` hat — sonst gilt der Link nicht (404). Nie versendet
// → 404. Link 60 Tage nach Versand, 30 Tage nach Unterschrift/Ablehnung (wie Regie). Zweimal unterschreiben ist harmlos
// (Zeit bleibt die erste). `fassung` = Versandzeit aus dem GET, PFLICHT: fehlt sie oder wurde inzwischen neu gesendet
// (anderer Inhalt), 409 — unterschrieben wird nur, was der Kunde gesehen hat (E-8). Leere Unterschrift → 400 (E-7).
//
// Deploy: `npx supabase functions deploy nachtrag --project-ref … --use-api --no-verify-jwt`.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { pfadPasst } from '../_shared/zugang.ts';
import { nameBereinigen, namePruefen, unterschriftPruefen, unterschriftTinte, zeitCh } from '../_shared/unterschrift.ts';
import {
  NACHTRAG_ABGELAUFEN_TEXT, NACHTRAG_UNGUELTIG_TEXT, ablehnungPruefen, absenderZeile, base64, fantasieAdresse, fassungPasst, mailNorm,
  nachtragEingeschaltet, nachtragLinkAbgelaufen, nachtragStand, nachtragUnterschriftPfad, taetigkeitText,
  unterschriebenMail, type NachtragInhalt,
} from '../_shared/nachtrag.ts';
import { nachtragPdfErzeugen } from '../_shared/nachtrag_pdf.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function antwort(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GEAENDERT_TEXT = 'Der Nachtrag wurde inzwischen geändert. Bitte die Seite neu laden.';
/** Allgemeiner Text für unerwartete Fehler — Einzelheiten nur ins Log (wie T-8). */
const FEHLER_TEXT = 'Das hat nicht geklappt — bitte später nochmals versuchen.';

type Supa = ReturnType<typeof createClient>;

interface Zeile {
  zusatzauftrag_id: string;
  firma_id: string;
  kunde_email: string | null;
  inhalt: NachtragInhalt | null;
  versendet_am: string | null;
  versendet_von: string | null;
  angesehen_am: string | null;
  unterschrieben_am: string | null;
  unterschrieben_von: string | null;
  pdf_pfad: string | null;
  abgelehnt_am: string | null;
  ablehnung_text: string | null;
  verlauf: unknown[] | null;
  firma: { name: string; briefkopf_name: string | null; briefkopf_mail: string | null; modus_erfassung: string | null; funk_nachtrag: boolean | null } | null;
  auftrag: { baustelle: { kunde: { email: string | null; ansprechperson: string | null } | null } | null } | null;
}

const SPALTEN = 'zusatzauftrag_id, firma_id, kunde_email, inhalt, versendet_am, versendet_von, angesehen_am, unterschrieben_am, unterschrieben_von, pdf_pfad, abgelehnt_am, ablehnung_text, verlauf, firma:firma_id(name, briefkopf_name, briefkopf_mail, modus_erfassung, funk_nachtrag), auftrag:zusatzauftrag_id(baustelle:baustelle_id(kunde:kunde_id(email, ansprechperson)))';

/** Nachtrag zum Token — oder die passende Fehlerantwort. */
async function laden(supa: Supa, token: unknown): Promise<{ n: Zeile } | { fehler: Response }> {
  if (typeof token !== 'string' || !UUID.test(token)) return { fehler: antwort(404, { fehler: NACHTRAG_UNGUELTIG_TEXT }) };
  const { data } = await supa.from('nachtrag').select(SPALTEN).eq('token', token).maybeSingle();
  const n = data as unknown as Zeile | null;
  // Unbekannt, nie versendet oder die Firma hat den Nachtrag (nicht mehr) eingeschaltet: der Link gilt nicht
  if (!n || !n.versendet_am || !nachtragEingeschaltet(n.firma)) return { fehler: antwort(404, { fehler: NACHTRAG_UNGUELTIG_TEXT }) };
  if (nachtragLinkAbgelaufen(n, Date.now())) return { fehler: antwort(410, { fehler: NACHTRAG_ABGELAUFEN_TEXT }) };
  return { n };
}

/** Was der Kunde sieht — nur Inhalt und Stand, keine Kennungen, Adressen oder Token. */
function ansicht(n: Zeile, pdfUrl: string | null) {
  const i = n.inhalt ?? ({} as NachtragInhalt);
  return {
    status: nachtragStand(n),
    fassung: n.versendet_am,
    firma: i.firma ?? n.firma?.briefkopf_name ?? n.firma?.name ?? null,
    baustelle: i.baustelle ?? null,
    konto_nr: i.konto_nr ?? null,
    adresse: i.adresse ?? null,
    taetigkeit: taetigkeitText(i.taetigkeit),
    text: i.text ?? null,
    besteller_name: i.besteller_name ?? null,
    besteller_rolle: i.besteller_rolle ?? null,
    kanal: i.kanal ?? null,
    bestellt_am: i.bestellt_am ?? null,
    geplant_fuer: i.geplant_fuer ?? null,
    // T-25 (0069): letzter Tag bei mehreren — fehlt in älteren Inhalten (dann ein Tag)
    geplant_bis: i.geplant_bis ?? null,
    unterschrieben_von: n.unterschrieben_von,
    unterschrieben_am: n.unterschrieben_am,
    abgelehnt_am: n.abgelehnt_am,
    ablehnung_text: n.ablehnung_text,
    pdf_url: pdfUrl,
  };
}

async function pdfLink(supa: Supa, n: Zeile): Promise<string | null> {
  if (!n.unterschrieben_am || !pfadPasst(n.pdf_pfad, `nachtraege/${n.zusatzauftrag_id}/nachtrag-`)) return null;
  const { data } = await supa.storage.from('anhaenge').createSignedUrl(n.pdf_pfad!, 3600, { download: 'Nachtrag.pdf' });
  return data?.signedUrl ?? null;
}

/** Ereignisse anhängen (Verlauf für das Büro). Frisch lesen, damit nichts überschrieben wird. */
async function verlaufDazu(supa: Supa, id: string, ...ereignisse: Record<string, unknown>[]): Promise<void> {
  const { data } = await supa.from('nachtrag').select('verlauf').eq('zusatzauftrag_id', id).single();
  const alt = Array.isArray((data as { verlauf?: unknown } | null)?.verlauf) ? (data as { verlauf: unknown[] }).verlauf : [];
  await supa.from('nachtrag').update({ verlauf: [...alt, ...ereignisse] }).eq('zusatzauftrag_id', id);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  try {
    if (req.method === 'GET') {
      const g = await laden(supa, new URL(req.url).searchParams.get('token'));
      if ('fehler' in g) return g.fehler;
      const n = g.n;
      // Das Büro sieht, dass der Kunde den Link geöffnet hat (einmal, nicht bei jedem Aufruf)
      if (!n.angesehen_am && !n.unterschrieben_am && !n.abgelehnt_am) {
        await supa.from('nachtrag').update({ angesehen_am: new Date().toISOString() }).eq('zusatzauftrag_id', n.zusatzauftrag_id).is('angesehen_am', null);
      }
      return antwort(200, ansicht(n, await pdfLink(supa, n)));
    }

    if (req.method !== 'POST') return antwort(405, { fehler: 'Methode nicht erlaubt' });
    const body = await req.json().catch(() => null);
    const aktion: unknown = body?.aktion;
    if (aktion !== 'unterschreiben' && aktion !== 'ablehnen') return antwort(400, { fehler: 'aktion (unterschreiben|ablehnen) nötig' });
    const g = await laden(supa, body?.token);
    if ('fehler' in g) return g.fehler;
    const n = g.n;

    // Schon entschieden: Unterschrift zählt (idempotent, nichts ändern); nach «Nicht so» wartet der Kunde auf das Büro
    if (n.unterschrieben_am) return antwort(200, { status: 'unterschrieben', unterschrieben_von: n.unterschrieben_von, unterschrieben_am: n.unterschrieben_am });
    if (n.abgelehnt_am) {
      if (aktion === 'ablehnen') return antwort(200, { status: 'abgelehnt' });
      return antwort(409, { fehler: 'Sie haben uns schon zurückgemeldet, dass etwas nicht stimmt. Wir melden uns bei Ihnen.' });
    }
    // Nur die Fassung, die der Kunde gesehen hat (E-8): fehlt sie oder wurde inzwischen neu gesendet → 409, neu laden.
    // Die Änderung unten ist zusätzlich an dieselbe Fassung gebunden (eq versendet_am) — dazwischen neu gesendet → 409.
    if (!fassungPasst(body?.fassung, n.versendet_am)) return antwort(409, { fehler: GEAENDERT_TEXT });
    const jetzt = new Date().toISOString();

    if (aktion === 'ablehnen') {
      const fehler = ablehnungPruefen(body?.text);
      if (fehler) return antwort(400, { fehler, feld: 'text' });
      const text = String(body.text).trim();
      const { data: geaendert, error } = await supa.from('nachtrag')
        .update({ abgelehnt_am: jetzt, ablehnung_text: text })
        .eq('zusatzauftrag_id', n.zusatzauftrag_id).eq('versendet_am', n.versendet_am!)
        .is('unterschrieben_am', null).is('abgelehnt_am', null)
        .select('zusatzauftrag_id');
      if (error || !geaendert || geaendert.length === 0) return nochmalsLesen(supa, n.zusatzauftrag_id, aktion);
      await verlaufDazu(supa, n.zusatzauftrag_id, { ereignis: 'abgelehnt', zeit: jetzt, text });
      return antwort(200, { status: 'abgelehnt' });
    }

    // ── Unterschreiben ──────────────────────────────────────────────────────────
    const nameFehler = namePruefen(body?.name);
    if (nameFehler) return antwort(400, { fehler: nameFehler, feld: 'name' });
    const bild = unterschriftPruefen(body?.unterschrift);
    if (!bild.ok) return antwort(400, { fehler: bild.fehler, feld: 'unterschrift' });
    // Leeres oder fast leeres Bild (durchsichtig, nur ein Punkt) → 400: die Tinte im Bild selbst zählt (E-7, wie T-8)
    const tinte = await unterschriftTinte(bild.bytes);
    if (!tinte.ok) return antwort(400, { fehler: tinte.fehler, feld: 'unterschrift' });
    const name = nameBereinigen(body.name);
    // Eigener Dateiname je Versuch: nie überschreiben (Regel #8); scheitert das Hochladen, ändert sich nichts
    const pfad = nachtragUnterschriftPfad(n.zusatzauftrag_id, crypto.randomUUID());
    const { error: hoch } = await supa.storage.from('anhaenge').upload(pfad, bild.bytes, { contentType: 'image/png', upsert: false });
    if (hoch) {
      console.error('nachtrag: Unterschrift nicht hochgeladen', n.zusatzauftrag_id, hoch.message);
      return antwort(500, { fehler: 'Die Unterschrift konnte nicht gespeichert werden — bitte nochmals versuchen.' });
    }
    // Nur, wenn in DIESEM Moment noch offen und dieselbe Fassung (nicht inzwischen neu gesendet oder abgelehnt)
    const { data: geaendert, error } = await supa.from('nachtrag')
      .update({ unterschrieben_am: jetzt, unterschrieben_von: name, unterschrift_pfad: pfad })
      .eq('zusatzauftrag_id', n.zusatzauftrag_id).eq('versendet_am', n.versendet_am!)
      .is('unterschrieben_am', null).is('abgelehnt_am', null)
      .select('zusatzauftrag_id');
    if (error || !geaendert || geaendert.length === 0) return nochmalsLesen(supa, n.zusatzauftrag_id, aktion);

    // Gleich danach: PDF mit Unterschrift, dann die Mail mit dem PDF an den Kunden. Fehler machen die Unterschrift nicht
    // ungültig — sie stehen im Verlauf, das Büro sieht sie.
    const ereignisse: Record<string, unknown>[] = [{ ereignis: 'unterschrieben', zeit: jetzt, von: name }];
    let pdf: { bytes: Uint8Array; pfad: string; dateiname: string } | null = null;
    try {
      pdf = await nachtragPdfErzeugen(supa, n.zusatzauftrag_id);
      ereignisse.push({ ereignis: 'pdf', zeit: new Date().toISOString(), pfad: pdf.pfad });
    } catch (e) {
      const f = (e instanceof Error ? e.message : String(e)).slice(0, 500);
      console.error('nachtrag: PDF nicht erzeugt', n.zusatzauftrag_id, f);
      ereignisse.push({ ereignis: 'pdf_fehler', zeit: new Date().toISOString(), fehler: f });
    }
    if (pdf) ereignisse.push(await pdfMailen(supa, n, name, jetzt, pdf));
    await verlaufDazu(supa, n.zusatzauftrag_id, ...ereignisse);
    return antwort(200, { status: 'unterschrieben', unterschrieben_von: name, unterschrieben_am: jetzt });
  } catch (e) {
    // Intern protokollieren, dem Kunden nur allgemein antworten
    console.error('nachtrag:', e instanceof Error ? e.message : String(e));
    return antwort(500, { fehler: FEHLER_TEXT });
  }
});

/** Die bedingte Änderung griff nicht: jemand war schneller (Doppelklick, neu gesendet, abgelehnt). */
async function nochmalsLesen(supa: Supa, id: string, aktion: 'unterschreiben' | 'ablehnen'): Promise<Response> {
  const { data } = await supa.from('nachtrag').select('unterschrieben_am, unterschrieben_von, abgelehnt_am').eq('zusatzauftrag_id', id).single();
  const j = data as { unterschrieben_am: string | null; unterschrieben_von: string | null; abgelehnt_am: string | null } | null;
  if (j?.unterschrieben_am) return antwort(200, { status: 'unterschrieben', unterschrieben_von: j.unterschrieben_von, unterschrieben_am: j.unterschrieben_am });
  if (j?.abgelehnt_am && aktion === 'ablehnen') return antwort(200, { status: 'abgelehnt' });
  return antwort(409, { fehler: GEAENDERT_TEXT });
}

/** Mail mit dem unterschriebenen PDF an den Kunden — reservierte Domains nur simuliert. Gibt das Verlaufs-Ereignis zurück. */
async function pdfMailen(supa: Supa, n: Zeile, name: string, zeit: string, pdf: { bytes: Uint8Array; dateiname: string }): Promise<Record<string, unknown>> {
  const an = mailNorm(n.kunde_email);
  const jetzt = new Date().toISOString();
  if (!an) return { ereignis: 'pdf_mail_fehler', zeit: jetzt, fehler: 'keine Adresse' };
  if (fantasieAdresse(an)) return { ereignis: 'pdf_gesendet', zeit: jetzt, an, simuliert: true };
  try {
    const { data: conf } = await supa.from('konfiguration').select('schluessel,wert');
    const k: Record<string, string> = Object.fromEntries(((conf ?? []) as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]));
    if (!k.RESEND_API_KEY) return { ereignis: 'pdf_mail_fehler', zeit: jetzt, an, fehler: 'RESEND_API_KEY fehlt' };
    const firmaName = n.inhalt?.firma ?? n.firma?.briefkopf_name ?? n.firma?.name ?? 'Rapporto';
    const antwortAn = n.firma?.briefkopf_mail ?? k.MAIL_ANTWORT_AN ?? null;
    const kunde = n.auftrag?.baustelle?.kunde;
    const teile = unterschriebenMail({
      inhalt: n.inhalt ?? ({} as NachtragInhalt),
      anrede: kunde?.ansprechperson && an === mailNorm(kunde.email) ? kunde.ansprechperson : null,
      absenderName: n.versendet_von,
      fuss: `${firmaName}${antwortAn ? ` · Rückfragen an ${antwortAn}` : ''}`,
      name,
      zeit: zeitCh(zeit),
    });
    const mail: Record<string, unknown> = {
      from: absenderZeile(firmaName, k.MAIL_ABSENDER), to: [an], subject: teile.betreff, html: teile.html, text: teile.text,
      attachments: [{ filename: pdf.dateiname, content: base64(pdf.bytes) }],
    };
    if (antwortAn) mail.reply_to = antwortAn;
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${k.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(mail),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) return { ereignis: 'pdf_mail_fehler', zeit: jetzt, an, fehler: 'Resend: ' + (j?.message ?? res.status) };
    return { ereignis: 'pdf_gesendet', zeit: jetzt, an, resend_id: j.id };
  } catch (e) {
    return { ereignis: 'pdf_mail_fehler', zeit: jetzt, an, fehler: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}
