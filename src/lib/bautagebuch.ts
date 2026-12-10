/**
 * Bautagebuch auf Knopfdruck (T-69, Migration 0076, 09.12.2026).
 *
 * Konkurrenz (Taifun) wirbt mit «Bautagebuch». Rapporto hat die Daten fast alle — hier werden sie je Baustelle und
 * Zeitraum zu einem Tagebuch zusammengestellt: je Tag Wetter, Teams und Leute mit den gemeldeten Zeiten, Sprachnotiz,
 * Einsatzhinweis, Fotos, Material, Zusatzaufträge/Nachträge, Regie (ohne Betrag), Ausfälle. Beleg bei Streit mit
 * Bauherr oder GU («wegen Sturm nicht gearbeitet»).
 *
 * Nur reine Funktionen (getestet in bautagebuch.test.ts). Laden: `bautagebuch_laden.ts`, PDF: `bautagebuch_pdf.ts`,
 * Seite: `seiten/Bautagebuch.tsx`. Die Daten kommen aus `bautagebuch_daten()` (0076) — nur Büro, nur eigene Firma,
 * nie ein Betrag.
 *
 * Regeln:
 * - Harte Regel 1: das Tagebuch zeigt, was das Team gemeldet hat («Team meldet …») — es behauptet nie, dass Stunden
 *   stimmen, und nie, warum nicht gearbeitet wurde. Wetter und «keine Meldung» stehen nebeneinander; den Schluss zieht
 *   der Leser.
 * - Zeit in Minuten (Integer), Anzeige wie überall in der App (`stunden()`, `zeitenText()`).
 * - «Namen ausblenden» (Fachentscheid «keine Namen im Kunden-Link»): nur Teams und Anzahl Personen; bekannte Namen in
 *   Sprachnotizen werden durch «[Name]» ersetzt, Absender von Chat-Fotos und Ausfälle ohne Namen.
 * - Keine Geldbeträge — die Daten enthalten keine, und `ohneBetraege()` prüft es im Test über den ganzen Text.
 */
import { addTage, ausIso, iso, stunden } from './datum';
import { feiertag } from './feiertage';
import { taetigkeitText } from './zusatzauftrag';
import { warnungen, wetterArt, temperaturText, type Warnung, type WetterArt, type WetterTag } from './wetter';
import { zeitenText, uhrzeit } from './zeiten';
import { begriffe, type Land } from './land';

// ── Rohdaten aus bautagebuch_daten() ───────────────────────────────────────────────────────────────────────────────

export interface RohZeit {
  mitarbeiter_id: string; name: string | null; normal_min: number; ueber_min: number;
  von_min: number | null; bis_min: number | null; von2_min: number | null; bis2_min: number | null;
  von3_min?: number | null; bis3_min?: number | null; status?: string | null;
}
export interface RohMeldung {
  id: string; datum: string; team_id: string; normalfall: boolean | null; abweichung_typ: string | null;
  transkript: string | null; transkript_sprache: string | null; transkript_quelle?: string | null; audio: boolean;
  gemeldet_am: string | null; status?: string | null; zeiten: RohZeit[];
}
export interface RohWetter extends WetterTag { gebiet?: boolean; quelle?: string }
export interface RohFoto { pfad: string; datum: string; zeit: string | null; quelle: 'meldung' | 'regie' | 'chat' | 'unterlage'; titel: string | null; team_id: string | null }
export interface RohMaterial { tag: string; team_id: string | null; bemerkung: string | null; erledigt: boolean; positionen: { bezeichnung: string; menge: string | null; erledigt: boolean }[] }
export interface RohAuftrag {
  id: string; taetigkeit: string; notiz: string | null; status: string | null; tag: string; geplant_bis: string | null;
  besteller_name: string | null; besteller_rolle: string | null; kanal: string | null; bestellt_am: string | null;
  nachtrag: { versendet_am: string | null; unterschrieben_am: string | null; unterschrieben_von: string | null; abgelehnt_am: string | null } | null;
}
export interface RohRegie { nummer: string | null; tag: string; status: string; beschrieb: string | null; bestaetigt_am: string | null; unterschrieben_von: string | null; vom_buero: boolean }
export interface RohAusfall { datum: string; team_id: string; mitarbeiter_id: string; name: string | null; art: 'fehlt' | 'abwesend' | 'feiertag' }
export interface RohEinsatz { team_id: string; von: string; bis: string; beginn_min: number | null; treffpunkt: string | null; hinweis: string | null }

export interface BautagebuchRoh {
  baustelle: { id: string; konto_nr: string; bezeichnung: string | null; strasse: string | null; plz: string | null; ort: string | null; status?: string | null };
  kunde: { name: string; adresse: string | null; ansprechperson: string | null } | null;
  firma: { name: string; land?: string | null; regie: boolean; material: boolean; chat: boolean; nachtrag: boolean };
  erstellt_von: string | null;
  /** Alle Mitarbeitenden der Firma (0076) — «Namen ausblenden» ersetzt sie in jedem freien Text */
  namen?: string[];
  erste_meldung: string | null;
  letzte_meldung: string | null;
  teams: { id: string; name: string }[];
  meldungen: RohMeldung[];
  einsaetze: RohEinsatz[];
  wetter: RohWetter[];
  fotos: RohFoto[];
  material: RohMaterial[];
  auftraege: RohAuftrag[];
  regie: RohRegie[];
  ausfaelle: RohAusfall[];
}

// ── Zeitraum ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type ZeitraumArt = 'woche' | 'vorwoche' | 'monat' | 'ganz' | 'frei';
export interface Zeitraum { von: string; bis: string }

export const ZEITRAUM_ARTEN: { wert: ZeitraumArt; text: string }[] = [
  { wert: 'woche', text: 'Diese Woche' },
  { wert: 'vorwoche', text: 'Letzte Woche' },
  { wert: 'monat', text: 'Dieser Monat' },
  { wert: 'ganz', text: 'Ganze Baustelle' },
  { wert: 'frei', text: 'Von – bis' },
];

/** Höchstens so weit zurück (wie die Datenbank, RPB03): drei Jahre. */
export const MAX_TAGE = 1096;

function montagVon(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

/**
 * Zeitraum zur Wahl. «Diese Woche» Mo–So, «Letzte Woche» Mo–So davor, «Dieser Monat» 1. bis Monatsende, «Ganze
 * Baustelle» = die drei Jahre bis heute (das Laden fragt so; `ganzZuschneiden()` schneidet danach auf die erste und
 * letzte Meldung bzw. den ersten Einsatz zu). «Von – bis» nimmt `frei` (gekehrt, wenn verkehrt).
 */
export function zeitraumFuer(art: ZeitraumArt, heute: Date, frei?: Partial<Zeitraum>): Zeitraum {
  const h = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate(), 12);
  if (art === 'woche') { const mo = montagVon(h); return { von: iso(mo), bis: iso(addTage(mo, 6)) }; }
  if (art === 'vorwoche') { const mo = addTage(montagVon(h), -7); return { von: iso(mo), bis: iso(addTage(mo, 6)) }; }
  if (art === 'monat') {
    const erster = new Date(h.getFullYear(), h.getMonth(), 1, 12);
    const letzter = new Date(h.getFullYear(), h.getMonth() + 1, 0, 12);
    return { von: iso(erster), bis: iso(letzter) };
  }
  if (art === 'ganz') return { von: iso(addTage(h, -(MAX_TAGE - 1))), bis: iso(h) };
  const von = frei?.von || iso(h);
  const bis = frei?.bis || von;
  return von <= bis ? { von, bis } : { von: bis, bis: von };
}

/** Ist der freie Zeitraum zulässig? Text für den Fehler, sonst null. */
export function zeitraumFehler(z: Zeitraum): string | null {
  if (!z.von || !z.bis) return 'Bitte «von» und «bis» wählen.';
  const tage = Math.round((ausIso(z.bis).getTime() - ausIso(z.von).getTime()) / 86400000);
  if (tage < 0) return '«bis» liegt vor «von».';
  if (tage >= MAX_TAGE) return 'Höchstens drei Jahre auf einmal.';
  return null;
}

/**
 * «Ganze Baustelle»: vom ersten Tag mit Meldung oder Einsatz bis zum letzten (höchstens heute). Ohne beides: null.
 */
export function ganzZuschneiden(roh: BautagebuchRoh, heuteIso: string): Zeitraum | null {
  const tage = [
    ...roh.meldungen.map((m) => m.datum),
    ...roh.einsaetze.map((e) => e.von).filter((v) => v <= heuteIso),
    ...roh.einsaetze.map((e) => (e.bis <= heuteIso ? e.bis : e.von <= heuteIso ? heuteIso : null)).filter((x): x is string => !!x),
  ];
  if (roh.erste_meldung) tage.push(roh.erste_meldung);
  if (roh.letzte_meldung) tage.push(roh.letzte_meldung);
  const gueltig = tage.filter((t) => t <= heuteIso).sort();
  if (gueltig.length === 0) return null;
  return { von: gueltig[0], bis: gueltig[gueltig.length - 1] };
}

// ── Texte ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const WOCHENTAG_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WOCHENTAG_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const SPRACHE_NAME: Record<string, string> = {
  de: 'Deutsch', sq: 'Albanisch', pt: 'Portugiesisch', it: 'Italienisch', fr: 'Französisch', es: 'Spanisch', ar: 'Arabisch', pl: 'Polnisch', en: 'Englisch',
};

/** 2026-12-03 → «03.12.2026» (dd.mm.yyyy, wie im Regierapport) */
export function datumText(isoDatum: string): string {
  const [j, m, t] = isoDatum.slice(0, 10).split('-');
  return `${t}.${m}.${j}`;
}
/** Zeitpunkt → «14:32» (Schweizer Zeit) */
export function uhrText(zeit: string | null | undefined): string | null {
  if (!zeit) return null;
  const d = new Date(zeit);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' });
}
/** Zeitpunkt → «03.12.2026, 14:32» */
export function zeitpunktText(zeit: string | null | undefined): string | null {
  if (!zeit) return null;
  const d = new Date(zeit);
  if (Number.isNaN(d.getTime())) return null;
  const tag = d.toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' });
  return `${tag}, ${uhrText(zeit)}`;
}
export function zeitraumText(z: Zeitraum): string {
  return z.von === z.bis ? datumText(z.von) : `${datumText(z.von)} – ${datumText(z.bis)}`;
}
/** Minuten → «24.0 h» (DE mit Komma: «24,0 h», wie die Mengen im Stundenlohnzettel) */
export function h(min: number, land: Land = 'CH'): string {
  const s = stunden(min);
  return `${land === 'DE' ? s.replace('.', ',') : s} h`;
}

const REGIE_STAND: Record<string, string> = {
  entwurf: 'Entwurf', versendet: 'beim Kunden', rueckfrage: 'Rückfrage des Kunden', frist_abgelaufen: 'beim Kunden, Frist abgelaufen',
  bestaetigt: 'bestätigt', verworfen: 'verworfen',
};
const KANAL: Record<string, string> = { telefon: 'am Telefon', mail: 'per Mail', vor_ort: 'vor Ort' };
const ABWEICHUNG: Record<string, string> = { wartezeit: 'Wartezeit', kaputt: 'etwas kaputt', schaden: 'etwas kaputt', regie: 'Regie' };

// ── Ergebnis ───────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Optionen {
  namenAusblenden: boolean;
  fotos: boolean;
  land: Land;
  /** Heute (ISO) — Tage danach erscheinen nicht */
  heute: string;
}

export interface PersonZeile { name: string; zeiten: string | null; normalMin: number; ueberMin: number; totalMin: number }
export interface TeamTag {
  teamId: string;
  team: string;
  /** «Team 3 meldet 3 Personen · 24.0 h» */
  satz: string;
  anzahl: number;
  totalMin: number;
  ueberMin: number;
  gemeldetUm: string | null;
  /** Leer bei «Namen ausblenden» */
  personen: PersonZeile[];
  notiz: { text: string; sprache: string | null; uebersetzt: boolean } | null;
  /** Sprachnotiz ohne Text (Aufnahme liegt als Beleg vor) */
  nurAudio: boolean;
  abweichung: string | null;
}
export interface FotoRef { pfad: string; datum: string; uhr: string | null; quelle: RohFoto['quelle']; text: string }
export interface Hinweis { art: 'einsatz' | 'material' | 'auftrag' | 'nachtrag' | 'regie' | 'ausfall' | 'plan'; titel: string; text: string; ton?: 'gut' | 'warn' | 'neutral' }
export interface WetterAnzeige {
  art: WetterArt;
  /** «Regen · 4–9 °C · 12 mm · Böen bis 80 km/h» */
  text: string;
  temperatur: string | null;
  regenMm: number | null;
  boeKmh: number | null;
  warnungen: Warnung[];
  stark: boolean;
  gebiet: boolean;
  /** Beispielwetter der Demo, keine Prognose */
  demo: boolean;
}
export interface Tag {
  datum: string;
  wochentag: string;
  wochentagKurz: string;
  datumText: string;
  feiertag: string | null;
  wochenende: boolean;
  wetter: WetterAnzeige | null;
  teams: TeamTag[];
  hinweise: Hinweis[];
  fotos: FotoRef[];
  /** Kein Team hat gemeldet */
  ohneMeldung: boolean;
  /** Ein Team war eingeplant, aber es kam keine Meldung */
  geplantOhneMeldung: string[];
  /** Heute eingeplant, Meldung kommt erst am Abend — keine Lücke */
  ausstehend: string[];
  /** Starke Wetterwarnung an einem Tag, an dem eingeplant war oder gemeldet wurde — im Tagebuch hervorgehoben */
  wetterTag: boolean;
  personenMin: number;
}
/** Leere Tage hintereinander (Wochenende, Feiertage ohne Daten) — eine kompakte Zeile */
export interface LeerBlock { von: string; bis: string; text: string; grund: string }
export type Eintrag = { art: 'tag'; tag: Tag } | { art: 'leer'; block: LeerBlock };

export interface Zusammenfassung {
  arbeitstage: number;
  personenMin: number;
  personen: number;
  teams: string[];
  tageRegen: number;
  tageSturm: number;
  tageFrost: number;
  tageSchnee: number;
  tageOhneMeldungGeplant: number;
  fotos: number;
  nachtraege: number;
  zusatzauftraege: number;
  regierapporte: number;
}

export interface Bautagebuch {
  titel: string;
  baustelle: { name: string; kontoNr: string; adresse: string | null };
  kunde: { name: string; adresse: string | null; ansprechperson: string | null } | null;
  zeitraum: Zeitraum;
  /** Bis wohin Tage gezeigt werden (höchstens heute) */
  zeitraumBisAnzeige: string;
  erstelltVon: string | null;
  namenAusblenden: boolean;
  land: Land;
  regie: boolean;
  zusammenfassung: Zusammenfassung;
  eintraege: Eintrag[];
  tage: Tag[];
  /** Woher das Wetter stammt — nur «ort» darf «Lokalprognose für den Ort der Baustelle» heissen */
  wetterHerkunft: WetterHerkunft;
}

export type WetterHerkunft = 'ort' | 'gebiet' | 'demo' | 'gemischt' | 'keins';

/** Ehrlicher Satz zur Herkunft des Wetters (Lesehilfe in Vorschau und PDF) */
export function wetterHinweis(h: WetterHerkunft, land: Land): string {
  switch (h) {
    case 'ort': return 'Wetter: Lokalprognose von MeteoSchweiz für den Ort der Baustelle am jeweiligen Tag (Quelle: MeteoSchweiz).';
    case 'gebiet': return 'Wetter: Lokalprognose von MeteoSchweiz, an Tagen mit «Region» für die Region der Firma, nicht genau für die Baustelle (Quelle: MeteoSchweiz).';
    case 'demo': return 'Wetter: Beispielwetter (Demo), keine echte Prognose.';
    case 'gemischt': return 'Wetter: teils Lokalprognose von MeteoSchweiz, teils Beispielwetter (Demo).';
    default: return land === 'DE' ? 'Kein Wetter: die Prognose von MeteoSchweiz gibt es nur für Orte in der Schweiz.' : 'Für diesen Zeitraum ist kein Wetter gespeichert.';
  }
}

/** Kurz für die Fusszeile; leer = nichts schreiben */
export function wetterFuss(h: WetterHerkunft): string {
  return h === 'ort' || h === 'gebiet' ? 'Wetter: Quelle MeteoSchweiz'
    : h === 'demo' ? 'Wetter: Beispielwetter (Demo)'
      : h === 'gemischt' ? 'Wetter: MeteoSchweiz / Beispielwetter (Demo)' : '';
}

function herkunftVon(wetter: RohWetter[]): WetterHerkunft {
  if (wetter.length === 0) return 'keins';
  const demo = wetter.filter((w) => w.quelle === 'demo').length;
  if (demo === wetter.length) return 'demo';
  if (demo > 0) return 'gemischt';
  return wetter.some((w) => w.gebiet) ? 'gebiet' : 'ort';
}

const ANREDEN = new Set(['herr', 'herrn', 'hr', 'frau', 'fr', 'dr', 'prof', 'ing', 'dipl', 'familie', 'fam', 'signor', 'signora', 'madame', 'monsieur', 'senhor', 'senhora', 'pan', 'pani']);
/** Anrede vor einem Namen im Text: «Frau Keller», «Hr. Meier», «Dr. Graf» */
const ANREDE_MUSTER = '(?:Frau|Herrn?|Hr\\.|Fr\\.|Dr\\.|Prof\\.|Familie|Fam\\.|Signora?|Madame|Monsieur)';
/** Nachnamen, die auch ein normales Wort sind («im Keller», «der Bauer», «müller» klein) — allein nie ersetzt */
const NAME_IST_WORT = new Set([
  'keller', 'bauer', 'koch', 'schmid', 'schmied', 'müller', 'fischer', 'weber', 'wagner', 'schneider', 'maurer', 'maler',
  'zimmermann', 'gärtner', 'schreiner', 'schlosser', 'becker', 'decker', 'meister', 'graf', 'wolf', 'fuchs', 'hahn',
  'vogel', 'berg', 'stein', 'bach', 'busch', 'lang', 'klein', 'gross', 'jung', 'alt', 'weiss', 'schwarz', 'braun',
  'winter', 'sommer', 'frei', 'mann', 'stark', 'wirt', 'dach', 'holz', 'kraus', 'hirt', 'senn',
]);
/** Präposition mit Artikel davor: «im Keller», «beim Bauer» — danach steht kein Name */
const PRAEP_DAVOR = /(?:^|[^\p{L}])(?:im|am|beim|vom|zum|zur|ins|ans|aufs|übers|unterm|überm|hinterm|vorm)\s+$/iu;

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORTGRENZE_V = '(?<![\\p{L}\\p{N}])';
const WORTGRENZE_N = '(?![\\p{L}\\p{N}])';

function namensTeile(n: string): string[] {
  return n.trim().split(/\s+/).filter((w) => w && !ANREDEN.has(w.toLowerCase().replace(/\.$/, '')));
}

/**
 * Namen in einem Freitext durch «[Name]» ersetzen (ganze Wörter, längere zuerst), ohne normale Wörter zu treffen:
 * - Vor- und Nachname zusammen (bei allen) und ein Name nach einer Anrede («Frau Keller» → «Frau [Name]») immer;
 * - Mitarbeitende zusätzlich einzeln («Marco»), ausser der Teil ist auch ein normales Wort (`NAME_IST_WORT`) oder steht
 *   nach Präposition mit Artikel («im Keller»);
 * - Kundenkontakte nie einzeln — «Netz im Keller verstaut» bleibt stehen.
 */
export function namenErsetzen(text: string, mitarbeitende: readonly string[], kontakte: readonly string[] = []): string {
  const ganz = new Set<string>();
  const teileAlle = new Set<string>();
  const teileMa = new Set<string>();
  for (const [liste, ma] of [[mitarbeitende, true], [kontakte, false]] as const) {
    for (const n of liste) {
      const voll = n.trim();
      const teile = namensTeile(voll);
      if (voll.length >= 3 && teile.length >= 1 && (teile.length >= 2 || voll !== teile[0])) ganz.add(voll);   // «Frau Keller», «P. Meier»
      if (teile.length >= 2) ganz.add(teile.join(' '));
      for (const w of teile) {
        if (w.replace(/\.$/, '').length < 3) continue;
        teileAlle.add(w);
        if (ma) teileMa.add(w);
      }
    }
  }
  let t = text;
  const muster = (xs: Iterable<string>) => [...xs].sort((a, b) => b.length - a.length).map(esc).join('|');
  if (ganz.size) t = t.replace(new RegExp(`${WORTGRENZE_V}(?:${muster(ganz)})${WORTGRENZE_N}`, 'gu'), '[Name]');
  if (teileAlle.size) t = t.replace(new RegExp(`${WORTGRENZE_V}(${ANREDE_MUSTER})\\s+(?:${muster(teileAlle)})${WORTGRENZE_N}`, 'gu'), '$1 [Name]');
  const einzeln = [...teileMa].filter((w) => !NAME_IST_WORT.has(w.toLowerCase()));
  if (einzeln.length) {
    t = t.replace(new RegExp(`${WORTGRENZE_V}(?:${muster(einzeln)})${WORTGRENZE_N}`, 'gu'), (treffer, pos: number, ganzText: string) =>
      PRAEP_DAVOR.test(ganzText.slice(Math.max(0, pos - 12), pos)) ? treffer : '[Name]');
  }
  return t.replace(/\[Name\](\s+\[Name\])+/g, '[Name]');
}

function wetterAnzeige(w: RohWetter | undefined): WetterAnzeige | null {
  if (!w) return null;
  const warn = warnungen(w);
  const teile: string[] = [];
  const t = temperaturText(w);
  if (t) teile.push(t);
  if ((w.regen_mm ?? 0) >= 0.5) teile.push(`${(w.regen_mm ?? 0) < 5 ? (w.regen_mm ?? 0).toFixed(1).replace('.0', '') : Math.round(w.regen_mm ?? 0)} mm Regen`);
  if ((w.boe_kmh ?? 0) >= 30) teile.push(`Böen bis ${Math.round(w.boe_kmh ?? 0)} km/h`);
  const ART_WORT: Record<WetterArt, string> = {
    sonnig: 'Sonnig', teils: 'Teils sonnig', bewoelkt: 'Bewölkt', nebel: 'Nebel', regen: 'Regen', schneeregen: 'Schneeregen', schnee: 'Schnee', gewitter: 'Gewitter',
  };
  return {
    art: wetterArt(w),
    text: [ART_WORT[wetterArt(w)], ...teile].join(' · '),
    temperatur: t,
    regenMm: w.regen_mm,
    boeKmh: w.boe_kmh,
    warnungen: warn,
    stark: warn.some((x) => x.stark),
    gebiet: !!w.gebiet,
    demo: w.quelle === 'demo',
  };
}

function personenText(n: number): string {
  return n === 1 ? '1 Person' : `${n} Personen`;
}

/**
 * Alles zusammenstellen. `zeitraum` ist der gewählte; Tage nach `opt.heute` fallen weg (das Tagebuch hält fest, was
 * war — nicht, was geplant ist).
 */
export function bautagebuchBauen(roh: BautagebuchRoh, zeitraum: Zeitraum, opt: Optionen): Bautagebuch {
  const B = begriffe(opt.land);
  const teamName = new Map(roh.teams.map((t) => [t.id, t.name]));
  const tname = (id: string | null | undefined) => (id ? teamName.get(id) ?? 'Team' : 'Team');
  const bisAnzeige = zeitraum.bis > opt.heute ? opt.heute : zeitraum.bis;
  const imZeitraum = (d: string) => d >= zeitraum.von && d <= bisAnzeige;

  // Alle Namen (für «Namen ausblenden» in Freitexten)
  // Alle Mitarbeitenden der Firma (nicht nur die im Zeitraum) und alle Kundenkontakte, die irgendwo stehen
  // Mitarbeitende (alle der Firma, dazu Gemeldete, wer es erstellt) und Kundenkontakte getrennt: Kontakte werden nur mit
  // Anrede oder ganzem Namen ersetzt (namenErsetzen)
  const mitarbeitende = new Set<string>(roh.namen ?? []);
  for (const m of roh.meldungen) for (const z of m.zeiten) if (z.name) mitarbeitende.add(z.name);
  for (const a of roh.ausfaelle) if (a.name) mitarbeitende.add(a.name);
  if (roh.erstellt_von) mitarbeitende.add(roh.erstellt_von);
  for (const f of roh.fotos) if (f.quelle === 'chat' && f.titel) mitarbeitende.add(f.titel);
  const kontakte = new Set<string>();
  if (roh.kunde?.ansprechperson) kontakte.add(roh.kunde.ansprechperson);
  for (const a of roh.auftraege) for (const n of [a.besteller_name, a.nachtrag?.unterschrieben_von]) if (n) kontakte.add(n);
  for (const r of roh.regie) if (r.unterschrieben_von) kontakte.add(r.unterschrieben_von);
  const verdeckt = opt.namenAusblenden;
  const frei = (s: string) => (opt.namenAusblenden ? namenErsetzen(s, [...mitarbeitende], [...kontakte]) : s);

  const wetterAm = new Map(roh.wetter.map((w) => [w.datum, w]));
  const meldungenAm = new Map<string, RohMeldung[]>();
  for (const m of roh.meldungen) if (imZeitraum(m.datum)) meldungenAm.set(m.datum, [...(meldungenAm.get(m.datum) ?? []), m]);

  const tage: Tag[] = [];
  const eintraege: Eintrag[] = [];
  let leer: LeerBlock | null = null;
  const personenIds = new Set<string>();
  const teamsMitMeldung = new Set<string>();
  let fotosGesamt = 0;

  for (let d = ausIso(zeitraum.von); iso(d) <= bisAnzeige; d = addTage(d, 1)) {
    const datum = iso(d);
    const wt = d.getDay();
    const ft = feiertag(datum);
    const wochenende = wt === 0 || wt === 6;
    const meld = (meldungenAm.get(datum) ?? []).slice().sort((a, b) => tname(a.team_id).localeCompare(tname(b.team_id), 'de', { numeric: true }));

    // Teams mit Meldung
    const teams: TeamTag[] = meld.map((m) => {
      teamsMitMeldung.add(m.team_id);
      const personen = m.zeiten
        .slice()
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'de'))
        .map((z) => {
          personenIds.add(z.mitarbeiter_id);
          return {
            name: z.name ?? 'Person',
            zeiten: zeitenText(z),
            normalMin: z.normal_min,
            ueberMin: z.ueber_min,
            totalMin: z.normal_min + z.ueber_min,
          };
        });
      const totalMin = personen.reduce((s, p) => s + p.totalMin, 0);
      const ueberMin = personen.reduce((s, p) => s + p.ueberMin, 0);
      const sprache = m.transkript_sprache && SPRACHE_NAME[m.transkript_sprache] ? m.transkript_sprache : null;
      const notizText = m.transkript?.trim() ? frei(m.transkript.trim()) : null;
      return {
        teamId: m.team_id,
        team: tname(m.team_id),
        satz: `${tname(m.team_id)} meldet ${personenText(personen.length)} · ${h(totalMin, opt.land)}`,
        anzahl: personen.length,
        totalMin,
        ueberMin,
        gemeldetUm: uhrText(m.gemeldet_am),
        personen: opt.namenAusblenden ? [] : personen,
        notiz: notizText ? { text: notizText, sprache: sprache ? SPRACHE_NAME[sprache] : null, uebersetzt: !!sprache && sprache !== 'de' } : null,
        nurAudio: !notizText && m.audio,
        abweichung: !m.normalfall && m.abweichung_typ ? (ABWEICHUNG[m.abweichung_typ] === 'Regie' ? B.regie : ABWEICHUNG[m.abweichung_typ] ?? m.abweichung_typ) : null,
      };
    });

    // Einsätze an diesem Tag
    const einsaetze = roh.einsaetze.filter((e) => e.von <= datum && e.bis >= datum);
    const gemeldeteTeams = new Set(meld.map((m) => m.team_id));
    const ohneMeldung = [...new Set(einsaetze.filter((e) => !gemeldeteTeams.has(e.team_id) && !wochenende && !ft).map((e) => tname(e.team_id)))];
    // Heute kann die Meldung am Abend noch kommen — das ist keine Lücke, nur «noch offen»
    const heuteOffen = datum === opt.heute ? ohneMeldung : [];
    const geplantOhneMeldung = datum === opt.heute ? [] : ohneMeldung;

    const hinweise: Hinweis[] = [];
    for (const e of einsaetze) {
      if (!e.hinweis && e.beginn_min == null && !e.treffpunkt) continue;
      const teile = [
        e.beginn_min != null ? `Beginn ${uhrzeit(e.beginn_min)}` : null,
        e.treffpunkt === 'werkhof' ? 'Treffpunkt Werkhof' : e.treffpunkt === 'baustelle' ? 'Treffpunkt Baustelle' : null,
        e.hinweis ? frei(e.hinweis) : null,
      ].filter(Boolean);
      // Gleicher Hinweis jeden Tag eines langen Einsatzes wäre Lärm: nur am ersten Tag im Zeitraum
      if (datum !== (e.von < zeitraum.von ? zeitraum.von : e.von)) continue;
      hinweise.push({ art: 'einsatz', titel: `Einsatz ${tname(e.team_id)}`, text: teile.join(' · '), ton: 'neutral' });
    }
    for (const t of geplantOhneMeldung) hinweise.push({ art: 'plan', titel: `${t} eingeplant`, text: 'keine Meldung', ton: 'warn' });

    // Material (Liste für diesen Tag)
    for (const l of roh.material.filter((x) => x.tag === datum)) {
      const pos = l.positionen.map((p) => (p.menge ? `${p.menge} ${p.bezeichnung}` : p.bezeichnung)).join(', ');
      const text = [pos, l.bemerkung ? frei(l.bemerkung) : null].filter(Boolean).join(' — ');
      hinweise.push({ art: 'material', titel: `Material · ${tname(l.team_id)}`, text: `${text}${l.erledigt ? ' (bereitgestellt)' : ''}`, ton: 'neutral' });
    }

    // Zusatzaufträge und Nachträge (am ersten Tag im Zeitraum)
    for (const a of roh.auftraege) {
      const start = a.tag < zeitraum.von ? zeitraum.von : a.tag;
      if (start !== datum) continue;
      const bis = a.geplant_bis && a.geplant_bis !== a.tag ? ` (bis ${datumText(a.geplant_bis)})` : '';
      const wer = verdeckt
        ? `vom Kunden${a.besteller_rolle ? ` (${a.besteller_rolle})` : ''}`
        : [a.besteller_name, a.besteller_rolle ? `(${a.besteller_rolle})` : null].filter(Boolean).join(' ');
      const wie = a.kanal ? KANAL[a.kanal] ?? a.kanal : null;
      const kopf = `Zusatzauftrag · ${taetigkeitText(a.taetigkeit)}${bis}`;
      const text = [a.notiz ? frei(a.notiz) : null, wer ? `Bestellt ${verdeckt ? '' : 'von '}${wer}${wie ? ' ' + wie : ''}` : null].filter(Boolean).join(' — ');
      if (a.nachtrag) {
        const n = a.nachtrag;
        const stand = n.unterschrieben_am
          ? (verdeckt ? `vom Kunden unterschrieben am ${zeitpunktText(n.unterschrieben_am)} Uhr`
            : `unterschrieben${n.unterschrieben_von ? ` von ${n.unterschrieben_von}` : ''} am ${zeitpunktText(n.unterschrieben_am)} Uhr`)
          : n.abgelehnt_am ? `vom Kunden abgelehnt am ${zeitpunktText(n.abgelehnt_am)} Uhr`
          : n.versendet_am ? 'wartet auf die Unterschrift des Kunden' : 'noch nicht gesendet';
        hinweise.push({ art: 'nachtrag', titel: `Nachtrag · ${taetigkeitText(a.taetigkeit)}${bis}`, text: [text, `Nachtrag ${stand}`].filter(Boolean).join(' — '), ton: n.unterschrieben_am ? 'gut' : n.abgelehnt_am ? 'warn' : 'neutral' });
      } else {
        hinweise.push({ art: 'auftrag', titel: kopf, text: text || '—', ton: 'neutral' });
      }
    }

    // Regie (ohne Betrag)
    for (const r of roh.regie.filter((x) => x.tag === datum)) {
      const stand = REGIE_STAND[r.status] ?? r.status;
      const best = r.status === 'bestaetigt' && r.bestaetigt_am
        ? (verdeckt ? `vom Kunden bestätigt am ${zeitpunktText(r.bestaetigt_am)} Uhr`
          : `bestätigt${r.unterschrieben_von ? ` von ${r.unterschrieben_von}` : ''} am ${zeitpunktText(r.bestaetigt_am)} Uhr`)
        : stand;
      hinweise.push({ art: 'regie', titel: `${B.regierapport}${r.nummer ? ' ' + r.nummer : ''}`, text: [r.beschrieb ? frei(r.beschrieb) : null, best].filter(Boolean).join(' — '), ton: r.status === 'bestaetigt' ? 'gut' : 'neutral' });
    }

    // Ausfälle (Fehlmeldung, Abwesenheit) — ohne Grund, bei «Namen ausblenden» nur die Zahl
    const ausfaelle = roh.ausfaelle.filter((a) => a.datum === datum);
    const jeTeam = new Map<string, RohAusfall[]>();
    for (const a of ausfaelle) jeTeam.set(a.team_id, [...(jeTeam.get(a.team_id) ?? []), a]);
    for (const [teamId, liste] of jeTeam) {
      const eindeutig = [...new Map(liste.map((a) => [a.mitarbeiter_id, a])).values()];
      const fehlt = eindeutig.filter((a) => a.art === 'fehlt');
      const weg = eindeutig.filter((a) => a.art !== 'fehlt');
      const teile: string[] = [];
      const namen = (l: RohAusfall[]) => (opt.namenAusblenden ? personenText(l.length) : l.map((a) => a.name ?? 'Person').join(', '));
      if (fehlt.length) teile.push(`${namen(fehlt)} ${fehlt.length === 1 ? 'fehlt' : 'fehlen'} (vom Team gemeldet)`);
      if (weg.length) {
        const feiertagAlle = weg.every((a) => a.art === 'feiertag');
        teile.push(`${namen(weg)} ${feiertagAlle ? 'frei (Feiertag)' : 'abwesend'}`);
      }
      hinweise.push({ art: 'ausfall', titel: `Ausfall · ${tname(teamId)}`, text: teile.join(' · '), ton: 'warn' });
    }

    // Fotos
    const fotos: FotoRef[] = !opt.fotos ? [] : roh.fotos
      .filter((f) => f.datum === datum)
      .map((f) => {
        const uhr = uhrText(f.zeit);
        const von = f.quelle === 'meldung' ? tname(f.team_id)
          : f.quelle === 'chat' ? (opt.namenAusblenden ? (f.team_id ? tname(f.team_id) : 'Chat') : `Chat · ${f.titel ?? tname(f.team_id)}`)
          : f.quelle === 'regie' ? `${B.regierapport}${f.titel ? ' ' + f.titel : ''}`
          : `Unterlage${f.titel ? ' · ' + frei(f.titel) : ''}`;
        return { pfad: f.pfad, datum, uhr, quelle: f.quelle, text: uhr ? `${von} · ${uhr}` : von };
      });
    fotosGesamt += fotos.length;

    const w = wetterAnzeige(wetterAm.get(datum));
    const personenMin = teams.reduce((s, t) => s + t.totalMin, 0);
    const relevant = teams.length > 0 || einsaetze.length > 0;
    const tag: Tag = {
      datum, wochentag: WOCHENTAG_LANG[wt], wochentagKurz: WOCHENTAG_KURZ[wt], datumText: datumText(datum),
      feiertag: ft, wochenende, wetter: w, teams, hinweise, fotos,
      ohneMeldung: teams.length === 0,
      geplantOhneMeldung,
      ausstehend: heuteOffen,
      wetterTag: !!w?.stark && relevant,
      personenMin,
    };

    // Ganz leere Wochenend-/Feiertage zusammenfassen; leere Arbeitstage bleiben einzeln (mit Wetter)
    const ganzLeer = teams.length === 0 && hinweise.length === 0 && fotos.length === 0;
    if (ganzLeer && (wochenende || ft)) {
      const grund = ft ? ft : 'Wochenende';
      if (leer && leer.grund === grund && iso(addTage(ausIso(leer.bis), 1)) === datum) leer.bis = datum;
      else { leer = { von: datum, bis: datum, text: '', grund }; eintraege.push({ art: 'leer', block: leer }); }
      continue;
    }
    leer = null;
    tage.push(tag);
    eintraege.push({ art: 'tag', tag });
  }
  for (const e of eintraege) {
    if (e.art !== 'leer') continue;
    const b = e.block;
    const a = ausIso(b.von), z = ausIso(b.bis);
    b.text = b.von === b.bis
      ? `${WOCHENTAG_KURZ[a.getDay()]} ${datumText(b.von)}`
      : `${WOCHENTAG_KURZ[a.getDay()]} ${datumText(b.von)} – ${WOCHENTAG_KURZ[z.getDay()]} ${datumText(b.bis)}`;
  }

  // Zusammenfassung
  const mitMeldung = tage.filter((t) => t.teams.length > 0);
  const wetterTage = tage.filter((t) => t.wetter && (t.teams.length > 0 || t.geplantOhneMeldung.length > 0 || !t.wochenende));
  const hat = (t: Tag, ...arten: Warnung['art'][]) => !!t.wetter?.warnungen.some((x) => arten.includes(x.art));
  const auftraegeIm = roh.auftraege.filter((a) => (a.tag < zeitraum.von ? zeitraum.von : a.tag) <= bisAnzeige && (a.geplant_bis ?? a.tag) >= zeitraum.von);
  const zusammenfassung: Zusammenfassung = {
    arbeitstage: mitMeldung.length,
    personenMin: tage.reduce((s, t) => s + t.personenMin, 0),
    personen: personenIds.size,
    teams: [...teamsMitMeldung].map((id) => tname(id)).sort((a, b) => a.localeCompare(b, 'de', { numeric: true })),
    tageRegen: wetterTage.filter((t) => hat(t, 'regen', 'starkregen', 'gewitter')).length,
    tageSturm: wetterTage.filter((t) => hat(t, 'sturm')).length,
    tageFrost: wetterTage.filter((t) => hat(t, 'frost')).length,
    tageSchnee: wetterTage.filter((t) => hat(t, 'schnee')).length,
    tageOhneMeldungGeplant: tage.filter((t) => t.geplantOhneMeldung.length > 0 && t.teams.length === 0).length,
    fotos: fotosGesamt,
    nachtraege: auftraegeIm.filter((a) => a.nachtrag).length,
    zusatzauftraege: auftraegeIm.filter((a) => !a.nachtrag).length,
    regierapporte: roh.regie.filter((r) => imZeitraum(r.tag)).length,
  };

  const bs = roh.baustelle;
  const adresse = [bs.strasse, [bs.plz, bs.ort].filter(Boolean).join(' ')].filter((x) => x && x.trim()).join(', ') || null;
  return {
    titel: 'Bautagebuch',
    baustelle: { name: bs.bezeichnung?.trim() || `Konto ${bs.konto_nr}`, kontoNr: bs.konto_nr, adresse },
    // Ausgeblendet: keine «z. H.»-Zeile (ohne Namen sagt sie nichts)
    kunde: roh.kunde && verdeckt ? { ...roh.kunde, ansprechperson: null } : roh.kunde,
    zeitraum,
    zeitraumBisAnzeige: bisAnzeige,
    // Ausgeblendet: statt der Person, die es erstellt hat, die Firma
    erstelltVon: verdeckt ? roh.firma.name || null : roh.erstellt_von,
    namenAusblenden: opt.namenAusblenden,
    land: opt.land,
    regie: roh.firma.regie,
    zusammenfassung,
    eintraege,
    tage,
    wetterHerkunft: herkunftVon(roh.wetter.filter((w) => imZeitraum(w.datum))),
  };
}

/** Kurzer Dateiname: «Bautagebuch_903673_2026-11-30_bis_2026-12-06.pdf» (ohne Sonderzeichen) */
export function dateiName(bt: Pick<Bautagebuch, 'baustelle' | 'zeitraum' | 'zeitraumBisAnzeige'>): string {
  const bis = bt.zeitraumBisAnzeige < bt.zeitraum.bis ? bt.zeitraumBisAnzeige : bt.zeitraum.bis;
  const nr = bt.baustelle.kontoNr.replace(/[^0-9A-Za-z-]/g, '') || 'Baustelle';
  return `Bautagebuch_${nr}_${bt.zeitraum.von}${bis !== bt.zeitraum.von ? `_bis_${bis}` : ''}.pdf`;
}

/** Alle Texte eines Tagebuchs (für Tests: «kein Betrag», «kein Name») */
export function alleTexte(bt: Bautagebuch): string {
  const t: string[] = [bt.titel, bt.baustelle.name, bt.baustelle.adresse ?? '', bt.kunde?.name ?? '', bt.erstelltVon ?? ''];
  for (const e of bt.eintraege) {
    if (e.art === 'leer') { t.push(e.block.text, e.block.grund); continue; }
    const g = e.tag;
    t.push(g.wochentag, g.datumText, g.wetter?.text ?? '', ...(g.wetter?.warnungen.map((w) => w.text) ?? []));
    for (const x of g.teams) {
      t.push(x.satz, x.notiz?.text ?? '', x.abweichung ?? '');
      for (const p of x.personen) t.push(p.name, p.zeiten ?? '');
    }
    for (const x of g.hinweise) t.push(x.titel, x.text);
    for (const f of g.fotos) t.push(f.text);
  }
  return t.join('\n');
}

/** Für den Test der harten Regeln: nirgends ein Geldbetrag (Fr., CHF, €, EUR, Rappen) */
export function ohneBetraege(text: string): boolean {
  return !/(\bFr\.\s?\d|\bCHF\b|€|\bEUR\b|\bRappen\b|\d+[.,]\d{2}\s?(Fr|CHF|€))/.test(text);
}
