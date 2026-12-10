/**
 * Bautagebuch laden (T-69): Daten über `bautagebuch_daten()` (0076, nur Büro, nur eigene Firma), Foto-Links und die
 * Fotos fürs PDF (verkleinert, 4:3 zugeschnitten). Das Zusammenstellen macht `bautagebuch.ts`, das PDF
 * `bautagebuch_pdf.ts`.
 */
import { supabase } from './supabase';
import { iso } from './datum';
import { landAus } from './land';
import {
  bautagebuchBauen, ganzZuschneiden, zeitraumFehler, zeitraumFuer,
  type Bautagebuch, type BautagebuchRoh, type FotoRef, type Zeitraum, type ZeitraumArt,
} from './bautagebuch';
// Der PDF-Schreiber (mit Schriftbreiten) wird erst beim Erstellen nachgeladen — nicht im ersten Paket der App
import type { PdfBriefkopf, PdfFoto } from './bautagebuch_pdf';

/** Höchstens so viele Fotos kommen ins PDF (≈ 60 KB je Foto → ~15 MB). Mehr stehen in der Vorschau, das PDF sagt es. */
export const MAX_FOTOS_PDF = 240;
/** Kantenlänge der Fotos im PDF: 4:3, 800 × 600 px — bei 120 pt Breite ~480 dpi, gestochen scharf im Druck */
const FOTO_B = 800, FOTO_H = 600, QUALITAET = 0.78;

export class BautagebuchFehler extends Error {}

/** Fehler der Datenbank → Satz für das Büro */
export function fehlerText(e: { code?: string; message?: string } | null | undefined): string {
  const code = e?.code ?? '';
  const msg = e?.message ?? '';
  if (code === 'RPB01') return 'Das Bautagebuch ist für eure Firma nicht eingeschaltet (Einstellungen → Zusatzfunktionen).';
  if (code === 'RPB02') return 'Diese Baustelle gibt es nicht (mehr) oder sie gehört nicht zu eurer Firma.';
  if (code === 'RPB03') return 'Der Zeitraum ist ungültig (höchstens drei Jahre, «bis» nicht vor «von»).';
  if (code === '42501') return 'Das Bautagebuch erstellt nur das Büro.';
  if (code === 'PGRST202' || /bautagebuch_daten/.test(msg) && /schema cache|does not exist|Could not find/i.test(msg)) {
    return 'Das Bautagebuch ist auf dem Server noch nicht eingerichtet (Migration 0076 fehlt).';
  }
  if (/Failed to fetch|NetworkError|Load failed|fetch/i.test(msg)) return 'Keine Verbindung — bitte später nochmals.';
  return msg || 'Das Bautagebuch konnte nicht geladen werden.';
}

export async function bautagebuchLaden(baustelleId: string, z: Zeitraum): Promise<BautagebuchRoh> {
  if (!supabase) throw new BautagebuchFehler('Keine Verbindung zur Datenbank.');
  const { data, error } = await supabase.rpc('bautagebuch_daten', { p_baustelle: baustelleId, p_von: z.von, p_bis: z.bis });
  if (error) throw new BautagebuchFehler(fehlerText(error));
  if (!data) throw new BautagebuchFehler('Das Bautagebuch konnte nicht geladen werden.');
  return data as BautagebuchRoh;
}

/** Signierte Links für viele Fotos (je 100 auf einmal), 30 Minuten gültig */
export async function fotoLinks(pfade: string[]): Promise<Record<string, string>> {
  const aus: Record<string, string> = {};
  if (!supabase || pfade.length === 0) return aus;
  const eindeutig = [...new Set(pfade)];
  for (let i = 0; i < eindeutig.length; i += 100) {
    const { data } = await supabase.storage.from('anhaenge').createSignedUrls(eindeutig.slice(i, i + 100), 1800);
    for (const d of data ?? []) if (d.path && d.signedUrl) aus[d.path] = d.signedUrl;
  }
  return aus;
}

async function fotoFuerPdf(url: string): Promise<PdfFoto | null> {
  try {
    const antwort = await fetch(url);
    if (!antwort.ok) return null;
    const bild = await createImageBitmap(await antwort.blob());
    const canvas = document.createElement('canvas');
    canvas.width = FOTO_B; canvas.height = FOTO_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    // 4:3 füllen, mittig zuschneiden — alle Fotos gleich gross, das Raster bleibt ruhig
    const f = Math.max(FOTO_B / bild.width, FOTO_H / bild.height);
    const w = bild.width * f, h = bild.height * f;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, FOTO_B, FOTO_H);
    ctx.drawImage(bild, (FOTO_B - w) / 2, (FOTO_H - h) / 2, w, h);
    bild.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', QUALITAET));
    if (!blob) return null;
    return { jpeg: new Uint8Array(await blob.arrayBuffer()), breite: FOTO_B, hoehe: FOTO_H };
  } catch {
    return null;
  }
}

/**
 * Fotos fürs PDF laden und verkleinern — vier gleichzeitig, mit Fortschritt. Fehlt ein Foto (gelöscht, kein Netz),
 * steht im PDF ein Platzhalter; das PDF entsteht trotzdem.
 */
export async function fotosFuerPdf(
  fotos: FotoRef[], links: Record<string, string>, fortschritt?: (fertig: number, total: number) => void,
): Promise<{ fotos: Map<string, PdfFoto>; weggelassen: number }> {
  const liste = [...new Map(fotos.map((f) => [f.pfad, f])).values()];
  const nehmen = liste.slice(0, MAX_FOTOS_PDF);
  const aus = new Map<string, PdfFoto>();
  let fertig = 0, i = 0;
  const arbeiter = async () => {
    while (i < nehmen.length) {
      const f = nehmen[i++];
      const url = links[f.pfad];
      const foto = url ? await fotoFuerPdf(url) : null;
      if (foto) aus.set(f.pfad, foto);
      fortschritt?.(++fertig, nehmen.length);
    }
  };
  await Promise.all([arbeiter(), arbeiter(), arbeiter(), arbeiter()]);
  return { fotos: aus, weggelassen: liste.length - nehmen.length };
}

/** PDF im Browser herunterladen */
export function pdfHerunterladen(bytes: Uint8Array, name: string): void {
  const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ── Ganzer Ablauf: wählen → laden → zusammenstellen → PDF ────────────────────────────────────────────────────────

/** Was das Büro im Dialog wählt — steht auch in der Adresse der Vorschau (/bautagebuch?baustelle=…&art=…). */
export interface Wahl {
  art: ZeitraumArt;
  /** Nur bei «Von – bis» */
  von?: string;
  bis?: string;
  namenAusblenden: boolean;
  fotos: boolean;
}
export const WAHL_STANDARD: Wahl = { art: 'woche', namenAusblenden: false, fotos: true };

export function wahlAusAdresse(p: URLSearchParams): Wahl {
  const art = p.get('art');
  return {
    art: (['woche', 'vorwoche', 'monat', 'ganz', 'frei'] as const).find((a) => a === art) ?? WAHL_STANDARD.art,
    von: p.get('von') ?? undefined,
    bis: p.get('bis') ?? undefined,
    namenAusblenden: p.get('namen') === 'aus',
    fotos: p.get('fotos') !== '0',
  };
}
export function wahlAdresse(baustelleId: string, w: Wahl): string {
  const p = new URLSearchParams({ baustelle: baustelleId, art: w.art });
  if (w.art === 'frei' && w.von) p.set('von', w.von);
  if (w.art === 'frei' && w.bis) p.set('bis', w.bis);
  if (w.namenAusblenden) p.set('namen', 'aus');
  if (!w.fotos) p.set('fotos', '0');
  return `/bautagebuch?${p.toString()}`;
}

/** Laden und zusammenstellen. «Ganze Baustelle» wird auf die erste und letzte Meldung bzw. den Einsatz zugeschnitten. */
export async function bautagebuchErstellen(baustelleId: string, w: Wahl): Promise<{ roh: BautagebuchRoh; bt: Bautagebuch }> {
  const heuteDatum = new Date();
  const heute = iso(heuteDatum);
  const z = zeitraumFuer(w.art, heuteDatum, { von: w.von, bis: w.bis });
  if (w.art === 'frei') { const f = zeitraumFehler(z); if (f) throw new BautagebuchFehler(f); }
  const roh = await bautagebuchLaden(baustelleId, z);
  const zeitraum = w.art === 'ganz' ? ganzZuschneiden(roh, heute) ?? { von: heute, bis: heute } : z;
  const land = landAus(roh.firma.land);
  const bt = bautagebuchBauen(roh, zeitraum, { namenAusblenden: w.namenAusblenden, fotos: w.fotos, land, heute });
  return { roh, bt };
}

/**
 * PDF bauen: Fotos laden und verkleinern (Fortschritt), dann das PDF. Über `MAX_FOTOS_PDF` Fotos bleiben die ältesten
 * drin, die übrigen stehen nur in der Vorschau — `weggelassen` sagt, wie viele.
 */
export async function bautagebuchPdfErstellen(
  bt: Bautagebuch, briefkopf: PdfBriefkopf, fortschritt?: (fertig: number, total: number) => void,
): Promise<{ bytes: Uint8Array; weggelassen: number }> {
  const alle = bt.tage.flatMap((t) => t.fotos);
  let fotos = new Map<string, PdfFoto>();
  let weggelassen = 0;
  let fuerPdf = bt;
  if (alle.length) {
    const links = await fotoLinks(alle.slice(0, MAX_FOTOS_PDF).map((f) => f.pfad));
    const r = await fotosFuerPdf(alle, links, fortschritt);
    fotos = r.fotos;
    weggelassen = r.weggelassen;
    if (weggelassen) {
      const drin = new Set(alle.slice(0, MAX_FOTOS_PDF).map((f) => f.pfad));
      fuerPdf = { ...bt, eintraege: bt.eintraege.map((e) => (e.art === 'tag' ? { art: 'tag' as const, tag: { ...e.tag, fotos: e.tag.fotos.filter((f) => drin.has(f.pfad)) } } : e)) };
    }
  }
  // Dem Browser kurz Luft geben, damit der Fortschritt «PDF wird erstellt» erscheint
  await new Promise((ok) => setTimeout(ok, 0));
  const { bautagebuchPdf } = await import('./bautagebuch_pdf');
  return { bytes: bautagebuchPdf({ bt: fuerPdf, briefkopf, erstelltAm: new Date(), fotos }), weggelassen };
}
