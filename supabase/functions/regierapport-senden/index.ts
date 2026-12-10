// Versendet einen Regierapport per Resend: fester Betreff pro Baustelle,
// Bestätigungslink ohne Login, Eintrag ins zustellung_log, Frist = +3 Tage.
// Aufruf nur mit gültigem JWT (verify_jwt). Schlüssel liegen in `konfiguration`
// (RLS ohne Policies — nur die Service-Role hier drin kann sie lesen).
//
// Zwei Modi (Body-Feld `modus`, Standard 'senden'):
//   senden      { regierapport_id, empfaenger_email? }
//               Der Empfänger wird SERVERSEITIG geprüft: erlaubt ist nur die beim Kunden der Baustelle
//               hinterlegte Mail (kunde.email) oder eine Adresse aus konfiguration.MAIL_TESTEMPFAENGER
//               (kommagetrennt). Fehlt empfaenger_email, gilt kunde.email. Sonst 403.
//   erinnerung  { regierapport_id }
//               Erinnerungsmail an die gespeicherte empfaenger_email, Chronik 'erinnert', Status bleibt.
//               Aus der App (Büro) oder mit dem Service-Schlüssel (Zeitplan).
//               { regierapport_id, nachfrage: true } (nur Büro, 04.12.2026): Nachfrage nach abgelaufener Frist — Mail mit
//               NEUER Frist (heute + Frist des Kunden), erst NACH erfolgreichem Versand Stand → «versendet» + frist_bis neu. `regie_erinnerungen_anstossen()` schickt
//               noch den anon-Schlüssel und ist ohne SUPABASE_URL/SUPABASE_ANON_KEY in `konfiguration` ohnehin aus.
//
// Seit 13.10.2026 (0041): nur das Büro der eigenen Firma. Der Link in der Mail zeigt immer auf `APP_URL` aus
// `konfiguration` (vorher kam die Basis aus der Anfrage — damit liess sich ein fremder Link in eine echte Mail setzen),
// alle Texte aus der Datenbank sind HTML-entschärft, die Frist ist ein Schweizer Datum.
//
// Quelle der Wahrheit ist DIESE Datei im Repo. Deploy: Supabase-MCP `deploy_edge_function`
// (verify_jwt: true) oder `supabase functions deploy regierapport-senden`.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { rapportPdfErzeugen } from '../_shared/rapport_pdf.ts';
import { chf } from '../_shared/tarifklassen.ts';
import { landDerFirma, landVorlage } from '../_shared/land.ts';
import { aufrufer, html as h, istServer, pfadPasst, zuerichDatum } from '../_shared/zugang.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function antwort(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function mailNorm(s: unknown): string {
  return String(s ?? '').trim().toLowerCase();
}

interface Rapport {
  id: string;
  firma_id: string;
  status: string;
  nummer: string | null;
  link_token: string;
  betrag_rappen: number | null;
  frist_bis: string | null;
  anhang_pfad: string | null;
  tagesmeldung_id: string | null;
  empfaenger_email: string | null;
  versendet_am: string | null;
  beschrieb: string | null;
  baustelle: { bezeichnung: string | null; konto_nr: string; kunde: { email: string | null; ansprechperson: string | null; frist_tage: number | null; weitere_emails: string | null } | null } | null;
}

interface Absender {
  email: string | null;
  name: string | null;
}

const STIL = 'font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#17242a';
const KNOPF = 'display:inline-block;background:#D82816;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold';
const LEISE = 'font-size:13px;color:#6C7B81';

/** «3'699.20» — gleich geschrieben wie im PDF und im Kundenlink (vorher «3699.20», Prüfung T-6 03.12.2026). */
function chfText(rappen: number | null): string | null {
  return rappen != null ? chf(rappen) : null;
}

/** «Regierapport RR-2026-0012» bzw. nur «Regierapport», wenn (noch) keine Nummer da ist. */
function rapportName(r: Rapport): string {
  return r.nummer ? `Regierapport ${r.nummer}` : 'Regierapport';
}

/**
 * Reservierte Domains (RFC 2606/6761), z. B. die erfundenen Kunden des Demo-Betriebs (`…@aebi-bau-ag.example`).
 * Dorthin geht nie eine Mail raus (20.10.2026): jede käme bei Resend als Fehlzustellung zurück, und Fehlzustellungen
 * drücken den Ruf der Absenderdomain — dann landen auch die echten Regierapporte im Spam. Der Versand wird nur simuliert.
 */
function fantasieAdresse(mail: string): boolean {
  return /\.(example|test|invalid|localhost)$/i.test(mail.split('@')[1] ?? '');
}

/**
 * Vollständiges HTML-Dokument statt eines losen <div> (20.10.2026): Spamfilter (SpamAssassin u. a.) werten HTML ohne
 * <html>/<body> als Merkmal von Massenmails.
 */
function dokument(titel: string, inhalt: string): string {
  return `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${titel}</title>
</head>
<body style="margin:0;padding:24px 16px;background:#ffffff">
${inhalt}
</body>
</html>`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const body = await req.json();
    const modus: string = body?.modus ?? 'senden';
    const regierapport_id: string | undefined = body?.regierapport_id;
    if (!regierapport_id) return antwort(400, { fehler: 'regierapport_id nötig' });
    if (modus !== 'senden' && modus !== 'erinnerung') return antwort(400, { fehler: 'modus muss senden oder erinnerung sein' });

    const server = modus === 'erinnerung' && istServer(req);
    const nachfrage = modus === 'erinnerung' && body?.nachfrage === true;
    const wer = server ? null : await aufrufer(req);
    if (!server && !wer) return antwort(401, { fehler: 'Nicht angemeldet oder kein aktiver Zugang.' });
    if (wer && wer.rolle !== 'buero') return antwort(403, { fehler: 'Regierapporte verschickt das Büro.' });
    if (nachfrage && server) return antwort(400, { fehler: 'Nachfrage nur aus der App' });

    const supa = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    // Wer sendet? Der angemeldete Bauführer — Antworten des Kunden sollen direkt zu ihm.
    // Beim Zeitplan (Service-Schlüssel) bleibt das leer.
    let absender: Absender = { email: null, name: null };
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (jwt && !server) {
      const { data: u } = await supa.auth.getUser(jwt);
      absender = { email: u.user?.email ?? null, name: (u.user?.user_metadata?.name as string | undefined) ?? null };
    }

    const { data: conf } = await supa.from('konfiguration').select('schluessel,wert');
    const k: Record<string, string> = Object.fromEntries(
      (conf ?? []).map((r: { schluessel: string; wert: string }) => [r.schluessel, r.wert]),
    );
    if (!k.RESEND_API_KEY) return antwort(500, { fehler: 'RESEND_API_KEY fehlt in konfiguration' });

    const { data: rRoh } = await supa
      .from('regierapport')
      .select('id, firma_id, status, nummer, link_token, betrag_rappen, frist_bis, anhang_pfad, tagesmeldung_id, empfaenger_email, versendet_am, beschrieb, firma:firma_id(name, briefkopf_name, briefkopf_mail), baustelle:baustelle_id(bezeichnung, konto_nr, kunde:kunde_id(email, ansprechperson, frist_tage, weitere_emails))')
      .eq('id', regierapport_id)
      .single();
    if (!rRoh) return antwort(404, { fehler: 'Regierapport nicht gefunden' });
    const r = rRoh as unknown as Rapport;
    if (wer && r.firma_id !== wer.firma) return antwort(404, { fehler: 'Regierapport nicht gefunden' });
    // Der Link führt immer in die App aus der Konfiguration, nie an eine Adresse aus der Anfrage
    const basis = String(k.APP_URL ?? '').replace(/\/$/, '');
    if (!basis) return antwort(500, { fehler: 'APP_URL fehlt in konfiguration' });

    // Land der Firma (0075, T-54): bei DE «Stundenlohnzettel», «1.234,50 €», «innerhalb von». Nur der Vorlagentext wird
    // umgeschrieben — Kundendaten (Baustelle, Konto, Name, Beschrieb, Firma) gehen über D() als Platzhalter und kommen
    // unverändert zurück (E-47: «Bauhof Franken GmbH»). Im HTML: D(h(x)). Bei CH unverändert.
    const land = await landDerFirma(supa as never, r.firma_id);
    const { d: D, fertig: L } = landVorlage(land);
    const bez = r.baustelle?.bezeichnung ?? 'Baustelle';
    const knr = r.baustelle?.konto_nr ?? '';
    // Frist aus dem Werkvertrag des Kunden (Verwaltung → Baustellen → Kunden), Standard 3 Tage
    const fristTage = Math.min(60, Math.max(1, Number(r.baustelle?.kunde?.frist_tage ?? 3) || 3));
    const fristSatz = `Gemäss Vertrag ist der Rapport innert ${fristTage} ${fristTage === 1 ? 'Tag' : 'Tagen'} gegenzuzeichnen`;
    const betreffBasis = `Regie ${bez} · ${knr}`; // fester Betreff pro Baustelle → ein Mailverlauf
    const betreffBasisL = `Regie ${D(bez)} · ${D(knr)}`; // dasselbe als Vorlage für L()
    // Name der absendenden Firma: aus ihrer Zeile (Migration 0021), sonst der globale Wert.
    // Die Adresse bleibt die verifizierte Absenderdomain — alles andere lehnt Resend ab.
    const eigene = (r as unknown as { firma?: { name: string; briefkopf_name: string | null; briefkopf_mail: string | null } | null }).firma;
    const firma = eigene?.briefkopf_name ?? eigene?.name ?? k.MAIL_FIRMA ?? 'Rapporto';
    const gruss = absender.name ? `Freundliche Grüsse<br>${D(h(absender.name))}` : 'Freundliche Grüsse';
    const grussText = absender.name ? `Freundliche Grüsse\n${D(absender.name)}` : 'Freundliche Grüsse';
    // Antworten gehen an ein echtes Postfach der Firma (Verwaltung → Einstellungen, Briefkopf-Mail), sonst an PureFlow.
    // Nie an die Anmelde-Adresse des Bauführers (20.10.2026): das ist nur ein Login (vorname.nachname@<mail_domain>),
    // kein Postfach — eine Antwortadresse ohne Postfach oder bei einer fremden Domain werten Spamfilter als Fälschung.
    const antwortAn = eigene?.briefkopf_mail ?? k.MAIL_ANTWORT_AN ?? null;
    const fuss = `${firma}${antwortAn ? ` · Rückfragen an ${antwortAn}` : ''}`;
    // Absender: «<Firma> via Rapporto» an der verifizierten Adresse aus `konfiguration` (20.10.2026). Nur der Firmenname
    // vor einer fremden Domain ist das Muster gefälschter Firmenmails; «via Rapporto» sagt, wer die Mail technisch schickt.
    const absenderAdresse = (k.MAIL_ABSENDER ?? '').match(/<([^>]+)>/)?.[1] ?? k.MAIL_ABSENDER ?? 'onboarding@resend.dev';
    const von = firma === 'Rapporto' ? `Rapporto <${absenderAdresse}>` : `${firma} via Rapporto <${absenderAdresse}>`;

    async function resend(mail: Record<string, unknown>): Promise<{ ok: true; id: string } | { ok: false; fehler: string }> {
      // Demo-Kunden mit erfundener Adresse: so tun, als wäre die Mail raus — ohne Resend, ohne Fehlzustellung
      if ((mail.to as string[]).every(fantasieAdresse)) return { ok: true, id: 'simuliert' };
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${k.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mail),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, fehler: 'Resend: ' + (j?.message ?? res.status) };
      return { ok: true, id: j.id };
    }

    // ── Modus Erinnerung ──────────────────────────────────────────────────────
    if (modus === 'erinnerung') {
      if (!r.empfaenger_email) return antwort(400, { fehler: 'Rapport hat keine gespeicherte Empfänger-Mail — wurde er je versendet?' });
      if (r.status === 'entwurf') return antwort(400, { fehler: 'Entwurf — noch nicht versendet, keine Erinnerung' });
      if (r.status === 'bestaetigt') return antwort(200, { ok: false, grund: 'schon bestätigt' });
      // Nachfrage: nur bei abgelaufener Frist; neue Frist = heute + Frist des Kunden (Zürcher Datum)
      const heute = zuerichDatum(new Date());
      const abgelaufen = r.status === 'frist_abgelaufen' || (r.status === 'versendet' && !!r.frist_bis && r.frist_bis < heute);
      if (nachfrage && !abgelaufen) return antwort(400, { fehler: 'Die Frist ist noch nicht abgelaufen — Nachfrage erst danach.' });
      const neueFrist = nachfrage ? zuerichDatum(new Date(Date.now() + fristTage * 86400000)) : null;
      const neueFristText = neueFrist ? new Date(neueFrist + 'T12:00:00Z').toLocaleDateString('de-CH') : '';

      const link = `${basis}/b/${r.link_token}`;
      const chf = chfText(r.betrag_rappen);
      const name = rapportName(r);
      const versandTag = r.versendet_am ? new Date(r.versendet_am).toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich' }) : null;
      const betreff = `${nachfrage ? 'Nachfrage' : 'Erinnerung'}: ${betreffBasis}${r.nummer ? ` · ${r.nummer}` : ''}`;
      const betreffL = `${nachfrage ? 'Nachfrage' : 'Erinnerung'}: ${betreffBasisL}${r.nummer ? ` · ${r.nummer}` : ''}`;

      // Wortlaut ohne «bestätigen Sie unter diesem Link — ohne Anmeldung» (20.10.2026): Link + «bestätigen» + «ohne
      // Anmeldung» + Frist ist das Muster von Phishing-Mails und kostet bei Spamfiltern Punkte.
      const html = dokument(D(h(L(betreffL))), `
        <div style="${STIL}">
        <p>Guten Tag</p>
        <p>Wir haben noch keine Rückmeldung zum <strong>${h(name)}</strong> für <strong>${D(h(bez))}</strong> (Konto ${D(h(knr))})${chf ? ` über Fr. ${chf}` : ''}${versandTag ? `, den wir Ihnen am ${versandTag} zugestellt haben` : ''}.</p>
        <p>${fristSatz}${r.frist_bis ? ` — die Frist war der ${new Date(r.frist_bis).toLocaleDateString('de-CH')}` : ''}.</p>
        ${neueFrist ? `<p><strong>Bitte prüfen Sie den Rapport bis ${h(neueFristText)}.</strong> Stimmt etwas nicht, können Sie über den Link direkt eine Rückfrage stellen.</p>` : ''}
        ${link ? `<p>Den Rapport mit allen Positionen können Sie hier ansehen und gegenzeichnen:</p>
        <p><a href="${h(link)}" style="${KNOPF}">${h(name)} öffnen</a></p>
        <p style="${LEISE}">Oder den Link kopieren: ${h(link)}</p>` : ''}
        <p>Bei Fragen antworten Sie einfach auf diese Mail.</p>
        <p>${gruss}</p>
        <p style="font-size:12px;color:#6C7B81;border-top:1px solid #dfe5e4;padding-top:8px">${D(h(fuss))}</p>
        </div>`);
      const text = [
        'Guten Tag',
        '',
        `Wir haben noch keine Rückmeldung zum ${name} für ${D(bez)} (Konto ${D(knr)})${chf ? ` über Fr. ${chf}` : ''}${versandTag ? `, den wir Ihnen am ${versandTag} zugestellt haben` : ''}.`,
        `${fristSatz}${r.frist_bis ? ` — die Frist war der ${new Date(r.frist_bis).toLocaleDateString('de-CH')}` : ''}.`,
        ...(neueFrist ? [`Bitte prüfen Sie den Rapport bis ${neueFristText}. Stimmt etwas nicht, können Sie über den Link direkt eine Rückfrage stellen.`] : []),
        '',
        ...(link ? ['Den Rapport mit allen Positionen können Sie hier ansehen und gegenzeichnen:', link, ''] : []),
        'Bei Fragen antworten Sie einfach auf diese Mail.',
        '',
        grussText,
        '',
        D(fuss),
      ].join('\n');

      const mail: Record<string, unknown> = { from: von, to: [r.empfaenger_email], subject: L(betreffL), html: L(html), text: L(text) };
      if (antwortAn) mail.reply_to = antwortAn;
      const erg = await resend(mail);
      if (!erg.ok) return antwort(502, { fehler: erg.fehler });

      // Erst nach erfolgreichem Versand umschalten — scheitert die Mail, bleibt alles, wie es war (wie T-9 E-8)
      if (neueFrist) {
        const { error: fe } = await supa.from('regierapport').update({ status: 'versendet', frist_bis: neueFrist })
          .eq('id', r.id).in('status', ['frist_abgelaufen', 'versendet']);
        if (fe) console.error('nachfrage: frist nicht gesetzt', fe.message);
      }
      await supa.from('zustellung_log').insert({
        regierapport_id: r.id,
        an: r.empfaenger_email,
        ereignis: 'erinnert',
        detail: { resend_id: erg.id, betreff, nummer: r.nummer, ...(neueFrist ? { nachfrage: true, neue_frist: neueFrist } : {}), ...(erg.id === 'simuliert' ? { simuliert: true } : {}) },
      });
      return antwort(200, { ok: true, resend_id: erg.id, modus: 'erinnerung', ...(neueFrist ? { neue_frist: neueFrist } : {}) });
    }

    // ── Modus Senden ──────────────────────────────────────────────────────────
    // Empfänger serverseitig: Kunden-Mail der Baustelle oder Testempfänger aus der Konfiguration.
    const kundenMail = mailNorm(r.baustelle?.kunde?.email) || null;
    const testEmpfaenger = String(k.MAIL_TESTEMPFAENGER ?? '')
      .split(',')
      .map(mailNorm)
      .filter((s) => s.length > 0);
    const gewuenscht = mailNorm(body?.empfaenger_email) || kundenMail;
    if (!gewuenscht) {
      return antwort(400, { fehler: 'Beim Kunden dieser Baustelle ist keine E-Mail hinterlegt (Verwaltung → Baustellen → Kunden).' });
    }
    // Erlaubt: die Kunden-Mail, weitere hinterlegte Adressen, dieselbe Firma (gleiche Domain) — und Testempfänger.
    // Alles andere lehnt der Server ab: ein Regierapport mit Preisen darf nicht an eine vertippte Adresse gehen.
    const weitere = String(r.baustelle?.kunde?.weitere_emails ?? '').split(/[,;\s]+/).map(mailNorm).filter((s) => s.includes('@'));
    const kundenDomain = kundenMail?.split('@')[1] ?? null;
    const erlaubt =
      gewuenscht === kundenMail ||
      weitere.includes(gewuenscht) ||
      (!!kundenDomain && gewuenscht.endsWith('@' + kundenDomain)) ||
      testEmpfaenger.includes(gewuenscht);
    if (!erlaubt) {
      return antwort(403, {
        fehler: kundenMail
          ? `Empfänger muss zur Bauleitung gehören: ${kundenMail}${kundenDomain ? ` oder eine Adresse @${kundenDomain}` : ''}. Weitere Adressen unter Verwaltung → Baustellen → Kunden eintragen.`
          : 'Beim Kunden dieser Baustelle ist keine E-Mail hinterlegt (Verwaltung → Baustellen → Kunden).',
      });
    }
    const empfaenger_email = gewuenscht;

    // Fotos zählen (Team-Meldung + nachgereichte) — seit 08.10.2026 stehen sie im App-PDF (Anhang) und im Kundenlink,
    // nicht als einzelne Anhänge (Mailgrösse). Mit eigenem Dokument (SORBA) nur im Link.
    const { count: fotoAnzahl } = await supa
      .from('foto')
      .select('id', { count: 'exact', head: true })
      .or(`regierapport_id.eq.${r.id}${r.tagesmeldung_id ? `,tagesmeldung_id.eq.${r.tagesmeldung_id}` : ''}`);

    const betreff = `${betreffBasis}${r.nummer ? ` · ${r.nummer}` : ''}`;
    const betreffL = `${betreffBasisL}${r.nummer ? ` · ${r.nummer}` : ''}`;
    const link = `${basis}/b/${r.link_token}`;
    const chf = chfText(r.betrag_rappen);
    const name = rapportName(r);
    const person = r.baustelle?.kunde?.ansprechperson && gewuenscht === kundenMail ? r.baustelle.kunde.ansprechperson : null;
    const anrede = person ? `Guten Tag ${D(person)}` : 'Guten Tag';
    const anredeHtml = person ? `Guten Tag ${D(h(person))}` : 'Guten Tag';
    const fotoWort = fotoAnzahl === 1 ? 'Das Foto' : `Die ${fotoAnzahl} Fotos`;
    const fotoText = fotoAnzahl && fotoAnzahl > 0
      ? r.anhang_pfad
        ? `Unter dem Link sehen Sie die Positionen und ${fotoAnzahl === 1 ? 'ein Foto' : `${fotoAnzahl} Fotos`} von der Baustelle.`
        : `${fotoWort} von der Baustelle ${fotoAnzahl === 1 ? 'ist' : 'sind'} im PDF dabei; unter dem Link sehen Sie zusätzlich die einzelnen Positionen.`
      : 'Unter dem Link sehen Sie die einzelnen Positionen.';
    const fotoSatz = `<p>${fotoText}</p>`;

    // Gegen Spam-Einstufung: vollständiges HTML-Dokument mit Text-Teil, sichtbarer Link (Text = Ziel), Antwortadresse
    // eines echten Postfachs, Fusszeile mit Absender, kein Phishing-Wortlaut («ohne Anmeldung bestätigen»).
    const html = dokument(D(h(L(betreffL))), `
      <div style="${STIL}">
      <p>${anredeHtml}</p>
      <p>Anbei erhalten Sie den <strong>${h(name)}</strong> zu den ausgeführten Arbeiten auf <strong>${D(h(bez))}</strong> (Objekt ${D(h(knr))})${chf ? ` über Fr. ${chf}` : ''}.</p>
      ${r.beschrieb ? `<p style="border-left:3px solid #dfe5e4;padding-left:12px;color:#46565d">${D(h(r.beschrieb).replace(/\n/g, '<br>'))}</p>` : ''}
      ${fotoSatz}
      <p>Den Rapport mit allen Positionen können Sie hier ansehen und gegenzeichnen:</p>
      <p><a href="${h(link)}" style="${KNOPF}">${h(name)} öffnen</a></p>
      <p style="${LEISE}">Oder den Link kopieren: ${h(link)}</p>
      <p style="${LEISE}">${fristSatz}.</p>
      <p>${gruss}</p>
      <p style="font-size:12px;color:#6C7B81;border-top:1px solid #dfe5e4;padding-top:8px">${D(h(fuss))}</p>
      </div>`);

    const text = [
      anrede,
      '',
      `Anbei erhalten Sie den ${name} zu den ausgeführten Arbeiten auf ${D(bez)} (Objekt ${D(knr)})${chf ? ` über Fr. ${chf}` : ''}.`,
      ...(r.beschrieb ? ['', D(r.beschrieb), ''] : []),
      fotoText,
      '',
      'Den Rapport mit allen Positionen können Sie hier ansehen und gegenzeichnen:',
      link,
      '',
      `${fristSatz}.`,
      '',
      grussText,
      '',
      D(fuss),
    ].join('\n');

    const mail: Record<string, unknown> = { from: von, to: [empfaenger_email], subject: L(betreffL), html: L(html), text: L(text) };
    if (antwortAn) mail.reply_to = antwortAn;

    // Anhang: das SORBA-Dokument, falls hochgeladen — sonst das automatisch erzeugte PDF (wie der SORBA-Ausdruck).
    const b64 = (buf: Uint8Array) => { let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(bin); };
    let pdfInfo = '';
    // Eigenes Dokument nur aus dem Ordner dieses Rapports (früher `<id>/…`, seit 13.10. `rapporte/<id>/…`)
    if (r.anhang_pfad && !pfadPasst(r.anhang_pfad, `rapporte/${r.id}/`, `${r.id}/`)) {
      return antwort(400, { fehler: 'Der Anhang liegt nicht bei diesem Rapport — bitte neu hochladen.' });
    }
    if (r.anhang_pfad) {
      const { data: datei } = await supa.storage.from('anhaenge').download(r.anhang_pfad);
      if (datei) mail.attachments = [{ filename: r.anhang_pfad.split('/').pop(), content: b64(new Uint8Array(await datei.arrayBuffer())) }];
    } else {
      try {
        const pdf = await rapportPdfErzeugen(supa, r.id, { basisUrl: basis, sachbearbeiter: absender.name });
        mail.attachments = [{ filename: pdf.dateiname, content: b64(pdf.bytes) }];
        pdfInfo = pdf.pfad;
      } catch (e) {
        pdfInfo = 'FEHLER ' + (e instanceof Error ? e.message : String(e));
      }
    }

    const erg = await resend(mail);
    if (!erg.ok) return antwort(502, { fehler: erg.fehler });

    const jetzt = new Date();
    const frist = r.frist_bis ?? zuerichDatum(new Date(jetzt.getTime() + fristTage * 86400000));
    await supa
      .from('regierapport')
      .update({ status: 'versendet', versendet_am: jetzt.toISOString(), empfaenger_email, frist_bis: frist })
      .eq('id', r.id);
    // Wer versendet hat — für «Sachbearbeiter» im PDF, das `bestaetigung` nach der Unterschrift neu erzeugt (T-8, 0062).
    // Eigene Änderung: ohne 0062 scheitert nur sie. Zeitplan (kein Aufrufer) lässt den gespeicherten Namen stehen.
    if (absender.name) await supa.from('regierapport').update({ versendet_von: absender.name.trim().slice(0, 120) }).eq('id', r.id);
    await supa.from('zustellung_log').insert({
      regierapport_id: r.id,
      an: empfaenger_email,
      ereignis: 'gesendet',
      detail: { resend_id: erg.id, betreff, nummer: r.nummer, fotos: fotoAnzahl ?? 0, testempfaenger: gewuenscht !== kundenMail, anhang: r.anhang_pfad ?? pdfInfo, ...(erg.id === 'simuliert' ? { simuliert: true } : {}) },
    });

    return antwort(200, { ok: true, resend_id: erg.id, empfaenger_email });
  } catch (e) {
    return antwort(500, { fehler: String(e) });
  }
});
