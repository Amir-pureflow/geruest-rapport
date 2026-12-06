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

/* ── Kennzahl-Karten oben (T-32, Konzept B «Getrennte schwebende Karten», Amir 05.12.2026) ── */

/**
 * Zustandsfarbe der Karte (T-33, Farben Konzept B, Amir 05.12.2026): sie färbt das kleine Symbol-Quadrat vor dem Titel
 * und die Status-Pille neben der Zahl. Blau = Info («Teams heute»/«Nächster Einsatz», immer, ohne Pille), Bernstein =
 * offen, Grün = erledigt/in Ordnung, Rot NUR bei abgelaufener Frist. null = noch keine Aussage (Regie lädt, Ladefehler).
 */
export type KartenTon = 'blau' | 'bernstein' | 'gruen' | 'rot' | null;

/** Farbe der Handlung unten: grau, ausser «Freigeben» grün und «Kunde nachfragen» rot. */
export type AktionFarbe = 'grau' | 'gruen' | 'rot';

export interface KennzahlKarte {
  id: 'teams' | 'freigabe' | 'ueber' | 'regie';
  titel: string;
  /** null = «–» (keine Zahl, z. B. Regie konnte nicht laden oder nichts geplant) */
  wert: { vor?: string; zahl: string; nach?: string } | null;
  /** Eine Zeile Kontext — darf umbrechen, wird nie abgeschnitten */
  kontext: string;
  /** Zweiter Teil nach « · »; `leise` = grau */
  zusatz: { text: string; leise: boolean } | null;
  ton: KartenTon;
  /** Status-Pille rechts neben der Zahl («offen», «erledigt», «in der Frist», «Frist!»); bei 1024 px ausgeblendet */
  pille: string | null;
  /** Handlung unten («Freigeben»), nur bei Handlungsbedarf */
  aktion: string | null;
  aktionFarbe: AktionFarbe;
  zu: string;
  zustand: 'ok' | 'laedt' | 'fehler';
}

export interface KartenEingabe {
  k: { teamsGemeldet: number; teams: number; zuPruefen: number; aelterOffen: number; wocheMeldungen: number; ueberOffen: number };
  l: Pick<Leitstand, 'offenTage' | 'hinweisTage'> | null;
  /** Namen der aktiven Teams ohne Meldung heute; null = noch nicht geladen */
  fehlend: string[] | null;
  /** Wochenende/Feiertag ohne Meldung: Grund, Wochentag des nächsten Arbeitstags («Montag»), dort geplante Teams */
  frei: { grund: string; tag: string; teams: number } | null;
  regie: boolean;
  regieKachel: { rappen: number; anzahl: number; fristAbgelaufen: number } | null;
  regieFehler: boolean;
  darfFreigeben: boolean;
  zu: { teams: string; planung: string; freigabe: string; ueber: string; regie: string };
}

const tage = (n: number) => (n === 1 ? 'Tag' : 'Tage');

/** Frankenbetrag mit Hochkomma: 421260 → { franken: "4'212", rappen: "60" } */
export function franken(rappen: number): { franken: string; rappen: string } {
  const fr = Math.floor(Math.abs(rappen) / 100);
  return { franken: String(fr).replace(/\B(?=(\d{3})+(?!\d))/g, "'"), rappen: String(Math.abs(rappen) % 100).padStart(2, '0') };
}

/**
 * Wer heute noch nicht gemeldet hat, kurz: «Team 3 noch nicht», «Team 3, 5 noch nicht», sonst «3 noch nicht».
 * `anzahl` gilt, wenn die Namen fehlen (noch nicht geladen) oder nicht zur Zahl passen.
 */
export function nochNicht(fehlend: string[] | null, anzahl: number): string {
  const namen = fehlend && fehlend.length > 0 ? fehlend : null;
  if (namen && namen.length === 1) return `${namen[0]} noch nicht`;
  if (namen && namen.length === 2) {
    const nr = namen.map((n) => /^Team (\S+)$/.exec(n)?.[1]);
    if (nr.every(Boolean)) return `Team ${nr[0]}, ${nr[1]} noch nicht`;
  }
  return `${namen ? namen.length : anzahl} noch nicht`;
}

/** Die drei oder vier Karten (ohne Regie drei). Reine Funktion — Texte und Zustände sind getestet. */
export function kennzahlKarten(e: KartenEingabe): KennzahlKarte[] {
  const { k } = e;
  const karten: KennzahlKarte[] = [];

  if (e.frei) {
    const n = e.frei.teams;
    karten.push({
      id: 'teams', titel: 'Nächster Einsatz',
      wert: n > 0 ? { zahl: String(n), nach: n === 1 ? 'Team' : 'Teams' } : null,
      kontext: n > 0 ? `${e.frei.tag} geplant` : `${e.frei.tag} noch nichts geplant`,
      zusatz: { text: `heute ${e.frei.grund}`, leise: true },
      ton: 'blau', pille: null, aktion: null, aktionFarbe: 'grau', zu: e.zu.planung, zustand: 'ok',
    });
  } else {
    const g = k.teamsGemeldet, n = k.teams;
    karten.push({
      id: 'teams', titel: 'Teams heute',
      wert: { zahl: String(g), nach: `von ${n}` },
      kontext: g === 0 ? 'melden am Abend' : g >= n ? 'alle haben gemeldet' : 'gemeldet',
      zusatz: g > 0 && g < n ? { text: nochNicht(e.fehlend, n - g), leise: true } : null,
      ton: 'blau', pille: null, aktion: null, aktionFarbe: 'grau', zu: e.zu.teams, zustand: 'ok',
    });
  }

  // Offene Tage sind Handlungsbedarf — die Freigabe ist die tägliche Arbeit des Bauführers, auch ohne Hinweis.
  // Nichts offen = grün «erledigt» (T-33) — aber nur, wenn diese Woche schon etwas gemeldet ist; sonst ohne Aussage.
  const offen = k.zuPruefen > 0;
  const nochNichts = !offen && k.wocheMeldungen === 0;
  karten.push({
    id: 'freigabe', titel: 'Zur Freigabe',
    wert: { zahl: String(k.zuPruefen), nach: tage(k.zuPruefen) },
    kontext: freigabeUnter(k, e.l), zusatz: null,
    ton: offen ? 'bernstein' : nochNichts ? null : 'gruen', pille: offen ? 'offen' : nochNichts ? null : 'erledigt',
    aktion: offen && e.darfFreigeben ? 'Freigeben' : null, aktionFarbe: 'gruen',
    zu: e.zu.freigabe, zustand: 'ok',
  });

  const ueber = k.ueberOffen > 0;
  karten.push({
    id: 'ueber', titel: 'Überstunden Vorwoche',
    wert: { zahl: String(k.ueberOffen), nach: tage(k.ueberOffen) },
    kontext: ueber ? 'mit Notiz, noch offen' : 'alles erledigt', zusatz: null,
    ton: ueber ? 'bernstein' : 'gruen', pille: ueber ? 'offen' : 'erledigt',
    aktion: ueber ? 'Notiz lesen' : null, aktionFarbe: 'grau',
    zu: e.zu.ueber, zustand: 'ok',
  });

  if (e.regie) {
    const r = e.regieKachel;
    if (!r) {
      karten.push({
        id: 'regie', titel: 'Regie beim Kunden', wert: null,
        kontext: e.regieFehler ? 'Konnte nicht laden' : '', zusatz: null,
        ton: null, pille: null, aktion: null, aktionFarbe: 'grau', zu: e.zu.regie, zustand: e.regieFehler ? 'fehler' : 'laedt',
      });
    } else {
      const b = franken(r.rappen);
      const rap = r.anzahl === 0 ? 'keine Rapporte beim Kunden' : `${r.anzahl} ${r.anzahl === 1 ? 'Rapport' : 'Rapporte'}`;
      const frist = r.fristAbgelaufen;
      karten.push({
        id: 'regie', titel: 'Regie beim Kunden',
        wert: { vor: 'Fr.', zahl: b.franken, nach: `.${b.rappen}` },
        kontext: frist > 0 || r.anzahl === 0 ? rap : r.anzahl === 1 ? '1 Rapport, in der Frist' : `${rap}, alle in der Frist`,
        zusatz: frist > 0 ? { text: `${frist} ${frist === 1 ? 'Frist' : 'Fristen'} abgelaufen`, leise: false } : null,
        // Rot nur bei abgelaufener Frist; sonst grün — «in der Frist», ohne Rapporte beim Kunden «erledigt»
        ton: frist > 0 ? 'rot' : 'gruen',
        pille: frist > 0 ? 'Frist!' : r.anzahl > 0 ? 'in der Frist' : 'erledigt',
        aktion: frist > 0 ? 'Kunde nachfragen' : null, aktionFarbe: 'rot',
        zu: e.zu.regie, zustand: 'ok',
      });
    }
  }
  return karten;
}

/* ── Wochentabelle «Aktion beim Hover» (T-32, Konzept B der Wochen-Runde, Amir 05.12.2026) ── */

/** Stand einer Zelle in Worten (Infokarte beim Überfahren, aria-label). */
export function zellStand(art: ZellArt): string {
  switch (art) {
    case 'frei': return 'freigegeben';
    case 'wartet': return 'wartet auf Freigabe';
    case 'notiz': return 'Team meldet einen Hinweis — Notiz lesen';
    case 'abends': return 'meldet am Abend';
    case 'spaeter': return 'noch nicht';
    default: return 'kein Einsatz';
  }
}

/**
 * Marke rechts in der Zeile (Ruhezustand): «N offen» (Tage ohne Hinweis — die gibt «N freigeben» frei), sonst
 * «N Notiz»/«N Notizen», wenn nur Tage mit Hinweis offen sind, sonst «alles frei» (nur wenn etwas gemeldet ist).
 */
export function zeilenMarke(z: Pick<LeitZeile, 'freigebbarTage' | 'hinweisTage' | 'zellen'>): { art: 'offen' | 'notiz' | 'frei' | 'nichts'; text: string } {
  if (z.freigebbarTage > 0) return { art: 'offen', text: `${z.freigebbarTage} offen` };
  if (z.hinweisTage > 0) return { art: 'notiz', text: z.hinweisTage === 1 ? '1 Notiz' : `${z.hinweisTage} Notizen` };
  if (z.zellen.some((c) => c.art === 'frei')) return { art: 'frei', text: 'alles frei' };
  return { art: 'nichts', text: '' };
}

/**
 * Sammelleiste oben in der Karte: «13 Tage ohne Hinweis» «warten auf dich» «· 1 Tag mit Notiz bleibt offen» und der
 * Knopf «Alle 13 freigeben». null = nichts offen (dann keine Leiste).
 */
export function sammelLeiste(l: Pick<Leitstand, 'freigebbarTage' | 'hinweisTage'> & { zeilen?: Pick<LeitZeile, 'freigebbarTage'>[] }): { fett: string; text: string; rest: string | null; knopf: string | null } | null {
  const n = l.freigebbarTage, m = l.hinweisTage;
  if (n === 0 && m === 0) return null;
  const rest = m === 0 ? null : `${m} ${m === 1 ? 'Tag' : 'Tage'} mit Notiz ${m === 1 ? 'bleibt' : 'bleiben'} offen`;
  if (n === 0) return { fett: 'Keine Tage ohne Hinweis', text: 'offen', rest, knopf: null };
  // Nur ein Team mit freigebbaren Tagen (T-48): kein «Alle», der Knopf nennt die Tage
  const einzeln = !!l.zeilen && !zeilenKnoepfe(l.zeilen);
  const knopf = einzeln ? `${n} ${n === 1 ? 'Tag' : 'Tage'} freigeben` : n === 1 ? '1 freigeben' : `Alle ${n} freigeben`;
  return { fett: `${n} ${n === 1 ? 'Tag' : 'Tage'} ohne Hinweis`, text: n === 1 ? 'wartet auf dich' : 'warten auf dich', rest, knopf };
}

/**
 * Zeilenknopf «N freigeben» (T-48): nur, wenn mehr als ein Team freigebbare Tage hat. Hat nur eine Zeile welche, meint
 * der Sammelknopf oben genau dieselben Tage — dann bleibt nur er, die Zeile zeigt ruhig «N offen» und der Hinweis
 * «Zeile überfahren zum Freigeben» entfällt.
 */
export function zeilenKnoepfe(zeilen: Pick<LeitZeile, 'freigebbarTage'>[]): boolean {
  return zeilen.filter((z) => z.freigebbarTage > 0).length > 1;
}

/**
 * Wenig Teams (T-48): bis zwei Zeilen ist die Tabelle so kurz, dass die rechte Spalte weit darunter hängt. Dann rückt
 * die Karte «Regie und Zusatz»/«Einsatz» unter die Tabelle (Abschnitte nebeneinander), rechts bleibt «Braucht dich».
 */
export function wenigTeams(zeilen: unknown[]): boolean {
  return zeilen.length <= 2;
}
