/**
 * Baustellen-Chat und Unterlagen (T-19, Migration 0066, Schalter `funk_chat`).
 *
 * Pro Baustelle ein Chat zwischen Büro und den Teams, die dort eingeplant sind oder waren (Chefmonteur, Teamgerät).
 * Monteure sehen ihn nicht (Entscheid T-19: der Chat ist die Leitung Büro ↔ Chefmonteur). Dazu «Unterlagen»: das Büro
 * legt Pläne und PDFs zur Baustelle ab, der Chefmonteur öffnet sie am Handy.
 *
 * Senden läuft über die Offline-Warteschlange (db.ts `enqueueChat`) — wie jede Meldung vom Teamgerät. Nichts wird
 * gelöscht (Regel #8): der Absender kann eine Nachricht innert 5 Minuten zurückziehen, der Inhalt bleibt als Beleg.
 *
 * Hier stehen die reinen Helfer (getestet) und das Laden; die Seite ist `seiten/Chat.tsx`.
 */
import { useEffect, useRef } from 'react';
import { supabase } from './supabase';
import { addTage, iso, kurz } from './datum';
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
  /** Die letzte Nachricht ist zurückgezogen */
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
/** «14:05» (Ortszeit des Geräts) */
export function uhr(zeit: string): string {
  const d = new Date(zeit);
  return `${d.getHours()}:${pad(d.getMinutes())}`;
}

const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** Trenner zwischen den Tagen: «Heute», «Gestern», «Mi 2.12.» */
export function tagText(zeit: string, jetzt: Date): string {
  const d = new Date(zeit);
  if (iso(d) === iso(jetzt)) return 'Heute';
  if (iso(d) === iso(addTage(jetzt, -1))) return 'Gestern';
  return `${TAGE[d.getDay()]} ${kurz(d)}`;
}

/** Zeit in der Liste: heute die Uhrzeit, gestern «gestern», sonst der Tag */
export function listenZeit(zeit: string, jetzt: Date): string {
  const d = new Date(zeit);
  if (iso(d) === iso(jetzt)) return uhr(zeit);
  if (iso(d) === iso(addTage(jetzt, -1))) return 'gestern';
  return `${TAGE[d.getDay()]} ${kurz(d)}`;
}

/** Nachrichten nach Tagen gruppiert, älteste oben, neueste unten (wie in jedem Chat). */
export function nachTagen(liste: ChatNachricht[], jetzt: Date): { tag: string; nachrichten: ChatNachricht[] }[] {
  const sortiert = [...liste].sort((a, b) => a.erstellt_am.localeCompare(b.erstellt_am) || a.id.localeCompare(b.id));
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

/** Server-Stand und wartende Nachrichten vom Gerät zusammen — eine Nachricht, die schon angekommen ist, zählt einmal. */
export function zusammenfuehren(server: ChatNachricht[], lokal: ChatNachricht[]): ChatNachricht[] {
  const da = new Set(server.map((n) => n.id));
  return [...server, ...lokal.filter((n) => !da.has(n.id))];
}

/** Schnellantworten für den Chefmonteur — ein Tipp statt Tippen auf der Baustelle (Handschuhe, Regen). */
export const SCHNELL_ANTWORTEN = ['Verstanden', 'Erledigt', 'Wir sind unterwegs', 'Bitte zurückrufen', 'Material fehlt'] as const;

/** Summe der Ungelesenen über alle Baustellen — für die Karte auf der Startseite. */
export function ungelesenSumme(liste: Pick<ChatZeile, 'ungelesen'>[]): number {
  return liste.reduce((s, z) => s + Math.max(0, z.ungelesen || 0), 0);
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
