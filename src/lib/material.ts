/**
 * Materialliste (T-17, Migration 0064) — Zusatzfunktion `funk_material` (0061).
 *
 * Der Chefmonteur meldet pro Baustelle, was er heute oder am nächsten Arbeitstag vom Lager braucht: Positionen als Text,
 * Menge freiwillig, Schnellauswahl aus den Favoriten der Firma. Mehrere Listen am Tag, änderbar, bis das Lager
 * abgehakt hat. Der Lagerist (eigene Rolle) und das Büro sehen die Listen und haken ab.
 *
 * Schreiben des Chefmonteurs geht wie jede Erfassung über die Warteschlange (db.ts, Regel #4/#5): die ganze Liste als
 * eine Fassung, die Datenbank übernimmt sie in einer Transaktion (`materialliste_speichern`). Abhaken (Lager, Büro)
 * geht direkt — dort ist jemand am PC oder im Lager mit Netz, und das Team soll den Stand sofort sehen.
 *
 * Hier: reine Rechnerei (mit Tests) und das Laden/Schreiben. Die Seiten stehen in `seiten/Material.tsx`.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ausIso, iso } from './datum';
import { istArbeitstag, naechsterArbeitstag } from './feiertage';

// ── Typen ────────────────────────────────────────────────────────────────────────────────────

export interface MaterialPosition {
  id: string;
  bezeichnung: string;
  menge: string | null;
  erledigt: boolean;
  erledigt_am?: string | null;
  reihenfolge?: number;
}

export interface MaterialBaustelle { id: string; konto_nr: string; bezeichnung: string | null; strasse?: string | null; plz?: string | null; ort?: string | null }

export interface Materialliste {
  id: string;
  baustelle_id: string;
  team_id: string | null;
  tag: string;
  bemerkung: string | null;
  erstellt_von_name?: string | null;
  erstellt_am?: string;
  geaendert_am?: string;
  erledigt_am: string | null;
  erledigt_von?: string | null;
  baustelle: MaterialBaustelle | null;
  team: { bezeichnung: string } | null;
  positionen: MaterialPosition[];
  /** Nur auf dem Gerät: liegt in der Warteschlange und ist noch nicht beim Server. */
  lokal?: boolean;
}

/** Was die Warteschlange schickt — genau das, was `materialliste_speichern` erwartet. */
export interface ListeFassung {
  id: string;
  baustelle_id: string;
  team_id: string | null;
  tag: string;
  bemerkung: string | null;
  positionen: { id: string; bezeichnung: string; menge: string | null }[];
  /** Nur Demo: Name des Chefmonteurs (die Datenbank nimmt ihn nur in der Demo-Firma an). */
  erstellt_von_name?: string;
}

export interface Favorit { id: string; bezeichnung: string; reihenfolge: number }

// ── Grenzen (gleich wie 0064) ────────────────────────────────────────────────────────────────

export const MAX_BEZEICHNUNG = 120;
export const MAX_MENGE = 20;
export const MAX_POSITIONEN = 80;
export const MAX_BEMERKUNG = 300;
export const MAX_FAVORIT = 80;

// ── Tage ─────────────────────────────────────────────────────────────────────────────────────

const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

/** «Di 5.12.» */
export function tagKurz(isoTag: string): string {
  const d = ausIso(isoTag);
  return `${WT[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
}

/**
 * Für welchen Tag meldet der Chefmonteur? Heute (nur an Arbeitstagen — am Samstag gibt es nichts zu holen) und der
 * nächste Arbeitstag. Am Freitag heisst der zweite «Montag», sonst «Morgen».
 */
export function tagWahl(heute: Date): { tag: string; wort: string }[] {
  const h = iso(heute);
  const n = naechsterArbeitstag(heute);
  const morgen = iso(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + 1, 12));
  const naechster = { tag: iso(n), wort: iso(n) === morgen ? 'Morgen' : WT_LANG[n.getDay()] };
  return istArbeitstag(heute) ? [{ tag: h, wort: 'Heute' }, naechster] : [naechster];
}

/** «heute», «morgen», sonst «Di 5.12.» — für Überschriften und den Text zum Teilen. */
export function tagWort(isoTag: string, heute: Date): string {
  const h = iso(heute);
  const m = iso(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + 1, 12));
  const g = iso(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - 1, 12));
  if (isoTag === h) return 'Heute';
  if (isoTag === m) return 'Morgen';
  if (isoTag === g) return 'Gestern';
  return tagKurz(isoTag);
}

// ── Positionen ───────────────────────────────────────────────────────────────────────────────

/** Leerraum zusammenfassen, Länge begrenzen. */
export function textBereinigen(s: string, max: number): string {
  return s.replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Entwurf → Fassung für den Server: leere Zeilen weg, Text und Menge bereinigt, höchstens 80. Gibt null zurück, wenn
 * nichts übrig bleibt.
 */
export function positionenBereinigen(p: { id: string; bezeichnung: string; menge: string | null }[]): ListeFassung['positionen'] | null {
  const aus = p
    .map((x) => ({ id: x.id, bezeichnung: textBereinigen(x.bezeichnung, MAX_BEZEICHNUNG), menge: textBereinigen(x.menge ?? '', MAX_MENGE) || null }))
    .filter((x) => x.bezeichnung.length > 0)
    .slice(0, MAX_POSITIONEN);
  return aus.length > 0 ? aus : null;
}

/**
 * Favorit antippen: steht er schon in der Liste (ohne Gross/klein), nichts doppelt anlegen, sondern seine Position
 * zurückgeben — die Seite setzt den Cursor in die Menge. Sonst neue Position hinten.
 */
export function favoritEinfuegen<T extends { id: string; bezeichnung: string; menge: string | null }>(
  liste: T[], bezeichnung: string, neueId: () => string,
): { liste: (T | { id: string; bezeichnung: string; menge: string | null; erledigt: boolean })[]; id: string; neu: boolean } {
  const schluessel = textBereinigen(bezeichnung, MAX_BEZEICHNUNG).toLocaleLowerCase('de-CH');
  const da = liste.find((x) => textBereinigen(x.bezeichnung, MAX_BEZEICHNUNG).toLocaleLowerCase('de-CH') === schluessel);
  if (da) return { liste, id: da.id, neu: false };
  const id = neueId();
  return { liste: [...liste, { id, bezeichnung: textBereinigen(bezeichnung, MAX_BEZEICHNUNG), menge: null, erledigt: false }], id, neu: true };
}

/** «20 × Rahmen 2.0 m» oder nur «Rahmen 2.0 m». Eine Menge nur aus Ziffern bekommt «×», sonst steht sie wie getippt. */
export function positionText(p: Pick<MaterialPosition, 'bezeichnung' | 'menge'>): string {
  const m = (p.menge ?? '').trim();
  if (!m) return p.bezeichnung;
  return /^\d+([.,]\d+)?$/.test(m) ? `${m} × ${p.bezeichnung}` : `${m} ${p.bezeichnung}`;
}

/** Wie viele Positionen sind abgehakt? */
export function fortschritt(l: Pick<Materialliste, 'positionen'>): { erledigt: number; total: number } {
  return { erledigt: l.positionen.filter((p) => p.erledigt).length, total: l.positionen.length };
}

/** Darf der Chefmonteur die Liste noch ändern? Bis das Lager etwas davon abgehakt hat. */
export function aenderbar(l: Pick<Materialliste, 'erledigt_am' | 'positionen'>): boolean {
  return !l.erledigt_am;
}
/** Zurückziehen nur, solange nichts abgehakt ist. */
export function zurueckziehbar(l: Pick<Materialliste, 'erledigt_am' | 'positionen'>): boolean {
  return !l.erledigt_am && !l.positionen.some((p) => p.erledigt);
}

/** Stand in einem Wort: offen / angefangen / erledigt. */
export function stand(l: Pick<Materialliste, 'erledigt_am' | 'positionen'>): 'offen' | 'angefangen' | 'erledigt' {
  if (l.erledigt_am) return 'erledigt';
  return l.positionen.some((p) => p.erledigt) ? 'angefangen' : 'offen';
}

// ── Lager: nach Tag und Baustelle ────────────────────────────────────────────────────────────

export interface TagGruppe { tag: string; baustellen: { baustelle: MaterialBaustelle | null; baustelle_id: string; listen: Materialliste[] }[] }

/**
 * Listen nach Tag (offen: früheste zuerst — was heute raus muss, steht oben; erledigt: neueste zuerst), darin nach
 * Konto-Nr., darin nach Eingang.
 */
export function nachTagUndBaustelle(listen: Materialliste[], richtung: 'auf' | 'ab' = 'auf'): TagGruppe[] {
  const tage = new Map<string, Map<string, Materialliste[]>>();
  for (const l of listen) {
    const t = tage.get(l.tag) ?? new Map<string, Materialliste[]>();
    const b = t.get(l.baustelle_id) ?? [];
    b.push(l);
    t.set(l.baustelle_id, b);
    tage.set(l.tag, t);
  }
  const sortTage = [...tage.keys()].sort((a, b) => (richtung === 'auf' ? a.localeCompare(b) : b.localeCompare(a)));
  return sortTage.map((tag) => ({
    tag,
    baustellen: [...tage.get(tag)!.entries()]
      .map(([baustelle_id, ls]) => ({
        baustelle_id,
        baustelle: ls[0].baustelle,
        listen: [...ls].sort((a, b) => (a.erstellt_am ?? '').localeCompare(b.erstellt_am ?? '')),
      }))
      .sort((a, b) => (a.baustelle?.konto_nr ?? '').localeCompare(b.baustelle?.konto_nr ?? '', 'de', { numeric: true })),
  }));
}

// ── Teilen ───────────────────────────────────────────────────────────────────────────────────

/** Adresse der Baustelle in einer Zeile: «Musterstrasse 5, 3000 Bern». */
export function adresseZeile(b: MaterialBaustelle | null): string {
  if (!b) return '';
  const ort = [b.plz, b.ort].filter(Boolean).join(' ');
  return [b.strasse, ort].filter((x) => x && x.trim()).join(', ');
}

/**
 * Text für Mail und WhatsApp — deutsch, wie gespeichert (die Oberfläche kann albanisch sein, der Text geht ans Lager).
 *   Material für Di 5.12. — Team 3
 *   903673 Fassade Monbijoustrasse
 *   Monbijoustrasse 55, 3007 Bern
 *
 *   ☐ 20 × Rahmen 2.0 m
 *   ☑ Bordbretter
 */
export function teilenText(l: Materialliste): string {
  const kopf = `Material für ${tagKurz(l.tag)}${l.team?.bezeichnung ? ` — ${l.team.bezeichnung}` : ''}`;
  const bau = l.baustelle ? `${l.baustelle.konto_nr} ${l.baustelle.bezeichnung ?? ''}`.trim() : '';
  const adr = adresseZeile(l.baustelle);
  const zeilen = l.positionen.map((p) => `${p.erledigt ? '☑' : '☐'} ${positionText(p)}`);
  return [kopf, bau, adr, '', ...zeilen, ...(l.bemerkung ? ['', `Bemerkung: ${l.bemerkung}`] : [])]
    .filter((z, i, a) => z !== '' || (i > 0 && a[i - 1] !== ''))
    .join('\n')
    .trim();
}

export function betreff(l: Materialliste): string {
  return `Material ${tagKurz(l.tag)} — ${l.baustelle?.konto_nr ?? ''} ${l.baustelle?.bezeichnung ?? ''}`.replace(/\s+/g, ' ').trim();
}

export function mailLink(l: Materialliste): string {
  return `mailto:?subject=${encodeURIComponent(betreff(l))}&body=${encodeURIComponent(teilenText(l))}`;
}

export function whatsappLink(l: Materialliste): string {
  return `https://wa.me/?text=${encodeURIComponent(teilenText(l))}`;
}

// ── Favoriten ────────────────────────────────────────────────────────────────────────────────

/** Reihenfolge wie gepflegt; gleiche Nummer alphabetisch. */
export function favoritenSortieren<T extends Pick<Favorit, 'bezeichnung' | 'reihenfolge'>>(f: T[]): T[] {
  return [...f].sort((a, b) => a.reihenfolge - b.reihenfolge || a.bezeichnung.localeCompare(b.bezeichnung, 'de'));
}

/** Alphabetisch neu nummerieren (Knopf «A–Z» in der Verwaltung). */
export function alphabetisch<T extends Pick<Favorit, 'id' | 'bezeichnung'>>(f: T[]): { id: string; reihenfolge: number }[] {
  return [...f].sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de')).map((x, i) => ({ id: x.id, reihenfolge: (i + 1) * 10 }));
}

/** Einen Eintrag eins nach oben/unten schieben; gibt die neue Nummerierung aller zurück. */
export function verschieben<T extends Pick<Favorit, 'id'>>(f: T[], id: string, richtung: -1 | 1): { id: string; reihenfolge: number }[] {
  const a = [...f];
  const i = a.findIndex((x) => x.id === id);
  const j = i + richtung;
  if (i < 0 || j < 0 || j >= a.length) return a.map((x, k) => ({ id: x.id, reihenfolge: (k + 1) * 10 }));
  [a[i], a[j]] = [a[j], a[i]];
  return a.map((x, k) => ({ id: x.id, reihenfolge: (k + 1) * 10 }));
}

// ── Fehler ───────────────────────────────────────────────────────────────────────────────────

/** Datenbankfehler in einem Satz für den Bildschirm. `endgueltig`: kommt nie durch, nicht nochmals versuchen. */
export function fehlerDeuten(e: { code?: string; message: string }): { text: string; endgueltig: boolean } {
  if (e.code === 'RPM01') return { text: 'Das Lager hat schon mit dieser Liste angefangen — die Änderung ist nicht übernommen.', endgueltig: true };
  if (e.code === '23503') return { text: 'Diese Baustelle gibt es auf dem Server nicht mehr — bitte Büro anrufen.', endgueltig: true };
  if (e.code === '22023') return { text: e.message, endgueltig: true };
  if (e.code === '42501' && /nicht eingeschaltet/.test(e.message)) return { text: 'Die Materialliste ist für eure Firma nicht eingeschaltet.', endgueltig: true };
  if (e.code === 'PGRST202' || /materialliste_speichern|function .* does not exist|schema cache/i.test(e.message)) {
    return { text: 'Die Datenbank kennt die Materialliste noch nicht (Migration 0064). Die Liste bleibt auf dem Gerät.', endgueltig: false };
  }
  if (e.code === '42501') return { text: 'Keine Berechtigung — bitte neu anmelden.', endgueltig: false };
  return { text: e.message, endgueltig: false };
}

// ── Laden und Schreiben ──────────────────────────────────────────────────────────────────────

const AUSWAHL = 'id,baustelle_id,team_id,tag,bemerkung,erstellt_von_name,erstellt_am,geaendert_am,erledigt_am,erledigt_von,'
  + 'baustelle:baustelle_id(id,konto_nr,bezeichnung,strasse,plz,ort),team:team_id(bezeichnung),'
  + 'positionen:materialposition(id,bezeichnung,menge,erledigt,erledigt_am,reihenfolge)';

function ordnen(l: Materialliste): Materialliste {
  return { ...l, positionen: [...(l.positionen ?? [])].sort((a, b) => (a.reihenfolge ?? 0) - (b.reihenfolge ?? 0)) };
}

/**
 * Listen ab `von` (ISO-Tag), wahlweise nur eines Teams. Erledigte nur der letzten Tage (`erledigtAb`), damit das Lager
 * nicht durch Wochen alter Listen blättert. Gibt höchstens 500 Listen zurück (ein Betrieb mit 20 Teams hat am Tag ~40).
 */
export async function listenLaden(client: SupabaseClient, opts: { von: string; teamId?: string | null }): Promise<Materialliste[]> {
  let q = client.from('materialliste').select(AUSWAHL).gte('tag', opts.von);
  if (opts.teamId) q = q.eq('team_id', opts.teamId);
  const { data, error } = await q.order('tag', { ascending: true }).order('erstellt_am', { ascending: true }).limit(500);
  if (error) throw error;
  return ((data ?? []) as unknown as Materialliste[]).map(ordnen);
}

export async function favoritenLaden(client: SupabaseClient): Promise<Favorit[]> {
  const { data, error } = await client.from('material_favorit').select('id,bezeichnung,reihenfolge');
  if (error) throw error;
  return favoritenSortieren((data ?? []) as Favorit[]);
}

/** Abhaken (Lager, Büro): eine Position oder mit `positionId` null die ganze Liste. Gibt `erledigt_am` der Liste zurück. */
export async function abhaken(client: SupabaseClient, listeId: string, positionId: string | null, erledigt: boolean): Promise<string | null> {
  const { data, error } = await client.rpc('material_abhaken', { p_liste: listeId, p_position: positionId, p_erledigt: erledigt });
  if (error) throw new Error(fehlerDeuten(error).text);
  return (data as string | null) ?? null;
}

/**
 * Den Stand nach dem Abhaken schon am Bildschirm zeigen, bevor der Server antwortet — wie `material_abhaken` rechnet.
 */
export function abhakenLokal(l: Materialliste, positionId: string | null, erledigt: boolean, jetzt = new Date().toISOString()): Materialliste {
  const positionen = l.positionen.map((p) =>
    positionId === null || p.id === positionId ? { ...p, erledigt, erledigt_am: erledigt ? (p.erledigt_am ?? jetzt) : null } : p,
  );
  const alle = positionen.length > 0 && positionen.every((p) => p.erledigt);
  return { ...l, positionen, erledigt_am: alle ? (l.erledigt_am ?? jetzt) : null };
}

/** Eine Fassung aus der Warteschlange über eine geladene Liste legen (oder neu anzeigen), damit offline Gemeldetes sichtbar ist. */
export function mitWarteschlange(
  server: Materialliste[],
  lokal: { art: 'speichern' | 'loeschen'; fassung?: ListeFassung; id: string }[],
  baustellen: Map<string, MaterialBaustelle>,
  teams: Map<string, string>,
): Materialliste[] {
  const map = new Map(server.map((l) => [l.id, l] as const));
  for (const e of lokal) {
    if (e.art === 'loeschen') { map.delete(e.id); continue; }
    const f = e.fassung!;
    const alt = map.get(f.id);
    const erledigtAlt = new Map((alt?.positionen ?? []).filter((p) => p.erledigt).map((p) => [p.id, p] as const));
    map.set(f.id, {
      id: f.id, baustelle_id: f.baustelle_id, team_id: f.team_id, tag: f.tag, bemerkung: f.bemerkung,
      erstellt_von_name: alt?.erstellt_von_name ?? null, erstellt_am: alt?.erstellt_am ?? new Date().toISOString(),
      erledigt_am: alt?.erledigt_am ?? null, erledigt_von: alt?.erledigt_von ?? null,
      baustelle: baustellen.get(f.baustelle_id) ?? alt?.baustelle ?? null,
      team: f.team_id ? { bezeichnung: teams.get(f.team_id) ?? alt?.team?.bezeichnung ?? 'Team' } : null,
      positionen: [
        ...[...erledigtAlt.values()].filter((p) => !f.positionen.some((x) => x.id === p.id)),
        ...f.positionen.map((p) => erledigtAlt.get(p.id) ?? { ...p, erledigt: false }),
      ],
      lokal: true,
    });
  }
  return [...map.values()].sort((a, b) => a.tag.localeCompare(b.tag) || (a.erstellt_am ?? '').localeCompare(b.erstellt_am ?? ''));
}

