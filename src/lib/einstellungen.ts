/**
 * Einstellungen der angemeldeten Firma — ein Code, pro Firma anders (Entscheid 02.10.2026).
 *
 * Jede Firma arbeitet anders: die eine will nur das Wochenblatt (Normal + Überstunden), die andere
 * dazu Regie (bei Überstunden «War das Regie?»). Statt zwei Zweigen gibt es Schalter. (Die Mehrkostenanzeige
 * «Bauleitung informieren» ist am 06.10.2026 auf Wunsch von Amir ganz entfernt worden.)
 *
 * Seit Migration 0019 stehen sie in der Zeile der Firma (Tabelle `firma`), nicht mehr global in
 * `konfiguration`. Erst dadurch kann dieselbe App der einen Firma die Regie-Fassung zeigen und der
 * anderen das Wochenblatt. Gelesen wird nach der Anmeldung, einmal, danach aus dem Zwischenspeicher:
 * die Erfassung läuft offline und darf auf keine Abfrage warten.
 */
import { supabase } from './supabase';
import { NORMALTAG_MIN } from './datum';
import { FEIERABEND_STANDARD, gueltigerFeierabend, type Fenster } from './standort';
import { landAus, landSetzen, type Land } from './land';
import { ARBEITSTAG_STANDARD, ZNUENI_STANDARD, gueltigerArbeitstag, markiertePersonen, pausePasst, uhrzeit, type Arbeitstag, type Znueni } from './zeiten';

export interface Einstellungen {
  /** 'wochenblatt' = nur Normal + Überstunden · 'regie' = zusätzlich bei Überstunden «War das Regie?» → «Wer wollte das?», Stunden je Person */
  erfassung: 'wochenblatt' | 'regie';
  /** 'stunden' = nur Stunden, Export, Verwaltung · 'voll' = alles wie der Bauführer */
  sekretariat: 'stunden' | 'voll';
  /** Normaler Arbeitstag in Minuten (Migration 0026) — alles darüber sind Überstunden. Gerüst GmbH 504 = 8.4 h. */
  normaltagMin: number;
  /**
   * «Gelb markieren ab» in Minuten (Migration 0028): erst ab diesem Tagestotal einer Person wird ein Tag mit
   * Überstunden gelb. null = wie der normale Arbeitstag, jede Überstunde wird gelb. Gerüst GmbH 540 = 9.0 h.
   */
  markierenAbMin: number | null;
  /** Beginn der Pause am Morgen in Minuten (Migration 0044, vorher immer 9:00). Standard 540 = 9:00. */
  znueniVonMin: number;
  /** Ende der Pause am Morgen in Minuten (Migration 0036). Standard 570 = 9:30, Gerüst GmbH 555 = 9:15. */
  znueniBisMin: number;
  /** Znüni immer abziehen (Gerüst GmbH, Arbnor 10.10.2026) statt nur auf Knopfdruck. */
  znueniImmer: boolean;
  /**
   * Lieferwagen für Subunternehmer: Rappen pro Tag (Migration 0036, Arbnor 10.10.2026: Fr. 100). null = die Datenbank
   * kennt die Spalte noch nicht — dann gibt es den Haken beim Melden nicht (sonst bliebe die Meldung in der Warteschlange).
   */
  lieferwagenTagRp: number | null;
  /**
   * Sprachnotiz bei Überstunden Pflicht ab diesem Tagestotal einer Person in Minuten (0045/0046, 14.10.2026; Gerüst
   * GmbH 540 = 9.0 h, Amir: «bei Arbnor ab 9 h muss man erklären»). null = jede Überstunde. Darunter freiwillig;
   * Regie braucht immer eine Notiz. Gebaut wie «Gelb markieren ab».
   */
  notizPflichtAbMin: number | null;
  /** Arbeitsbeginn in Minuten (Migration 0047, Amir 15.10.2026). Standard 420 = 7:00. */
  arbeitsbeginnMin: number;
  /** Mittag von–bis in Minuten (0047), unbezahlt, im Teamgerät als Lücke vorgegeben. Standard 720–780 = 12:00–13:00. */
  mittagVonMin: number;
  mittagBisMin: number;
  /** Feierabend in Minuten (Migration 0067): bis dann teilt das Teamgerät den Live-Standort. Standard 1080 = 18:00. */
  feierabendMin: number;
  /**
   * Zusatzfunktionen (Migration 0061, 03.12.2026): so, wie sie in der Datenbank stehen. Abfragen immer über
   * `funktion()` — dort gilt auch, dass Unterschrift und Nachtrag nur mit Regie wirken.
   */
  funktionen: Record<Zusatzfunktion, boolean>;
  /**
   * Land der Firma (Migration 0075, T-54): 'CH' = wie bisher, 'DE' = deutsche Begriffe, Euro, Rundung auf den Cent
   * (lib/land.ts). Setzt bei echten Firmen nur PureFlow (wie die Zusatzfunktionen), in der Demo-Firma das Büro.
   */
  land: Land;
}

/**
 * Zusatzfunktionen je Firma (0061) — kommen mit der Ausbaustufe für eine neue Gerüstbaufirma. Bei echten Firmen
 * stellt sie nur PureFlow ein (die Datenbank sperrt das Büro, `firma_schutz`), in der Demo-Firma das Büro selbst.
 */
export type Zusatzfunktion = 'unterschrift' | 'nachtrag' | 'material' | 'serien' | 'chat' | 'standort' | 'leitstand' | 'hintergrund' | 'bautagebuch';
/** Alle Zusatzfunktionen in der Reihenfolge, in der sie in Verwaltung → Einstellungen stehen. */
export const ZUSATZFUNKTIONEN: readonly Zusatzfunktion[] = ['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort', 'leitstand', 'bautagebuch', 'hintergrund'];
/**
 * Die sechs Schalter aus 0061 werden zusammen gelesen. `leitstand` (0070, T-27), `hintergrund` (0072, T-40) und
 * `bautagebuch` (0076, T-69) je für sich: fehlt nur eine dieser Spalten, bleiben die übrigen gültig — sonst schaltete eine fehlende 0070/0072 alle
 * Zusatzfunktionen aus.
 */
const FUNKTIONEN_0061: readonly Zusatzfunktion[] = ['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort'];
/**
 * Diese stehen in Verwaltung → Einstellungen nur in der Demo-Firma (zum Umschalten). Bei echten Firmen werden sie nicht
 * gezeigt und zählen nicht dafür, ob die Karte «Zusatzfunktionen» erscheint — der klassische Hintergrund (T-40) ist
 * nur Aussehen, die Gerüst GmbH soll keine neue Karte sehen (Amir: «sonst gleich lassen wie jetzt»).
 */
export const NUR_IN_DEMO_SICHTBAR: readonly Zusatzfunktion[] = ['hintergrund'];

/**
 * Welche Zusatzfunktionen die Karte in Verwaltung → Einstellungen zeigt: in der Demo-Firma (`waehlbar`) alle, bei echten
 * Firmen nur die eingeschalteten ohne `NUR_IN_DEMO_SICHTBAR`. Leer = Karte versteckt.
 */
export function sichtbareZusatzfunktionen(stand: Record<Zusatzfunktion, boolean>, waehlbar: boolean): Zusatzfunktion[] {
  return ZUSATZFUNKTIONEN.filter((f) => waehlbar || (stand[f] === true && !NUR_IN_DEMO_SICHTBAR.includes(f)));
}
/** Diese wirken nur, wenn die Firma mit Regie arbeitet (`erfassung === 'regie'`) — ohne Regie gibt es nichts zu unterschreiben. */
export const NUR_MIT_REGIE: readonly Zusatzfunktion[] = ['unterschrift', 'nachtrag'];
const FUNKTION_SPALTE: Record<Zusatzfunktion, string> = {
  unterschrift: 'funk_unterschrift', nachtrag: 'funk_nachtrag', material: 'funk_material',
  serien: 'funk_serien', chat: 'funk_chat', standort: 'funk_standort', leitstand: 'funk_leitstand',
  hintergrund: 'funk_hintergrund_alt', bautagebuch: 'funk_bautagebuch',
};
const FUNKTIONEN_AUS: Record<Zusatzfunktion, boolean> = {
  unterschrift: false, nachtrag: false, material: false, serien: false, chat: false, standort: false, leitstand: false, hintergrund: false, bautagebuch: false,
};

/** Nur echte `true` zählen — alles andere (fehlt, null, Unsinn im Speicher) ist aus. */
function funktionenAus(x: unknown, spalte: (f: Zusatzfunktion) => string = (f) => f): Record<Zusatzfunktion, boolean> {
  const quelle = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const neu = { ...FUNKTIONEN_AUS };
  for (const f of ZUSATZFUNKTIONEN) neu[f] = quelle[spalte(f)] === true;
  return neu;
}

/** Für neue Firmen und solange nichts geladen ist: 9.0 h (wie die Vorgabe der Datenbank, 0046). */
const NOTIZ_PFLICHT_STANDARD = 540;

export const STANDARD: Einstellungen = {
  erfassung: 'wochenblatt', sekretariat: 'stunden', normaltagMin: NORMALTAG_MIN, markierenAbMin: null,
  znueniVonMin: ZNUENI_STANDARD.von, znueniBisMin: ZNUENI_STANDARD.bis, znueniImmer: false, lieferwagenTagRp: null,
  notizPflichtAbMin: NOTIZ_PFLICHT_STANDARD,
  arbeitsbeginnMin: ARBEITSTAG_STANDARD.beginn, mittagVonMin: ARBEITSTAG_STANDARD.mittagVon, mittagBisMin: ARBEITSTAG_STANDARD.mittagBis,
  feierabendMin: FEIERABEND_STANDARD,
  funktionen: FUNKTIONEN_AUS,
  land: 'CH',
};

/** Erlaubtes Tagestotal für «Sprachnotiz Pflicht ab»: 6.0 bis 12.0 h (Prüfregel 0046). null = jede Überstunde. */
function gueltigeNotizSchwelle(x: unknown): number | null | undefined {
  if (x === null) return null;
  return typeof x === 'number' && Number.isInteger(x) && x >= 360 && x <= 720 ? x : undefined;
}

/** Erlaubter Betrag pro Tag: Fr. 0 bis 1000 (Migration 0036). */
function gueltigerBetrag(x: unknown): number | null {
  return typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 100000 ? x : null;
}

/**
 * Erlaubte Pause am Morgen (Migration 0044, seit 0047 im Vormittag der Firma — wie die Prüfregel der Datenbank):
 * Dauer 5–60 Minuten, nicht vor Arbeitsbeginn, Ende spätestens zum Mittag (Standard 7:00–12:00). Fehlt der Beginn
 * (Zwischenspeicher von vor 0044), gilt 9:00.
 */
export const ZNUENI_BEREICH = { dauerMin: 5, dauerMax: 60 } as const;

export function gueltigeZnueni(von: unknown, bis: unknown, a: Arbeitstag = ARBEITSTAG_STANDARD): { von: number; bis: number } | null {
  const v = von === undefined || von === null ? ZNUENI_STANDARD.von : von;
  if (typeof v !== 'number' || typeof bis !== 'number' || !Number.isInteger(v) || !Number.isInteger(bis)) return null;
  const b = ZNUENI_BEREICH;
  if (bis < v + b.dauerMin || bis > v + b.dauerMax || !pausePasst({ von: v, bis }, a)) return null;
  return { von: v, bis };
}

/** Arbeitstag aus gespeicherten Werten — ungültig oder fehlend: der Standard (7:00, Mittag 12–13). */
function arbeitstagAus(x: { arbeitsbeginnMin?: unknown; mittagVonMin?: unknown; mittagBisMin?: unknown }): Arbeitstag {
  return gueltigerArbeitstag(x.arbeitsbeginnMin, x.mittagVonMin, x.mittagBisMin) ?? ARBEITSTAG_STANDARD;
}

/** Erlaubter Bereich für den normalen Arbeitstag: 6.0 bis 10.0 h, in Schritten von 6 Minuten (0.1 h). */
export const NORMALTAG_BEREICH = { min: 360, max: 600, schritt: 6 } as const;

function gueltigerNormaltag(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) && x >= NORMALTAG_BEREICH.min && x <= NORMALTAG_BEREICH.max ? Math.round(x) : null;
}

/** Erlaubter Bereich für «Gelb markieren ab»: 6.0 bis 10.0 h — über 10 h bleibt ein Tag damit immer markiert (0028). */
const MARKIEREN_BEREICH = { min: 360, max: 600 } as const;

function gueltigeMarkierung(x: unknown): number | null {
  return typeof x === 'number' && Number.isFinite(x) && x >= MARKIEREN_BEREICH.min && x <= MARKIEREN_BEREICH.max ? Math.round(x) : null;
}

const KEY = 'firma-einstellungen';
/** Spalte in `firma` je Schalter. */
const SPALTE = {
  erfassung: 'modus_erfassung',
  sekretariat: 'modus_sekretariat',
  normaltagMin: 'normaltag_min',
  markierenAbMin: 'markieren_ab_min',
  znueniVonMin: 'znueni_von_min',
  znueniBisMin: 'znueni_bis_min',
  znueniImmer: 'znueni_immer',
  lieferwagenTagRp: 'lieferwagen_tag_rp',
  notizPflichtAbMin: 'notiz_pflicht_ab_min',
  arbeitsbeginnMin: 'arbeitsbeginn_min',
  mittagVonMin: 'mittag_von_min',
  mittagBisMin: 'mittag_bis_min',
  feierabendMin: 'feierabend_min',
} as const;

/** Kam der Arbeitstag (Beginn, Mittag) aus der Datenbank? `false` = Migration 0047 fehlt, es gilt 7:00 / 12–13. */
let arbeitstagGelesen: boolean | null = null;
/** Kam «Sprachnotiz Pflicht ab» aus der Datenbank? `false` = Migration 0046 fehlt, es gelten 9.0 h. */
let notizGelesen: boolean | null = null;
/** Kam der Znüni aus der Datenbank? `false` = Migration 0036 fehlt, es gilt 9:00–9:30 auf Knopfdruck. */
let znueniGelesen: boolean | null = null;

/** Kam der normale Arbeitstag aus der Datenbank? `false` = Migration 0026 fehlt, es gilt der Standard 8.4 h. */
let normaltagGelesen: boolean | null = null;
/** Kam «Gelb markieren ab» aus der Datenbank? `false` = Migration 0028 fehlt, jede Überstunde wird gelb. */
let markierenGelesen: boolean | null = null;
/** Kamen die Zusatzfunktionen aus der Datenbank? `false` = Migration 0061 fehlt, alle sind aus. */
let funktionenGelesen: boolean | null = null;
/** Kam der Feierabend (Live-Standort) aus der Datenbank? `false` = Migration 0067 fehlt, es gilt 18:00. */
let feierabendGelesen: boolean | null = null;
/** Kam das Land aus der Datenbank? `false` = Migration 0075 fehlt, es gilt CH. */
let landGelesen: boolean | null = null;

let zwischenspeicher: Einstellungen = lesenLokal();
// Land (T-54) gleich aus dem Stand im Gerät — Beträge und Begriffe stimmen schon beim ersten Bild
landSetzen(zwischenspeicher.land);
/** Hat die Datenbank beim letzten Versuch geliefert? null = noch nicht versucht oder offline. */
let gelesen: boolean | null = null;
/** Die eigene Firma — fürs Speichern der Schalter und für den Namen in der Kopfzeile. */
let firma: { id: string; name: string } | null = null;

/**
 * Briefkopf für den Regierapport als PDF (Migration 0021). Steht bei der Firma, nicht global:
 * das PDF landet beim Kunden, dort muss der richtige Betrieb oben stehen.
 */
export interface Briefkopf {
  name: string; slogan: string; adresse: string; tel: string; fax: string;
  mail: string; web: string; bank: string; mwst: string;
}
export const BRIEFKOPF_LEER: Briefkopf = { name: '', slogan: '', adresse: '', tel: '', fax: '', mail: '', web: '', bank: '', mwst: '' };
const BRIEFKOPF_SPALTE: Record<keyof Briefkopf, string> = {
  name: 'briefkopf_name', slogan: 'briefkopf_slogan', adresse: 'briefkopf_adresse',
  tel: 'briefkopf_tel', fax: 'briefkopf_fax', mail: 'briefkopf_mail',
  web: 'briefkopf_web', bank: 'briefkopf_bank', mwst: 'briefkopf_mwst',
};
let briefkopfStand: Briefkopf = BRIEFKOPF_LEER;

/** Der zuletzt gelesene Briefkopf. */
export function briefkopf(): Briefkopf {
  return briefkopfStand;
}

/** Briefkopf speichern. Leere Felder werden zu null, damit das PDF sie weglässt. */
export async function briefkopfSetzen(neu: Briefkopf): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const zeile: Record<string, string | null> = {};
  for (const [feld, spalte] of Object.entries(BRIEFKOPF_SPALTE)) {
    zeile[spalte] = neu[feld as keyof Briefkopf].trim() || null;
  }
  const { error } = await supabase.from('firma').update(zeile).eq('id', firma.id);
  if (error) {
    return /does not exist/i.test(error.message)
      ? 'Migration 0021 ist noch nicht eingespielt — ohne sie gibt es die Felder nicht.'
      : error.message;
  }
  briefkopfStand = neu;
  return null;
}

function lesenLokal(): Einstellungen {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Einstellungen> | null;
    return x
      ? {
          ...STANDARD, ...x, normaltagMin: gueltigerNormaltag(x.normaltagMin) ?? NORMALTAG_MIN, markierenAbMin: gueltigeMarkierung(x.markierenAbMin),
          ...(() => { const a = arbeitstagAus(x); return { arbeitsbeginnMin: a.beginn, mittagVonMin: a.mittagVon, mittagBisMin: a.mittagBis }; })(),
          ...(() => { const g = gueltigeZnueni(x.znueniVonMin, x.znueniBisMin, arbeitstagAus(x)) ?? ZNUENI_STANDARD; return { znueniVonMin: g.von, znueniBisMin: g.bis }; })(),
          znueniImmer: x.znueniImmer === true,
          lieferwagenTagRp: gueltigerBetrag(x.lieferwagenTagRp),
          // Ein Wert aus 0045 (Überstunden-Minuten) ist hier ungültig → Vorgabe, bis die Datenbank antwortet
          notizPflichtAbMin: gueltigeNotizSchwelle(x.notizPflichtAbMin) === undefined ? NOTIZ_PFLICHT_STANDARD : gueltigeNotizSchwelle(x.notizPflichtAbMin) as number | null,
          // Zwischenspeicher von vor 0061 kennt sie nicht → alle aus
          funktionen: funktionenAus(x.funktionen),
          feierabendMin: gueltigerFeierabend(x.feierabendMin) ?? FEIERABEND_STANDARD,
          // Zwischenspeicher von vor 0075 kennt es nicht → Schweiz
          land: landAus(x.land),
        }
      : STANDARD;
  } catch {
    return STANDARD;
  }
}

/** Was die App gerade annimmt — sofort verfügbar, auch offline. */
export function einstellungen(): Einstellungen {
  return zwischenspeicher;
}

/** Normaler Arbeitstag dieser Firma in Minuten — Grundlage für Normal/Überstunden in Erfassung, Korrektur und Demo. */
export function normaltagMin(): number {
  return gueltigerNormaltag(zwischenspeicher.normaltagMin) ?? NORMALTAG_MIN;
}

/** Stand die Einstellung «Normaler Arbeitstag» in der Datenbank? `false` = Migration 0026 fehlt noch. */
export function normaltagAusDatenbank(): boolean | null {
  return normaltagGelesen;
}

/**
 * «Gelb markieren ab» dieser Firma in Minuten — null = wie der normale Arbeitstag (jede Überstunde wird gelb).
 * Nur für die Markierung in Übersicht, Wochen- und Tagesübersicht; Lohn und Export zählen ab `normaltagMin()`.
 */
export function markierenAbMin(): number | null {
  return gueltigeMarkierung(zwischenspeicher.markierenAbMin);
}

/** Stand «Gelb markieren ab» in der Datenbank? `false` = Migration 0028 fehlt noch. */
export function markierenAusDatenbank(): boolean | null {
  return markierenGelesen;
}

/** Arbeitstag dieser Firma (0047): Arbeitsbeginn und Mittag — Vorgabe, Zeilennamen und Mittag-Hinweis im Teamgerät. */
export function arbeitstag(): Arbeitstag {
  return arbeitstagAus(zwischenspeicher);
}

/**
 * Fenster für den Live-Standort (0067): Arbeitsbeginn (0047) bis Feierabend der Firma. Gilt nur an Arbeitstagen —
 * das prüft `imFenster()` in standort.ts; die Datenbank prüft dasselbe noch einmal.
 */
export function standortFenster(): Fenster {
  return { beginn: arbeitstag().beginn, feierabend: gueltigerFeierabend(zwischenspeicher.feierabendMin) ?? FEIERABEND_STANDARD };
}

/** Stand der Feierabend in der Datenbank? `false` = Migration 0067 fehlt noch. */
export function feierabendAusDatenbank(): boolean | null {
  return feierabendGelesen;
}

/** Stand der Arbeitstag in der Datenbank? `false` = Migration 0047 fehlt noch. */
export function arbeitstagAusDatenbank(): boolean | null {
  return arbeitstagGelesen;
}

/** Pause am Morgen dieser Firma: Beginn, Ende, und ob sie immer abgezogen wird. Erfassung und Wochenübersicht rechnen damit. */
export function znueni(): Znueni {
  const g = gueltigeZnueni(zwischenspeicher.znueniVonMin, zwischenspeicher.znueniBisMin, arbeitstag()) ?? ZNUENI_STANDARD;
  return { von: g.von, bis: g.bis, immer: zwischenspeicher.znueniImmer === true };
}

/**
 * Lieferwagen für Subunternehmer: Rappen pro Tag — null, solange die Datenbank die Spalte nicht kennt (Migration 0036).
 * Dann zeigt die Erfassung keinen Haken; eine Meldung mit einer unbekannten Spalte bliebe sonst in der Warteschlange.
 */
export function lieferwagenTagRp(): number | null {
  return gueltigerBetrag(zwischenspeicher.lieferwagenTagRp);
}

/** Ab welchem Tagestotal einer Person die Sprachnotiz beim Melden Pflicht ist — null = jede Überstunde (0046). */
export function notizPflichtAbMin(): number | null {
  const w = gueltigeNotizSchwelle(zwischenspeicher.notizPflichtAbMin);
  return w === undefined ? NOTIZ_PFLICHT_STANDARD : w;
}

/** Stand «Sprachnotiz Pflicht ab» in der Datenbank? `false` = Migration 0046 fehlt noch. */
export function notizAusDatenbank(): boolean | null {
  return notizGelesen;
}

/**
 * Ist diese Zusatzfunktion für die angemeldete Firma eingeschaltet? (0061) Unterschrift und Nachtrag gelten nur
 * zusammen mit Regie — schaltet eine Firma die Regie aus, sind sie aus, auch wenn der Schalter noch steht.
 * Eine Funktion, keine Konstante: beim Laden des Moduls sind die Schalter noch nicht gelesen.
 */
export function funktion(name: Zusatzfunktion): boolean {
  const an = zwischenspeicher.funktionen?.[name] === true;
  return NUR_MIT_REGIE.includes(name) ? an && zwischenspeicher.erfassung === 'regie' : an;
}

/**
 * Stand die Zusatzfunktionen in der Datenbank? `false` = Migration 0061 fehlt noch (dann sind alle aus), `null` = noch
 * nicht gelesen oder Störung beim Lesen (dann gilt der letzte bekannte Stand).
 */
export function funktionenAusDatenbank(): boolean | null {
  return funktionenGelesen;
}

/**
 * Kennt die Datenbank die Spalten `funk_*` nicht (Migration 0061 fehlt)? Nur am Fehlercode der unbekannten Spalte —
 * Postgres 42703 beim Lesen, PostgREST PGRST204 beim Schreiben — nie an einer Störung wie «kein Netz».
 */
function funktionSpalteFehlt(error: { code?: string; message: string }): boolean {
  return error.code === '42703' || (error.code === 'PGRST204' && /funk_/.test(error.message));
}

/**
 * Zusatzfunktion ein- oder ausschalten (0061). Bei echten Firmen lehnt die Datenbank das ab (`firma_schutz`: nur
 * PureFlow per SQL); in der Demo-Firma darf das Büro. Chefmonteur und Monteur ändern die Firma nie — die Regel lässt
 * dann still keine Zeile durch, darum zählt hier, ob wirklich eine Zeile geändert wurde.
 */
export async function funktionSetzen(name: Zusatzfunktion, an: boolean): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const { data, error } = await supabase.from('firma').update({ [FUNKTION_SPALTE[name]]: an }).eq('id', firma.id).select('id');
  if (error) {
    if (funktionSpalteFehlt(error)) {
      return name === 'leitstand' ? 'Die Datenbank kennt den Leitstand noch nicht — Migration 0070 fehlt.'
        : name === 'hintergrund' ? 'Die Datenbank kennt den klassischen Hintergrund noch nicht — Migration 0072 fehlt.'
        : name === 'bautagebuch' ? 'Die Datenbank kennt das Bautagebuch noch nicht — Migration 0076 fehlt.'
        : 'Die Datenbank kennt die Zusatzfunktionen noch nicht — Migration 0061 fehlt.';
    }
    if (error.code === '42501' || /nur PureFlow/i.test(error.message)) return 'Zusatzfunktionen stellt PureFlow ein.';
    return /row-level security|permission denied/i.test(error.message)
      ? 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.'
      : error.message;
  }
  if (!data || data.length === 0) return 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.';
  funktionenGelesen = true;
  zwischenspeicher = { ...zwischenspeicher, funktionen: { ...zwischenspeicher.funktionen, [name]: an } };
  try { localStorage.setItem(KEY, JSON.stringify(zwischenspeicher)); } catch { /* egal */ }
  return null;
}

/** Land der Firma (0075, T-54) — 'CH' oder 'DE'. */
export function firmenLand(): Land {
  return zwischenspeicher.land === 'DE' ? 'DE' : 'CH';
}

/** Stand das Land in der Datenbank? `false` = Migration 0075 fehlt noch (dann gilt CH). */
export function landAusDatenbank(): boolean | null {
  return landGelesen;
}

/**
 * Land der Firma umstellen (0075). Gleiche Regel wie die Zusatzfunktionen: bei echten Firmen lehnt die Datenbank das
 * ab (`firma_schutz`, nur PureFlow per SQL), in der Demo-Firma darf das Büro. Zählt, ob wirklich eine Zeile geändert
 * wurde — Chefmonteur und Monteur lässt die Regel still nicht durch.
 */
export async function landSetzenDb(neu: Land): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const { data, error } = await supabase.from('firma').update({ land: neu }).eq('id', firma.id).select('id');
  if (error) {
    if (error.code === '42703' || (error.code === 'PGRST204' && /land/.test(error.message))) {
      return 'Die Datenbank kennt das Land noch nicht — Migration 0075 fehlt.';
    }
    if (error.code === '42501' || /nur PureFlow/i.test(error.message)) return 'Das Land der Firma stellt PureFlow ein.';
    return /row-level security|permission denied/i.test(error.message)
      ? 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.'
      : error.message;
  }
  if (!data || data.length === 0) return 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.';
  landGelesen = true;
  zwischenspeicher = { ...zwischenspeicher, land: neu };
  landSetzen(neu);
  try { localStorage.setItem(KEY, JSON.stringify(zwischenspeicher)); } catch { /* egal */ }
  return null;
}

/** Stand der Znüni in der Datenbank? `false` = Migration 0036 fehlt noch. */
export function znueniAusDatenbank(): boolean | null {
  return znueniGelesen;
}

/**
 * Welche Personen sind gelb — nach der Schwelle dieser Firma. Kurzform von `markiertePersonen` (zeiten.ts):
 * alle Einträge einer Person am selben Tag zählen zusammen, `person` wählt der Aufrufer.
 */
export function gelbePersonen(eintraege: { person: string; normal_min: number; ueber_min: number }[]): Set<string> {
  return markiertePersonen(eintraege, markierenAbMin());
}

/**
 * Standen die Schalter beim letzten Laden wirklich in der Datenbank?
 * `false` heisst fast immer: Migration 0019 fehlt, oder der Zugang hängt an keiner Firma.
 */
export function schalterGelesen(): boolean | null {
  return gelesen;
}

/** Die angemeldete Firma, sobald sie gelesen wurde. */
export function eigeneFirma(): { id: string; name: string } | null {
  return firma;
}

/**
 * Nach der Anmeldung aus der Datenbank laden (und für den nächsten Start merken).
 *
 * Die Regel auf `firma` lässt genau eine Zeile durch: die eigene. Darum reicht «nimm die erste».
 * Kommt nichts zurück (Migration fehlt, offline, Zugang ohne Firma), bleibt der letzte bekannte
 * Stand gültig — sonst fiele eine Regie-Firma bei jeder Störung auf das Wochenblatt zurück.
 */
export async function einstellungenLaden(): Promise<Einstellungen> {
  if (!supabase) return zwischenspeicher;
  // Der Briefkopf kommt seit 0021 dazu. Fehlt die Migration, scheitert die Abfrage mit den
  // neuen Spalten — dann nochmals ohne sie, damit die App trotzdem startet.
  const mitBriefkopf = await supabase
    .from('firma')
    .select('id,name,modus_erfassung,modus_sekretariat,briefkopf_name,briefkopf_slogan,briefkopf_adresse,briefkopf_tel,briefkopf_fax,briefkopf_mail,briefkopf_web,briefkopf_bank,briefkopf_mwst')
    .limit(1);
  const ohneBriefkopf = mitBriefkopf.data && mitBriefkopf.data.length > 0
    ? null
    : await supabase.from('firma').select('id,name,modus_erfassung,modus_sekretariat').limit(1);
  const data = ((mitBriefkopf.data ?? ohneBriefkopf?.data ?? null) as unknown) as Record<string, string | boolean | null>[] | null;
  if (!data || data.length === 0) { gelesen = false; return zwischenspeicher; }
  gelesen = true;
  const r = data[0] as unknown as {
    id: string; name: string; modus_erfassung: string; modus_sekretariat: string;
  };
  firma = { id: r.id, name: r.name };
  const bk = data[0] as Record<string, string | null>;
  briefkopfStand = {
    name: bk.briefkopf_name ?? '', slogan: bk.briefkopf_slogan ?? '', adresse: bk.briefkopf_adresse ?? '',
    tel: bk.briefkopf_tel ?? '', fax: bk.briefkopf_fax ?? '', mail: bk.briefkopf_mail ?? '',
    web: bk.briefkopf_web ?? '', bank: bk.briefkopf_bank ?? '', mwst: bk.briefkopf_mwst ?? '',
  };
  // Normaler Arbeitstag (0026) als eigene Abfrage: fehlt die Spalte noch, bleiben die übrigen Schalter gültig
  const nt = await supabase.from('firma').select('normaltag_min').eq('id', r.id).limit(1);
  const ntWert = !nt.error && nt.data?.[0] ? gueltigerNormaltag((nt.data[0] as { normaltag_min: unknown }).normaltag_min) : null;
  normaltagGelesen = ntWert !== null;
  // «Gelb markieren ab» (0028) genauso für sich. null ist hier ein echter Wert («wie der Arbeitstag») —
  // darum zählt, ob die Abfrage geklappt hat, nicht ob ein Wert kam
  const ma = await supabase.from('firma').select('markieren_ab_min').eq('id', r.id).limit(1);
  const maZeile = !ma.error && ma.data?.[0] ? (ma.data[0] as { markieren_ab_min: unknown }) : null;
  markierenGelesen = maZeile !== null;
  // Znüni (0036) genauso für sich
  const zn = await supabase.from('firma').select('znueni_bis_min,znueni_immer,lieferwagen_tag_rp').eq('id', r.id).limit(1);
  const znZeile = !zn.error && zn.data?.[0] ? (zn.data[0] as { znueni_bis_min: unknown; znueni_immer: unknown; lieferwagen_tag_rp: unknown }) : null;
  znueniGelesen = znZeile !== null;
  // Arbeitstag (0047) für sich: fehlt die Spalte noch, gilt 7:00 / Mittag 12–13 wie bisher; kurz kein Netz = letzter Stand
  const at = await supabase.from('firma').select('arbeitsbeginn_min,mittag_von_min,mittag_bis_min').eq('id', r.id).limit(1);
  const atZeile = !at.error && at.data?.[0] ? (at.data[0] as { arbeitsbeginn_min: unknown; mittag_von_min: unknown; mittag_bis_min: unknown }) : null;
  const atWert = atZeile ? gueltigerArbeitstag(atZeile.arbeitsbeginn_min, atZeile.mittag_von_min, atZeile.mittag_bis_min) : null;
  arbeitstagGelesen = atWert !== null;
  const tag: Arbeitstag = atWert ?? (at.error && /fetch|network|kein Netz/i.test(at.error.message) ? arbeitstag() : ARBEITSTAG_STANDARD);
  // Beginn der Pause (0044) für sich: fehlt die Spalte noch, gilt 9:00 wie bisher
  const zv = await supabase.from('firma').select('znueni_von_min').eq('id', r.id).limit(1);
  const znVon = !zv.error && zv.data?.[0] ? (zv.data[0] as { znueni_von_min: unknown }).znueni_von_min : null;
  const znGueltig = znZeile ? gueltigeZnueni(znVon ?? ZNUENI_STANDARD.von, znZeile.znueni_bis_min, tag) : null;
  // «Sprachnotiz Pflicht ab» (0046) für sich. null ist ein echter Wert («jede Überstunde») — zählt, ob die Abfrage
  // klappte und der Wert gültig ist (ein alter Wert aus 0045 zählt nicht)
  const np = await supabase.from('firma').select('notiz_pflicht_ab_min').eq('id', r.id).limit(1);
  const npWert = !np.error && np.data?.[0] ? gueltigeNotizSchwelle((np.data[0] as { notiz_pflicht_ab_min: unknown }).notiz_pflicht_ab_min) : undefined;
  notizGelesen = npWert !== undefined;
  // Zusatzfunktionen (0061) für sich: nur wenn die Spalte wirklich fehlt, sind alle aus und «Migration fehlt» gilt.
  // Jede andere Störung (kein Netz, Zeitlimit) = letzter bekannter Stand, ohne Aussage über die Migration.
  const fk = await supabase.from('firma').select(FUNKTIONEN_0061.map((f) => FUNKTION_SPALTE[f]).join(',')).eq('id', r.id).limit(1);
  const fkZeile = !fk.error && fk.data?.[0] ? fk.data[0] : null;
  const fkSpalteFehlt = !!fk.error && funktionSpalteFehlt(fk.error);
  funktionenGelesen = fkZeile ? true : fkSpalteFehlt ? false : null;
  const funktionen0061 = fkZeile
    ? funktionenAus(fkZeile, (f) => FUNKTION_SPALTE[f])
    : fkSpalteFehlt ? FUNKTIONEN_AUS : zwischenspeicher.funktionen;
  // Leitstand (0070) und klassischer Hintergrund (0072) je für sich: Spalte fehlt = aus; kurz kein Netz = letzter Stand
  const einzeln = async (f: Zusatzfunktion): Promise<boolean> => {
    const spalte = FUNKTION_SPALTE[f];
    const a = await supabase!.from('firma').select(spalte).eq('id', r.id).limit(1);
    const zeile = !a.error && a.data?.[0] ? (a.data[0] as unknown as Record<string, unknown>) : null;
    return zeile ? zeile[spalte] === true
      : a.error && funktionSpalteFehlt(a.error) ? false : zwischenspeicher.funktionen?.[f] === true;
  };
  const leitstand = await einzeln('leitstand');
  const hintergrund = await einzeln('hintergrund');
  // Bautagebuch (0076, T-69) genauso für sich
  const bautagebuch = await einzeln('bautagebuch');
  const funktionen = { ...funktionen0061, leitstand, hintergrund, bautagebuch };
  // Feierabend (0067, Live-Standort) für sich: fehlt die Spalte, gilt 18:00; kurz kein Netz = letzter Stand
  const fa = await supabase.from('firma').select('feierabend_min').eq('id', r.id).limit(1);
  const faWert = !fa.error && fa.data?.[0] ? gueltigerFeierabend((fa.data[0] as { feierabend_min: unknown }).feierabend_min) : null;
  feierabendGelesen = faWert !== null ? true : fa.error && /fetch|network|kein Netz/i.test(fa.error.message) ? null : false;
  // Land (0075, T-54) für sich: fehlt die Spalte, gilt CH; jede andere Störung = letzter bekannter Stand
  const ld = await supabase.from('firma').select('land').eq('id', r.id).limit(1);
  const ldZeile = !ld.error && ld.data?.[0] ? (ld.data[0] as { land: unknown }) : null;
  const ldSpalteFehlt = !!ld.error && ld.error.code === '42703';
  const land: Land = ldZeile ? landAus(ldZeile.land) : ldSpalteFehlt ? 'CH' : zwischenspeicher.land;
  landGelesen = ldZeile ? true : ldSpalteFehlt ? false : null;
  const neu: Einstellungen = {
    erfassung: r.modus_erfassung === 'regie' ? 'regie' : 'wochenblatt',
    sekretariat: r.modus_sekretariat === 'voll' ? 'voll' : 'stunden',
    // Fehlt die Spalte noch, kann auch nichts anderes als der Standard gespeichert sein — sonst (kurz kein Netz) der letzte bekannte Wert
    normaltagMin: ntWert ?? zwischenspeicher.normaltagMin,
    markierenAbMin: maZeile ? gueltigeMarkierung(maZeile.markieren_ab_min) : zwischenspeicher.markierenAbMin,
    znueniVonMin: znZeile ? znGueltig?.von ?? STANDARD.znueniVonMin : zwischenspeicher.znueniVonMin,
    znueniBisMin: znZeile ? znGueltig?.bis ?? STANDARD.znueniBisMin : zwischenspeicher.znueniBisMin,
    znueniImmer: znZeile ? znZeile.znueni_immer === true : zwischenspeicher.znueniImmer,
    // Antwortet die Datenbank, aber ohne Spalte (Migration fehlt), heisst das: null — kein Haken beim Melden
    lieferwagenTagRp: znZeile ? gueltigerBetrag(znZeile.lieferwagen_tag_rp) : zn.error && !/fetch|network|kein Netz/i.test(zn.error.message) ? null : zwischenspeicher.lieferwagenTagRp,
    notizPflichtAbMin: npWert !== undefined ? npWert : zwischenspeicher.notizPflichtAbMin,
    arbeitsbeginnMin: tag.beginn, mittagVonMin: tag.mittagVon, mittagBisMin: tag.mittagBis,
    feierabendMin: faWert ?? (feierabendGelesen === null ? zwischenspeicher.feierabendMin : FEIERABEND_STANDARD),
    funktionen,
    land,
  };
  zwischenspeicher = neu;
  landSetzen(land);
  try { localStorage.setItem(KEY, JSON.stringify(neu)); } catch { /* ohne Speicher läuft es auch */ }
  return neu;
}

/**
 * Beginn und Ende der Pause am Morgen in EINEM Schritt (0044): einzeln gespeichert, sähe die Prüfregel der Datenbank
 * zwischendurch einen halben Stand (z. B. Beginn 10:00, Ende noch 9:15) und lehnte ab.
 */
export async function znueniSetzen(von: number, bis: number): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const a = arbeitstag();
  const bereich = `Die Pause muss im Vormittag liegen (${uhrzeit(a.beginn)}–${uhrzeit(a.mittagVon)}) und 5 bis 60 Minuten dauern.`;
  if (!gueltigeZnueni(von, bis, a)) return bereich;
  const { error } = await supabase.from('firma').update({ znueni_von_min: von, znueni_bis_min: bis }).eq('id', firma.id);
  if (error) {
    if (/znueni_von_min/.test(error.message) && /does not exist|column|schema cache/i.test(error.message)) {
      return 'Die Datenbank kennt den Beginn der Pause noch nicht — Migration 0044 fehlt.';
    }
    if (/check constraint/i.test(error.message)) return bereich;
    return /row-level security|permission denied/i.test(error.message)
      ? 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.'
      : error.message;
  }
  zwischenspeicher = { ...zwischenspeicher, znueniVonMin: von, znueniBisMin: bis };
  try { localStorage.setItem(KEY, JSON.stringify(zwischenspeicher)); } catch { /* egal */ }
  return null;
}

/**
 * Arbeitsbeginn und Mittag in EINEM Schritt (0047) — wie bei der Pause: einzeln gespeichert, sähe die Prüfregel einen
 * halben Stand. Die Pause am Morgen muss danach weiterhin im Vormittag liegen; sonst zuerst die Pause verschieben.
 */
export async function arbeitstagSetzen(beginn: number, mittagVon: number, mittagBis: number): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const neu = gueltigerArbeitstag(beginn, mittagVon, mittagBis);
  if (!neu) return 'Arbeitsbeginn 5:00–10:00, Mittag zwischen 10:00 und 15:00 (frühestens 2 h nach Arbeitsbeginn), 15 Minuten bis 2 Stunden.';
  const z = znueni();
  if (!pausePasst(z, neu)) {
    return `Die Pause am Morgen (${uhrzeit(z.von)}–${uhrzeit(z.bis)}) läge nicht mehr im Vormittag (${uhrzeit(neu.beginn)}–${uhrzeit(neu.mittagVon)}) — zuerst die Pause verschieben.`;
  }
  const { error } = await supabase.from('firma').update({ arbeitsbeginn_min: neu.beginn, mittag_von_min: neu.mittagVon, mittag_bis_min: neu.mittagBis }).eq('id', firma.id);
  if (error) {
    if (/arbeitsbeginn_min|mittag_(von|bis)_min/.test(error.message) && /does not exist|column|schema cache/i.test(error.message)) {
      return 'Die Datenbank kennt Arbeitsbeginn und Mittag noch nicht — Migration 0047 fehlt.';
    }
    if (/check constraint/i.test(error.message)) return 'Die Datenbank lehnt diese Zeiten ab — liegt die Pause am Morgen im Vormittag?';
    return /row-level security|permission denied/i.test(error.message)
      ? 'Die Datenbank lässt das nicht zu — Einstellungen ändert nur das Büro.'
      : error.message;
  }
  arbeitstagGelesen = true;
  zwischenspeicher = { ...zwischenspeicher, arbeitsbeginnMin: neu.beginn, mittagVonMin: neu.mittagVon, mittagBisMin: neu.mittagBis };
  try { localStorage.setItem(KEY, JSON.stringify(zwischenspeicher)); } catch { /* egal */ }
  return null;
}

/** Einstellungen mit genau einer Spalte — die Zusatzfunktionen setzt `funktionSetzen()`. */
export type EinzelEinstellung = keyof typeof SPALTE;

/** Schalter umlegen (Verwaltung → Einstellungen). Schreibt in die eigene Firmenzeile. */
export async function einstellungSetzen<K extends EinzelEinstellung>(feld: K, wert: Einstellungen[K]): Promise<string | null> {
  if (!supabase) return 'Keine Datenverbindung.';
  if (!firma) return 'Die Firma ist noch nicht geladen. Seite neu laden und nochmals versuchen.';
  const { error } = await supabase.from('firma').update({ [SPALTE[feld]]: wert }).eq('id', firma.id);
  // Ohne Migration 0019 gibt es die Tabelle nicht, und ohne Eintrag in `benutzer` greift keine Regel.
  if (error) {
    if (feld === 'normaltagMin' && /normaltag_min|does not exist|column/i.test(error.message)) {
      return 'Die Datenbank kennt diese Einstellung noch nicht — Migration 0026 fehlt.';
    }
    if (feld === 'markierenAbMin' && /markieren_ab_min|does not exist|column/i.test(error.message) && !/check constraint/i.test(error.message)) {
      return 'Die Datenbank kennt «Gelb markieren ab» noch nicht — Migration 0028 fehlt.';
    }
    if (feld === 'notizPflichtAbMin' && /notiz_pflicht|does not exist|column/i.test(error.message) && !/check constraint/i.test(error.message)) {
      return 'Die Datenbank kennt «Sprachnotiz Pflicht ab» noch nicht — Migration 0046 fehlt.';
    }
    if (feld === 'feierabendMin' && /feierabend|does not exist|column/i.test(error.message) && !/check constraint/i.test(error.message)) {
      return 'Die Datenbank kennt den Feierabend noch nicht — Migration 0067 fehlt.';
    }
    if ((feld === 'znueniBisMin' || feld === 'znueniImmer' || feld === 'lieferwagenTagRp') && /znueni|lieferwagen|does not exist|column/i.test(error.message) && !/check constraint/i.test(error.message)) {
      return 'Die Datenbank kennt die Pause-Einstellung noch nicht — Migration 0036 fehlt.';
    }
    return /row-level security|permission denied|does not exist/i.test(error.message)
      ? 'Die Datenbank lässt das nicht zu. Entweder ist Migration 0019 noch nicht eingespielt, oder dieser Zugang hängt an keiner Firma.'
      : error.message;
  }
  zwischenspeicher = { ...zwischenspeicher, [feld]: wert };
  try { localStorage.setItem(KEY, JSON.stringify(zwischenspeicher)); } catch { /* egal */ }
  return null;
}
