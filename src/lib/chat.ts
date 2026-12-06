/**
 * Baustellen-Chat und Unterlagen (T-19, Migration 0066, Schalter `funk_chat`).
 *
 * Pro Baustelle ein Chat zwischen Büro und den Teams, die dort eingeplant sind oder waren (Chefmonteur, Teamgerät).
 * Monteure sehen ihn nicht (Entscheid T-19: der Chat ist die Leitung Büro ↔ Chefmonteur). Dazu «Unterlagen»: das Büro
 * legt Pläne und PDFs zur Baustelle ab, der Chefmonteur öffnet sie am Handy.
 *
 * Senden läuft über die Offline-Warteschlange (db.ts `enqueueChat`) — wie jede Meldung vom Teamgerät. Nichts wird
 * gelöscht (Regel #8): der Absender kann eine Nachricht innert 5 Minuten zurückziehen, der Inhalt bleibt als Beleg in der
 * Datenbank — in der App ist sie danach ganz weg (T-50).
 *
 * Hier stehen die reinen Helfer (getestet) und das Laden; die Seite ist `seiten/Chat.tsx`.
 */
import { useEffect, useRef } from 'react';
import { supabase } from './supabase';
import { addTage, ausIso, iso, kurz } from './datum';
import { besetzung } from './planung';
import { FUNKTION_BUERO } from './benutzername';
import { vorratLesen, vorratSchreiben } from './vorrat';

export type Seite = 'buero' | 'team';
export type NachrichtArt = 'text' | 'foto' | 'datei';

export interface ChatNachricht {
  id: string;
  baustelle_id: string;
  seite: Seite;
  team_id: string | null;
  team_name: string | null;
  absender_konto: string | null;
  absender_name: string | null;
  art: NachrichtArt;
  text: string | null;
  datei_pfad: string | null;
  datei_name: string | null;
  datei_typ: string | null;
  datei_groesse: number | null;
  geschrieben_am: string;
  erstellt_am: string;
  zurueckgezogen_am: string | null;
  /** Nur auf dem Gerät: wartet in der Warteschlange bzw. kommt nicht durch (Grund) */
  lokal?: { fehler?: string };
}

export interface Unterlage {
  id: string;
  baustelle_id: string;
  titel: string;
  datei_pfad: string;
  datei_name: string;
  datei_typ: string | null;
  datei_groesse: number;
  von_name: string | null;
  erstellt_am: string;
  ausgeblendet_am: string | null;
}

export interface ChatZeile {
  baustelle_id: string;
  konto_nr: string;
  bezeichnung: string | null;
  adresse: string | null;
  letzte_am: string | null;
  letzte_art: NachrichtArt | null;
  letzte_text: string | null;
  letzte_von: string | null;
  letzte_seite: Seite | null;
  /** Die letzte Nachricht ist zurückgezogen — seit 0073 immer false (die Vorschau zeigt die letzte nicht zurückgezogene);
   *  true kommt nur noch aus einem alten Vorrat oder vor dem Einspielen von 0073. */
  letzte_zurueck: boolean | null;
  ungelesen: number;
  nachrichten: number;
  unterlagen: number;
  eingeplant: boolean;
}

/** Wer schaut gerade: das Büro oder ein Team (Teamgerät/Chefmonteur). */
export type Ich = { seite: 'buero' } | { seite: 'team'; team: string };

// ── Dateien ──────────────────────────────────────────────────────────────────────────────────

/** Höchstens 20 MB je Datei (Pläne als PDF sind selten grösser; Fotos werden vorher verkleinert). Prüft auch die DB. */
export const MAX_BYTES = 20 * 1024 * 1024;

/** Was nie hochgeladen wird: ausführbare Dateien und Webseiten (könnten im Browser Code ausführen). */
const GESPERRT = /\.(exe|bat|cmd|com|msi|scr|ps1|sh|js|mjs|html?|xhtml|svg|php|jar|apk|vbs|lnk)$/i;

/** Endung in Kleinbuchstaben ohne Punkt, nur Buchstaben/Ziffern, höchstens 8 Zeichen — sonst «bin». */
export function endung(name: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : 'bin';
}

/** Ist das ein Bild, das als Foto gezeigt (und vorher verkleinert) werden kann? HEIC kann der Browser nicht zeichnen. */
export function istBild(typ: string | null | undefined, name = ''): boolean {
  const t = (typ ?? '').toLowerCase();
  if (/heic|heif/.test(t) || /\.(heic|heif)$/i.test(name)) return false;
  return t.startsWith('image/') || /\.(jpe?g|png|webp|gif)$/i.test(name);
}

/** Datei prüfen, bevor sie in die Warteschlange oder in den Speicher geht. */
export function dateiPruefen(d: { name: string; size: number; type?: string }): { ok: true; art: 'foto' | 'datei' } | { ok: false; fehler: string } {
  if (!d.size) return { ok: false, fehler: 'Die Datei ist leer.' };
  if (GESPERRT.test(d.name) || /html|javascript|svg/i.test(d.type ?? '')) return { ok: false, fehler: 'Diese Art Datei geht nicht — bitte als PDF oder Bild schicken.' };
  // Bilder werden verkleinert (foto.ts) — die Grenze gilt für alles andere
  if (istBild(d.type, d.name)) return { ok: true, art: 'foto' };
  if (d.size > MAX_BYTES) return { ok: false, fehler: `Zu gross (${groesseText(d.size)}) — höchstens 20 MB.` };
  return { ok: true, art: 'datei' };
}

/** «820 KB», «1.4 MB» */
export function groesseText(bytes: number | null | undefined): string {
  const b = bytes ?? 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.max(1, Math.round(b / 1024))} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

/** Speicherort einer Datei im Chat: baustellen/<baustelle>/chat/<nachricht>/<datei>.<endung> (die Regel in 0066 prüft das) */
export function chatPfad(baustelle: string, nachricht: string, dateiId: string, end: string): string {
  return `baustellen/${baustelle}/chat/${nachricht}/${dateiId}.${end}`;
}

/** Speicherort einer Unterlage: baustellen/<baustelle>/unterlagen/<id>.<endung> */
export function unterlagePfad(baustelle: string, id: string, end: string): string {
  return `baustellen/${baustelle}/unterlagen/${id}.${end}`;
}

/** Titel aus dem Dateinamen: ohne Endung, Trenner als Leerzeichen — «Plan_Ost-Fassade_v2.pdf» → «Plan Ost-Fassade v2». */
export function titelAusName(name: string): string {
  return name.replace(/\.[a-z0-9]{1,8}$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Unterlage';
}

// ── Anzeige ──────────────────────────────────────────────────────────────────────────────────

/** Gehört die Nachricht zur eigenen Seite (rechts, wie in jedem Chat)? Ein Team sieht andere Teams links. */
export function istEigene(n: Pick<ChatNachricht, 'seite' | 'team_id'>, ich: Ich): boolean {
  return ich.seite === 'buero' ? n.seite === 'buero' : n.seite === 'team' && n.team_id === ich.team;
}

/** Wer hat geschrieben: «Team 2 · Nuhi», «Erin Keller», «Büro». */
export function absenderText(n: Pick<ChatNachricht, 'seite' | 'team_name' | 'absender_name'>): string {
  const vorname = n.absender_name?.trim().split(/\s+/)[0] ?? null;
  if (n.seite === 'team') return [n.team_name ?? 'Team', vorname].filter(Boolean).join(' · ');
  return n.absender_name?.trim() || 'Büro';
}

/** Eine Zeile für Listen und Posteingang: Text, «Foto», «Plan_Ost.pdf» */
export function vorschauText(art: NachrichtArt | null, text: string | null, dateiName: string | null): string {
  if (art === 'foto') return text?.trim() ? `Foto · ${text.trim()}` : 'Foto';
  if (art === 'datei') return dateiName ?? 'Datei';
  return text?.trim() ?? '';
}

const pad = (n: number) => String(n).padStart(2, '0');
/** «07:12», «14:05» (Ortszeit des Geräts; zweistellig wie im Konzept B, T-22) */
export function uhr(zeit: string): string {
  const d = new Date(zeit);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** Trenner zwischen den Tagen: «Heute», «Gestern», «Mi 2.12.» */
export function tagText(zeit: string, jetzt: Date): string {
  const d = new Date(zeit);
  if (iso(d) === iso(jetzt)) return 'Heute';
  if (iso(d) === iso(addTage(jetzt, -1))) return 'Gestern';
  return `${TAGE[d.getDay()]} ${kurz(d)}`;
}

/** Zeit in der Liste: heute die Uhrzeit, gestern «Gestern», sonst der Tag */
export function listenZeit(zeit: string, jetzt: Date): string {
  const d = new Date(zeit);
  if (iso(d) === iso(jetzt)) return uhr(zeit);
  if (iso(d) === iso(addTage(jetzt, -1))) return 'Gestern';
  return `${TAGE[d.getDay()]} ${kurz(d)}`;
}

/**
 * Zurückgezogene Nachrichten sind im Verlauf ganz weg (T-50, Amir: «wenn man zurückzieht soll es weg sein») — für den
 * Absender und alle anderen, egal ob Text, Foto oder Datei. In der Datenbank bleibt die Zeile als Beleg (Regel #8).
 */
export function sichtbar<T extends Pick<ChatNachricht, 'zurueckgezogen_am'>>(liste: T[]): T[] {
  return liste.filter((n) => !n.zurueckgezogen_am);
}

/** Nachrichten nach Tagen gruppiert, älteste oben, neueste unten (wie in jedem Chat). Zurückgezogene fallen weg — ein
 *  Tag, an dem nur Zurückgezogenes stand, bekommt keinen Trenner. */
export function nachTagen(liste: ChatNachricht[], jetzt: Date): { tag: string; nachrichten: ChatNachricht[] }[] {
  const sortiert = sichtbar(liste).sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am) || a.id.localeCompare(b.id));
  const gruppen: { tag: string; nachrichten: ChatNachricht[] }[] = [];
  for (const n of sortiert) {
    const tag = tagText(n.erstellt_am, jetzt);
    const g = gruppen[gruppen.length - 1];
    if (g && g.tag === tag) g.nachrichten.push(n);
    else gruppen.push({ tag, nachrichten: [n] });
  }
  return gruppen;
}

/** Offline geschrieben und später angekommen: «geschrieben 7:40» zeigen, wenn mehr als 10 Minuten dazwischen liegen. */
export function spaeterGesendet(n: Pick<ChatNachricht, 'geschrieben_am' | 'erstellt_am'>): boolean {
  return new Date(n.erstellt_am).getTime() - new Date(n.geschrieben_am).getTime() > 10 * 60 * 1000;
}

export const ZURUECK_MS = 5 * 60 * 1000;
/** Kann diese Sitzung die Nachricht zurückziehen? Nur der Absender, nur in den ersten 5 Minuten, nicht offline. */
export function zurueckziehbar(n: ChatNachricht, konto: string | null, jetzt: Date): boolean {
  return !n.lokal && !n.zurueckgezogen_am && !!konto && n.absender_konto === konto
    && jetzt.getTime() - new Date(n.erstellt_am).getTime() < ZURUECK_MS;
}

/** Server-Stand und wartende Nachrichten vom Gerät zusammen — eine Nachricht, die schon angekommen ist, zählt einmal.
 *  Zurückgezogene fallen hier weg (T-50); auch die Kopie auf dem Gerät erscheint dann nicht mehr. */
export function zusammenfuehren(server: ChatNachricht[], lokal: ChatNachricht[]): ChatNachricht[] {
  const da = new Set(server.map((n) => n.id));
  return sichtbar([...server, ...lokal.filter((n) => !da.has(n.id))]);
}

/** Schnellantworten für den Chefmonteur — ein Tipp statt Tippen auf der Baustelle (Handschuhe, Regen). */
export const SCHNELL_ANTWORTEN = ['Verstanden', 'Erledigt', 'Wir sind unterwegs', 'Bitte zurückrufen', 'Material fehlt'] as const;

/** Schnellantworten für das Büro am Bildschirm (T-22) — kurze Bestätigungen ohne Tippen. */
export const SCHNELL_ANTWORTEN_BUERO = ['Verstanden', 'Danke', 'Bitte zurückrufen', 'Ich kläre das'] as const;

/** Summe der Ungelesenen über alle Baustellen — für die Karte auf der Startseite. */
export function ungelesenSumme(liste: Pick<ChatZeile, 'ungelesen'>[]): number {
  return liste.reduce((s, z) => s + Math.max(0, z.ungelesen || 0), 0);
}

// ── Liste: Gruppen, Filter, Suche (T-22) ─────────────────────────────────────────────────────

/** Filter-Pillen über der Liste: alle, nur mit Ungelesenem, nur heute eingeplante Baustellen. */
export type ListenFilter = 'alle' | 'ungelesen' | 'heute';

const zeitVon = (s: string | null) => (s ? Date.parse(s) || 0 : 0);

/** Passt die Zeile zur Suche (Konto-Nr., Bezeichnung, Adresse; Gross/Klein egal)? */
export function passtSuche(z: Pick<ChatZeile, 'konto_nr' | 'bezeichnung' | 'adresse'>, suche: string): boolean {
  const q = suche.trim().toLowerCase();
  if (!q) return true;
  return [z.konto_nr, z.bezeichnung, z.adresse].some((s) => (s ?? '').toLowerCase().includes(q));
}

/**
 * Liste in zwei Gruppen statt endlos «Noch keine Nachricht» (Amir 04.12.2026):
 *   aktiv — Baustellen mit Gespräch, neueste Nachricht zuoberst;
 *   ohne  — noch kein Gespräch (nur Name + Konto-Nr.), heute eingeplante zuerst, dann nach Konto-Nr.
 * Filter «ungelesen» lässt nur Gespräche mit Neuem, «heute» nur heute eingeplante Baustellen.
 */
export function listeGruppieren(liste: ChatZeile[], filter: ListenFilter = 'alle', suche = ''): { aktiv: ChatZeile[]; ohne: ChatZeile[] } {
  const passt = (z: ChatZeile) => passtSuche(z, suche)
    && (filter === 'alle' || (filter === 'ungelesen' ? z.ungelesen > 0 : z.eingeplant));
  const gefiltert = liste.filter(passt);
  const aktiv = gefiltert.filter((z) => !!z.letzte_am)
    .sort((a, b) => zeitVon(b.letzte_am) - zeitVon(a.letzte_am) || a.konto_nr.localeCompare(b.konto_nr));
  const ohne = gefiltert.filter((z) => !z.letzte_am)
    .sort((a, b) => Number(b.eingeplant) - Number(a.eingeplant) || a.konto_nr.localeCompare(b.konto_nr));
  return { aktiv, ohne };
}

/** Zahlen an den Filter-Pillen (wie Konzept B): ungelesene Nachrichten gesamt, heute eingeplante Baustellen. */
export function filterZahlen(liste: ChatZeile[]): { ungelesen: number; heute: number } {
  return { ungelesen: ungelesenSumme(liste), heute: liste.filter((z) => z.eingeplant).length };
}

/** «Noch kein Gespräch» gekürzt: so viele zeigen, dahinter «+ n weitere». Bei einer Suche nie kürzen. */
export function gekuerzt<T>(liste: T[], max: number, offen: boolean): { zeigen: T[]; weitere: number } {
  if (offen || liste.length <= max + 1) return { zeigen: liste, weitere: 0 };
  return { zeigen: liste.slice(0, max), weitere: liste.length - max };
}

/** Kürzel für den runden Platz vor der Baustelle: «Dachsanierung Kramgasse 41» → «DK», «Lagerhalle» → «LA». */
export function kuerzelVon(name: string | null | undefined, kontoNr = ''): string {
  const woerter = (name ?? '').split(/[\s,/()–-]+/).filter((w) => /^\p{L}/u.test(w));
  if (woerter.length >= 2) return (woerter[0][0] + woerter[1][0]).toUpperCase();
  if (woerter.length === 1) return woerter[0].slice(0, 2).toUpperCase();
  return kontoNr.slice(-2) || '?';
}

/** Feste Farbe je Baustelle (0–5), damit dieselbe Baustelle immer gleich aussieht. */
export function tonVon(schluessel: string): number {
  let h = 0;
  for (const c of schluessel) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 6;
}

/** Alle Fotos aus dem Verlauf für das Raster rechts — neueste zuerst, zurückgezogene nicht. */
export function fotosAus(liste: ChatNachricht[]): ChatNachricht[] {
  return liste.filter((n) => n.art === 'foto' && !n.zurueckgezogen_am && (n.datei_pfad || n.lokal))
    .sort((a, b) => b.erstellt_am.localeCompare(a.erstellt_am));
}

/** Chip im Kopf: «Heute: Team 2, Team 5» — null, wenn heute niemand eingeplant ist. */
export function heuteChip(liste: { team: string; heute: boolean }[]): string | null {
  const t = liste.filter((e) => e.heute).map((e) => e.team);
  return t.length ? `Heute: ${t.join(', ')}` : null;
}

// ── Teams auf der Baustelle (Infospalte, T-52) ───────────────────────────────────────────────
//
// Amir 06.12.2026: «rechts soll stehen, welches Team und wer im Team ist». Dieselbe Karte wie «Eingeplant», dazu die
// Namen — und sie steht auch da, wenn heute und morgen niemand eingeplant ist: nächster oder letzter Einsatz (±30 Tage
// wie `chat_uebersicht`), sonst «schreibt im Chat».

/** So weit schaut die Infospalte in der Planung zurück und voraus (wie `chat_uebersicht` für das Team). */
export const TEAMS_FENSTER_TAGE = 30;

export interface TeamEinsatz { team_id: string | null; von: string; bis: string; soll_leute: number | null }

export type TeamWann = 'jetzt' | 'bald' | 'zuletzt' | 'chat';

export interface BaustellenTeam {
  team_id: string;
  team: string;
  chef: string | null;
  wann: TeamWann;
  heute: boolean;
  morgen: boolean;
  /** bald: erster Tag des nächsten Einsatzes, zuletzt: letzter Tag — sonst null */
  datum: string | null;
  /** Der Tag, dessen Besetzung die Namen zeigen (heute, morgen, Beginn/Ende des Einsatzes) — null bei «chat» */
  tag: string | null;
  soll_leute: number | null;
  /** Chefmonteur zuerst; leer, wenn niemand bekannt ist */
  namen: { name: string; chef: boolean }[];
}

const RANG: Record<TeamWann, number> = { jetzt: 0, bald: 1, zuletzt: 2, chat: 3 };

/**
 * Einsätze der Baustelle (±30 Tage) und Teams, die im Chat geschrieben haben → je Team einmal, das Wichtigste zuerst:
 * heute/morgen eingeplant, dann nächster Einsatz (früheste zuerst), letzter Einsatz (jüngste zuerst), nur im Chat.
 * `namen` bleibt hier leer — die füllt `leuteEinsetzen`.
 */
export function teamsAus(
  einsaetze: TeamEinsatz[], chatTeams: { team_id: string; team: string }[],
  teams: Map<string, { team: string; chef: string | null }>, heute: string, morgen: string,
): BaustellenTeam[] {
  const je = new Map<string, BaustellenTeam>();
  const neu = (id: string, wann: TeamWann, rufname?: string): BaustellenTeam => ({
    team_id: id, team: teams.get(id)?.team ?? rufname ?? 'Team', chef: teams.get(id)?.chef ?? null,
    wann, heute: false, morgen: false, datum: null, tag: null, soll_leute: null, namen: [],
  });
  const proTeam = new Map<string, TeamEinsatz[]>();
  for (const e of einsaetze) if (e.team_id) proTeam.set(e.team_id, [...(proTeam.get(e.team_id) ?? []), e]);
  for (const [id, es] of proTeam) {
    const x = neu(id, 'jetzt');
    const jetzt = es.filter((e) => e.von <= morgen && e.bis >= heute);
    const bald = es.filter((e) => e.von > morgen).sort((a, b) => a.von.localeCompare(b.von))[0];
    const zuletzt = es.filter((e) => e.bis < heute).sort((a, b) => b.bis.localeCompare(a.bis))[0];
    if (jetzt.length) {
      x.heute = jetzt.some((e) => e.von <= heute);
      x.morgen = jetzt.some((e) => e.bis >= morgen);
      x.tag = x.heute ? heute : morgen;
      for (const e of jetzt) if (e.soll_leute != null) x.soll_leute = Math.max(x.soll_leute ?? 0, e.soll_leute);
    } else if (bald) {
      Object.assign(x, { wann: 'bald', datum: bald.von, tag: bald.von, soll_leute: bald.soll_leute });
    } else if (zuletzt) {
      Object.assign(x, { wann: 'zuletzt', datum: zuletzt.bis, tag: zuletzt.bis, soll_leute: zuletzt.soll_leute });
    } else continue;
    je.set(id, x);
  }
  for (const c of chatTeams) if (!je.has(c.team_id)) je.set(c.team_id, neu(c.team_id, 'chat', c.team));
  return [...je.values()].sort((a, b) =>
    RANG[a.wann] - RANG[b.wann]
    || Number(b.heute) - Number(a.heute)
    || (a.wann === 'bald' ? (a.datum ?? '').localeCompare(b.datum ?? '') : a.wann === 'zuletzt' ? (b.datum ?? '').localeCompare(a.datum ?? '') : 0)
    || a.team.localeCompare(b.team, 'de'));
}

/**
 * Wer an `tag` im Team ist — wie die Planung (`besetzung`): feste Mitglieder ohne die an dem Tag Versetzten, plus die
 * dorthin Eingeteilten (`einsatz_person`). Ohne Tag (nur Chat): die feste Besetzung. Chefmonteur zuerst.
 */
export function leuteEinsetzen(
  liste: BaustellenTeam[], fest: { team_id: string; id: string; name: string }[],
  versetzt: { datum: string; mitarbeiter_id: string; team_id: string; name: string | null }[],
  chefIds: Map<string, string | null>,
): BaustellenTeam[] {
  const basis = new Map<string, string[]>();
  const namen = new Map<string, string>();
  for (const f of fest) { basis.set(f.team_id, [...(basis.get(f.team_id) ?? []), f.id]); namen.set(f.id, f.name); }
  for (const v of versetzt) if (v.name && !namen.has(v.mitarbeiter_id)) namen.set(v.mitarbeiter_id, v.name);
  return liste.map((t) => {
    const ids = t.tag ? besetzung(basis, versetzt, t.tag).get(t.team_id)?.ids ?? [] : basis.get(t.team_id) ?? [];
    const chefId = chefIds.get(t.team_id) ?? null;
    const leute = [...new Set(ids)].filter((id) => namen.has(id))
      .map((id) => ({ name: namen.get(id) as string, chef: id === chefId }))
      .sort((a, b) => Number(b.chef) - Number(a.chef) || a.name.localeCompare(b.name, 'de'));
    return { ...t, namen: leute };
  });
}

/** «Heute und morgen», «Morgen», «ab Mo 7.12.», «zuletzt Fr 4.12.», «schreibt im Chat» */
export function teamWannText(t: BaustellenTeam): string {
  if (t.wann === 'jetzt') return t.heute && t.morgen ? 'Heute und morgen' : t.heute ? 'Heute' : 'Morgen';
  if (t.wann === 'chat' || !t.datum) return 'schreibt im Chat';
  const d = ausIso(t.datum);
  const tag = `${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][d.getDay()]} ${kurz(d)}`;
  return t.wann === 'bald' ? `ab ${tag}` : `zuletzt ${tag}`;
}

/** Zweite Zeile der Karte: «Heute und morgen · 3 Leute» — gezählt werden die Namen, sonst die Zahl laut Plan. */
export function teamText(t: BaustellenTeam): string {
  const wann = teamWannText(t);
  const n = t.namen.length || t.soll_leute || 0;
  if (n) return `${wann} · ${n} ${n === 1 ? 'Person' : 'Leute'}`;
  return t.chef ? `${wann} · ${t.chef}` : wann;
}

/** Dritte Zeile: «Francesco Gallo (Chef) · Kevin Keller · Ilir Ademi» — null, wenn niemand bekannt ist. */
export function teamNamenText(t: BaustellenTeam): string | null {
  if (!t.namen.length) return t.chef ? `${t.chef} (Chef)` : null;
  return t.namen.map((p) => (p.chef ? `${p.name} (Chef)` : p.name)).join(' · ');
}

/** Teams, die im Verlauf geschrieben haben (je Team einmal, zurückgezogene zählen nicht). */
export function chatTeamsAus(liste: ChatNachricht[]): { team_id: string; team: string }[] {
  const je = new Map<string, string>();
  for (const n of liste) if (n.seite === 'team' && n.team_id && !n.zurueckgezogen_am && !je.has(n.team_id)) je.set(n.team_id, n.team_name ?? 'Team');
  return [...je].map(([team_id, team]) => ({ team_id, team }));
}

/**
 * Teams der Baustelle mit ihren Leuten (Büro am Bildschirm). Liest nur, was die Planung auch liest (`jahresplan`,
 * `team`, `team_mitglied`, `einsatz_person`, `mitarbeiter`) — keine neue Migration. Ohne Netz: letzter Stand.
 */
export async function teamsLaden(baustelle: string, chatTeams: { team_id: string; team: string }[], jetzt = new Date()): Promise<BaustellenTeam[] | null> {
  const name = `teams:${baustelle}`;
  if (!supabase) return vorratLesen<BaustellenTeam[]>(name);
  const c = supabase;
  const heute = iso(jetzt);
  const morgen = iso(addTage(jetzt, 1));
  const p = await c.from('jahresplan').select('team_id,von,bis,soll_leute').eq('baustelle_id', baustelle)
    .lte('von', iso(addTage(jetzt, TEAMS_FENSTER_TAGE))).gte('bis', iso(addTage(jetzt, -TEAMS_FENSTER_TAGE))).limit(500);
  if (p.error) return vorratLesen<BaustellenTeam[]>(name);
  const einsaetze = (p.data ?? []) as TeamEinsatz[];
  const ids = [...new Set([...einsaetze.map((e) => e.team_id), ...chatTeams.map((x) => x.team_id)].filter((x): x is string => !!x))];
  if (!ids.length) { vorratSchreiben(name, []); return []; }
  const t = await c.from('team').select('id,bezeichnung,chefmonteur_id,chefmonteur:chefmonteur_id(name)').in('id', ids);
  const tz = (t.error ? [] : t.data ?? []) as unknown as { id: string; bezeichnung: string | null; chefmonteur_id: string | null; chefmonteur: { name: string | null } | null }[];
  const teams = new Map(tz.map((x) => [x.id, { team: x.bezeichnung ?? 'Team', chef: x.chefmonteur?.name ?? null }]));
  const chefIds = new Map(tz.map((x) => [x.id, x.chefmonteur_id]));
  const roh = teamsAus(einsaetze, chatTeams, teams, heute, morgen);
  const tage = [...new Set(roh.map((x) => x.tag).filter((x): x is string => !!x))];
  // Alle festen Mitglieder (nicht nur dieser Teams): sonst zählte, wer aus einem anderen Team versetzt ist, doppelt
  const [m, v] = await Promise.all([
    c.from('team_mitglied').select('team_id,mitarbeiter:mitarbeiter_id(id,name,aktiv,funktion)').is('bis', null),
    tage.length
      ? c.from('einsatz_person').select('datum,mitarbeiter_id,team_id,mitarbeiter:mitarbeiter_id(name)').in('datum', tage)
      : Promise.resolve({ data: [], error: null }),
  ]);
  const fest = ((m.error ? [] : m.data ?? []) as unknown as { team_id: string; mitarbeiter: { id: string; name: string; aktiv: boolean; funktion: string | null } | null }[])
    .filter((x) => x.mitarbeiter?.aktiv && x.mitarbeiter.funktion !== FUNKTION_BUERO)
    .map((x) => ({ team_id: x.team_id, id: x.mitarbeiter!.id, name: x.mitarbeiter!.name }));
  // einsatz_person fehlt (vor 0036) oder kein Recht: dann eben die feste Besetzung
  const versetzt = ((v.error ? [] : v.data ?? []) as unknown as { datum: string; mitarbeiter_id: string; team_id: string; mitarbeiter: { name: string | null } | null }[])
    .map((x) => ({ datum: x.datum, mitarbeiter_id: x.mitarbeiter_id, team_id: x.team_id, name: x.mitarbeiter?.name ?? null }));
  const liste = leuteEinsetzen(roh, fest, versetzt, chefIds);
  vorratSchreiben(name, liste);
  return liste;
}

/** Kurz für die Liste links: das erste Team, bei mehreren «Team 1 +1» — null ohne Team. */
export function teamKurz(liste: BaustellenTeam[]): string | null {
  if (!liste.length) return null;
  return liste.length > 1 ? `${liste[0].team} +${liste.length - 1}` : liste[0].team;
}

/** Einsätze und Team-Nachrichten mehrerer Baustellen → je Baustelle «Team 1» / «Team 1 +1» (dieselbe Reihenfolge wie rechts). */
export function listenTeamsAus(
  einsaetze: (TeamEinsatz & { baustelle_id: string })[], chat: { baustelle_id: string; team_id: string | null; team_name: string | null }[],
  teams: Map<string, { team: string; chef: string | null }>, heute: string, morgen: string,
): Record<string, string> {
  const ein = new Map<string, TeamEinsatz[]>();
  for (const e of einsaetze) ein.set(e.baustelle_id, [...(ein.get(e.baustelle_id) ?? []), e]);
  const ch = new Map<string, Map<string, string>>();
  for (const n of chat) {
    if (!n.team_id) continue;
    const m = ch.get(n.baustelle_id) ?? new Map<string, string>();
    if (!m.has(n.team_id)) m.set(n.team_id, n.team_name ?? 'Team');
    ch.set(n.baustelle_id, m);
  }
  const out: Record<string, string> = {};
  for (const b of new Set([...ein.keys(), ...ch.keys()])) {
    const chatTeams = [...(ch.get(b) ?? [])].map(([team_id, team]) => ({ team_id, team }));
    const k = teamKurz(teamsAus(ein.get(b) ?? [], chatTeams, teams, heute, morgen));
    if (k) out[b] = k;
  }
  return out;
}

/**
 * Teams je Baustelle für die Liste links (Büro, T-52). Clientseitig aus `jahresplan` (±30 Tage) und den
 * Team-Nachrichten — `chat_uebersicht` bleibt, wie sie ist. Ohne Netz: letzter Stand.
 */
export async function listenTeamsLaden(baustellen: string[], mitChat: string[], jetzt = new Date()): Promise<Record<string, string> | null> {
  const name = 'chatliste:teams';
  if (!supabase || !baustellen.length) return vorratLesen<Record<string, string>>(name);
  const c = supabase;
  const stuecke = <T,>(a: T[]) => Array.from({ length: Math.ceil(a.length / 80) }, (_, i) => a.slice(i * 80, i * 80 + 80));
  const von = iso(addTage(jetzt, -TEAMS_FENSTER_TAGE));
  const bis = iso(addTage(jetzt, TEAMS_FENSTER_TAGE));
  const [p, n] = await Promise.all([
    Promise.all(stuecke(baustellen).map((ids) => c.from('jahresplan')
      .select('baustelle_id,team_id,von,bis,soll_leute,team:team_id(bezeichnung)').in('baustelle_id', ids).lte('von', bis).gte('bis', von).limit(2000))),
    Promise.all(stuecke(mitChat).map((ids) => c.from('chat_nachricht')
      .select('baustelle_id,team_id,team_name').eq('seite', 'team').is('zurueckgezogen_am', null).in('baustelle_id', ids)
      .order('erstellt_am', { ascending: false }).limit(2000))),
  ]);
  if (p.some((r) => r.error)) return vorratLesen<Record<string, string>>(name);
  const einsaetze = p.flatMap((r) => (r.data ?? []) as unknown as (TeamEinsatz & { baustelle_id: string; team: { bezeichnung: string | null } | null })[]);
  const chat = n.flatMap((r) => (r.error ? [] : r.data ?? []) as { baustelle_id: string; team_id: string | null; team_name: string | null }[]);
  const teams = new Map<string, { team: string; chef: string | null }>();
  for (const e of einsaetze) if (e.team_id && e.team?.bezeichnung) teams.set(e.team_id, { team: e.team.bezeichnung, chef: null });
  const out = listenTeamsAus(einsaetze, chat, teams, iso(jetzt), iso(addTage(jetzt, 1)));
  vorratSchreiben(name, out);
  return out;
}

// ── Laden ────────────────────────────────────────────────────────────────────────────────────

const SPALTEN = 'id,baustelle_id,seite,team_id,team_name,absender_konto,absender_name,art,text,datei_pfad,datei_name,datei_typ,datei_groesse,geschrieben_am,erstellt_am,zurueckgezogen_am';
const SPALTEN_U = 'id,baustelle_id,titel,datei_pfad,datei_name,datei_typ,datei_groesse,von_name,erstellt_am,ausgeblendet_am';

/** Liste der Chats (Büro: p_team null, Team: seine Baustellen). Ohne Netz: letzter Stand. */
export async function uebersichtLaden(team: string | null): Promise<{ liste: ChatZeile[]; offline: boolean; fehler: string | null }> {
  const name = `chatliste:${team ?? 'buero'}`;
  if (!supabase) return { liste: vorratLesen<ChatZeile[]>(name) ?? [], offline: true, fehler: null };
  const { data, error } = await supabase.rpc('chat_uebersicht', { p_team: team });
  if (error) {
    const v = vorratLesen<ChatZeile[]>(name);
    return { liste: v ?? [], offline: !!v, fehler: error.message };
  }
  const liste = (data ?? []) as ChatZeile[];
  vorratSchreiben(name, liste);
  return { liste, offline: false, fehler: null };
}

/** Die letzten `anzahl` Nachrichten einer Baustelle (neueste zuletzt). Ohne Netz: letzter Stand. */
export async function nachrichtenLaden(baustelle: string, anzahl = 200): Promise<{ liste: ChatNachricht[]; offline: boolean; fehler: string | null; mehr: boolean }> {
  const name = `chat:${baustelle}`;
  if (!supabase) return { liste: vorratLesen<ChatNachricht[]>(name) ?? [], offline: true, fehler: null, mehr: false };
  const { data, error } = await supabase.from('chat_nachricht').select(SPALTEN).eq('baustelle_id', baustelle)
    .order('erstellt_am', { ascending: false }).order('id', { ascending: false }).limit(anzahl + 1);
  if (error) {
    const v = vorratLesen<ChatNachricht[]>(name);
    return { liste: v ?? [], offline: !!v, fehler: error.message, mehr: false };
  }
  const zeilen = (data ?? []) as ChatNachricht[];
  const liste = zeilen.slice(0, anzahl).reverse();
  vorratSchreiben(name, liste.slice(-100));
  return { liste, offline: false, fehler: null, mehr: zeilen.length > anzahl };
}

export async function unterlagenLaden(baustelle: string): Promise<{ liste: Unterlage[]; offline: boolean; fehler: string | null }> {
  const name = `unterlagen:${baustelle}`;
  if (!supabase) return { liste: vorratLesen<Unterlage[]>(name) ?? [], offline: true, fehler: null };
  const { data, error } = await supabase.from('baustelle_unterlage').select(SPALTEN_U).eq('baustelle_id', baustelle).order('erstellt_am', { ascending: false }).limit(500);
  if (error) {
    const v = vorratLesen<Unterlage[]>(name);
    return { liste: v ?? [], offline: !!v, fehler: error.message };
  }
  const liste = (data ?? []) as Unterlage[];
  vorratSchreiben(name, liste);
  return { liste, offline: false, fehler: null };
}

/** Gelesen bis jetzt (und die Chat-Einträge im Posteingang) — still, ein Fehler ändert nichts am Bildschirm. */
export async function gelesenSetzen(baustelle: string, team: string | null): Promise<void> {
  if (!supabase || !navigator.onLine) return;
  await supabase.rpc('chat_gelesen_setzen', { p_baustelle: baustelle, p_team: team }).then(() => undefined, () => undefined);
}

/** Zurückziehen (nur Absender, 5 Minuten). Gibt einen Satz zurück, wenn es nicht ging. */
export async function zurueckziehen(id: string): Promise<string | null> {
  if (!supabase) return 'Keine Verbindung.';
  const { error } = await supabase.rpc('chat_zurueckziehen', { p_id: id });
  if (!error) return null;
  if (error.code === 'RPC11') return 'Zurückziehen geht nur in den ersten 5 Minuten.';
  return /Failed to fetch|NetworkError|Load failed/i.test(error.message) ? 'Keine Verbindung — später nochmals.' : error.message;
}

/** Datei aus dem Speicher öffnen: signierter Link, 10 Minuten gültig. */
export async function dateiLink(pfad: string, herunterladen?: string): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.storage.from('anhaenge').createSignedUrl(pfad, 600, herunterladen ? { download: herunterladen } : undefined);
  return data?.signedUrl ?? null;
}

/** Vorschaubilder für viele Fotos auf einmal (ein Aufruf). */
export async function bildLinks(pfade: string[]): Promise<Record<string, string>> {
  if (!supabase || pfade.length === 0) return {};
  const { data } = await supabase.storage.from('anhaenge').createSignedUrls(pfade, 600);
  const aus: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) aus[d.path] = d.signedUrl;
  return aus;
}

/**
 * Unterlage ablegen (nur Büro). Braucht Netz — das Büro sitzt am PC; ohne Netz sagt die Seite es gleich.
 * Erst die Datei (eigener Name, nie überschreiben), dann die Zeile. Scheitert die Zeile, bleibt nur eine unbenutzte Datei.
 */
export async function unterlageAblegen(baustelle: string, datei: File, titel: string): Promise<string | null> {
  if (!supabase) return 'Keine Verbindung.';
  const p = dateiPruefen(datei);
  if (!p.ok) return p.fehler;
  if (datei.size > MAX_BYTES) return `Zu gross (${groesseText(datei.size)}) — höchstens 20 MB.`;
  const id = crypto.randomUUID();
  const pfad = unterlagePfad(baustelle, id, endung(datei.name));
  const { error: e1 } = await supabase.storage.from('anhaenge').upload(pfad, datei, { upsert: false, contentType: datei.type || 'application/octet-stream' });
  if (e1) return 'Hochladen ging nicht: ' + e1.message;
  const { error: e2 } = await supabase.from('baustelle_unterlage').insert({
    id, baustelle_id: baustelle, titel: titel.trim() || titelAusName(datei.name), datei_pfad: pfad,
    datei_name: datei.name.slice(0, 200), datei_typ: datei.type || null, datei_groesse: datei.size,
  });
  if (e2) return e2.code === 'RPC10' ? 'Der Baustellen-Chat ist für diese Firma nicht eingeschaltet.' : 'Speichern ging nicht: ' + e2.message;
  return null;
}

/** Unterlage aus- oder wieder einblenden (Büro). Gelöscht wird nie. */
export async function unterlageAusblenden(id: string, aus: boolean): Promise<string | null> {
  if (!supabase) return 'Keine Verbindung.';
  const { error } = await supabase.from('baustelle_unterlage').update({ ausgeblendet_am: aus ? new Date().toISOString() : null }).eq('id', id);
  return error ? error.message : null;
}

// ── Live (0055) ──────────────────────────────────────────────────────────────────────────────

let kanalNr = 0;

/**
 * Neu laden, sobald im Chat (oder bei den Unterlagen) etwas dazukommt — live über Supabase Realtime, sonst jede
 * Minute und beim Zurückholen der App. `baustelle` = nur diese Baustelle, null = alle sichtbaren (Liste).
 * Eigener Kanal statt `useAuffrischen`: dort würde jede Chat-Nachricht alle Büroseiten neu laden.
 */
export function useChatLive(baustelle: string | null, laden: () => unknown): void {
  const ref = useRef(laden);
  useEffect(() => { ref.current = laden; });
  useEffect(() => {
    let uhr: ReturnType<typeof setTimeout> | null = null;
    const los = () => {
      if (document.visibilityState !== 'visible') return;
      if (uhr) clearTimeout(uhr);
      uhr = setTimeout(() => { uhr = null; void ref.current(); }, 300);
    };
    const sichtbar = () => { if (document.visibilityState === 'visible') los(); };
    document.addEventListener('visibilitychange', sichtbar);
    window.addEventListener('online', los);
    const takt = window.setInterval(los, 60 * 1000);
    const client = supabase;
    let kanal: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (client) {
      const filter = baustelle ? `baustelle_id=eq.${baustelle}` : undefined;
      kanal = client.channel(`chat-${++kanalNr}`);
      for (const table of ['chat_nachricht', 'baustelle_unterlage']) {
        kanal.on('postgres_changes', { event: '*', schema: 'public', table, ...(filter ? { filter } : {}) }, los);
      }
      kanal.subscribe();
    }
    return () => {
      document.removeEventListener('visibilitychange', sichtbar);
      window.removeEventListener('online', los);
      window.clearInterval(takt);
      if (uhr) clearTimeout(uhr);
      if (client && kanal) void client.removeChannel(kanal);
    };
  }, [baustelle]);
}
