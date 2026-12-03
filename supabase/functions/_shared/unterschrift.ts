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
