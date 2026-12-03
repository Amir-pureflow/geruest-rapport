// Unterschrift des Kunden im Bestätigungslink (T-8, Migration 0062) — Prüfung auf dem Server.
// Reine Funktionen ohne Deno-/Supabase-Bezug: laufen in der Edge Function `bestaetigung` und in den Tests (Vitest).
//
// Der Browser schickt die Unterschrift als PNG (Data-URL oder reines Base64) und den Namen in Druckschrift.
// Hier wird nur angenommen, was wirklich ein kleines PNG ist — nie, was der Browser über die Datei behauptet.

/** Höchstens so gross darf die Unterschrift sein (Bytes, nach dem Dekodieren). Eine echte ist 5–40 KB. */
export const MAX_UNTERSCHRIFT_BYTES = 200 * 1024;
/** Kleiner ist kein Bild mit einer Unterschrift darauf (Kopf + IHDR + IDAT + IEND ≈ 70 Bytes ohne Inhalt). */
export const MIN_UNTERSCHRIFT_BYTES = 120;
/** Grenzen für Breite/Höhe in Pixeln — der Browser liefert höchstens ~1200 × 500. */
export const MAX_KANTE_PX = 4000;
export const MIN_KANTE_PX = 20;
/** Name in Druckschrift: 2–80 Zeichen, mindestens zwei Buchstaben. */
export const NAME_MIN = 2;
export const NAME_MAX = 80;

const PNG_KOPF = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Leerzeichen zusammenziehen, Steuerzeichen weg. Gibt den Namen zurück, wie er gespeichert wird. */
export function nameBereinigen(roh: unknown): string {
  if (typeof roh !== 'string') return '';
  // deno-lint-ignore no-control-regex
  return roh.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Fehlertext für den Namen, oder null, wenn er passt. */
export function namePruefen(roh: unknown): string | null {
  const n = nameBereinigen(roh);
  if (!n) return 'Bitte Ihren Namen in Druckschrift eintragen.';
  if (n.length > NAME_MAX) return `Der Name ist zu lang (höchstens ${NAME_MAX} Zeichen).`;
  const buchstaben = (n.match(/\p{L}/gu) ?? []).length;
  if (n.length < NAME_MIN || buchstaben < 2) return 'Bitte Ihren Namen in Druckschrift eintragen.';
  return null;
}

/** Base64 (Standard-Alphabet) → Bytes; null, wenn es kein sauberes Base64 ist. */
function base64Bytes(b64: string): Uint8Array | null {
  const s = b64.replace(/\s+/g, '');
  if (!s || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return null;
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function u32(b: Uint8Array, o: number): number {
  return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
}

export type UnterschriftErgebnis =
  | { ok: true; bytes: Uint8Array; breite: number; hoehe: number }
  | { ok: false; fehler: string };

/**
 * Unterschrift prüfen: Data-URL `data:image/png;base64,…` oder reines Base64. Angenommen wird nur ein echtes PNG
 * (Signatur, IHDR als erster Block, IEND am Schluss) mit vernünftigen Massen und höchstens 200 KB.
 */
export function unterschriftPruefen(roh: unknown): UnterschriftErgebnis {
  const nein = (fehler: string): UnterschriftErgebnis => ({ ok: false, fehler });
  if (typeof roh !== 'string' || !roh.trim()) return nein('Bitte unterschreiben.');
  // Vor dem Dekodieren begrenzen: Base64 ist 4/3 so lang wie die Bytes
  if (roh.length > Math.ceil(MAX_UNTERSCHRIFT_BYTES / 3) * 4 + 64) return nein('Die Unterschrift ist zu gross.');
  let b64 = roh.trim();
  const daten = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(b64);
  if (daten) {
    if (daten[1].toLowerCase() !== 'image/png' || !daten[2]) return nein('Die Unterschrift muss ein PNG-Bild sein.');
    b64 = daten[3];
  }
  const bytes = base64Bytes(b64);
  if (!bytes) return nein('Die Unterschrift ist beschädigt.');
  if (bytes.length > MAX_UNTERSCHRIFT_BYTES) return nein('Die Unterschrift ist zu gross.');
  if (bytes.length < MIN_UNTERSCHRIFT_BYTES) return nein('Die Unterschrift ist leer.');
  if (!PNG_KOPF.every((x, i) => bytes[i] === x)) return nein('Die Unterschrift muss ein PNG-Bild sein.');
  // Erster Block: Länge 13, Typ «IHDR»
  if (u32(bytes, 8) !== 13 || String.fromCharCode(...bytes.slice(12, 16)) !== 'IHDR') return nein('Die Unterschrift muss ein PNG-Bild sein.');
  const breite = u32(bytes, 16);
  const hoehe = u32(bytes, 20);
  if (breite < MIN_KANTE_PX || hoehe < MIN_KANTE_PX || breite > MAX_KANTE_PX || hoehe > MAX_KANTE_PX) {
    return nein('Die Unterschrift hat ein ungültiges Format.');
  }
  // Letzter Block: IEND (Länge 0, Typ, CRC) — abgeschnittene Dateien fallen hier heraus
  const ende = bytes.length - 12;
  if (u32(bytes, ende) !== 0 || String.fromCharCode(...bytes.slice(ende + 4, ende + 8)) !== 'IEND') {
    return nein('Die Unterschrift ist beschädigt.');
  }
  return { ok: true, bytes, breite, hoehe };
}

/** Mindestens so viele deckende Pixel («Tinte») braucht eine Unterschrift — ein Strich von 90 px × 2.4 px hat ~200. */
export const MIN_TINTE_PX = 100;
/** … und die Tinte muss sich über mindestens so viele Pixel erstrecken (Breite oder Höhe) — kein Punkt, kein Fleck. */
export const MIN_TINTE_AUSDEHNUNG_PX = 30;
/** Obergrenze der entpackten Bilddaten (Schutz gegen «Zip-Bomben»): 4000 × 4000 × 4 wäre 64 MB. */
const MAX_ROHDATEN = 16 * 1024 * 1024;

/** zlib-Daten entpacken (DecompressionStream gibt es in Deno und Node ≥ 18), höchstens `max` Bytes. */
async function entpacken(daten: Uint8Array, max: number): Promise<Uint8Array | null> {
  try {
    const strom = new Blob([daten as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
    const leser = strom.getReader();
    const teile: Uint8Array[] = [];
    let n = 0;
    for (;;) {
      const { done, value } = await leser.read();
      if (done) break;
      n += value.length;
      if (n > max) { await leser.cancel(); return null; }
      teile.push(value);
    }
    const out = new Uint8Array(n);
    let o = 0;
    for (const t of teile) { out.set(t, o); o += t.length; }
    return out;
  } catch {
    return null;
  }
}

/**
 * Ist auf dem Bild wirklich etwas unterschrieben? (Härtung nach der Prüfung T-8) Das PNG wird entpackt und die «Tinte»
 * gezählt: bei Bildern mit Durchsichtigkeit (Farbtyp 4/6 — so liefert es das Unterschriftsfeld) jedes Pixel mit
 * Alpha ≥ 64, sonst (Farbtyp 0/2) jedes dunkle Pixel. Geprüft wird das Bild selbst, weil genau das gespeichert und im
 * PDF gezeigt wird — mitgeschickte Strichlängen könnte jeder ebenso erfinden wie ein Bild.
 * Nur 8 Bit, nicht verschachtelt (Interlace 0); anderes liefert kein Browser-Canvas.
 */
export async function unterschriftTinte(bytes: Uint8Array): Promise<{ ok: true; tinte: number } | { ok: false; fehler: string }> {
  const nein = (fehler: string) => ({ ok: false as const, fehler });
  const breite = u32(bytes, 16);
  const hoehe = u32(bytes, 20);
  const tiefe = bytes[24], farbe = bytes[25], interlace = bytes[28];
  const kanaele = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as Record<number, number>)[farbe];
  if (tiefe !== 8 || interlace !== 0 || !kanaele) return nein('Die Unterschrift hat ein ungültiges Format.');
  // IDAT-Blöcke einsammeln
  const idat: Uint8Array[] = [];
  let o = 8;
  while (o + 12 <= bytes.length) {
    const len = u32(bytes, o);
    const typ = String.fromCharCode(bytes[o + 4], bytes[o + 5], bytes[o + 6], bytes[o + 7]);
    if (o + 12 + len > bytes.length) return nein('Die Unterschrift ist beschädigt.');
    if (typ === 'IDAT') idat.push(bytes.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  if (!idat.length) return nein('Die Unterschrift ist leer.');
  const gepackt = new Uint8Array(idat.reduce((n, t) => n + t.length, 0));
  let p = 0;
  for (const t of idat) { gepackt.set(t, p); p += t.length; }
  const zeile = breite * kanaele;
  const erwartet = hoehe * (1 + zeile);
  if (erwartet > MAX_ROHDATEN) return nein('Die Unterschrift hat ein ungültiges Format.');
  const roh = await entpacken(gepackt, erwartet);
  if (!roh || roh.length !== erwartet) return nein('Die Unterschrift ist beschädigt.');
  // Filter rückgängig machen (PNG-Spezifikation, Abschnitt 9) und Tinte zählen
  let vorher = new Uint8Array(zeile);
  let tinte = 0, x0 = breite, x1 = -1, y0 = hoehe, y1 = -1;
  for (let y = 0; y < hoehe; y++) {
    const f = roh[y * (1 + zeile)];
    const z = roh.subarray(y * (1 + zeile) + 1, (y + 1) * (1 + zeile));
    const akt = new Uint8Array(zeile);
    for (let i = 0; i < zeile; i++) {
      const a = i >= kanaele ? akt[i - kanaele] : 0;
      const b = vorher[i];
      const c = i >= kanaele ? vorher[i - kanaele] : 0;
      let w: number;
      if (f === 0) w = z[i];
      else if (f === 1) w = z[i] + a;
      else if (f === 2) w = z[i] + b;
      else if (f === 3) w = z[i] + ((a + b) >> 1);
      else if (f === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        w = z[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      } else return nein('Die Unterschrift ist beschädigt.');
      akt[i] = w & 0xff;
    }
    for (let x = 0; x < breite; x++) {
      const q = x * kanaele;
      const deckend = farbe === 4 || farbe === 6
        ? akt[q + kanaele - 1] >= 64
        : (farbe === 0 ? akt[q] : (akt[q] * 299 + akt[q + 1] * 587 + akt[q + 2] * 114) / 1000) < 128;
      if (!deckend) continue;
      tinte++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    vorher = akt;
  }
  if (tinte < MIN_TINTE_PX || Math.max(x1 - x0 + 1, y1 - y0 + 1) < MIN_TINTE_AUSDEHNUNG_PX) {
    return nein('Die Unterschrift ist leer oder zu kurz — bitte richtig unterschreiben.');
  }
  return { ok: true, tinte };
}

/** Ablageort der Unterschrift — immer im Ordner des Rapports, eindeutig je Versuch (nie überschreiben, Regel #8). */
export function unterschriftPfad(rapportId: string, kennung: string): string {
  return `rapporte/${rapportId}/unterschrift-${kennung.replace(/[^A-Za-z0-9-]/g, '')}.png`;
}

/** «03.12.2026, 14:32» in Schweizer Zeit — für PDF und Anzeige. */
export function zeitCh(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const teile = new Intl.DateTimeFormat('de-CH', {
    timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const t = (art: string) => teile.find((p) => p.type === art)?.value ?? '';
  return `${t('day')}.${t('month')}.${t('year')}, ${t('hour')}:${t('minute')}`;
}

/**
 * Verlangt die Firma des Rapports eine Unterschrift? Nur mit Regie UND Schalter `funk_unterschrift` (0061).
 * Fehlt die Spalte (0061 nicht eingespielt), ist sie aus — wie in der App (`funktion()` in einstellungen.ts).
 */
export function unterschriftVerlangt(firma: { modus_erfassung?: string | null; funk_unterschrift?: boolean | null } | null | undefined): boolean {
  return !!firma && firma.modus_erfassung === 'regie' && firma.funk_unterschrift === true;
}
