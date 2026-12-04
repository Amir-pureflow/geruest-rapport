// Nachtrag als PDF (T-9, 0063) — Briefkopf der Firma wie der Regierapport (rapport_pdf.ts), Titel «Nachtrag», Objekt,
// Besteller, Arbeit, Text, gewünschter Termin und der Block «Unterschrieben durch» (Bild, Name, Zeit). Kein Preis.
//
// Erzeugt von der Edge Function `nachtrag` gleich nach der Unterschrift: neue Datei nachtraege/<id>/nachtrag-<…>.pdf
// (nie überschreiben, Regel #8). Das Büro lädt es aus dem Speicher (anhang_gehoert_firma, nur Büro).
// Beim Deploy über den MCP liegt die Datei neben index.ts als `./nachtrag_pdf.ts`.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage } from 'npm:pdf-lib@1.17.1';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { pfadPasst } from './zugang.ts';
import { zeitCh } from './unterschrift.ts';
import { KANAL_TEXT, datumCh, wunschTermin, nachtragPdfPfad, taetigkeitText, type NachtragInhalt } from './nachtrag.ts';

export interface NachtragPdfDaten {
  inhalt: NachtragInhalt;
  /** FIRMA_NAME, FIRMA_SLOGAN, FIRMA_ADRESSE … wie beim Regierapport (Briefkopf der Firma schlägt die globalen Werte) */
  firma: Record<string, string>;
  kunde: { name: string | null; adresse: string | null } | null;
  sachbearbeiter: string | null;
  /** Datum oben rechts (Versand) */
  datum: string | null;
  unterschrift: { name: string; zeit: string; png: Uint8Array | null };
}

/** Zeichen, die Helvetica (WinAnsi) nicht kennt, ersetzen — sonst wirft pdf-lib. */
function sicher(s: string): string {
  return s.replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[^\x00-\xFF•]/g, '?');
}

function umbrechen(text: string, font: PDFFont, groesse: number, breite: number): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.split(/\r?\n/)) {
    const woerter = absatz.split(/\s+/).filter(Boolean);
    let zeile = '';
    for (const w of woerter) {
      const probe = zeile ? `${zeile} ${w}` : w;
      if (font.widthOfTextAtSize(sicher(probe), groesse) <= breite) zeile = probe;
      else { if (zeile) zeilen.push(zeile); zeile = w; }
    }
    zeilen.push(zeile);
  }
  return zeilen;
}

async function pngEinbetten(doc: PDFDocument, b: Uint8Array | null): Promise<PDFImage | null> {
  if (!b || !(b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47)) return null;
  try { return await doc.embedPng(b); } catch { return null; }
}

export async function nachtragPdfBauen(d: NachtragPdfDaten): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const i = d.inhalt;
  doc.setTitle(sicher(`Nachtrag ${i.baustelle ?? ''}`.trim()));
  doc.setAuthor(sicher(d.firma.FIRMA_NAME ?? 'Rapporto'));
  const A4: [number, number] = [595.28, 841.89];
  let seite = doc.addPage(A4);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const fett = await doc.embedFont(StandardFonts.HelveticaBold);
  const grau = rgb(0.55, 0.58, 0.6);
  const tinte = rgb(0.09, 0.14, 0.16);
  const rot = rgb(0.85, 0.16, 0.09);
  const L = 50, R = 545, UNTEN = 62;
  let y = 800;

  const t = (text: string, x: number, yy: number, o: { f?: PDFFont; g?: number; farbe?: ReturnType<typeof rgb>; rechts?: boolean } = {}) => {
    const f = o.f ?? normal, g = o.g ?? 10;
    const s = sicher(text);
    seite.drawText(s, { x: o.rechts ? x - f.widthOfTextAtSize(s, g) : x, y: yy, size: g, font: f, color: o.farbe ?? tinte });
  };
  const neueSeite = () => {
    seite = doc.addPage(A4);
    y = 790;
    t(`Nachtrag · ${i.baustelle ?? ''}`, L, y, { g: 9, farbe: grau });
    y -= 30;
  };

  // ── Briefkopf (wie Regierapport) ─────────────────────────────────────────────
  const firma = d.firma.FIRMA_NAME ?? i.firma ?? 'Rapporto';
  t(`${firma}${d.firma.FIRMA_SLOGAN ? ' ' + d.firma.FIRMA_SLOGAN : ''}`, L, y, { f: fett, g: 9, farbe: grau });
  y -= 12;
  for (const zeile of [
    d.firma.FIRMA_ADRESSE,
    [d.firma.FIRMA_TEL ? `Tel. ${d.firma.FIRMA_TEL}` : '', d.firma.FIRMA_FAX ? `Fax ${d.firma.FIRMA_FAX}` : ''].filter(Boolean).join(' • '),
    [d.firma.FIRMA_MAIL, d.firma.FIRMA_WEB].filter(Boolean).join(' • '),
  ].filter((z): z is string => !!z)) {
    t(zeile, L, y, { g: 8, farbe: grau });
    y -= 11;
  }
  seite.drawRectangle({ x: 375, y: 758, width: 170, height: 42, borderColor: rot, borderWidth: 1 });
  t(firma, 385, 778, { f: fett, g: 16 });
  if (d.firma.FIRMA_SLOGAN) t(d.firma.FIRMA_SLOGAN, 385, 764, { g: 9, farbe: grau });
  y = 720;

  // ── Adressen ────────────────────────────────────────────────────────────────
  t('Auftraggeber:', L, y);
  const adr = [d.kunde?.name ?? i.kunde, ...(d.kunde?.adresse ?? '').split(/\r?\n/)].filter((z): z is string => !!z && z.trim().length > 0);
  for (const z of (adr.length ? adr : ['—'])) { t(z, L + 130, y); y -= 13; }
  y -= 16;
  t('Objekt:', L, y, { f: fett });
  const obj = [i.baustelle, ...(i.adresse ?? '').split(/\r?\n/)].filter((z): z is string => !!z && z.trim().length > 0);
  for (const z of (obj.length ? obj : ['—'])) { t(z, L + 130, y, { f: fett }); y -= 13; }
  y -= 4;
  t('Objekt Nr:', L, y); t(i.konto_nr ?? '', L + 130, y); y -= 16;
  t('Sachbearbeiter:', L, y); t(d.sachbearbeiter ?? firma, L + 130, y);
  const ort = (d.firma.FIRMA_ADRESSE ?? '').split('•').pop()?.trim().replace(/^\d{4}\s*/, '') || 'Bern';
  t(`${ort}, ${datumCh(d.datum ?? d.unterschrift.zeit)}`, R, y, { rechts: true });
  y -= 34;

  // ── Titel + Inhalt ──────────────────────────────────────────────────────────
  t('Nachtrag', L, y, { f: fett, g: 12 });
  y -= 22;
  const wer = [i.besteller_name, i.besteller_rolle ? `(${i.besteller_rolle})` : null].filter(Boolean).join(' ');
  const bestellt = [i.bestellt_am ? `Bestellt am ${datumCh(i.bestellt_am)}` : 'Bestellt', i.kanal ? KANAL_TEXT[i.kanal] ?? null : null, wer ? `von ${wer}` : null].filter(Boolean).join(' ');
  for (const z of umbrechen(bestellt, normal, 10, R - L)) { t(z, L, y); y -= 13; }
  y -= 8;
  t('Arbeit:', L, y, { f: fett }); t(taetigkeitText(i.taetigkeit), L + 130, y); y -= 16;
  if (i.text) {
    for (const z of umbrechen(i.text, normal, 10, R - L)) {
      if (y < UNTEN + 20) neueSeite();
      t(z, L, y); y -= 13;
    }
    y -= 6;
  }
  if (i.geplant_fuer) { t('Gewünschter Termin:', L, y); t(wunschTermin(i), L + 130, y); y -= 16; }
  y -= 26;

  // ── Unterschrieben durch ────────────────────────────────────────────────────
  const bild = await pngEinbetten(doc, d.unterschrift.png);
  if (y - 110 < UNTEN) neueSeite();
  t('Unterschrieben durch', L, y, { f: fett });
  y -= 8;
  const linieY = y - 60;
  if (bild) {
    const s = Math.min(220 / bild.width, 56 / bild.height, 1);
    seite.drawImage(bild, { x: L, y: linieY + 2, width: bild.width * s, height: bild.height * s });
  }
  seite.drawLine({ start: { x: L, y: linieY }, end: { x: L + 240, y: linieY }, thickness: 0.6, color: grau });
  y = linieY - 13;
  t(d.unterschrift.name, L, y); y -= 13;
  const zeit = zeitCh(d.unterschrift.zeit);
  t(`Digital unterschrieben${zeit ? ` am ${zeit} Uhr` : ''} über den Link zum Nachtrag`, L, y, { g: 9, farbe: grau });

  const seiten = doc.getPages();
  seiten.forEach((s, n) => {
    seite = s;
    t('Erstellt mit Rapporto', L, 40, { g: 7.5, farbe: grau });
    if (seiten.length > 1) t(`Seite ${n + 1} von ${seiten.length}`, R, 40, { g: 7.5, farbe: grau, rechts: true });
  });
  return await doc.save();
}

/**
 * Daten laden, PDF bauen, als neue Datei ablegen, `pdf_pfad` setzen. Wirft bei Fehlern — der Aufrufer entscheidet
 * (die Unterschrift bleibt gültig, auch wenn das PDF scheitert).
 */
export async function nachtragPdfErzeugen(supa: SupabaseClient, zusatzauftragId: string): Promise<{ bytes: Uint8Array; pfad: string; dateiname: string }> {
  const { data: nRoh, error } = await supa
    .from('nachtrag')
    .select('zusatzauftrag_id, inhalt, versendet_am, versendet_von, unterschrieben_am, unterschrieben_von, unterschrift_pfad, firma:firma_id(name, briefkopf_name, briefkopf_slogan, briefkopf_adresse, briefkopf_tel, briefkopf_fax, briefkopf_mail, briefkopf_web), auftrag:zusatzauftrag_id(baustelle:baustelle_id(kunde:kunde_id(name, adresse)))')
    .eq('zusatzauftrag_id', zusatzauftragId)
    .single();
  if (error || !nRoh) throw new Error('Nachtrag nicht gefunden');
  const n = nRoh as unknown as {
    zusatzauftrag_id: string; inhalt: NachtragInhalt; versendet_am: string | null; versendet_von: string | null;
    unterschrieben_am: string | null; unterschrieben_von: string | null; unterschrift_pfad: string | null;
    firma: { name: string; briefkopf_name: string | null; briefkopf_slogan: string | null; briefkopf_adresse: string | null; briefkopf_tel: string | null; briefkopf_fax: string | null; briefkopf_mail: string | null; briefkopf_web: string | null } | null;
    auftrag: { baustelle: { kunde: { name: string | null; adresse: string | null } | null } | null } | null;
  };
  if (!n.unterschrieben_am || !n.unterschrieben_von) throw new Error('Nachtrag ist nicht unterschrieben');
  let png: Uint8Array | null = null;
  if (pfadPasst(n.unterschrift_pfad, `nachtraege/${n.zusatzauftrag_id}/unterschrift-`)) {
    const { data } = await supa.storage.from('anhaenge').download(n.unterschrift_pfad!);
    png = data ? new Uint8Array(await data.arrayBuffer()) : null;
  }
  const { data: conf } = await supa.from('konfiguration').select('schluessel,wert');
  const firma: Record<string, string> = Object.fromEntries(((conf ?? []) as { schluessel: string; wert: string }[])
    .filter((k) => k.schluessel.startsWith('FIRMA_')).map((k) => [k.schluessel, k.wert]));
  const bk = n.firma;
  if (bk) {
    const setze = (s: string, w: string | null | undefined) => { if (w) firma[s] = w; };
    setze('FIRMA_NAME', bk.briefkopf_name ?? bk.name);
    setze('FIRMA_SLOGAN', bk.briefkopf_slogan);
    setze('FIRMA_ADRESSE', bk.briefkopf_adresse);
    setze('FIRMA_TEL', bk.briefkopf_tel);
    setze('FIRMA_FAX', bk.briefkopf_fax);
    setze('FIRMA_MAIL', bk.briefkopf_mail);
    setze('FIRMA_WEB', bk.briefkopf_web);
  }
  const bytes = await nachtragPdfBauen({
    inhalt: n.inhalt ?? ({} as NachtragInhalt),
    firma,
    kunde: n.auftrag?.baustelle?.kunde ?? null,
    sachbearbeiter: n.versendet_von,
    datum: n.unterschrieben_am,
    unterschrift: { name: n.unterschrieben_von, zeit: n.unterschrieben_am, png },
  });
  const pfad = nachtragPdfPfad(n.zusatzauftrag_id, crypto.randomUUID());
  const { error: up } = await supa.storage.from('anhaenge').upload(pfad, bytes, { contentType: 'application/pdf', upsert: false });
  if (up) throw new Error('PDF konnte nicht gespeichert werden: ' + up.message);
  const { error: zeiger } = await supa.from('nachtrag').update({ pdf_pfad: pfad }).eq('zusatzauftrag_id', n.zusatzauftrag_id);
  if (zeiger) throw new Error('pdf_pfad konnte nicht nachgeführt werden: ' + zeiger.message);
  const name = (n.inhalt?.baustelle ?? 'Baustelle').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60);
  return { bytes, pfad, dateiname: `Nachtrag_${name || 'Baustelle'}.pdf` };
}
