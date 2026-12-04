/**
 * Live-Standort der Teams während der Arbeitszeit (T-20, 03.12.2026, Entscheid Amir: «nein bitte live standort während
 * arbeitszeit bauen!») — hier nur die Rechnerei (getestet). Senden/Laden: `standort_dienst.ts`, Teamgerät:
 * `ui/StandortTeilen.tsx`, Büro: `seiten/Karte.tsx`. Datenbank: Migration 0067.
 *
 * Grenzen (revDSG, gleich auf dem Server geprüft):
 *  - nur mit Schalter `funk_standort`, nur das Teamgerät (Ansicht Chefmonteur), nur solange die App offen und sichtbar ist;
 *  - nur an Arbeitstagen von Arbeitsbeginn bis Feierabend der Firma;
 *  - je Team nur der letzte Punkt, auf ~50 m gerundet; nach 15 Minuten veraltet.
 */
import { istArbeitstag } from './feiertage';
import { uhrzeit } from './zeiten';

/** Älter als das = veraltet: das Büro sieht den Punkt nicht mehr (die Datenbank gibt ihn auch nicht mehr heraus). */
export const VERALTET_MIN = 15;
/** Erst ab so viel Bewegung früher senden als der Herzschlag. */
export const BEWEGUNG_M = 50;
/** So oft schaut das Gerät nach (nur sichtbar, nur im Fenster) — akkuschonend: ungenauer Ort, höchstens 1 Min. alt. */
export const TAKT_MS = 60_000;
/** Spätestens so oft senden, auch ohne Bewegung — damit «vor X Min.» im Büro stimmt. */
export const HERZSCHLAG_MS = 120_000;
/** Ungenauer als das (Ortung nur über Funkzellen) — gar nicht senden, der Punkt wäre irreführend. */
export const ZU_UNGENAU_M = 1000;
/** Raster der Rundung in Grad — wie in der Datenbank (0067): 0.0005° ≈ 55 m Nord-Süd, 38 m Ost-West in Bern. */
export const RASTER_GRAD = 0.0005;
/** Feierabend, solange die Datenbank keinen kennt (0067 fehlt): wie die Vorgabe der Spalte. */
export const FEIERABEND_STANDARD = 18 * 60;
/** Erlaubter Feierabend (Prüfregel 0067): 15:00 bis 22:00. */
export const FEIERABEND_BEREICH = { min: 15 * 60, max: 22 * 60 } as const;

export interface Fenster { beginn: number; feierabend: number }
export interface Punkt { lat: number; lon: number }

const minuten = (d: Date) => d.getHours() * 60 + d.getMinutes();

/**
 * Darf das Teamgerät jetzt teilen? Nur an Arbeitstagen (Kanton Bern, ohne Wochenende und Feiertage) und von
 * Arbeitsbeginn bis eine Minute vor Feierabend — wie `standort_fenster_offen` in der Datenbank.
 */
export function imFenster(jetzt: Date, f: Fenster): boolean {
  if (!istArbeitstag(jetzt)) return false;
  const m = minuten(jetzt);
  return m >= f.beginn && m < f.feierabend;
}

/** Text fürs Teamgerät: «Arbeitszeit 7:00–18:00». */
export function fensterText(f: Fenster): string {
  return `${uhrzeit(f.beginn)}–${uhrzeit(f.feierabend)}`;
}

/** Auf das Raster runden (wie die Datenbank) — mehr Genauigkeit braucht «welche Baustelle» nicht. */
export function runden(p: Punkt): Punkt {
  const r = (x: number) => Math.round(Math.round(x / RASTER_GRAD) * RASTER_GRAD * 1e6) / 1e6;
  return { lat: r(p.lat), lon: r(p.lon) };
}

/** Genauigkeit in Metern auf 10 m, mindestens 10, höchstens 2000 (Prüfregel der Datenbank). */
export function genauRunden(m: number | null | undefined): number | null {
  if (m === null || m === undefined || !Number.isFinite(m)) return null;
  return Math.min(2000, Math.max(10, Math.round(m / 10) * 10));
}

/** Abstand zweier Punkte in Metern (Haversine). */
export function abstandM(a: Punkt, b: Punkt): number {
  const R = 6_371_000;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Senden? Beim ersten Mal ja, danach bei Bewegung über 50 m oder spätestens alle 2 Minuten (Herzschlag).
 * `letzter` = was zuletzt angekommen ist (gerundet) und wann.
 */
export function sollSenden(letzter: { punkt: Punkt; zeit: number } | null, neu: Punkt, jetzt: number): boolean {
  if (!letzter) return true;
  if (jetzt - letzter.zeit >= HERZSCHLAG_MS) return true;
  return abstandM(letzter.punkt, runden(neu)) > BEWEGUNG_M;
}

/** Ist ein Punkt veraltet (älter als 15 Minuten)? Ungültige Zeit = veraltet. Leicht vorgehende Uhren zählen als frisch. */
export function veraltet(zeit: string | number | Date, jetzt: number = Date.now(), grenzeMin = VERALTET_MIN): boolean {
  const t = new Date(zeit).getTime();
  if (!Number.isFinite(t)) return true;
  return jetzt - t > grenzeMin * 60_000;
}

/** «gerade eben», «vor 1 Min.», «vor 12 Min.» — für das Büro neben dem Punkt. */
export function vorText(zeit: string | number | Date, jetzt: number = Date.now()): string {
  const min = Math.floor((jetzt - new Date(zeit).getTime()) / 60_000);
  if (!Number.isFinite(min) || min < 1) return 'gerade eben';
  return `vor ${min} Min.`;
}

/** Gültiger Feierabend (Prüfregel 0067)? Sonst null. */
export function gueltigerFeierabend(x: unknown): number | null {
  return typeof x === 'number' && Number.isInteger(x) && x >= FEIERABEND_BEREICH.min && x <= FEIERABEND_BEREICH.max ? x : null;
}

/** Pause gilt bis zum Ende des Tages, an dem sie gesetzt wurde — am nächsten Morgen wird wieder geteilt. */
export function pauseGilt(pauseTag: string | null, heute: string): boolean {
  return pauseTag === heute;
}

/** Was das Teamgerät oben zeigt (ui/StandortTeilen.tsx). */
export type StandortZustand = 'warten' | 'fragen' | 'nein' | 'teilt' | 'pausiert' | 'blockiert' | 'ohne';

/**
 * Zustand der Anzeige: ohne Team oder ausserhalb der Arbeitszeit nichts; dann die Einwilligung (null = noch nie gefragt,
 * alles ausser «ja» = abgelehnt oder zurückgenommen), dann Gerät/Browser, dann Pause.
 */
export function standortZustand(z: { team: string | null; offen: boolean; einwilligung: string | null; ohneOrtung: boolean; blockiert: boolean; pausiert: boolean }): StandortZustand {
  if (!z.team || !z.offen) return 'warten';
  if (z.einwilligung === null) return 'fragen';
  if (z.einwilligung !== 'ja') return 'nein';
  if (z.ohneOrtung) return 'ohne';
  if (z.blockiert) return 'blockiert';
  return z.pausiert ? 'pausiert' : 'teilt';
}

/** Gerätespeicher (localStorage) — Schlüssel der Einwilligung und der Pause bis Tagesende. */
export const EINWILLIGUNG_KEY = 'standort-einwilligung-v1';
export const PAUSE_KEY = 'standort-pause';

/**
 * «Nicht mehr teilen» (E-14): die Einwilligung auf diesem Gerät zurücknehmen — nicht nur bis Tagesende wie die Pause.
 * Zuerst im Gerät (damit nichts mehr gesendet wird, auch ohne Netz), dann den Ort in der Datenbank sofort löschen
 * (`standort_pausieren`: kein Ort mehr, das Büro sieht «pausiert»). Danach bleibt die stille Zeile «Doch teilen».
 * Gibt einen Hinweis zurück, wenn das Löschen nicht ankam (ausserhalb der Arbeitszeit ist ohnehin nichts gespeichert).
 */
export async function einwilligungZuruecknehmen(
  schreib: (k: string, v: string | null) => void,
  team: string | null,
  pausieren: (team: string) => Promise<{ ok: true } | { ok: false; grund: string; text: string }>,
): Promise<string | null> {
  schreib(EINWILLIGUNG_KEY, 'nein');
  schreib(PAUSE_KEY, null);
  if (!team) return null;
  const r = await pausieren(team);
  if (r.ok || r.grund === 'zeit' || r.grund === 'aus') return null;
  return r.grund === 'netz' ? 'Kein Netz — das Büro sieht den letzten Ort noch höchstens 15 Minuten.' : r.text;
}

/** Standort, wie ihn das Büro liest (Tabelle `standort`, 0067). */
export interface TeamStandort { team_id: string; lat: number | null; lon: number | null; genau_m: number | null; pausiert: boolean; zeit: string }

/**
 * Was das Büro auf der Karte zeigt: nur frische Punkte (die Datenbank filtert auch — hier zusätzlich, weil die Seite
 * offen bleibt und ein Punkt während des Anschauens veraltet), pausierte Teams ohne Ort; sortiert nach Team.
 */
export function sichtbareStandorte<T extends TeamStandort>(liste: T[], jetzt: number, teamName: (id: string) => string | null): (T & { team: string })[] {
  return liste
    .filter((s) => s.pausiert || (s.lat !== null && s.lon !== null && !veraltet(s.zeit, jetzt)))
    .map((s) => ({ ...s, team: teamName(s.team_id) ?? '' }))
    .filter((s) => s.team !== '')
    .sort((a, b) => a.team.localeCompare(b.team, 'de', { numeric: true }));
}
