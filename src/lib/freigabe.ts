/**
 * Freigabe der Stunden — gemeinsame Regeln für die Wochenübersicht (Cockpit) und die Startseite am PC (Leitstand,
 * T-27, 04.12.2026). Vorher standen die Regeln nur im Cockpit; die Startseite gibt seit dem Leitstand selbst frei und
 * muss genau dieselben Tage «ohne Hinweis» finden — darum hier, nicht kopiert.
 *
 * Ein Team-Tag ist:
 *  - `frei`: alle Einträge freigegeben (der Bauführer hat es angeschaut — auch Überstunden sind dann erledigt)
 *  - `gelb`: noch offen, mit Hinweis — Überstunden ab «Gelb markieren ab» der Firma, eine Abweichung (alte Daten) oder
 *    eine Person über 10 h, die das Team nicht selbst erklärt hat. Im Regie-Modus fällt der Hinweis weg, sobald ein
 *    Regierapport oder «keine Regie» zum Team-Tag auf derselben Baustelle steht.
 *  - `gruen`: noch offen, ohne Hinweis — genau diese gibt «N Tage freigeben» frei
 *  - `leer`: keine Meldung
 * (`rot` gibt es seit 10.11.2026 nicht mehr als eigenen Stand, der Typ bleibt für die Sortierung.)
 *
 * Harte Regel #1: Das System sagt nie «falsch» — ein Hinweis heisst nur «Team meldet …, Notiz lesen».
 * Harte Regel #7: Freigeben läuft über `zeit_freigeben` (schreibt `freigabe_log`), sonst Zeile ändern + Log.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { gelbePersonen } from './einstellungen';

/** Was die Regeln von einem Zeiteintrag brauchen — das Cockpit lädt mehr, die Startseite nur das. */
export interface FreigabeEintrag {
  id: string;
  normal_min: number;
  ueber_min: number;
  status: string;
  mitarbeiter: { id: string };
  tagesmeldung: {
    id: string;
    datum: string;
    normalfall: boolean;
    abweichung_typ: string | null;
    wer_hats_gewollt: string | null;
    team: { id: string } | null;
    baustelle: { id: string } | null;
    /** Nur im Regie-Modus geladen */
    regierapport?: { id: string }[] | null;
    regie_entscheid?: string | null;
  };
}

export type ZellStatus = 'leer' | 'gruen' | 'gelb' | 'rot' | 'frei';

/** Rang für «schlechtester Status des Tages» und für die Sortierung der Teams. */
export const RANG: Record<ZellStatus, number> = { rot: 4, gelb: 3, gruen: 2, frei: 1, leer: 0 };

/** Über 10 h am Tag (Person, alle Teams zusammen) ist ein Hinweis — wenn das Team es nicht selbst erklärt hat. */
export const ZEHN_STUNDEN_MIN = 600;

/** Zeile für Meldungen ohne Team (alte Daten) — damit keine Stunde verschwindet */
export const OHNE_TEAM = '';

/** «länger» (alte Daten) erklärt den langen Tag — kein eigener Hinweis. */
export const laengerOhneKunde = (tm: { abweichung_typ: string | null; wer_hats_gewollt: string | null }) => tm.abweichung_typ === 'laenger' && tm.wer_hats_gewollt !== 'kunde';

/** Überstunden sind der Hinweis: der Bauführer liest die Sprachnotiz und gibt frei. Ob etwas verrechnet wird, entscheidet er in SORBA (20.09.). */
export const hatUeberstunden = (e: { ueber_min: number; tagesmeldung: { normalfall: boolean } }) => e.tagesmeldung.normalfall && e.ueber_min > 0;

/** Das Team, in dessen Zeile ein Eintrag gehört: das Team seiner Meldung. */
export const teamVon = (e: { tagesmeldung: { team: { id: string } | null } }) => e.tagesmeldung.team?.id ?? OHNE_TEAM;

const personTag = (e: FreigabeEintrag) => `${e.mitarbeiter.id}|${e.tagesmeldung.datum}`;
const regieSchluessel = (e: FreigabeEintrag) => `${e.tagesmeldung.team?.id}|${e.tagesmeldung.datum}|${e.tagesmeldung.baustelle?.id}`;

/** Was für die ganze Woche einmal gerechnet wird — Personen-Tage über alle Teams hinweg. */
export interface HinweisKontext {
  regie: boolean;
  /** Personen-Tage (`id|datum`) über 10 h, die das Team nicht selbst erklärt hat (Überstunden mit Notiz, «länger») */
  langerTag: Set<string>;
  /** Personen-Tage (`id|datum`), deren Überstunden gelb werden — erst ab «Gelb markieren ab» der Firma */
  gelb: Set<string>;
  /** Team|Tag|Baustelle mit Regierapport oder «keine Regie» — egal an welcher Meldung (Entscheid 15.09.) */
  beantwortet: Set<string>;
}

/** Aus allen Einträgen einer Woche: die Personen-Tage und die schon beantworteten Regie-Fragen. */
export function hinweisKontext(eintraege: FreigabeEintrag[], regie: boolean): HinweisKontext {
  const je = new Map<string, FreigabeEintrag[]>();
  for (const e of eintraege) je.set(personTag(e), [...(je.get(personTag(e)) ?? []), e]);
  const langerTag = new Set<string>();
  for (const [k, liste] of je) {
    const summe = liste.reduce((x, e) => x + e.normal_min + e.ueber_min, 0);
    const erklaert = liste.some((e) => e.tagesmeldung.abweichung_typ === 'laenger' || hatUeberstunden(e));
    if (summe > ZEHN_STUNDEN_MIN && !erklaert) langerTag.add(k);
  }
  const gelb = gelbePersonen(eintraege.map((e) => ({ person: personTag(e), normal_min: e.normal_min, ueber_min: e.ueber_min })));
  const beantwortet = new Set<string>();
  if (regie) {
    for (const e of eintraege) {
      const tm = e.tagesmeldung;
      if ((tm.regierapport?.length ?? 0) > 0 || tm.regie_entscheid) beantwortet.add(regieSchluessel(e));
    }
  }
  return { regie, langerTag, gelb, beantwortet };
}

/** Überstunden ab «Gelb markieren ab» der Firma (Tagestotal der Person). */
export const ueberGelb = (e: FreigabeEintrag, k: HinweisKontext) => hatUeberstunden(e) && k.gelb.has(personTag(e));

/** Im Regie-Modus ist ein Hinweis erledigt, sobald ein Rapport oder ein Entscheid dazu existiert. */
export const regieBeantwortet = (e: FreigabeEintrag, k: HinweisKontext) =>
  k.regie && ((e.tagesmeldung.regierapport?.length ?? 0) > 0 || !!e.tagesmeldung.regie_entscheid || k.beantwortet.has(regieSchluessel(e)));

/** Stand einer Gruppe von Einträgen (eine Person an einem Tag in einem Team). */
export function zellStatus(liste: FreigabeEintrag[] | undefined, k: HinweisKontext): ZellStatus {
  if (!liste || liste.length === 0) return 'leer';
  // Freigegeben = der Bauführer hat es angeschaut — dann ist der Hinweis erledigt, auch bei Überstunden oder über 10 h.
  if (liste.every((e) => e.status === 'freigegeben')) return 'frei';
  // Über 10 h ist nur dann ein offener Hinweis, wenn das Team den langen Tag nicht selbst erklärt hat (seit 10.11.2026 gelb)
  if (liste.some((e) => k.langerTag.has(personTag(e)))) return 'gelb';
  // Überstunden ab «Gelb markieren ab» (oder eine Abweichung) = Hinweis. Im Regie-Modus erledigt mit Rapport/Entscheid.
  const hinweis = liste.some(
    (e) => !regieBeantwortet(e, k) && (ueberGelb(e, k) || (e.tagesmeldung.abweichung_typ !== null && !laengerOhneKunde(e.tagesmeldung))),
  );
  return hinweis ? 'gelb' : 'gruen';
}

/** Ein Team an einem Tag: Stunden, Stand (der schlechteste seiner Personen) und was davon noch offen ist. */
export interface TeamTag<E extends FreigabeEintrag = FreigabeEintrag> {
  datum: string;
  /** Normal + Über aller Einträge, in Minuten */
  min: number;
  status: ZellStatus;
  eintraege: E[];
  offen: E[];
}

/**
 * Team → Tag → Team-Tag für die gegebenen Tage. Eine Person kann in derselben Woche in mehreren Teams stehen (Gast,
 * versetzt) — jede Zelle zeigt nur, was in diesem Team gemeldet wurde (13.10.2026). `k` aus ALLEN Einträgen der Woche.
 */
export function teamTage<E extends FreigabeEintrag>(eintraege: E[], tage: string[], k: HinweisKontext): Map<string, TeamTag<E>[]> {
  // Team → Tag → Person → Einträge
  const m = new Map<string, Map<string, Map<string, E[]>>>();
  for (const e of eintraege) {
    const team = m.get(teamVon(e)) ?? new Map<string, Map<string, E[]>>();
    const tag = team.get(e.tagesmeldung.datum) ?? new Map<string, E[]>();
    tag.set(e.mitarbeiter.id, [...(tag.get(e.mitarbeiter.id) ?? []), e]);
    team.set(e.tagesmeldung.datum, tag);
    m.set(teamVon(e), team);
  }
  const out = new Map<string, TeamTag<E>[]>();
  for (const [team, proTag] of m) out.set(team, tageVon(proTag, tage, k));
  return out;
}

/** Leere Zeile für ein Team ohne Meldung in der Woche */
export function leereTage<E extends FreigabeEintrag>(tage: string[]): TeamTag<E>[] {
  return tage.map((datum) => ({ datum, min: 0, status: 'leer' as ZellStatus, eintraege: [], offen: [] }));
}

function tageVon<E extends FreigabeEintrag>(proTag: Map<string, Map<string, E[]>>, tage: string[], k: HinweisKontext): TeamTag<E>[] {
  return tage.map((datum) => {
    let min = 0;
    let status: ZellStatus = 'leer';
    const eintraegeTag: E[] = [];
    for (const liste of proTag.get(datum)?.values() ?? []) {
      eintraegeTag.push(...liste);
      min += liste.reduce((s, e) => s + e.normal_min + e.ueber_min, 0);
      const st = zellStatus(liste, k);
      if (RANG[st] > RANG[status]) status = st;
    }
    return { datum, min, status, eintraege: eintraegeTag, offen: eintraegeTag.filter((e) => e.status === 'offen') };
  });
}

/** Die offenen Einträge der Tage ohne Hinweis — genau das gibt «N Tage freigeben» frei. */
export function ohneHinweis<E extends FreigabeEintrag>(tage: TeamTag<E>[]): E[] {
  return tage.filter((t) => t.status === 'gruen').flatMap((t) => t.offen);
}

/** Anzahl Tage ohne Hinweis (mit offenen Einträgen) */
export function ohneHinweisTage(tage: TeamTag[]): number {
  return tage.filter((t) => t.status === 'gruen').length;
}

/** RPC fehlt noch (Migration 0009 nicht eingespielt)? Dann der bisherige zweistufige Weg. */
export function rpcFehlt(err: { code?: string; message: string } | null): boolean {
  return !!err && (err.code === '42883' || err.code === 'PGRST202' || /function .* does not exist|Could not find the function/i.test(err.message));
}

/**
 * Freigeben: `zeit_freigeben` setzt den Status und schreibt `freigabe_log` (Regel #7). Ohne die RPC (vor 0009) Zeile
 * ändern, dann jede Änderung ins Log. Nur offene Einträge. Gibt den Fehlertext zurück, sonst null.
 */
export async function zeitFreigeben(c: SupabaseClient, liste: { id: string; status: string }[], userId: string): Promise<string | null> {
  const offen = liste.filter((e) => e.status === 'offen');
  const ids = offen.map((e) => e.id);
  if (ids.length === 0) return null;
  const { error } = await c.rpc('zeit_freigeben', { p_ids: ids, p_wer: userId, p_grund: null });
  if (error && rpcFehlt(error)) {
    const u = await c.from('zeiteintrag').update({ status: 'freigegeben' }).in('id', ids);
    const l = u.error ? { error: u.error } : await c.from('freigabe_log').insert(
      offen.map((e) => ({ zeiteintrag_id: e.id, wer: userId, feld: 'status', alt: e.status, neu: 'freigegeben' })),
    );
    const f = u.error ?? l.error;
    return f ? f.message : null;
  }
  return error ? error.message : null;
}
