// Nachtrag (T-9, Migration 0063) — gemeinsame, reine Funktionen für `nachtrag-senden` (Büro) und `nachtrag`
// (Kundenlink ohne Login). Ohne Deno-/Supabase-Bezug: laufen auch in den Tests (Vitest).
//
// Der Kunde liest den Nachtrag und unterschreibt ihn, BEVOR gearbeitet wird. Es gibt keinen Preis. Was er liest, ist
// der beim Versand festgehaltene Inhalt (`nachtrag.inhalt`) — spätere Änderungen am Auftrag ändern nie, was
// unterschrieben wird.
//
// Mail-Regeln wie bei Regie (CLAUDE.md «Regie-Mails: Postfach statt Spam»): reservierte Domains nur simulieren,
// Absender «<Firma> via Rapporto», Antwortadresse = echtes Postfach der Firma, vollständiges HTML-Dokument + Text-Teil,
// kein Phishing-Wortlaut, Link aus `konfiguration.APP_URL`.
//
// Beim Deploy über die CLI (`--use-api`) wird diese Datei mitgebündelt; über den MCP neben index.ts als `./nachtrag.ts`.
import { LINK_TAGE_NACH_BESTAETIGUNG, LINK_TAGE_NACH_VERSAND } from './linkfrist.ts';
import { html as h } from './zugang.ts';
import { istZeitraum, terminText } from './termin.ts';

const TAG_MS = 86_400_000;

/** Was der Kunde liest und unterschreibt — beim Versand festgehalten. */
export interface NachtragInhalt {
  baustelle: string | null;
  konto_nr: string | null;
  adresse: string | null;
  taetigkeit: string | null;
  text: string | null;
  besteller_name: string | null;
  besteller_rolle: string | null;
  kanal: string | null;
  bestellt_am: string | null;
  geplant_fuer: string | null;
  /** T-25 (0069): letzter Tag, wenn es mehrere sind — fehlt in Inhalten von vorher und ohne 0069 */
  geplant_bis?: string | null;
  firma: string | null;
  kunde: string | null;
}

/** Stand aus Sicht des Kunden. */
export type NachtragStand = 'entwurf' | 'offen' | 'unterschrieben' | 'abgelehnt';

export interface NachtragZeiten {
  versendet_am: string | null;
  unterschrieben_am: string | null;
  abgelehnt_am: string | null;
}

export function nachtragStand(n: NachtragZeiten): NachtragStand {
  if (n.unterschrieben_am) return 'unterschrieben';
  if (n.abgelehnt_am) return 'abgelehnt';
  return n.versendet_am ? 'offen' : 'entwurf';
}

/**
 * Ist der Link abgelaufen? Wie beim Regierapport (Entscheid Amir 28.11.2026): 60 Tage nach dem (letzten) Versand,
 * nach Unterschrift oder Ablehnung noch 30 Tage. Nie versendet = kein gültiger Link (das prüft der Aufrufer).
 */
export function nachtragLinkAbgelaufen(n: NachtragZeiten, jetzt: number): boolean {
  const abschluss = n.unterschrieben_am ?? n.abgelehnt_am;
  if (abschluss) return jetzt > Date.parse(abschluss) + LINK_TAGE_NACH_BESTAETIGUNG * TAG_MS;
  if (n.versendet_am) return jetzt > Date.parse(n.versendet_am) + LINK_TAGE_NACH_VERSAND * TAG_MS;
  return false;
}

export const NACHTRAG_ABGELAUFEN_TEXT = 'Dieser Link ist abgelaufen. Bitte melden Sie sich beim Absender, wenn Sie den Nachtrag nochmals brauchen.';
export const NACHTRAG_UNGUELTIG_TEXT = 'Dieser Link ist ungültig.';

/**
 * Hat die Firma den Nachtrag? Nur mit Regie UND Schalter `funk_nachtrag` (0061) — wie `funktion('nachtrag')` in der
 * App. Fehlt die Spalte (0061 nicht eingespielt), ist er aus.
 */
export function nachtragEingeschaltet(firma: { modus_erfassung?: string | null; funk_nachtrag?: boolean | null } | null | undefined): boolean {
  return !!firma && firma.modus_erfassung === 'regie' && firma.funk_nachtrag === true;
}

/** Ablageorte — immer im Ordner des Auftrags, eindeutig je Versuch (nie überschreiben, Regel #8). */
export function nachtragUnterschriftPfad(id: string, kennung: string): string {
  return `nachtraege/${id}/unterschrift-${kennung.replace(/[^A-Za-z0-9-]/g, '')}.png`;
}
export function nachtragPdfPfad(id: string, kennung: string): string {
  return `nachtraege/${id}/nachtrag-${kennung.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}

/** «Nicht so — bitte melden»: Text 1–2000 Zeichen. Fehlertext oder null. */
export const ABLEHNUNG_MAX = 2000;
export function ablehnungPruefen(roh: unknown): string | null {
  const t = typeof roh === 'string' ? roh.trim() : '';
  if (!t) return 'Bitte kurz schreiben, was anders sein soll.';
  if (t.length > ABLEHNUNG_MAX) return `Der Text ist zu lang (höchstens ${ABLEHNUNG_MAX} Zeichen).`;
  return null;
}

export const TAETIGKEIT_TEXT: Record<string, string> = {
  versetzen: 'Gerüst versetzen', ergaenzen: 'Gerüst ergänzen', reparieren: 'Gerüst reparieren',
  teilabbau: 'Teilabbau', reinigen: 'Gerüst reinigen', anderes: 'Andere Arbeit',
};
export function taetigkeitText(code: string | null | undefined): string {
  return code ? TAETIGKEIT_TEXT[code] ?? code : 'Zusatzarbeit';
}
export const KANAL_TEXT: Record<string, string> = { telefon: 'am Telefon', mail: 'per Mail', vor_ort: 'vor Ort' };

// ── Mail ─────────────────────────────────────────────────────────────────────────────────────

export function mailNorm(s: unknown): string {
  return String(s ?? '').trim().toLowerCase();
}

/**
 * Reservierte Domains (RFC 2606/6761), z. B. die erfundenen Kunden der Demo (`…@….example`) oder lokale Tests
 * (`…@kunde.test`): dorthin geht nie eine Mail — der Versand wird nur simuliert (wie `regierapport-senden`).
 */
export function fantasieAdresse(mail: string): boolean {
  return /\.(example|test|invalid|localhost)$/i.test(mail.split('@')[1] ?? '');
}

/**
 * Darf an diese Adresse gesendet werden? Wie beim Regierapport: die Kunden-Mail, weitere hinterlegte Adressen, dieselbe
 * Domain wie die Kunden-Mail, Testempfänger aus der Konfiguration. Der Link erlaubt, im Namen des Kunden zu
 * unterschreiben — er darf nicht an eine vertippte oder fremde Adresse gehen.
 */
export function empfaengerErlaubt(
  gewuenscht: string,
  kunde: { email?: string | null; weitere_emails?: string | null } | null | undefined,
  testEmpfaenger: readonly string[] = [],
): boolean {
  const g = mailNorm(gewuenscht);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(g)) return false;
  const kundenMail = mailNorm(kunde?.email) || null;
  const weitere = String(kunde?.weitere_emails ?? '').split(/[,;\s]+/).map(mailNorm).filter((s) => s.includes('@'));
  const domain = kundenMail?.split('@')[1] ?? null;
  return g === kundenMail || weitere.includes(g) || (!!domain && g.endsWith('@' + domain)) || testEmpfaenger.map(mailNorm).includes(g);
}

const STIL = 'font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#17242a';
const KNOPF = 'display:inline-block;background:#D82816;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold';
const LEISE = 'font-size:13px;color:#6C7B81';
const KASTEN = 'border-left:3px solid #dfe5e4;padding-left:12px;color:#46565d';

/** Vollständiges HTML-Dokument (Spamfilter werten HTML ohne <html>/<body> als Massenmail-Merkmal). */
export function dokument(titel: string, inhalt: string): string {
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

/** «03.12.2026» in Schweizer Zeit. */
export function datumCh(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00Z' : iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/**
 * Gewünschter Termin für Mail und PDF: ein Tag wie bisher («07.12.2026»), mehrere Tage «Mo 7.12. – Fr 11.12.2026»
 * (T-25). Ohne Termin ''.
 */
export function wunschTermin(i: Pick<NachtragInhalt, 'geplant_fuer' | 'geplant_bis'>): string {
  if (!i.geplant_fuer) return '';
  return istZeitraum(i.geplant_fuer, i.geplant_bis) ? terminText(i.geplant_fuer, i.geplant_bis) : datumCh(i.geplant_fuer);
}

export interface MailTeile { betreff: string; html: string; text: string }

interface MailRahmen {
  inhalt: NachtragInhalt;
  /** Anrede-Name (Ansprechperson), wenn an die hinterlegte Kunden-Mail */
  anrede: string | null;
  /** «Freundliche Grüsse» + Name des Sachbearbeiters */
  absenderName: string | null;
  /** Firma · Rückfragen an … */
  fuss: string;
}

function gruss(r: MailRahmen): { html: string; text: string } {
  return r.absenderName
    ? { html: `Freundliche Grüsse<br>${h(r.absenderName)}`, text: `Freundliche Grüsse\n${r.absenderName}` }
    : { html: 'Freundliche Grüsse', text: 'Freundliche Grüsse' };
}

function arbeitSatz(i: NachtragInhalt): string {
  return `${taetigkeitText(i.taetigkeit)} auf ${i.baustelle ?? 'Ihrer Baustelle'}${i.konto_nr ? ` (Objekt ${i.konto_nr})` : ''}`;
}

/** Betreff: fester Betreff je Baustelle → ein Mailverlauf (wie Regie). */
export function nachtragBetreff(i: NachtragInhalt): string {
  return `Nachtrag ${i.baustelle ?? 'Baustelle'}${i.konto_nr ? ` · ${i.konto_nr}` : ''}`;
}

/**
 * Mail mit dem Link zum Nachtrag. Wortlaut ohne «ohne Anmeldung bestätigen» (Phishing-Muster, kostet Spam-Punkte).
 */
export function linkMail(r: MailRahmen & { link: string }): MailTeile {
  const i = r.inhalt;
  const betreff = nachtragBetreff(i);
  const g = gruss(r);
  const anrede = r.anrede ? `Guten Tag ${r.anrede}` : 'Guten Tag';
  const bestellt = i.bestellt_am ? ` vom ${datumCh(i.bestellt_am)}` : '';
  const wunsch = i.geplant_fuer ? `Gewünschter Termin: ${wunschTermin(i)}.` : '';
  const html = dokument(h(betreff), `
    <div style="${STIL}">
    <p>${h(anrede)}</p>
    <p>Besten Dank für Ihren Auftrag${h(bestellt)}. Wir haben ihn als Nachtrag festgehalten: <strong>${h(arbeitSatz(i))}</strong>.</p>
    ${i.text ? `<p style="${KASTEN}">${h(i.text).replace(/\n/g, '<br>')}</p>` : ''}
    ${wunsch ? `<p>${h(wunsch)}</p>` : ''}
    <p>Bitte lesen Sie den Nachtrag und unterschreiben Sie ihn. Sobald er unterschrieben ist, planen wir die Arbeit ein.</p>
    <p><a href="${h(r.link)}" style="${KNOPF}">Nachtrag öffnen</a></p>
    <p style="${LEISE}">Oder den Link kopieren: ${h(r.link)}</p>
    <p>Stimmt etwas nicht, können Sie es dort ebenfalls melden oder einfach auf diese Mail antworten.</p>
    <p>${g.html}</p>
    <p style="font-size:12px;color:#6C7B81;border-top:1px solid #dfe5e4;padding-top:8px">${h(r.fuss)}</p>
    </div>`);
  const text = [
    anrede,
    '',
    `Besten Dank für Ihren Auftrag${bestellt}. Wir haben ihn als Nachtrag festgehalten: ${arbeitSatz(i)}.`,
    ...(i.text ? ['', i.text, ''] : []),
    ...(wunsch ? [wunsch] : []),
    'Bitte lesen Sie den Nachtrag und unterschreiben Sie ihn. Sobald er unterschrieben ist, planen wir die Arbeit ein.',
    '',
    r.link,
    '',
    'Stimmt etwas nicht, können Sie es dort ebenfalls melden oder einfach auf diese Mail antworten.',
    '',
    g.text,
    '',
    r.fuss,
  ].join('\n');
  return { betreff, html, text };
}

/** Mail nach der Unterschrift — mit dem unterschriebenen PDF im Anhang. */
export function unterschriebenMail(r: MailRahmen & { name: string; zeit: string }): MailTeile {
  const i = r.inhalt;
  const betreff = `${nachtragBetreff(i)} · unterschrieben`;
  const g = gruss(r);
  const anrede = r.anrede ? `Guten Tag ${r.anrede}` : 'Guten Tag';
  const html = dokument(h(betreff), `
    <div style="${STIL}">
    <p>${h(anrede)}</p>
    <p>Vielen Dank — der Nachtrag <strong>${h(arbeitSatz(i))}</strong> ist unterschrieben (${h(r.name)}, ${h(r.zeit)} Uhr).</p>
    <p>Im Anhang finden Sie den unterschriebenen Nachtrag als PDF. Wir planen die Arbeit jetzt ein.</p>
    <p>${g.html}</p>
    <p style="font-size:12px;color:#6C7B81;border-top:1px solid #dfe5e4;padding-top:8px">${h(r.fuss)}</p>
    </div>`);
  const text = [
    anrede,
    '',
    `Vielen Dank — der Nachtrag ${arbeitSatz(i)} ist unterschrieben (${r.name}, ${r.zeit} Uhr).`,
    'Im Anhang finden Sie den unterschriebenen Nachtrag als PDF. Wir planen die Arbeit jetzt ein.',
    '',
    g.text,
    '',
    r.fuss,
  ].join('\n');
  return { betreff, html, text };
}

/** Absender «<Firma> via Rapporto» an der verifizierten Adresse (wie regierapport-senden). */
export function absenderZeile(firma: string, mailAbsender: string | null | undefined): string {
  const adresse = (mailAbsender ?? '').match(/<([^>]+)>/)?.[1] ?? mailAbsender ?? 'onboarding@resend.dev';
  return firma === 'Rapporto' ? `Rapporto <${adresse}>` : `${firma} via Rapporto <${adresse}>`;
}

/** Bytes → Base64 (für den Mail-Anhang), in Stücken — `String.fromCharCode(...grosses Array)` sprengt den Stapel. */
export function base64(buf: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ── Versand: erst die Mail, dann alles in EINER Änderung (Einwand E-8 der Prüfung T-9) ─────────────────────────────
// Was der Kunde liest (Inhalt), wohin der Link geht (Adresse, Token) und die Fassung, gegen die seine Unterschrift
// geprüft wird (`versendet_am`), wechseln nur zusammen — und erst, wenn die Mail wirklich raus ist. Scheitert die Mail,
// bleibt alles wie vorher: der alte Link gilt weiter, mit dem alten Inhalt. Die Datenbank erzwingt dasselbe
// (`nachtrag_schutz`: Inhalt, Adresse oder Token nur mit neuer Fassung).

/** Die eine Änderung beim Versand — Inhalt, Adresse, Token und Fassung gemeinsam; eine frühere Ablehnung ist beantwortet. */
export function versandAenderung(o: {
  inhalt: NachtragInhalt; kunde_email: string; token: string; jetzt: string; von: string | null; verlauf: unknown[];
}): Record<string, unknown> {
  return {
    inhalt: o.inhalt, kunde_email: o.kunde_email, token: o.token, versendet_am: o.jetzt, versendet_von: o.von,
    abgelehnt_am: null, ablehnung_text: null, verlauf: o.verlauf,
  };
}

export type VersandErgebnis =
  | { art: 'ok'; mailId: string }
  | { art: 'mail_fehler'; fehler: string }
  | { art: 'konflikt' }
  | { art: 'fehler'; fehler: string };

/**
 * Ablauf des Versands: `mail()` zuerst; nur wenn sie gelingt, `umschalten()` (bedingte Änderung: noch nicht
 * unterschrieben UND dieselbe Fassung wie beim Lesen). Wirft eine der beiden, gilt das als Fehler — nie halb.
 */
export async function versenden(o: {
  mail: () => Promise<{ ok: true; id: string } | { ok: false; fehler: string }>;
  umschalten: () => Promise<'ok' | 'konflikt'>;
}): Promise<VersandErgebnis> {
  let m: { ok: true; id: string } | { ok: false; fehler: string };
  try {
    m = await o.mail();
  } catch (e) {
    return { art: 'mail_fehler', fehler: e instanceof Error ? e.message : String(e) };
  }
  if (!m.ok) return { art: 'mail_fehler', fehler: m.fehler };
  try {
    return (await o.umschalten()) === 'ok' ? { art: 'ok', mailId: m.id } : { art: 'konflikt' };
  } catch (e) {
    return { art: 'fehler', fehler: e instanceof Error ? e.message : String(e) };
  }
}

/** Unterschrift/Ablehnung zählt nur für die Fassung, die der Kunde gesehen hat (`fassung` aus dem GET). */
export function fassungPasst(fassung: unknown, versendetAm: string | null | undefined): boolean {
  if (typeof fassung !== 'string' || !fassung || !versendetAm) return false;
  const a = Date.parse(fassung), b = Date.parse(versendetAm);
  return Number.isFinite(a) && a === b;
}
