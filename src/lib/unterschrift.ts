/**
 * Unterschrift von Hand (T-8, Migration 0062) — Logik ohne React, damit sie getestet werden kann.
 * Gebraucht vom Unterschriftsfeld `src/ui/Unterschrift.tsx` (Kundenlink, später Nachtrag T-9) und vom Demo-Laden.
 *
 * Ein Strich ist eine Folge von Punkten in CSS-Pixeln des Feldes. Gespeichert wird nur das fertige PNG; die Striche
 * leben im Browser, solange das Feld offen ist (Neuzeichnen bei Grössenänderung, Ausschnitt fürs PNG).
 *
 * Name und Bild prüft der Server noch einmal (`supabase/functions/_shared/unterschrift.ts`) — hier dieselben Regeln
 * für den Namen, damit der Knopf erst aktiv wird, wenn der Server es auch annimmt.
 */
import { nameBereinigen, namePruefen, MAX_UNTERSCHRIFT_BYTES, NAME_MAX } from '../../supabase/functions/_shared/unterschrift';

export { nameBereinigen, namePruefen, MAX_UNTERSCHRIFT_BYTES, NAME_MAX };
export { zeitCh } from '../../supabase/functions/_shared/unterschrift';

export interface Punkt { x: number; y: number }
export type Strich = Punkt[];

/** Mindestlänge aller Striche zusammen (CSS-Pixel) — ein Punkt oder ein kurzer Haken ist keine Unterschrift. */
export const MIN_LAENGE_PX = 90;
/** Mindestbreite der Unterschrift (CSS-Pixel). */
export const MIN_BREITE_PX = 40;
/** Strichstärke im Feld (CSS-Pixel) und Tintenfarbe (wie die Schrift im PDF). */
export const STRICH_PX = 2.4;
export const TINTE = '#17242a';

/** Gesamtlänge aller Striche. */
export function strichLaenge(striche: readonly Strich[]): number {
  let summe = 0;
  for (const s of striche) for (let i = 1; i < s.length; i++) summe += Math.hypot(s[i].x - s[i - 1].x, s[i].y - s[i - 1].y);
  return summe;
}

/** Rechteck um alle Punkte, oder null ohne Punkte. */
export function begrenzung(striche: readonly Strich[]): { x: number; y: number; breite: number; hoehe: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of striche) for (const p of s) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return null;
  return { x: minX, y: minY, breite: maxX - minX, hoehe: maxY - minY };
}

export type UnterschriftStand = 'leer' | 'zu_kurz' | 'gueltig';

/** Leer, zu kurz (Punkt, Haken, Kritzel) oder gültig. */
export function unterschriftStand(striche: readonly Strich[]): UnterschriftStand {
  const b = begrenzung(striche);
  if (!b) return 'leer';
  if (strichLaenge(striche) < MIN_LAENGE_PX || b.breite < MIN_BREITE_PX) return 'zu_kurz';
  return 'gueltig';
}

/** Kurzer Satz unter dem Feld (wird auch vorgelesen). */
export function standText(stand: UnterschriftStand): string {
  if (stand === 'gueltig') return 'Unterschrift erfasst.';
  if (stand === 'zu_kurz') return 'Zu kurz — bitte vollständig unterschreiben.';
  return 'Noch keine Unterschrift.';
}

/** Was fehlt noch, bis «Bestätigen» geht? Leere Liste = alles da. */
export function fehltNoch(stand: UnterschriftStand, name: string): string[] {
  const fehlt: string[] = [];
  if (stand !== 'gueltig') fehlt.push('Unterschrift');
  if (namePruefen(name)) fehlt.push('Name in Druckschrift');
  return fehlt;
}

/** Ein Punkt mehr nur, wenn er sich vom letzten merklich unterscheidet (spart Punkte, glättet Zittern). */
export function punktDazu(s: Strich, p: Punkt, mindestens = 0.6): boolean {
  const letzter = s[s.length - 1];
  if (letzter && Math.hypot(p.x - letzter.x, p.y - letzter.y) < mindestens) return false;
  s.push(p);
  return true;
}

/** Minimaler Zeichen-Kontext — passt zu CanvasRenderingContext2D, im Test leicht zu ersetzen. */
export interface Zeichner {
  beginPath(): void; moveTo(x: number, y: number): void; lineTo(x: number, y: number): void;
  quadraticCurveTo(cx: number, cy: number, x: number, y: number): void; arc(x: number, y: number, r: number, a: number, b: number): void;
  stroke(): void; fill(): void;
}

/**
 * Einen Strich glatt zeichnen: Kurven durch die Mitten zwischen den Punkten (quadratisch, Kontrollpunkt = Messpunkt).
 * Ein einzelner Punkt wird als Tupfen gezeichnet.
 */
export function strichZeichnen(z: Zeichner, s: Strich, dicke: number, ab: Punkt = { x: 0, y: 0 }, faktor = 1): void {
  if (s.length === 0) return;
  const P = (p: Punkt) => ({ x: (p.x - ab.x) * faktor, y: (p.y - ab.y) * faktor });
  if (s.length === 1) {
    const p = P(s[0]);
    z.beginPath();
    z.arc(p.x, p.y, dicke / 2, 0, Math.PI * 2);
    z.fill();
    return;
  }
  z.beginPath();
  const a = P(s[0]);
  z.moveTo(a.x, a.y);
  for (let i = 1; i < s.length - 1; i++) {
    const p = P(s[i]);
    const q = P(s[i + 1]);
    z.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2);
  }
  const e = P(s[s.length - 1]);
  z.lineTo(e.x, e.y);
  z.stroke();
}

/**
 * Masse des PNG: Ausschnitt um die Unterschrift mit Rand, hochgerechnet (scharf im PDF), höchstens 1200 × 500 Pixel.
 */
export function pngMasse(striche: readonly Strich[], rand = 10, faktorWunsch = 2.5): { ab: Punkt; breite: number; hoehe: number; faktor: number } | null {
  const b = begrenzung(striche);
  if (!b) return null;
  const w = b.breite + 2 * rand + STRICH_PX;
  const h = b.hoehe + 2 * rand + STRICH_PX;
  const faktor = Math.max(0.5, Math.min(faktorWunsch, 1200 / w, 500 / h));
  return {
    ab: { x: b.x - rand - STRICH_PX / 2, y: b.y - rand - STRICH_PX / 2 },
    breite: Math.max(20, Math.round(w * faktor)),
    hoehe: Math.max(20, Math.round(h * faktor)),
    faktor,
  };
}

/** Grösse einer Data-URL in Bytes (nach dem Dekodieren). */
export function dataUrlBytes(url: string): number {
  const b64 = url.slice(url.indexOf(',') + 1);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/**
 * Die Striche als PNG (Data-URL, durchsichtiger Hintergrund) — nur im Browser. Wird das Bild zu gross, kleiner rechnen.
 * null ohne Unterschrift oder ohne Canvas.
 */
export function unterschriftPng(striche: readonly Strich[]): string | null {
  if (typeof document === 'undefined') return null;
  for (const wunsch of [2.5, 1.6, 1]) {
    const m = pngMasse(striche, 10, wunsch);
    if (!m) return null;
    const c = document.createElement('canvas');
    c.width = m.breite;
    c.height = m.hoehe;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = TINTE;
    ctx.fillStyle = TINTE;
    ctx.lineWidth = STRICH_PX * m.faktor;
    for (const s of striche) strichZeichnen(ctx, s, STRICH_PX * m.faktor, m.ab, m.faktor);
    const url = c.toDataURL('image/png');
    if (dataUrlBytes(url) <= MAX_UNTERSCHRIFT_BYTES * 0.9) return url;
  }
  return null;
}

/**
 * Beispiel-Unterschrift für die Demo — erfunden, aus dem Namen abgeleitet (gleicher Name = gleiche Linie).
 * Ein grosser Anfangsbogen, eine Schreibschrift-Welle aus Schlaufen und ein Schwung darunter.
 */
export function demoStriche(name: string): Strich[] {
  let h = 2166136261;
  for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const zufall = () => { h = (h + 0x6d2b79f5) >>> 0; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const striche: Strich[] = [];
  // 1. Anfangsbuchstabe: hoher Bogen
  const anfang: Strich = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    anfang.push({ x: 20 + 18 * Math.sin(t * Math.PI) + 10 * t, y: 80 - 62 * Math.sin(t * Math.PI * 0.9) + 20 * t * t });
  }
  striche.push(anfang);
  // 2. Schlaufen (Trochoide) mit wechselnder Höhe — sieht aus wie flüssige Schreibschrift
  const welle: Strich = [];
  const schlaufen = 5 + Math.floor(zufall() * 3);
  const schritt = 2 * Math.PI / 28;
  for (let t = 0; t <= schlaufen * 2 * Math.PI; t += schritt) {
    const hoehe = 14 + 10 * Math.sin(t / 3 + zufall() * 0.3);
    welle.push({ x: 44 + t * 6.2 + 7 * Math.sin(t), y: 66 - hoehe * (0.5 - 0.5 * Math.cos(t)) });
  }
  striche.push(welle);
  // 3. Schwung darunter
  const ende = welle[welle.length - 1].x;
  const schwung: Strich = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    schwung.push({ x: 30 + t * (ende - 10), y: 86 + 6 * Math.sin(t * Math.PI) - 4 * t });
  }
  striche.push(schwung);
  return striche;
}
