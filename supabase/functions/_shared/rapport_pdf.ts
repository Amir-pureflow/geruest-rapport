// Regierapport als PDF — im Aufbau des SORBA-Ausdrucks von Gerüst GmbH (Vorlage 11.09.2026):
// Briefkopf, Rechnungsadresse, Objekt, «Regierapport Nr.», Arbeit/Beschrieb, Tabelle nach Tarifklasse,
// Summe, Unterschriftszeile, Fristsatz, Fotos von der Baustelle. Beträge in Rappen (int) → Franken nur bei der Ausgabe.
//
// Wird von `regierapport-senden` (Anhang der Kundenmail), `regierapport-pdf` (Ansicht in der App) und `bestaetigung`
// (unterschriebene Fassung nach der Unterschrift, T-8) genutzt.
// Beim Deploy über den MCP liegt die Datei neben index.ts als `./rapport_pdf.ts` (Import wird beim Deploy umgeschrieben).
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from 'npm:pdf-lib@1.17.1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { pfadPasst } from './zugang.ts';
import { chf, gruppieren, totalAusZeilen, type Klassenzeile, type Position } from './tarifklassen.ts';
import { zeitCh } from './unterschrift.ts';
import { arbeitstagLaden, arbeitstagWaehlen } from './arbeitstag.ts';
import { begriffe, betragZahl, landDerFirma, landText, type Land } from './land.ts';

export { chf };
/** Menge in der Tabelle: CH wie im SORBA-Ausdruck «17.500», DE deutsches Zahlenformat «17,50» (E-48). */
export function menge(hundertstel: number, land: Land = 'CH'): string {
  return land === 'DE' ? (hundertstel / 100).toFixed(2).replace('.', ',') : (hundertstel / 100).toFixed(3);
}
function datumCh(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso);
  return d.toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' });
}


export interface RapportDaten {
  nummer: string | null;
  betrag_rappen: number | null;
  beschrieb: string | null;
  erstellt_am: string;
  frist_tage: number;
  link: string | null;
  arbeitsdatum: string | null;
  kunde: { name: string; adresse: string | null; ansprechperson: string | null } | null;
  baustelle: { bezeichnung: string | null; konto_nr: string; strasse: string | null; plz: string | null; ort: string | null } | null;
  sachbearbeiter: string | null;
  positionen: Position[];
  firma: Record<string, string>;
  /** Fotos der Team-Meldung und nachgereichte, als Bytes (JPEG/PNG; anderes wird übersprungen). */
  fotos?: Uint8Array[];
  /**
   * Unterschrift des Kunden aus dem Kundenlink (0062): Name in Druckschrift, Zeit der Bestätigung (ISO), Bild (PNG).
   * Ohne → Unterschriftszeile zum Ausfüllen wie bisher.
   */
  unterschrift?: { name: string; zeit: string; png: Uint8Array | null } | null;
  /** Land der Firma (0075, T-54): DE = «Stundenlohnzettel», «1.234,50», keine Rundung. Fehlt es: CH wie bisher. */
  land?: Land;
}

/** Höchstens so viele Fotos ins PDF — es hängt an der Kundenmail. Die Fotos werden beim Hochladen auf 1600 px verkleinert (~300 KB). */
export const MAX_FOTOS = 12;

/** Bild für pdf-lib einbetten: JPEG und PNG. Anderes (HEIC, WebP) oder Defektes fällt weg, statt den Rapport scheitern zu lassen. */
async function bildEinbetten(doc: PDFDocument, b: Uint8Array): Promise<PDFImage | null> {
  try {
    if (b[0] === 0xff && b[1] === 0xd8) return await doc.embedJpg(b);
    if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return await doc.embedPng(b);
  } catch { /* weglassen */ }
  return null;
}

/** Zeilenumbruch auf Breite. */
function umbrechen(text: string, font: PDFFont, groesse: number, breite: number): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.split(/\r?\n/)) {
    const woerter = absatz.split(/\s+/).filter(Boolean);
    let zeile = '';
    for (const w of woerter) {
      const probe = zeile ? `${zeile} ${w}` : w;
      if (font.widthOfTextAtSize(probe, groesse) <= breite) zeile = probe;
      else { if (zeile) zeilen.push(zeile); zeile = w; }
    }
    zeilen.push(zeile);
  }
  return zeilen;
}

/** Zeichen, die Helvetica (WinAnsi) nicht kennt, ersetzen — sonst wirft pdf-lib. */
function sicher(s: string): string {
  // «•» kennt WinAnsi (0x95) — vorher fiel er unter den Latin-1-Filter und erschien als «?» im Briefkopf
  return s.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\x00-\xFF•]/g, '?');
}

export async function pdfBauen(d: RapportDaten): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const land: Land = d.land ?? 'CH';
  // Beträge ohne Währung wie im SORBA-Ausdruck: CH «1'234.50», DE «1.234,50»
  const chf = (rappen: number) => betragZahl(rappen, land);
  const B = begriffe(land);
  // Nur feste Vorlagentexte gehen durch landText — nie Kundendaten (Namen, Adressen, Beschrieb): E-47
  const v = (text: string) => landText(text, land);
  doc.setTitle(`${B.regierapport} ${d.nummer ?? ''}`.trim());
  doc.setAuthor(d.firma.FIRMA_NAME ?? 'Rapporto');
  const A4: [number, number] = [595.28, 841.89];
  // let: Fotos können auf weitere Seiten fliessen — t() und die Linien zeichnen immer auf die aktuelle Seite
  let seite = doc.addPage(A4);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const fett = await doc.embedFont(StandardFonts.HelveticaBold);
  const grau = rgb(0.55, 0.58, 0.6);
  const tinte = rgb(0.09, 0.14, 0.16);
  const rot = rgb(0.85, 0.16, 0.09);
  const L = 50, R = 545;
  let y = 800;

  const t = (text: string, x: number, yy: number, o: { f?: PDFFont; g?: number; farbe?: ReturnType<typeof rgb>; rechts?: boolean } = {}) => {
    const f = o.f ?? normal, g = o.g ?? 10;
    const s = sicher(text);
    const xx = o.rechts ? x - f.widthOfTextAtSize(s, g) : x;
    seite.drawText(s, { x: xx, y: yy, size: g, font: f, color: o.farbe ?? tinte });
  };

  // ── Briefkopf ──────────────────────────────────────────────────────────────
  const firma = d.firma.FIRMA_NAME ?? 'Rapporto';
  t(`${firma}${d.firma.FIRMA_SLOGAN ? ' ' + d.firma.FIRMA_SLOGAN : ''}`, L, y, { f: fett, g: 9, farbe: grau });
  y -= 12;
  for (const zeile of [
    d.firma.FIRMA_ADRESSE,
    [d.firma.FIRMA_TEL ? `Tel. ${d.firma.FIRMA_TEL}` : '', d.firma.FIRMA_FAX ? `Fax ${d.firma.FIRMA_FAX}` : ''].filter(Boolean).join(' • '),
    [d.firma.FIRMA_MAIL, d.firma.FIRMA_WEB].filter(Boolean).join(' • '),
    d.firma.FIRMA_BANK,
  ].filter((z): z is string => !!z)) {
    t(zeile, L, y, { g: 8, farbe: grau });
    y -= 11;
  }
  if (d.firma.FIRMA_MWST) { t(d.firma.FIRMA_MWST, L + 12, y - 2, { g: 7.5, farbe: tinte }); }
  // Logo-Kasten rechts: Firmenname gross in Rot, Slogan darunter
  seite.drawRectangle({ x: 375, y: 758, width: 170, height: 42, borderColor: rot, borderWidth: 1 });
  t(firma, 385, 778, { f: fett, g: 16, farbe: tinte });
  if (d.firma.FIRMA_SLOGAN) t(d.firma.FIRMA_SLOGAN, 385, 764, { g: 9, farbe: grau });
  y = 720;

  // ── Adressen ───────────────────────────────────────────────────────────────
  t('Rechnungsadresse:', L, y, { g: 10 });
  const adr = [d.kunde?.name, ...(d.kunde?.adresse ?? '').split(/\r?\n/)].filter((z): z is string => !!z && z.trim().length > 0);
  for (const z of (adr.length ? adr : ['—'])) { t(z, L + 130, y, { g: 10 }); y -= 13; }
  y -= 16;
  t('Objekt:', L, y, { f: fett, g: 10 });
  const obj = [d.baustelle?.bezeichnung, d.baustelle?.strasse, [d.baustelle?.plz, d.baustelle?.ort].filter(Boolean).join(' ')].filter((z): z is string => !!z && z.trim().length > 0);
  for (const z of (obj.length ? obj : ['—'])) { t(z, L + 130, y, { f: fett, g: 10 }); y -= 13; }
  y -= 4;
  t('Objekt Nr:', L, y, { g: 10 }); t(d.baustelle?.konto_nr ?? '', L + 130, y, { g: 10 }); y -= 16;
  t('Sachbearbeiter:', L, y, { g: 10 }); t(d.sachbearbeiter ?? firma, L + 130, y, { g: 10 });
  const ort = (d.firma.FIRMA_ADRESSE ?? '').split('•').pop()?.trim().replace(/^\d{4,5}\s*/, '') || 'Bern';
  t(`${ort}, ${datumCh(d.erstellt_am)}`, R, y, { g: 10, rechts: true });
  y -= 34;

  // ── Titel + Arbeit ─────────────────────────────────────────────────────────
  t(`${B.regierapport} ${d.nummer ?? ''}`.trim(), L, y, { f: fett, g: 12 });
  y -= 24;
  t('Arbeit:', L, y, { f: fett, g: 10 }); y -= 13;
  if (d.arbeitsdatum) { t(`Arbeiten ausgeführt am ${datumCh(d.arbeitsdatum)}`, L, y, { g: 10 }); y -= 13; }
  if (d.beschrieb) {
    y -= 4;
    for (const z of umbrechen(d.beschrieb, normal, 10, R - L)) { t(z, L, y, { g: 10 }); y -= 13; }
  }
  y -= 12;

  // ── Tabelle ────────────────────────────────────────────────────────────────
  const cText = L, cMe = 330, cMenge = 400, cPreis = 470, cSumme = R;
  t('Text', cText, y, { f: fett, g: 10 }); t('Me', cMe, y, { f: fett, g: 10 });
  t('Menge', cMenge, y, { f: fett, g: 10, rechts: true }); t('Preis', cPreis, y, { f: fett, g: 10, rechts: true }); t('Summe', cSumme, y, { f: fett, g: 10, rechts: true });
  y -= 18;
  t(B.tarifTitel, cText, y, { f: fett, g: 10 }); y -= 18;
  const { personal, rest } = gruppieren(d.positionen);
  const zeile = (z: Klassenzeile) => {
    t(z.text, cText, y, { g: 10 }); t(z.me, cMe, y, { g: 10 });
    t(menge(z.menge, land), cMenge, y, { g: 10, rechts: true }); t(chf(z.ansatz), cPreis, y, { g: 10, rechts: true }); t(chf(z.summe), cSumme, y, { g: 10, rechts: true });
    y -= 13;
  };
  if (personal.length) { t('Stundensätze', cText, y, { f: fett, g: 10 }); y -= 14; personal.forEach(zeile); y -= 6; }
  if (rest.length) { t('Kleinmaschinen + Fahrzeuge / Zuschläge', cText, y, { f: fett, g: 10 }); y -= 14; rest.forEach(zeile); y -= 6; }
  y -= 8;
  // Total immer aus den Zeilen (nicht aus dem Kopf-Betrag), auf 5 Rappen gerundet — Prüfung 28.11.2026: der Kopf
  // konnte veralten, dann stand unter den Zeilen eine andere Summe. Die Rundung steht als eigene Zeile da.
  const { rundung, total } = totalAusZeilen(d.positionen, d.betrag_rappen, land);
  if (rundung !== 0) { t('Rundung', cText, y, { g: 10 }); t(chf(rundung), cSumme, y, { g: 10, rechts: true }); y -= 14; }
  t('Summe:', cText, y, { f: fett, g: 10 });
  t(chf(total), cSumme, y, { f: fett, g: 10, rechts: true });
  seite.drawLine({ start: { x: cSumme - 80, y: y - 3 }, end: { x: cSumme, y: y - 3 }, thickness: 0.8, color: tinte });
  seite.drawLine({ start: { x: cSumme - 80, y: y - 5 }, end: { x: cSumme, y: y - 5 }, thickness: 0.8, color: tinte });
  y -= 50;

  // ── Unterschrift + Frist ───────────────────────────────────────────────────
  if (d.unterschrift) {
    // Im Kundenlink unterschrieben (0062): Block «Bestätigt durch» mit Bild, Name, Datum und Uhrzeit (Schweizer Zeit).
    // Bildhöhe höchstens 56 pt, Breite höchstens 220 pt, Seitenverhältnis bleibt; ohne lesbares Bild nur Name und Zeit.
    const bild = d.unterschrift.png ? await bildEinbetten(doc, d.unterschrift.png) : null;
    // Der Block braucht ~110 pt — reicht es über der Fusszeile nicht mehr, auf die nächste Seite (mit Kopfzeile)
    if (y - 110 < 56) {
      seite = doc.addPage(A4);
      y = 790;
      t(`${B.regierapport} ${d.nummer ?? ''} · ${d.baustelle?.bezeichnung ?? ''}`.trim(), L, y, { g: 9, farbe: grau });
      y -= 30;
    }
    t('Bestätigt durch', L, y, { f: fett, g: 10 });
    y -= 8;
    const linieY = y - 60;
    if (bild) {
      const s = Math.min(220 / bild.width, 56 / bild.height, 1);
      const w = bild.width * s, h = bild.height * s;
      seite.drawImage(bild, { x: L, y: linieY + 2, width: w, height: h });
    }
    seite.drawLine({ start: { x: L, y: linieY }, end: { x: L + 240, y: linieY }, thickness: 0.6, color: grau });
    y = linieY - 13;
    t(d.unterschrift.name, L, y, { g: 10 }); y -= 13;
    const zeit = zeitCh(d.unterschrift.zeit);
    t(`Digital unterschrieben${zeit ? ` am ${zeit} Uhr` : ''} über den Bestätigungslink`, L, y, { g: 9, farbe: grau }); y -= 14;
  } else {
    t('Unterschrift Auftraggeber: ' + '.'.repeat(70), L, y, { g: 10 }); y -= 22;
    t(v(`Wir bitten Sie, den Regierapport innert ${d.frist_tage} ${d.frist_tage === 1 ? 'Tag' : 'Tagen'} unterschrieben zu retournieren.`), L, y, { g: 10 }); y -= 14;
    // Wortlaut wie in der Mail (Prüfung T-6, 03.12.2026): «bestätigen, ohne Anmeldung» + Link ist das Muster von
    // Phishing-Mails — Spamfilter lesen auch den Text im PDF-Anhang (CLAUDE.md «Regie-Mails: Postfach statt Spam»).
    if (d.link) { t(`Online ansehen und gegenzeichnen: ${d.link}`, L, y, { g: 9, farbe: grau }); y -= 14; }
  }

  // ── Fotos von der Baustelle (seit 08.10.2026) ──────────────────────────────
  // Vorher nur im Kundenlink. Kunden wollen sie im Rapport selbst («die Fotos müssen alle manuell eingefügt
  // werden», Dominic Weix, We-Plan). Passt die erste Reihe noch auf Seite 1, beginnen sie dort — dann zeigt
  // schon die Vorschau des Anhangs im Mailprogramm das Foto. Sonst ab Seite 2, mit Hinweis auf Seite 1.
  const bilder = (await Promise.all((d.fotos ?? []).slice(0, MAX_FOTOS).map((b) => bildEinbetten(doc, b))))
    .filter((b): b is PDFImage => !!b);
  if (bilder.length) {
    const UNTEN = 62, OBEN = 790, LUECKE = 14;
    const spalten = bilder.length === 1 ? 1 : 2;
    const zellB = (R - L - LUECKE * (spalten - 1)) / spalten;
    const maxH = spalten === 1 ? 300 : 220;
    const reihen: { b: PDFImage; w: number; h: number }[][] = [];
    for (let i = 0; i < bilder.length; i += spalten) {
      reihen.push(bilder.slice(i, i + spalten).map((b) => {
        const s = Math.min(zellB / b.width, maxH / b.height, 1.5);
        return { b, w: b.width * s, h: b.height * s };
      }));
    }
    const reiheH = (r: { h: number }[]) => Math.max(...r.map((x) => x.h));
    const titel = `Fotos von der Baustelle${bilder.length > 1 ? ` (${bilder.length})` : ''}`;
    y -= 22;
    // Reicht der Platz auf Seite 1 für eine etwas kleinere erste Reihe (ab 150 pt), lieber verkleinern als umbrechen
    const platz = y - 18 - UNTEN;
    if (reiheH(reihen[0]) > platz && platz >= 150) {
      const f = platz / reiheH(reihen[0]);
      reihen[0] = reihen[0].map((x) => ({ ...x, w: x.w * f, h: x.h * f }));
    }
    // Folgeseite: Kopfzeile, damit ein einzeln ausgedrucktes Blatt zuordenbar bleibt
    const fotoSeite = () => {
      seite = doc.addPage(A4);
      y = OBEN;
      t(`${B.regierapport} ${d.nummer ?? ''} · ${d.baustelle?.bezeichnung ?? ''} · Fotos`.trim(), L, y, { g: 9, farbe: grau });
      y -= 22;
    };
    if (y - 18 - reiheH(reihen[0]) < UNTEN) {
      t(`${titel}: ab Seite 2`, L, y, { g: 9, farbe: grau });
      fotoSeite();
    }
    t(titel, L, y, { f: fett, g: 10 });
    y -= 12;
    for (const reihe of reihen) {
      const h = reiheH(reihe);
      if (y - h < UNTEN) fotoSeite();
      reihe.forEach((x, j) => {
        // oben bündig, mit feinem Rahmen; ein einzelnes Foto links bündig wie der Text, sonst in der Zelle zentriert
        const xx = spalten === 1 ? L : L + j * (zellB + LUECKE) + (zellB - x.w) / 2;
        seite.drawImage(x.b, { x: xx, y: y - x.h, width: x.w, height: x.h });
        seite.drawRectangle({ x: xx, y: y - x.h, width: x.w, height: x.h, borderColor: rgb(0.85, 0.87, 0.88), borderWidth: 0.6 });
      });
      y -= h + LUECKE;
    }
  }

  // Fusszeile auf jeder Seite; Seitenzahl nur, wenn es mehrere sind
  const seiten = doc.getPages();
  seiten.forEach((s, i) => {
    seite = s;
    t('Erstellt mit Rapporto', L, 40, { g: 7.5, farbe: grau });
    if (seiten.length > 1) t(`Seite ${i + 1} von ${seiten.length}`, R, 40, { g: 7.5, farbe: grau, rechts: true });
  });
  return await doc.save();
}

/** Dateiname des unterschriebenen PDFs, das `bestaetigung` nach der Unterschrift erzeugt (T-8): eigener Name je
 * Bestätigung im Ordner des Rapports — das zuvor versandte `rapporte/<id>.pdf` bleibt unverändert liegen (Regel #8). */
export function bestaetigtPdfPfad(rapportId: string, kennung: string): string {
  return `rapporte/${rapportId}/bestaetigt-${kennung.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}

/** Spätere Fassung eines versendeten, noch nicht bestätigten Rapports (Büro «PDF», erneuter Versand nach «Korrigieren»). */
export function fassungPdfPfad(rapportId: string, kennung: string): string {
  return `rapporte/${rapportId}/fassung-${kennung.replace(/[^A-Za-z0-9-]/g, '')}.pdf`;
}

/**
 * Wohin das PDF gehört (Einwände E-4/E-6, Regel #8): Keine PDF-Datei wird je überschrieben. `rapporte/<id>.pdf` nur,
 * solange der Rapport nie versendet war — und auch dann nur, wenn es die Datei noch nicht gibt (sonst `ausweichen`:
 * `fassung-<uuid>.pdf`). So bleibt der Beleg, selbst wenn `versendet_am` je falsch leer wäre. Versendet + bestätigt →
 * `bestaetigt-<uuid>.pdf`, versendet und noch nicht bestätigt (auch nach «Korrigieren») → `fassung-<uuid>.pdf`.
 */
export function pdfZiel(rapportId: string, stand: { status: string | null; versendet_am: string | null }, kennung: string): { pfad: string; ausweichen: string | null } {
  if (!stand.versendet_am) return { pfad: `rapporte/${rapportId}.pdf`, ausweichen: fassungPdfPfad(rapportId, kennung) };
  if (stand.status === 'bestaetigt') return { pfad: bestaetigtPdfPfad(rapportId, kennung), ausweichen: null };
  return { pfad: fassungPdfPfad(rapportId, kennung), ausweichen: null };
}

/**
 * Daten laden, PDF bauen, im Bucket «anhaenge» ablegen, pdf_pfad setzen. Ziel nach `pdfZiel` (oder `pfad`, T-8: nach
 * der Unterschrift); nie überschreiben (`upsert: false`) — gibt es `rapporte/<id>.pdf` schon, eine neue Fassung.
 * Sachbearbeiter: der Aufrufer; sonst wer den Rapport versendet hat (`versendet_von`, 0062); sonst die Firma wie bisher.
 */
export async function rapportPdfErzeugen(supa: SupabaseClient, regierapportId: string, opts: { basisUrl?: string; sachbearbeiter?: string | null; pfad?: string } = {}) {
  const { data: rRoh, error } = await supa
    .from('regierapport')
    .select('id, firma_id, status, versendet_am, nummer, betrag_rappen, beschrieb, erstellt_am, link_token, tagesmeldung_id, firma:firma_id(name, briefkopf_name, briefkopf_slogan, briefkopf_adresse, briefkopf_tel, briefkopf_fax, briefkopf_mail, briefkopf_web, briefkopf_bank, briefkopf_mwst), baustelle:baustelle_id(bezeichnung, konto_nr, strasse, plz, ort, kunde:kunde_id(name, adresse, ansprechperson, frist_tage)), tagesmeldung:tagesmeldung_id(datum, client_uuid)')
    .eq('id', regierapportId)
    .single();
  if (error || !rRoh) throw new Error('Regierapport nicht gefunden');
  const r = rRoh as unknown as {
    id: string; status: string | null; versendet_am: string | null; nummer: string | null; betrag_rappen: number | null; beschrieb: string | null; erstellt_am: string; link_token: string;
    tagesmeldung_id: string | null;
    firma: {
      name: string; briefkopf_name: string | null; briefkopf_slogan: string | null; briefkopf_adresse: string | null;
      briefkopf_tel: string | null; briefkopf_fax: string | null; briefkopf_mail: string | null;
      briefkopf_web: string | null; briefkopf_bank: string | null; briefkopf_mwst: string | null;
    } | null;
    baustelle: { bezeichnung: string | null; konto_nr: string; strasse: string | null; plz: string | null; ort: string | null; kunde: { name: string; adresse: string | null; ansprechperson: string | null; frist_tage: number | null } | null } | null;
    tagesmeldung: { datum: string; client_uuid: string } | null;
  };
  const [{ data: pos }, { data: conf }, { data: fotoZeilen }] = await Promise.all([
    supa.from('regie_position').select('tarif_code, bezeichnung, menge_hundertstel, ansatz_rappen, betrag_rappen').eq('regierapport_id', r.id),
    supa.from('konfiguration').select('schluessel,wert'),
    // Fotos wie im Kundenlink: von der Team-Meldung und am Rapport nachgereichte, älteste zuerst
    supa.from('foto').select('pfad, erstellt_am')
      .or(`regierapport_id.eq.${r.id}${r.tagesmeldung_id ? `,tagesmeldung_id.eq.${r.tagesmeldung_id}` : ''}`)
      .order('erstellt_am')
      .limit(MAX_FOTOS),
  ]);
  // Nur Dateien aus dem Ordner dieser Meldung bzw. dieses Rapports (Pfade schreibt die App, siehe zugang.ts)
  const eigeneOrdner = [`fotos/rapport/${r.id}/`, r.tagesmeldung ? `fotos/${r.tagesmeldung.client_uuid}/` : ''];
  const fotos = (await Promise.all(((fotoZeilen ?? []) as { pfad: string }[]).filter((f) => pfadPasst(f.pfad, ...eigeneOrdner)).map(async (f) => {
    const { data } = await supa.storage.from('anhaenge').download(f.pfad);
    return data ? new Uint8Array(await data.arrayBuffer()) : null;
  }))).filter((b): b is Uint8Array => !!b);
  const firma: Record<string, string> = Object.fromEntries((conf ?? []).map((k: { schluessel: string; wert: string }) => [k.schluessel, k.wert]));
  // Arbeitstag (0071): Spalte am Rapport, sonst das Datum der Meldung — ein Rapport ohne Meldung (vom Büro erfasst) hat sonst keinen Tag
  const arbeitsdatum = arbeitstagWaehlen(await arbeitstagLaden(supa, r.id), r.tagesmeldung?.datum);

  // Unterschrift aus dem Kundenlink (0062) — eigene Abfrage: ohne die Spalten (0062 nicht eingespielt) wie bisher
  let unterschrift: RapportDaten['unterschrift'] = null;
  const { data: u } = await supa.from('regierapport').select('status, bestaetigt_am, unterschrieben_von, unterschrift_pfad, versendet_von').eq('id', r.id).maybeSingle();
  const us = u as { status: string; bestaetigt_am: string | null; unterschrieben_von: string | null; unterschrift_pfad: string | null; versendet_von: string | null } | null;
  if (us && us.status === 'bestaetigt' && us.unterschrieben_von && us.bestaetigt_am) {
    let png: Uint8Array | null = null;
    // Nur aus dem Ordner dieses Rapports (zugang.ts)
    if (us.unterschrift_pfad && pfadPasst(us.unterschrift_pfad, `rapporte/${r.id}/unterschrift`)) {
      const { data } = await supa.storage.from('anhaenge').download(us.unterschrift_pfad);
      png = data ? new Uint8Array(await data.arrayBuffer()) : null;
    }
    unterschrift = { name: us.unterschrieben_von, zeit: us.bestaetigt_am, png };
  }

  // Briefkopf der Firma schlägt die globalen Werte (Migration 0021). Leere Felder lassen den
  // alten Wert stehen, damit nichts bricht, solange eine Firma ihren Briefkopf nicht erfasst hat.
  const bk = r.firma;
  if (bk) {
    const setze = (schluessel: string, wert: string | null | undefined) => { if (wert) firma[schluessel] = wert; };
    setze('FIRMA_NAME', bk.briefkopf_name ?? bk.name);
    setze('FIRMA_SLOGAN', bk.briefkopf_slogan);
    setze('FIRMA_ADRESSE', bk.briefkopf_adresse);
    setze('FIRMA_TEL', bk.briefkopf_tel);
    setze('FIRMA_FAX', bk.briefkopf_fax);
    setze('FIRMA_MAIL', bk.briefkopf_mail);
    setze('FIRMA_WEB', bk.briefkopf_web);
    setze('FIRMA_BANK', bk.briefkopf_bank);
    setze('FIRMA_MWST', bk.briefkopf_mwst);
  }
  const basis = (opts.basisUrl ?? firma.APP_URL ?? '').replace(/\/$/, '');
  // Land der Firma (0075, T-54) — eigene Abfrage, ohne Spalte gilt CH
  const land = await landDerFirma(supa as never, (r as unknown as { firma_id?: string | null }).firma_id ?? null);
  const bytes = await pdfBauen({
    land,
    nummer: r.nummer,
    betrag_rappen: r.betrag_rappen,
    beschrieb: r.beschrieb,
    erstellt_am: r.erstellt_am,
    frist_tage: Math.min(60, Math.max(1, Number(r.baustelle?.kunde?.frist_tage ?? 3) || 3)),
    link: basis ? `${basis}/b/${r.link_token}` : null,
    arbeitsdatum,
    kunde: r.baustelle?.kunde ? { name: r.baustelle.kunde.name, adresse: r.baustelle.kunde.adresse, ansprechperson: r.baustelle.kunde.ansprechperson } : null,
    baustelle: r.baustelle ? { bezeichnung: r.baustelle.bezeichnung, konto_nr: r.baustelle.konto_nr, strasse: r.baustelle.strasse, plz: r.baustelle.plz, ort: r.baustelle.ort } : null,
    sachbearbeiter: opts.sachbearbeiter || us?.versendet_von || null,
    positionen: (pos ?? []) as Position[],
    firma,
    fotos,
    unterschrift,
  });
  const ziel = opts.pfad
    ? { pfad: opts.pfad, ausweichen: null }
    : pdfZiel(r.id, { status: r.status ?? null, versendet_am: r.versendet_am ?? null }, crypto.randomUUID());
  let pfad = ziel.pfad;
  const eigen = (p: string) => pfadPasst(p, `rapporte/${r.id}.pdf`, `rapporte/${r.id}/bestaetigt-`, `rapporte/${r.id}/fassung-`);
  if (!eigen(pfad)) throw new Error('PDF-Pfad gehört nicht zu diesem Rapport');
  // Nie überschreiben (Regel #8): gibt es die Datei schon (z. B. den versandten Beleg rapporte/<id>.pdf), neue Fassung
  let { error: up } = await supa.storage.from('anhaenge').upload(pfad, bytes, { contentType: 'application/pdf', upsert: false });
  if (up && ziel.ausweichen && eigen(ziel.ausweichen)) {
    pfad = ziel.ausweichen;
    ({ error: up } = await supa.storage.from('anhaenge').upload(pfad, bytes, { contentType: 'application/pdf', upsert: false }));
  }
  if (up) throw new Error('PDF konnte nicht gespeichert werden: ' + up.message);
  const { error: zeiger } = await supa.from('regierapport').update({ pdf_pfad: pfad }).eq('id', r.id);
  if (zeiger) throw new Error('pdf_pfad konnte nicht nachgeführt werden: ' + zeiger.message);
  const dateiname = `${(r.nummer ?? begriffe(land).regierapport).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
  return { bytes, pfad, dateiname };
}
