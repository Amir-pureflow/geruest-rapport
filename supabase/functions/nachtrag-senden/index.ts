// Nachtrag senden (T-9, Migration 0063) — das Büro schickt dem Kunden den Link zum Nachtrag (/n/<token>).
// Aufruf nur aus der App mit gültigem JWT (verify_jwt) UND aktivem Büro-Zugang der eigenen Firma (`aufrufer()`).
//
// POST { zusatzauftrag_id, kunde_email? }
//   - Nur, wenn die Firma DES AUFTRAGS Regie und den Schalter `funk_nachtrag` hat (sonst 403) — geprüft hier auf dem
//     Server, nicht in der App.
//   - Empfänger wie beim Regierapport: hinterlegte Kunden-Mail, weitere Adressen, gleiche Domain, Testempfänger
//     (`MAIL_TESTEMPFAENGER`). Sonst 403. Reservierte Domains (.example/.test/…) werden nur simuliert.
//   - Hält den Inhalt fest, den der Kunde unterschreibt (`nachtrag.inhalt`) — spätere Änderungen am Auftrag zählen nicht.
//   - Nochmals senden (nicht unterschrieben, auch nach «abgelehnt») geht; an eine neue Adresse mit neuem Token, damit der
//     alte Link nicht mehr gilt. Unterschrieben → 409.
//   - Der Link zeigt immer auf `APP_URL` aus `konfiguration`, nie auf eine Adresse aus der Anfrage.
//
// Deploy: `npx supabase functions deploy nachtrag-senden --project-ref … --use-api` (mit JWT-Prüfung).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { aufrufer } from '../_shared/zugang.ts';
import {
  absenderZeile, empfaengerErlaubt, fantasieAdresse, linkMail, mailNorm, nachtragEingeschaltet, type NachtragInhalt,
} from '../_shared/nachtrag.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function antwort(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

interface Zeile {
  zusatzauftrag_id: string;
  firma_id: string;
  token: string;
  kunde_email: string | null;
  versendet_am: string | null;
  unterschrieben_am: string | null;
  abgelehnt_am: string | null;
  verlauf: unknown[] | null;
  firma: { name: string; briefkopf_name: string | null; briefkopf_mail: string | null; modus_erfassung: string | null; funk_nachtrag: boolean | null } | null;
  auftrag: {
    besteller_name: string | null; besteller_rolle: string | null; bestellt_am: string | null; kanal: string | null;
    taetigkeit: string | null; geplant_fuer: string | null; notiz: string | null;
    baustelle: {
      bezeichnung: string | null; konto_nr: string | null; strasse: string | null; plz: string | null; ort: string | null;
      kunde: { name: string | null; email: string | null; weitere_emails: string | null; ansprechperson: string | null } | null;
    } | null;
  } | null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return antwort(405, { fehler: 'Methode nicht erlaubt' });
  try {
    const body = await req.json().catch(() => null);
    const id: unknown = body?.zusatzauftrag_id;
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) return antwort(400, { fehler: 'zusatzauftrag_id nötig' });

    const wer = await aufrufer(req);
    if (!wer) return antwort(401, { fehler: 'Nicht angemeldet oder kein aktiver Zugang.' });
    if (wer.rolle !== 'buero') return antwort(403, { fehler: 'Nachträge verschickt das Büro.' });

    const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: roh } = await supa
      .from('nachtrag')
      .select('zusatzauftrag_id, firma_id, token, kunde_email, versendet_am, unterschrieben_am, abgelehnt_am, verlauf, firma:firma_id(name, briefkopf_name, briefkopf_mail, modus_erfassung, funk_nachtrag), auftrag:zusatzauftrag_id(besteller_name, besteller_rolle, bestellt_am, kanal, taetigkeit, geplant_fuer, notiz, baustelle:baustelle_id(bezeichnung, konto_nr, strasse, plz, ort, kunde:kunde_id(name, email, weitere_emails, ansprechperson)))')
      .eq('zusatzauftrag_id', id)
      .maybeSingle();
    const n = roh as unknown as Zeile | null;
    // Fremde Firma: wie «gibt es nicht» — nichts verraten
    if (!n || n.firma_id !== wer.firma) return antwort(404, { fehler: 'Nachtrag nicht gefunden.' });
    if (!nachtragEingeschaltet(n.firma)) return antwort(403, { fehler: 'Der Nachtrag ist für diese Firma nicht eingeschaltet.' });
    if (n.unterschrieben_am) return antwort(409, { fehler: 'Der Nachtrag ist schon unterschrieben.' });

    const { data: conf } = await supa.from('konfiguration').select('schluessel,wert');
    const k: Record<string, string> = Object.fromEntries(((conf ?? []) as { schluessel: string; wert: string }[]).map((r) => [r.schluessel, r.wert]));
    const basis = String(k.APP_URL ?? '').replace(/\/$/, '');
    if (!basis) return antwort(500, { fehler: 'APP_URL fehlt in konfiguration' });

    const kunde = n.auftrag?.baustelle?.kunde ?? null;
    const gewuenscht = mailNorm(body?.kunde_email) || mailNorm(n.kunde_email) || mailNorm(kunde?.email);
    if (!gewuenscht) return antwort(400, { fehler: 'Bitte die E-Mail des Kunden eintragen.', feld: 'kunde_email' });
    const testEmpfaenger = String(k.MAIL_TESTEMPFAENGER ?? '').split(',').map(mailNorm).filter(Boolean);
    if (!empfaengerErlaubt(gewuenscht, kunde, testEmpfaenger)) {
      const km = mailNorm(kunde?.email);
      const dom = km.split('@')[1];
      return antwort(403, {
        feld: 'kunde_email',
        fehler: km
          ? `Die Adresse muss zum Kunden gehören: ${km}${dom ? ` oder eine Adresse @${dom}` : ''}. Weitere Adressen unter Verwaltung → Kunden eintragen.`
          : 'Beim Kunden dieser Baustelle ist keine E-Mail hinterlegt (Verwaltung → Kunden).',
      });
    }
    const simuliert = fantasieAdresse(gewuenscht);
    if (!simuliert && !k.RESEND_API_KEY) return antwort(500, { fehler: 'RESEND_API_KEY fehlt in konfiguration' });

    // Wer sendet — Name für Gruss und «Sachbearbeiter» im PDF
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: u } = await supa.auth.getUser(jwt);
    const absenderName = ((u.user?.user_metadata?.name as string | undefined) ?? '').trim().slice(0, 120) || null;

    // Inhalt festhalten: genau das liest und unterschreibt der Kunde
    const a = n.auftrag;
    const b = a?.baustelle;
    const firmaName = n.firma?.briefkopf_name ?? n.firma?.name ?? k.MAIL_FIRMA ?? 'Rapporto';
    const inhalt: NachtragInhalt = {
      baustelle: b?.bezeichnung ?? null,
      konto_nr: b?.konto_nr ?? null,
      adresse: [b?.strasse, [b?.plz, b?.ort].filter(Boolean).join(' ')].filter((x) => x && String(x).trim()).join('\n') || null,
      taetigkeit: a?.taetigkeit ?? null,
      text: a?.notiz ?? null,
      besteller_name: a?.besteller_name ?? null,
      besteller_rolle: a?.besteller_rolle ?? null,
      kanal: a?.kanal ?? null,
      bestellt_am: a?.bestellt_am ?? null,
      geplant_fuer: a?.geplant_fuer ?? null,
      firma: firmaName,
      kunde: kunde?.name ?? null,
    };
    // An eine andere Adresse als zuletzt → neuer Token: der alte Link gilt nicht mehr
    const neuerToken = !!n.versendet_am && !!n.kunde_email && mailNorm(n.kunde_email) !== gewuenscht;
    const token = neuerToken ? crypto.randomUUID() : n.token;
    const { error: e1 } = await supa.from('nachtrag')
      .update({ inhalt, kunde_email: gewuenscht, ...(neuerToken ? { token } : {}) })
      .eq('zusatzauftrag_id', n.zusatzauftrag_id)
      .is('unterschrieben_am', null);
    if (e1) return antwort(500, { fehler: 'Nachtrag konnte nicht vorbereitet werden: ' + e1.message });

    const link = `${basis}/n/${token}`;
    const antwortAn = n.firma?.briefkopf_mail ?? k.MAIL_ANTWORT_AN ?? null;
    const fuss = `${firmaName}${antwortAn ? ` · Rückfragen an ${antwortAn}` : ''}`;
    const anrede = kunde?.ansprechperson && gewuenscht === mailNorm(kunde?.email) ? kunde.ansprechperson : null;
    const teile = linkMail({ inhalt, anrede, absenderName, fuss, link });

    let resendId = 'simuliert';
    if (!simuliert) {
      const mail: Record<string, unknown> = { from: absenderZeile(firmaName, k.MAIL_ABSENDER), to: [gewuenscht], subject: teile.betreff, html: teile.html, text: teile.text };
      if (antwortAn) mail.reply_to = antwortAn;
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${k.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mail),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return antwort(502, { fehler: 'Mail nicht versendet (Resend: ' + (j?.message ?? res.status) + ')' });
      resendId = j.id;
    }

    const jetzt = new Date().toISOString();
    const verlauf = [...(Array.isArray(n.verlauf) ? n.verlauf : []), {
      ereignis: 'gesendet', zeit: jetzt, an: gewuenscht, von: absenderName, ...(simuliert ? { simuliert: true } : { resend_id: resendId }),
      ...(n.abgelehnt_am ? { nach_ablehnung: true } : {}),
    }];
    // Versand gilt; eine frühere Ablehnung ist damit beantwortet (sie bleibt im Verlauf)
    const { error: e2 } = await supa.from('nachtrag')
      .update({ versendet_am: jetzt, versendet_von: absenderName, abgelehnt_am: null, ablehnung_text: null, verlauf })
      .eq('zusatzauftrag_id', n.zusatzauftrag_id)
      .is('unterschrieben_am', null);
    if (e2) return antwort(500, { fehler: 'Mail ist raus, aber der Stand wurde nicht gespeichert: ' + e2.message });
    return antwort(200, { ok: true, kunde_email: gewuenscht, resend_id: resendId, simuliert });
  } catch (e) {
    return antwort(500, { fehler: String(e) });
  }
});
