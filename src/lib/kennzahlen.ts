/**
 * Abfragen für Diagramm und Team-Board der Bauführer-Startseite.
 *
 * Alles rechnet in Minuten als Integer (CLAUDE.md #6) — umgerechnet wird erst bei der Ausgabe.
 * Was über 1000 Zeilen werden kann, kommt seitenweise (lib/abfrage.ts); ein Fehler wirft — die Startseite zeigt ihn.
 * Die Regie-Abfragen (Kachel «Regie» und Zusatzaufträge, Regie je Monat, Fristen) stehen unten. Sie werden
 * nur aufgerufen, wenn die Firma den Schalter `MODUS_ERFASSUNG = regie` hat (02.10.2026) — ohne Regie
 * gibt es die Tabellen zwar, aber niemand fragt sie.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addTage, iso, montag, WOCHENTAGE, kurz } from './datum';
import { gelbePersonen } from './einstellungen';
import { alle } from './abfrage';
import { AUFTRAG_SPALTEN, AUFTRAG_SPALTEN_MIT_BIS, AUFTRAG_SPALTEN_OHNE_NACHTRAG, RAPPORT_SPALTEN, brauchtDich, regieKachel, zusatzUebersicht, type AuftragStand, type BrauchtDich, type RapportZeile, type RegieKachel, type ZusatzUebersicht } from './zusatzuebersicht';
import type { FreigabeEintrag } from './freigabe';
import type { LeitTeam } from './leitstand';

export interface WochenTag {
  label: string;
  datum: string;
  /** Teams, bei denen an diesem Tag noch mindestens ein Eintrag auf die Freigabe wartet — die Arbeit des Bauführers. */
  offen: number;
  /** Teams, deren Tag komplett freigegeben ist. */
  freigegeben: number;
  /** Welche Teams offen sind — die Kachel springt genau dorthin, nicht auf den ganzen Tag (25.10.2026) */
  offeneTeams: string[];
  /** davon offen mit Überstunden ab «Gelb markieren ab» — erst Notiz lesen (Freigabe-Ring, 15.11.2026) */
  hinweis: number;
  /** Stunden aller Meldungen des Tages, in Minuten */
  minuten: number;
  /** davon Überstunden, in Minuten */
  ueberMinuten: number;
  /** Stand je Team an diesem Tag — für die Zeilen je Team unter dem Ring */
  teams: { id: string; stand: 'frei' | 'offen' | 'hinweis' }[];
}

/**
 * Teams je Tag der Woche, aufgeteilt nach Freigabestand.
 *
 * Stunden waren hier eine Firmensumme ohne Frage dahinter («64 h am Dienstag» — wie viele Leute?).
 * Der Bauführer denkt in Teams, wie die Wochenübersicht: «8 Teams offen, 2 freigegeben» versteht
 * er sofort. Ein Team-Tag gilt als freigegeben, wenn alle seine Einträge freigegeben sind.
 */
export async function wochenTeams(c: SupabaseClient, bezug: Date): Promise<WochenTag[]> {
  const mo = montag(bezug);
  const tage: WochenTag[] = WOCHENTAGE.map((label, i) => ({
    label,
    datum: kurz(addTage(mo, i)),
    offen: 0,
    freigegeben: 0,
    offeneTeams: [],
    hinweis: 0,
    minuten: 0,
    ueberMinuten: 0,
    teams: [],
  }));
  // Eine Woche in der Hochsaison: 75 Leute × 6 Tage, mit zwei Baustellen am Tag mehr als 1000 Einträge
  const data = await alle<{
    status: string;
    mitarbeiter_id: string | null;
    normal_min: number | null;
    ueber_min: number | null;
    tagesmeldung: { datum: string; team_id: string | null } | { datum: string; team_id: string | null }[];
  }>((von, bis) => c
    .from('zeiteintrag')
    .select('status,mitarbeiter_id,normal_min,ueber_min,tagesmeldung!inner(datum,team_id)')
    .gte('tagesmeldung.datum', iso(mo))
    .lte('tagesmeldung.datum', iso(addTage(mo, 6)))
    .order('id')
    .range(von, bis));

  // Tag → Team → noch offen? und die Einträge (für «Gelb markieren ab» je Person)
  type TeamTag = { offen: boolean; eintraege: { person: string; normal_min: number; ueber_min: number }[] };
  const proTag: Map<string, TeamTag>[] = tage.map(() => new Map());
  for (const z of data) {
    // Supabase liefert die verknüpfte Zeile je nach Version als Objekt oder als Liste
    const tm = Array.isArray(z.tagesmeldung) ? z.tagesmeldung[0] : z.tagesmeldung;
    if (!tm?.datum) continue;
    const index = Math.round((new Date(tm.datum + 'T12:00:00').getTime() - mo.getTime()) / 86400000);
    if (index < 0 || index > 6) continue;
    const team = tm.team_id ?? 'ohne-team';
    const tt = proTag[index].get(team) ?? { offen: false, eintraege: [] };
    tt.offen = tt.offen || z.status !== 'freigegeben';
    const normal = z.normal_min ?? 0;
    const ueber = z.ueber_min ?? 0;
    tt.eintraege.push({ person: z.mitarbeiter_id ?? 'ohne', normal_min: normal, ueber_min: ueber });
    tage[index].minuten += normal + ueber;
    tage[index].ueberMinuten += ueber;
    proTag[index].set(team, tt);
  }
  proTag.forEach((teams, i) => {
    for (const [team, tt] of teams) {
      const mitHinweis = tt.offen && gelbePersonen(tt.eintraege).size > 0;
      if (tt.offen) {
        tage[i].offen += 1;
        if (mitHinweis) tage[i].hinweis += 1;
        if (team !== 'ohne-team') tage[i].offeneTeams.push(team);
      } else tage[i].freigegeben += 1;
      tage[i].teams.push({ id: team, stand: tt.offen ? (mitHinweis ? 'hinweis' : 'offen') : 'frei' });
    }
  });
  return tage;
}

export interface TeamStand {
  id: string;
  bezeichnung: string;
  /** Wen der Bauführer anruft, wenn die Meldung fehlt. */
  chefmonteur: string | null;
  gemeldetUm: string | null;
  baustelle: string | null;
  /** Verschiedene Baustellen am selben Tag — dann zählt die Zahl statt eines Namens. */
  anzahlBaustellen: number;
  /**
   * Überstunden gemeldet (oder eine Abweichung aus alten Daten) — der Bauführer liest die Notiz.
   * Überstunden erst ab «Gelb markieren ab» der Firma (Tagestotal einer Person, 09.10.2026).
   */
  abweichung: boolean;
}

/**
 * Stand aller aktiven Teams für einen Tag: hat gemeldet, wann, wo, mit Überstunden.
 * Bewusst kein Ranking und keine Bewertung — nur «gemeldet / noch nicht» (CLAUDE.md «Nicht bauen»).
 */
export async function teamStand(c: SupabaseClient, datum: Date): Promise<TeamStand[]> {
  const tagIso = iso(datum);
  const [teams, meldungen] = await Promise.all([
    c.from('team').select('id,bezeichnung,chefmonteur:chefmonteur_id(name)').eq('aktiv', true),
    c
      .from('tagesmeldung')
      .select('team_id,erfasst_am,getippt_am,normalfall,abweichung_typ,baustelle:baustelle_id(konto_nr,bezeichnung),zeiteintrag(mitarbeiter_id,normal_min,ueber_min)')
      .eq('datum', tagIso),
  ]);

  type TeamZeile = { id: string; bezeichnung: string; chefmonteur: { name: string } | { name: string }[] | null };
  type MeldZeile = {
    team_id: string | null;
    erfasst_am: string | null;
    getippt_am?: string | null;
    normalfall: boolean;
    abweichung_typ: string | null;
    baustelle: { konto_nr: string; bezeichnung: string | null } | { konto_nr: string; bezeichnung: string | null }[] | null;
    zeiteintrag: { mitarbeiter_id: string; normal_min: number; ueber_min: number }[] | null;
  };

  // Gelb erst ab dem Tagestotal einer Person — über alle Meldungen des Tages, auch die anderer Teams
  const gelb = gelbePersonen(((meldungen.data ?? []) as unknown as MeldZeile[]).flatMap((m) =>
    (m.zeiteintrag ?? []).map((z) => ({ person: z.mitarbeiter_id, normal_min: z.normal_min, ueber_min: z.ueber_min }))));

  const proTeam = new Map<string, MeldZeile[]>();
  for (const m of (meldungen.data ?? []) as unknown as MeldZeile[]) {
    if (!m.team_id) continue;
    const liste = proTeam.get(m.team_id) ?? [];
    liste.push(m);
    proTeam.set(m.team_id, liste);
  }

  return ((teams.data ?? []) as unknown as TeamZeile[])
    .map((t) => {
      const chef = Array.isArray(t.chefmonteur) ? t.chefmonteur[0] : t.chefmonteur;
      // «gemeldet um» = wann getippt wurde (0058); alte Meldungen ohne getippt_am: Ankunft beim Server
      const liste = (proTeam.get(t.id) ?? []).map((m) => (m.getippt_am ? { ...m, erfasst_am: m.getippt_am } : m)).sort((a, b) => (a.erfasst_am ?? '').localeCompare(b.erfasst_am ?? ''));
      const erste = liste[0];
      const b = erste ? (Array.isArray(erste.baustelle) ? erste.baustelle[0] : erste.baustelle) : null;
      return {
        id: t.id,
        bezeichnung: t.bezeichnung,
        chefmonteur: chef?.name ?? null,
        gemeldetUm: erste?.erfasst_am
          ? new Date(erste.erfasst_am).toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit' })
          : null,
        baustelle: b ? b.bezeichnung || `Konto ${b.konto_nr}` : null,
        anzahlBaustellen: new Set(liste.map((m) => (Array.isArray(m.baustelle) ? m.baustelle[0] : m.baustelle)?.konto_nr ?? '')).size,
        abweichung: liste.some((m) => !m.normalfall || !!m.abweichung_typ || (m.zeiteintrag ?? []).some((z) => z.ueber_min > 0 && gelb.has(z.mitarbeiter_id))),
      };
    })
    .sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }));
}

/**
 * Leitstand (T-27): alle Zeiteinträge der Freigabe-Woche mit genau dem, was die Regeln in lib/freigabe.ts brauchen —
 * dieselbe Grundlage wie die Wochenübersicht, nur schlanker. Seitenweise; ein Fehler wirft.
 */
export async function freigabeWoche(c: SupabaseClient, mo: Date, regie: boolean): Promise<FreigabeEintrag[]> {
  type Zeile = Omit<FreigabeEintrag, 'mitarbeiter' | 'tagesmeldung'> & {
    mitarbeiter_id: string | null;
    tagesmeldung: FreigabeEintrag['tagesmeldung'] | FreigabeEintrag['tagesmeldung'][];
  };
  const spalten = 'id,normal_min,ueber_min,status,mitarbeiter_id,tagesmeldung:tagesmeldung_id!inner(id,datum,normalfall,abweichung_typ,wer_hats_gewollt,team:team_id(id),baustelle:baustelle_id(id)' +
    (regie ? ',regie_entscheid,regierapport(id)' : '') + ')';
  const data = await alle<Zeile>((von, bis) => c.from('zeiteintrag').select(spalten)
    .gte('tagesmeldung.datum', iso(mo)).lte('tagesmeldung.datum', iso(addTage(mo, 6))).order('id').range(von, bis));
  return data.map((z) => {
    const tm = Array.isArray(z.tagesmeldung) ? z.tagesmeldung[0] : z.tagesmeldung;
    return { id: z.id, normal_min: z.normal_min ?? 0, ueber_min: z.ueber_min ?? 0, status: z.status, mitarbeiter: { id: z.mitarbeiter_id ?? 'ohne' }, tagesmeldung: tm };
  });
}

/** Alle Teams (auch inaktive: ein Team, das ruht, kann in der Woche noch Stunden haben) mit Chefmonteur. */
export async function leitTeams(c: SupabaseClient): Promise<LeitTeam[]> {
  const { data, error } = await c.from('team').select('id,bezeichnung,aktiv,chefmonteur:chefmonteur_id(name)');
  if (error) throw new Error(error.message);
  type T = { id: string; bezeichnung: string; aktiv: boolean; chefmonteur: { name: string } | { name: string }[] | null };
  return ((data ?? []) as unknown as T[]).map((t) => {
    const chef = Array.isArray(t.chefmonteur) ? t.chefmonteur[0] : t.chefmonteur;
    return { id: t.id, bezeichnung: t.bezeichnung, aktiv: t.aktiv, chef: chef?.name ?? null };
  });
}

/**
 * Wo die Teams heute eingeplant sind (Jahresplan) — für «Heute im Einsatz», bevor jemand gemeldet hat.
 * Team-ID → Baustellen (Bezeichnung, sonst «Konto …»).
 */
export async function einsatzHeute(c: SupabaseClient, tagIso: string): Promise<Record<string, string[]>> {
  const { data, error } = await c.from('jahresplan').select('team_id,baustelle:baustelle_id(konto_nr,bezeichnung)').lte('von', tagIso).gte('bis', tagIso);
  if (error) throw new Error(error.message);
  type Z = { team_id: string; baustelle: { konto_nr: string; bezeichnung: string | null } | { konto_nr: string; bezeichnung: string | null }[] | null };
  const out: Record<string, string[]> = {};
  for (const z of (data ?? []) as unknown as Z[]) {
    const b = Array.isArray(z.baustelle) ? z.baustelle[0] : z.baustelle;
    if (!b) continue;
    const name = b.bezeichnung || `Konto ${b.konto_nr}`;
    out[z.team_id] = [...new Set([...(out[z.team_id] ?? []), name])];
  }
  return out;
}

/* ───────────────────────────── Regie (nur mit MODUS_ERFASSUNG = regie) ───────────────────────────── */

/**
 * Kachel «Regie» und Karte «Regie und Zusatzaufträge» der Bauführer-Startseite (Konzept A, 03.12.2026). Aufträge aus
 * der Sicht `zusatzauftrag_stand` (Stand abgeleitet, nie geklickt — Entscheid 06.09.) der letzten `tageZurueck` Tage;
 * Regierapporte: alle offenen (Entwurf, beim Kunden — ohne Zeitgrenze, damit «Beim Kunden» überall gleich zählt) und
 * die in den letzten `tageZurueck` Tagen bestätigten. Ein Fehler wirft — die Startseite zeigt ihn.
 */
export async function regieStart(c: SupabaseClient, heuteIso: string, tageZurueck = 60): Promise<{ kachel: RegieKachel; zusatz: ZusatzUebersicht; braucht: BrauchtDich[] }> {
  const seit = new Date();
  seit.setDate(seit.getDate() - tageZurueck);
  // Sicht noch ohne 0063 (Nachtrag): dieselbe Abfrage ohne `nachtrag_stand`, statt die ganze Karte zu verlieren
  const auftraegeLaden = (spalten: string) => alle<AuftragStand>((von, bis) => c.from('zusatzauftrag_stand').select(spalten).gte('bestellt_am', seit.toISOString()).order('id').range(von, bis));
  const [auftraege, offen, bestaetigt] = await Promise.all([
    // ohne 0069 (mehrere Tage) ohne `geplant_bis`, ohne 0063 auch ohne `nachtrag_stand`
    auftraegeLaden(AUFTRAG_SPALTEN_MIT_BIS).catch(() => auftraegeLaden(AUFTRAG_SPALTEN)).catch(() => auftraegeLaden(AUFTRAG_SPALTEN_OHNE_NACHTRAG)),
    alle<RapportZeile>((von, bis) => c.from('regierapport').select(RAPPORT_SPALTEN).neq('status', 'bestaetigt').order('id').range(von, bis)),
    alle<RapportZeile>((von, bis) => c.from('regierapport').select(RAPPORT_SPALTEN).eq('status', 'bestaetigt').gte('bestaetigt_am', seit.toISOString()).order('id').range(von, bis)),
  ]);
  const rapporte = [...offen, ...bestaetigt];
  return { kachel: regieKachel(rapporte, heuteIso), zusatz: zusatzUebersicht(auftraege, rapporte, heuteIso), braucht: brauchtDich(auftraege, rapporte, heuteIso) };
}

export interface RegieMonat {
  label: string;
  offenRappen: number;
  bestaetigtRappen: number;
  hervor?: boolean;
}

const MONAT_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** Verschickte Regie je Monat, davon bestätigt. «Verschickt» zählt nach Versanddatum. */
export async function regieMonate(c: SupabaseClient, anzahl = 6): Promise<RegieMonat[]> {
  const heute = new Date();
  // 00:00 Ortszeit am 1. — mit 12:00 fehlten im ältesten Monat die Rapporte vom Morgen des 1.
  const start = new Date(heute.getFullYear(), heute.getMonth() - (anzahl - 1), 1);
  const monate: RegieMonat[] = [];
  for (let i = 0; i < anzahl; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1, 12);
    monate.push({
      label: MONAT_KURZ[d.getMonth()],
      offenRappen: 0,
      bestaetigtRappen: 0,
      hervor: d.getMonth() === heute.getMonth() && d.getFullYear() === heute.getFullYear(),
    });
  }

  const data = await alle<{ betrag_rappen: number | null; versendet_am: string | null; status: string }>((von, bis) =>
    c.from('regierapport').select('betrag_rappen,versendet_am,status').neq('status', 'entwurf').gte('versendet_am', start.toISOString()).order('id').range(von, bis));

  for (const r of data) {
    if (!r.versendet_am) continue;
    const d = new Date(r.versendet_am);
    const index = (d.getFullYear() - start.getFullYear()) * 12 + (d.getMonth() - start.getMonth());
    if (index < 0 || index >= anzahl) continue;
    const betrag = r.betrag_rappen ?? 0;
    if (r.status === 'bestaetigt') monate[index].bestaetigtRappen += betrag;
    else monate[index].offenRappen += betrag;
  }
  return monate;
}

export interface FristEintrag {
  id: string;
  bezeichnung: string;
  kontoNr: string;
  betragRappen: number;
  tage: number;
  ueberfaellig: boolean;
}

/** Was liegt beim Kunden und wie lange schon? Ältestes zuerst — das ist die Arbeitsliste. */
export async function fristen(c: SupabaseClient, grenze = 6): Promise<FristEintrag[]> {
  const heuteIso = iso(new Date());
  const { data } = await c
    .from('regierapport')
    .select('id,betrag_rappen,versendet_am,frist_bis,status,baustelle:baustelle_id(bezeichnung,konto_nr)')
    .in('status', ['versendet', 'rueckfrage', 'frist_abgelaufen'])
    .order('versendet_am', { ascending: true })
    .limit(grenze);

  type Zeile = {
    id: string;
    betrag_rappen: number | null;
    versendet_am: string | null;
    frist_bis: string | null;
    status: string;
    baustelle: { bezeichnung: string | null; konto_nr: string } | { bezeichnung: string | null; konto_nr: string }[] | null;
  };

  const jetzt = Date.now();
  return ((data ?? []) as unknown as Zeile[]).map((r) => {
    const b = Array.isArray(r.baustelle) ? r.baustelle[0] : r.baustelle;
    return {
      id: r.id,
      // Baustellen ohne Bezeichnung über die Konto-Nr. ansprechen (wie in der Doppelmeldung)
      bezeichnung: b?.bezeichnung || `Baustelle ${b?.konto_nr ?? ''}`.trim(),
      kontoNr: b?.konto_nr ?? '',
      betragRappen: r.betrag_rappen ?? 0,
      tage: r.versendet_am ? Math.max(0, Math.floor((jetzt - new Date(r.versendet_am).getTime()) / 86400000)) : 0,
      ueberfaellig: r.status === 'frist_abgelaufen' || (!!r.frist_bis && r.frist_bis < heuteIso),
    };
  });
}
