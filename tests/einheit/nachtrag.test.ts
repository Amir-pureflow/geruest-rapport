/**
 * Nachtrag (T-9, Migration 0063) — die reinen Bausteine der Edge Functions `nachtrag-senden` und `nachtrag`:
 * Linkfrist, Schalter, Empfänger, Ablehnungstext, Pfade, Mails und das PDF (echter Baustein, Zeichnen ersetzt).
 */
import { describe, expect, it } from 'vitest';
import {
  ABLEHNUNG_MAX, ablehnungPruefen, empfaengerErlaubt, fantasieAdresse, linkMail, nachtragBetreff, nachtragEingeschaltet,
  nachtragLinkAbgelaufen, nachtragPdfPfad, nachtragStand, nachtragUnterschriftPfad, taetigkeitText, unterschriebenMail, wunschTermin,
  type NachtragInhalt, fassungPasst, versandAenderung, versenden,
} from '../../supabase/functions/_shared/nachtrag';
import { nachtragPdfBauen } from '../../supabase/functions/_shared/nachtrag_pdf';
import { protokoll } from '../ersatz/pdf-lib';
import { png } from '../hilfen/png';

const TAG = 86_400_000;
const INHALT: NachtragInhalt = {
  baustelle: 'Neubau Seeblick', konto_nr: '4711', adresse: 'Seestrasse 5\n3600 Thun', taetigkeit: 'ergaenzen',
  text: 'Konsole Ostseite für den Dachdecker, 3 Felder', besteller_name: 'Marco Huber', besteller_rolle: 'Bauleitung',
  kanal: 'telefon', bestellt_am: '2026-12-03T08:15:00Z', geplant_fuer: '2026-12-10', firma: 'Testbau A AG', kunde: 'Huber Immobilien AG',
};

describe('Stand und Linkfrist', () => {
  const v = '2026-12-01T10:00:00Z';
  it('Stand aus den Zeiten', () => {
    expect(nachtragStand({ versendet_am: null })).toBe('entwurf');
    expect(nachtragStand({ versendet_am: v })).toBe('offen');
    expect(nachtragStand({ versendet_am: v, unterschrieben_am: v })).toBe('unterschrieben');
    expect(nachtragStand({ versendet_am: v, abgelehnt_am: v })).toBe('abgelehnt');
  });
  it('60 Tage nach Versand, 30 nach Unterschrift oder Ablehnung', () => {
    const t = Date.parse(v);
    expect(nachtragLinkAbgelaufen({ versendet_am: v }, t + 59 * TAG)).toBe(false);
    expect(nachtragLinkAbgelaufen({ versendet_am: v }, t + 61 * TAG)).toBe(true);
    expect(nachtragLinkAbgelaufen({ versendet_am: v, unterschrieben_am: v }, t + 29 * TAG)).toBe(false);
    expect(nachtragLinkAbgelaufen({ versendet_am: v, unterschrieben_am: v }, t + 31 * TAG)).toBe(true);
    expect(nachtragLinkAbgelaufen({ versendet_am: v, abgelehnt_am: v }, t + 31 * TAG)).toBe(true);
  });
});

describe('Schalter, Empfänger, Eingaben', () => {
  it('nur mit Regie UND Schalter', () => {
    expect(nachtragEingeschaltet({ modus_erfassung: 'regie', funk_nachtrag: true })).toBe(true);
    expect(nachtragEingeschaltet({ modus_erfassung: 'regie', funk_nachtrag: false })).toBe(false);
    expect(nachtragEingeschaltet({ modus_erfassung: 'wochenblatt', funk_nachtrag: true })).toBe(false);
    expect(nachtragEingeschaltet(null)).toBe(false);
  });
  it('Empfänger: Kunden-Mail, weitere, gleiche Domain, Testempfänger — sonst nicht', () => {
    const k = { email: 'Info@Huber-Immo.ch', weitere_emails: 'bau@partner.ch; buchhaltung@partner.ch' };
    expect(empfaengerErlaubt('info@huber-immo.ch', k)).toBe(true);
    expect(empfaengerErlaubt('m.huber@huber-immo.ch', k)).toBe(true);
    expect(empfaengerErlaubt('bau@partner.ch', k)).toBe(true);
    expect(empfaengerErlaubt('x@partner.ch', k)).toBe(false);
    expect(empfaengerErlaubt('jemand@gmail.com', k)).toBe(false);
    expect(empfaengerErlaubt('ich@test.ch', k, ['ich@test.ch'])).toBe(true);
    expect(empfaengerErlaubt('kein-mail', k)).toBe(false);
    expect(empfaengerErlaubt('a@b.ch', null)).toBe(false);
  });
  it('reservierte Domains werden nur simuliert', () => {
    expect(fantasieAdresse('m.huber@demo.example')).toBe(true);
    expect(fantasieAdresse('kunde-a@kunde.test')).toBe(true);
    expect(fantasieAdresse('info@huber-immo.ch')).toBe(false);
  });
  it('Ablehnung: Text Pflicht, höchstens 2000 Zeichen (gibt den Fehlertext zurück)', () => {
    expect(ablehnungPruefen('  ')).toMatch(/was anders sein soll/);
    expect(ablehnungPruefen(42)).toMatch(/was anders sein soll/);
    expect(ablehnungPruefen('  Bitte nur 2 Felder.  ')).toBeNull();
    expect(ablehnungPruefen('x'.repeat(ABLEHNUNG_MAX))).toBeNull();
    expect(ablehnungPruefen('x'.repeat(ABLEHNUNG_MAX + 1))).toMatch(/zu lang/);
  });
  it('Pfade im eigenen Ordner', () => {
    expect(nachtragUnterschriftPfad('abc', 'k')).toBe('nachtraege/abc/unterschrift-k.png');
    expect(nachtragPdfPfad('abc', 'k')).toBe('nachtraege/abc/nachtrag-k.pdf');
  });
  it('Tätigkeit im Klartext', () => {
    expect(taetigkeitText('ergaenzen')).toMatch(/ergänzen/);
  });
});

describe('Mails', () => {
  const rahmen = { inhalt: INHALT, anrede: 'Herr Huber', absenderName: 'Sandra Keller', fuss: 'Testbau A AG · Rückfragen an buero@testbau.ch' };
  it('Link-Mail: vollständiges Dokument, Text-Teil, Link, kein Preis, kein Phishing-Wortlaut', () => {
    const m = linkMail({ ...rahmen, link: 'https://app.example/n/123' });
    expect(m.betreff).toBe(nachtragBetreff(INHALT));
    expect(m.betreff).toBe('Nachtrag Neubau Seeblick · 4711');
    expect(m.html).toMatch(/^<!DOCTYPE html>/i);
    expect(m.html).toContain('</body>');
    expect(m.html).toContain('https://app.example/n/123');
    expect(m.text).toContain('https://app.example/n/123');
    expect(m.text).toContain('Konsole Ostseite');
    expect(m.text).toContain('Guten Tag Herr Huber');
    expect(m.text).toContain('Sandra Keller');
    for (const t of [m.html, m.text]) {
      expect(t).not.toMatch(/CHF|Fr\.\s?\d|ohne Anmeldung/);
    }
  });
  it('HTML wird maskiert', () => {
    const m = linkMail({ ...rahmen, inhalt: { ...INHALT, text: '<script>x</script>' }, link: 'https://app.example/n/1' });
    expect(m.html).not.toContain('<script>');
  });
  it('Mail nach der Unterschrift: Name und Zeit', () => {
    const m = unterschriebenMail({ ...rahmen, name: 'Marco Huber', zeit: '03.12.2026, 14:32' });
    expect(m.betreff).toBe('Nachtrag Neubau Seeblick · 4711 · unterschrieben');
    expect(m.text).toContain('(Marco Huber, 03.12.2026, 14:32 Uhr)');
    expect(m.html).toMatch(/^<!DOCTYPE html>/i);
  });
});

describe('PDF «Nachtrag»', () => {
  const texte = () => protokoll.map((p) => p.text);
  it('Titel, Baustelle, Text, Besteller und der Block «Unterschrieben durch»', async () => {
    await nachtragPdfBauen({
      inhalt: INHALT, firma: { FIRMA_NAME: 'Testbau A AG' }, kunde: { name: 'Huber Immobilien AG', adresse: 'Postfach\n3000 Bern' },
      sachbearbeiter: 'Sandra Keller', datum: '2026-12-03T09:00:00Z',
      unterschrift: { name: 'Marco Huber', zeit: '2026-12-03T13:32:00Z', png: new Uint8Array(png()) },
    });
    const alle = texte().join('\n');
    expect(texte()).toContain('Nachtrag');
    expect(alle).toContain('Neubau Seeblick');
    expect(alle).toContain('Konsole Ostseite');
    expect(alle).toContain('Marco Huber');
    expect(texte()).toContain('Unterschrieben durch');
    expect(texte()).toContain('Digital unterschrieben am 03.12.2026, 14:32 Uhr über den Link zum Nachtrag');
    expect(alle).not.toMatch(/CHF|Betrag|Summe/);
    // Name steht unter dem Titel des Blocks
    const y = (t: string) => protokoll.filter((p) => p.text === t).pop()!.y;
    expect(y('Unterschrieben durch')).toBeGreaterThan(y('Marco Huber'));
  });
  it('ohne lesbares Bild: Name und Zeit trotzdem', async () => {
    await nachtragPdfBauen({
      inhalt: { ...INHALT, text: null }, firma: {}, kunde: null, sachbearbeiter: null, datum: null,
      unterschrift: { name: 'Max Muster', zeit: '2026-12-03T13:32:00Z', png: null },
    });
    expect(texte()).toContain('Max Muster');
    expect(texte()).toContain('Unterschrieben durch');
  });
});

describe('Versand: erst die Mail, dann alles zusammen (E-8)', () => {
  it('Mail scheitert → nichts wird umgeschaltet, der alte Stand bleibt', async () => {
    let umgeschaltet = 0;
    const r = await versenden({ mail: async () => ({ ok: false, fehler: 'Resend: 500' }), umschalten: async () => { umgeschaltet++; return 'ok'; } });
    expect(r).toEqual({ art: 'mail_fehler', fehler: 'Resend: 500' });
    expect(umgeschaltet).toBe(0);
    // Netzfehler (wirft) ebenso
    const r2 = await versenden({ mail: async () => { throw new Error('Netz weg'); }, umschalten: async () => { umgeschaltet++; return 'ok'; } });
    expect(r2.art).toBe('mail_fehler');
    expect(umgeschaltet).toBe(0);
  });

  it('Mail raus → einmal umschalten; inzwischen unterschrieben/neu gesendet → Konflikt; Datenbankfehler → Fehler', async () => {
    const folge: string[] = [];
    const ok = await versenden({ mail: async () => { folge.push('mail'); return { ok: true, id: 're_1' }; }, umschalten: async () => { folge.push('umschalten'); return 'ok'; } });
    expect(ok).toEqual({ art: 'ok', mailId: 're_1' });
    expect(folge).toEqual(['mail', 'umschalten']);
    expect((await versenden({ mail: async () => ({ ok: true, id: 'x' }), umschalten: async () => 'konflikt' })).art).toBe('konflikt');
    expect((await versenden({ mail: async () => ({ ok: true, id: 'x' }), umschalten: async () => { throw new Error('db'); } })).art).toBe('fehler');
  });

  it('eine Änderung: Inhalt, Adresse, Token und Fassung gemeinsam, Ablehnung beantwortet', () => {
    const i = { text: 'Neu' } as NachtragInhalt;
    const a = versandAenderung({ inhalt: i, kunde_email: 'k@kunde.test', token: 't-1', jetzt: '2026-12-04T10:00:00.000Z', von: 'Büro', verlauf: [] });
    expect(a).toEqual({
      inhalt: i, kunde_email: 'k@kunde.test', token: 't-1', versendet_am: '2026-12-04T10:00:00.000Z', versendet_von: 'Büro',
      abgelehnt_am: null, ablehnung_text: null, verlauf: [],
    });
  });

  it('Fassung: Pflicht und genau die gesehene (Zeitformat der Datenbank egal)', () => {
    expect(fassungPasst('2026-12-04T10:00:00.123Z', '2026-12-04T10:00:00.123+00:00')).toBe(true);
    expect(fassungPasst('2026-12-04T10:00:00.123Z', '2026-12-04T10:00:01.123+00:00')).toBe(false);
    expect(fassungPasst(undefined, '2026-12-04T10:00:00Z')).toBe(false);
    expect(fassungPasst('', '2026-12-04T10:00:00Z')).toBe(false);
    expect(fassungPasst('Unsinn', '2026-12-04T10:00:00Z')).toBe(false);
    expect(fassungPasst('2026-12-04T10:00:00Z', null)).toBe(false);
  });
});

describe('Mehrere Tage (T-25, 0069)', () => {
  const rahmen = { inhalt: INHALT, anrede: null, absenderName: null, fuss: 'Testbau A AG' };
  it('gewünschter Termin: ein Tag wie bisher, mehrere Tage als Zeitraum, alte Inhalte ohne geplant_bis', () => {
    expect(wunschTermin(INHALT)).toBe('10.12.2026');
    expect(wunschTermin({ geplant_fuer: '2026-12-07', geplant_bis: '2026-12-11' })).toBe('Mo 7.12. – Fr 11.12.2026');
    expect(wunschTermin({ geplant_fuer: '2026-12-07', geplant_bis: '2026-12-07' })).toBe('07.12.2026');
    expect(wunschTermin({ geplant_fuer: null, geplant_bis: '2026-12-11' })).toBe('');
  });
  it('Link-Mail nennt den Zeitraum', () => {
    const m = linkMail({ ...rahmen, inhalt: { ...INHALT, geplant_fuer: '2026-12-07', geplant_bis: '2026-12-11' }, link: 'https://app.example/n/1' });
    expect(m.text).toContain('Gewünschter Termin: Mo 7.12. – Fr 11.12.2026.');
    expect(m.html).toContain('Mo 7.12. – Fr 11.12.2026');
    expect(linkMail({ ...rahmen, link: 'https://app.example/n/1' }).text).toContain('Gewünschter Termin: 10.12.2026.');
  });
  it('PDF nennt den Zeitraum', async () => {
    await nachtragPdfBauen({
      inhalt: { ...INHALT, geplant_fuer: '2026-12-07', geplant_bis: '2026-12-11' }, firma: {}, kunde: null, sachbearbeiter: null, datum: null,
      unterschrift: { name: 'Max Muster', zeit: '2026-12-03T13:32:00Z', png: null },
    });
    // Die Standardschrift des PDF kennt den Halbgeviertstrich nicht — er wird zu «-» (wie überall im PDF)
    expect(protokoll.map((p) => p.text)).toContain('Mo 7.12. - Fr 11.12.2026');
  });
});
