/**
 * Leitstand — Startseite des Bauführers am PC (T-27, Konzept B, Amir 04.12.2026; für alle Firmen, auch ohne Regie).
 *
 * Die Woche als Tabelle: je Team eine Zeile, je Tag eine Zelle mit den Stunden des Teams (Normal + Über) und dem Stand.
 * Der Stand kommt aus lib/freigabe.ts — dieselbe Regel wie in der Wochenübersicht, darum gibt «N freigeben» hier genau
 * die Tage frei, die dort «ohne Hinweis» sind. Reine Funktionen; geladen wird in kennzahlen.ts (`freigabeWoche`).
 */
import { addTage, iso } from './datum';
import { hinweisKontext, leereTage, ohneHinweis, teamTage, teamVon, OHNE_TEAM, type FreigabeEintrag, type TeamTag, type ZellStatus } from './freigabe';

/**
 * Was die Zelle zeigt:
 * - `frei` grün «✓ frei» · `wartet` weiss mit blauem Rand (offen ohne Hinweis) · `notiz` Bernstein (Überstunden/Hinweis)
 * - `abends` heute ohne Meldung, gestrichelt — das Teamgerät meldet am Abend
 * - `spaeter` ein Tag, der noch kommt · `leer` kein Einsatz, grau «–»
 */
export type ZellArt = 'frei' | 'wartet' | 'notiz' | 'abends' | 'spaeter' | 'leer';

export function zellArt(status: ZellStatus, datum: string, heuteIso: string): ZellArt {
  if (status === 'frei') return 'frei';
  if (status === 'gruen') return 'wartet';
  if (status === 'gelb' || status === 'rot') return 'notiz';
  if (datum === heuteIso) return 'abends';
  return datum > heuteIso ? 'spaeter' : 'leer';
}

export interface LeitZelle {
  datum: string;
  art: ZellArt;
  /** Normal + Über des Teams an dem Tag, in Minuten */
  min: number;
  /** In die Wochenübersicht, genau dieser Tag dieses Teams */
  zu: string;
}

export interface LeitZeile<E extends FreigabeEintrag = FreigabeEintrag> {
  teamId: string;
  team: string;
  chef: string | null;
  zellen: LeitZelle[];
  /** offene Einträge der Tage ohne Hinweis dieses Teams — «N freigeben» */
  freigebbar: E[];
  freigebbarTage: number;
  /** Tage mit Hinweis (Bernstein) */
  hinweisTage: number;
}

export interface Leitstand<E extends FreigabeEintrag = FreigabeEintrag> {
  /** Sichtbare Tage (ISO): Mo–Fr, Sa/So nur mit Meldungen */
  tage: string[];
  zeilen: LeitZeile<E>[];
  /** Team-Tage mit Meldung */
  gesamtTage: number;
  freiTage: number;
  /** offen (noch nicht ganz freigegeben), davon mit Hinweis */
  offenTage: number;
  hinweisTage: number;
  /** alle Tage ohne Hinweis — der dunkle Knopf «N Tage freigeben» */
  freigebbar: E[];
  freigebbarTage: number;
}

export interface LeitTeam {
  id: string;
  bezeichnung: string;
  aktiv: boolean;
  chef: string | null;
}

/**
 * Tabelle für die Woche ab `mo`. Zeilen: aktive Teams, dazu jedes inaktive Team mit Stunden in der Woche und eine Zeile
 * «ohne Team» für alte Meldungen — wie in der Wochenübersicht, sonst gäbe der Knopf Stunden frei, die man nicht sieht.
 */
export function leitstand<E extends FreigabeEintrag>(eintraege: E[], teams: LeitTeam[], mo: Date, heuteIso: string, regie: boolean): Leitstand<E> {
  const woche = Array.from({ length: 7 }, (_, i) => iso(addTage(mo, i)));
  const mitMeldung = new Set(eintraege.map((e) => e.tagesmeldung.datum));
  const tage = woche.filter((d, i) => i < 5 || mitMeldung.has(d));
  // Kontext aus ALLEN Einträgen der Woche (Personen-Tage über alle Teams), wie im Cockpit
  const proTeam = teamTage(eintraege, tage, hinweisKontext(eintraege, regie));
  const mitEintraegen = new Set(eintraege.map(teamVon));
  const liste: LeitTeam[] = teams.filter((t) => t.aktiv || mitEintraegen.has(t.id));
  for (const id of mitEintraegen) {
    if (liste.some((t) => t.id === id)) continue;
    liste.push({ id, bezeichnung: id === OHNE_TEAM ? 'ohne Team' : 'Team', aktiv: false, chef: null });
  }
  liste.sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true }));
  const moIso = woche[0];
  const zeilen = liste.map((t): LeitZeile<E> => {
    const tt: TeamTag<E>[] = proTeam.get(t.id) ?? leereTage<E>(tage);
    const freigebbar = ohneHinweis(tt);
    return {
      teamId: t.id,
      team: t.bezeichnung,
      chef: t.chef,
      zellen: tt.map((x) => ({
        datum: x.datum,
        art: zellArt(x.status, x.datum, heuteIso),
        min: x.min,
        zu: `/cockpit?woche=${moIso}&tag=${x.datum}` + (t.id ? `&team=${t.id}` : ''),
      })),
      freigebbar,
      freigebbarTage: tt.filter((x) => x.status === 'gruen').length,
      hinweisTage: tt.filter((x) => x.status === 'gelb' || x.status === 'rot').length,
    };
  });
  const alle = zeilen.flatMap((z) => z.zellen);
  return {
    tage,
    zeilen,
    gesamtTage: alle.filter((z) => z.art === 'frei' || z.art === 'wartet' || z.art === 'notiz').length,
    freiTage: alle.filter((z) => z.art === 'frei').length,
    offenTage: alle.filter((z) => z.art === 'wartet' || z.art === 'notiz').length,
    hinweisTage: alle.filter((z) => z.art === 'notiz').length,
    freigebbar: zeilen.flatMap((z) => z.freigebbar),
    freigebbarTage: zeilen.reduce((s, z) => s + z.freigebbarTage, 0),
  };
}

/** Untertitel der Zelle «Zur Freigabe» in der Zahlenleiste. */
export function freigabeUnter(k: { zuPruefen: number; aelterOffen: number; wocheMeldungen: number }, l: Pick<Leitstand, 'offenTage' | 'hinweisTage'> | null): string {
  if (k.zuPruefen === 0) return k.wocheMeldungen > 0 ? 'alles freigegeben' : 'noch keine Meldungen';
  // Nur wenn die Tabelle genau die offenen Tage zeigt, wissen wir, wie viele davon einen Hinweis haben
  if (l && l.offenTage === k.zuPruefen) return l.hinweisTage > 0 ? `${l.hinweisTage} mit Überstunden` : k.zuPruefen === 1 ? 'ohne Hinweis' : 'alle ohne Hinweis';
  if (k.aelterOffen > 0) return k.aelterOffen === k.zuPruefen ? 'aus der Vorwoche' : `${k.aelterOffen} aus der Vorwoche`;
  return k.zuPruefen === 1 ? 'wartet auf dich' : 'warten auf dich';
}
