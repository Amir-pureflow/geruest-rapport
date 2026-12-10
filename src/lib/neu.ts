/**
 * «Neu in Rapporto» (T-21, 04.12.2026, Amir: «wie bei den grossen Apps, wenn man introduced wird»).
 *
 * Nach einem Update erscheint EINMAL eine kurze Einführung: je neue Funktion eine Karte mit Bild, Titel und ein bis zwei
 * Sätzen. Gezeigt wird nur, was es für diese Ansicht und diese Firma wirklich gibt — eine ausgeschaltete Zusatzfunktion
 * (`funktion()`, 0061) bekommt keine Karte, eine Seite, die die Ansicht nicht hat (`seitenFuer()`), auch nicht. Bleibt
 * keine Karte übrig, erscheint nichts (Gerüst GmbH: alles aus, Wochenblatt → nichts).
 *
 * Gemerkt wird im Gerät, je Zugang (Auth-Konto) und Gruppe (Büro, Chefmonteur, Lager, Monteur): `neu-gesehen:<user>:<gruppe>`
 * = Version der Einführung. Eine neue Einführung = neue `NEU_VERSION`, dann erscheint sie wieder. Wieder aufrufbar über
 * «Was ist neu» im Konto-Menü der Shell.
 *
 * Zweite Fassung (T-41, 05.12.2026, Amir: «wenn alles komplett fertig ist bei ‹Was ist neu› dann alles updaten»): neue
 * Version, die neuen Funktionen vorn, höchstens `MAX_KARTEN` Karten je Gruppe. Übernommen in T-44 (06.12.2026) ohne die
 * Karten zur ruhigen Optik (T-34 bis T-37 sind zurückgenommen). Die Regie-Tabelle ist mit T-43 wieder auf main, ihre Karte
 * darum auch.
 *
 * Hier nur Daten und Regeln (getestet in neu.test.ts); Bilder und Ablauf in `ui/NeuEinfuehrung.tsx`.
 */
import type { Ansicht } from './ansicht';
import type { Zusatzfunktion } from './einstellungen';

/**
 * Version dieser Einführung. Neue Karten für ein neues Update → neue Version, sonst sieht sie niemand.
 * '2026-12' = Erstfassung (T-21); '2026-12b' = zweite Fassung (T-41/T-44): Leitstand, Regierapport selbst erstellen,
 * Regierapporte als Tabelle (T-43), Material-Board, Zusatzauftrag über mehrere Tage, Posteingang erledigen.
 * '2026-12c' = Bautagebuch auf Knopfdruck (T-69, 0076) — nur wo `funk_bautagebuch` an ist.
 */
export const NEU_VERSION = '2026-12c';

/** Höchstens so viele Karten auf einmal (Amir: kurz halten) — die neuesten zuerst, ältere füllen nur auf. */
export const MAX_KARTEN = 7;

const SCHLUESSEL = 'neu-gesehen';

/** Wer welche Karten sieht: das Büro (Bauführer, Sekretariat, Firmen-Zugang) teilt sich eine Folge. */
export type NeuGruppe = 'buero' | 'chef' | 'lager' | 'monteur';

export function gruppeVon(a: Ansicht): NeuGruppe | null {
  if (a === 'bauf' || a === 'sekretariat') return 'buero';
  if (a === 'chef' || a === 'lager' || a === 'monteur') return a;
  return null; // «Kunde» ist kein Zugang
}

/** Welches Bild die Karte zeigt (gezeichnet in NeuBilder.tsx — Nachbau des echten Bedienelements). */
export type NeuBild =
  | 'leitstand' | 'regie-erstellen' | 'regie-tabelle' | 'material-board' | 'mehrere-tage' | 'posteingang'
  | 'unterschrift' | 'nachtrag' | 'serien' | 'chat-buero' | 'standort-buero' | 'nachfrage' | 'betrag'
  | 'auftrag-chef' | 'korrektur-chef' | 'material-chef' | 'chat-chef' | 'standort-chef'
  | 'material-lager' | 'bautagebuch';

export interface NeuKarte {
  id: string;
  bild: NeuBild;
  /** Kleine Zeile über dem Titel — wo man es findet */
  ort: string;
  titel: string;
  text: string;
  /** «Ansehen ›» führt dorthin (nur wenn die Ansicht die Seite hat) */
  ansehen?: string;
  gruppe: NeuGruppe;
  /** Nur diese Ansicht der Gruppe (z. B. Leitstand: nur Bauführer, das Sekretariat hat eine eigene Startseite) */
  ansicht?: Ansicht;
  /** Zusatzfunktion, die eingeschaltet sein muss (0061, 0070) */
  funktion?: Zusatzfunktion;
  /** Seite, die die Ansicht haben muss (`seitenFuer`) — z. B. «regie» nur mit Regie-Modus */
  seite?: string;
  /** Nur im Regie-Modus der Firma (für Ansichten ohne Regie-Seite, z. B. Chefmonteur «Vom Kunden bestellt») */
  regie?: boolean;
  /** Nur zusammen mit anderen Karten: eine Auffrischung allein ist kein Grund, jemanden zu unterbrechen */
  begleitend?: boolean;
  /** Aus der Erstfassung (2026-12): füllt nur auf, wenn weniger als `MAX_KARTEN` neue Karten passen */
  frueher?: boolean;
}

/**
 * Alle Karten in der Reihenfolge, in der sie erscheinen: das Neueste zuerst, dann die Karten der Erstfassung (füllen nur
 * auf), die begleitende Auffrischung zuletzt. Texte: Nutzen zuerst, kurz. Büro in der Sie-Form, Baustelle per du (wie die
 * übrige App). Chefmonteur- und Lager-Texte stehen zusätzlich in `albanisch_woerter.ts`, alle in `englisch_woerter.ts`.
 */
export const NEU_KARTEN: readonly NeuKarte[] = [
  // ── Büro: Bautagebuch (T-69, 0076) — nur mit funk_bautagebuch ──
  {
    id: 'bautagebuch', bild: 'bautagebuch', gruppe: 'buero', funktion: 'bautagebuch', seite: 'bautagebuch', ansehen: '/bautagebuch',
    ort: 'Planung & Daten',
    titel: 'Bautagebuch auf Knopfdruck',
    text: 'Baustelle und Zeitraum wählen: je Tag Wetter, Teams, gemeldete Zeiten, Notizen und Fotos — als PDF für Bauherr und GU, ohne Beträge.',
  },
  // ── Büro: neu seit der Erstfassung (T-24 bis T-31) ──
  {
    id: 'leitstand', bild: 'leitstand', gruppe: 'buero', ansicht: 'bauf', funktion: 'leitstand',
    ort: 'Startseite am PC',
    titel: 'Die ganze Woche auf einen Blick',
    text: 'Oben die Kennzahlen, darunter die Woche als Tabelle: Stunden je Team und Tag. Tage ohne Hinweis geben Sie gleich dort frei.',
  },
  {
    id: 'regie-erstellen', bild: 'regie-erstellen', gruppe: 'buero', seite: 'regie', ansehen: '/regie/erstellen',
    ort: 'Regierapporte',
    titel: 'Regierapport selbst erstellen',
    text: 'Hat das Team die Regie nicht gemeldet, erstellen Sie den Rapport selbst: Baustelle und Tag wählen, Leute und Stunden eintragen.',
  },
  {
    id: 'regie-tabelle', bild: 'regie-tabelle', gruppe: 'buero', seite: 'regie', ansehen: '/regie',
    ort: 'Regierapporte und Auswertung',
    titel: 'Alles in einer Tabelle',
    text: 'Oben eine Karte je Stand, darunter die Rapporte mit Frist und Betrag. Ein Klick auf eine Karte zeigt nur diese Rapporte.',
  },
  {
    id: 'material', bild: 'material-board', gruppe: 'buero', funktion: 'material', seite: 'material', ansehen: '/material',
    ort: 'Material',
    titel: 'Material als Board',
    text: 'Am PC steht jeder Tag als Spalte, jede Bestellung als Packliste. Am Handy blättern Sie Tag für Tag wie in einem Lieferschein.',
  },
  {
    id: 'mehrere-tage', bild: 'mehrere-tage', gruppe: 'buero', seite: 'zusatzauftrag', ansehen: '/zusatzauftrag',
    ort: 'Zusatzaufträge',
    titel: 'Zusatzaufträge über mehrere Tage',
    text: 'Bei «Wann?» wählen Sie «Mehrere Tage» — vom ersten bis zum letzten Tag. Am PC stehen alle Aufträge als Tabelle.',
  },
  {
    id: 'posteingang', bild: 'posteingang', gruppe: 'buero', seite: 'cockpit', ansehen: '/posteingang',
    ort: 'Posteingang am PC',
    titel: 'Als erledigt markieren',
    text: 'Haben Sie etwas selbst geklärt, markieren Sie den Eintrag in der Vorschau als erledigt. Er zählt nicht mehr für die Glocke.',
  },

  // ── Büro: Erstfassung (T-21), füllt nur auf ──
  {
    id: 'unterschrift', bild: 'unterschrift', gruppe: 'buero', funktion: 'unterschrift', seite: 'regie', ansehen: '/regie', frueher: true,
    ort: 'Regierapporte',
    titel: 'Der Kunde unterschreibt den Rapport',
    text: 'Die Bauleitung unterschreibt im Link mit dem Finger. Das PDF mit Unterschrift laden Sie mit einem Klick herunter.',
  },
  {
    id: 'nachtrag', bild: 'nachtrag', gruppe: 'buero', funktion: 'nachtrag', seite: 'zusatzauftrag', ansehen: '/zusatzauftrag', frueher: true,
    ort: 'Zusatzaufträge',
    titel: 'Nachtrag: erst unterschreiben, dann arbeiten',
    text: 'Will der Kunde etwas zusätzlich, geht der Nachtrag per Link an ihn. Er unterschreibt vor der Arbeit — Sie sehen den Stand in der Liste.',
  },
  {
    id: 'serien', bild: 'serien', gruppe: 'buero', funktion: 'serien', seite: 'planung', ansehen: '/planung', frueher: true,
    ort: 'Planung',
    titel: 'Wiederkehrende Einsätze als Serie',
    text: '«Jeden Freitag Gerüstkontrolle» einmal planen statt zehnmal. Feiertage und Tage, an denen das Team schon woanders ist, sagt die Vorschau an.',
  },
  {
    id: 'chat', bild: 'chat-buero', gruppe: 'buero', funktion: 'chat', seite: 'chat', ansehen: '/chat', frueher: true,
    ort: 'Baustellen-Chat',
    titel: 'Ein Chat je Baustelle',
    text: 'Schreiben Sie dem Chefmonteur direkt, mit Fotos und Dateien. Jede Nachricht zeigt, wer sie geschrieben hat. Pläne liegen unter «Unterlagen».',
  },
  {
    id: 'standort', bild: 'standort-buero', gruppe: 'buero', funktion: 'standort', seite: 'planung', ansehen: '/karte', frueher: true,
    ort: 'Karte',
    titel: 'Wo die Teams gerade sind',
    text: 'Während der Arbeitszeit zeigt die Karte den Standort der Teamgeräte. Ohne Verlauf — und das Team kann jederzeit pausieren.',
  },
  {
    id: 'nachfrage', bild: 'nachfrage', gruppe: 'buero', seite: 'regie', ansehen: '/regie', frueher: true,
    ort: 'Regierapporte',
    titel: 'Nachfragen, wenn die Frist abläuft',
    text: 'Hat der Kunde nicht reagiert, geht mit einem Klick eine Mail mit neuer Frist hinaus — oder Sie schicken den Link per WhatsApp.',
  },
  {
    id: 'betrag', bild: 'betrag', gruppe: 'buero', seite: 'regie', ansehen: '/regie', frueher: true,
    ort: 'Regierapporte',
    titel: 'Beträge selbst anpassen',
    text: 'Im Entwurf den Betrag einer Position antippen und ändern. Angepasste Zeilen sind markiert, das Total rechnet mit.',
  },

  // ── Chefmonteur (Teamgerät und persönlicher Zugang) ──
  {
    id: 'chef-mehrere-tage', bild: 'auftrag-chef', gruppe: 'chef', regie: true,
    ort: 'Startseite',
    titel: 'Zusatzarbeit über mehrere Tage',
    text: 'Bestellt der Kunde Arbeit für mehrere Tage, steht unter «Vom Kunden bestellt», von wann bis wann sie geplant ist.',
  },
  {
    // Begleitend: die Korrekturen gab es schon, neu ist nur die übersichtliche Tabelle — allein kein Grund zu unterbrechen
    id: 'chef-korrektur', bild: 'korrektur-chef', gruppe: 'chef', begleitend: true,
    ort: 'Startseite',
    titel: 'Korrekturen auf einen Blick',
    text: 'Ändert der Bauführer eure Stunden, steht es beim Tag als kleine Tabelle: wer, vorher und nachher, und warum.',
  },
  {
    id: 'chef-chat', bild: 'chat-chef', gruppe: 'chef', funktion: 'chat', seite: 'chat', ansehen: '/chat',
    ort: 'Baustellen-Chat',
    titel: 'Chat mit dem Büro',
    text: 'Schreib dem Büro je Baustelle und schick Fotos. Bei jeder Nachricht steht, wer sie geschrieben hat. Pläne findest du unter «Unterlagen».',
  },
  {
    id: 'chef-material', bild: 'material-chef', gruppe: 'chef', funktion: 'material', seite: 'material', ansehen: '/material', frueher: true,
    ort: 'Material',
    titel: 'Material beim Lager bestellen',
    text: 'Schreib je Baustelle auf, was ihr heute oder am nächsten Arbeitstag braucht — das Lager stellt es bereit.',
  },
  {
    id: 'chef-standort', bild: 'standort-chef', gruppe: 'chef', funktion: 'standort', frueher: true,
    ort: 'Oben in der App',
    titel: 'Standort teilen',
    text: 'Während der Arbeitszeit sieht das Büro, wo dein Team ist. Du entscheidest selbst und kannst jederzeit pausieren.',
  },

  // ── Lagerist (T-17, T-29) ──
  {
    id: 'lager-material', bild: 'material-lager', gruppe: 'lager', funktion: 'material',
    ort: 'Materiallisten',
    titel: 'Wie ein Lieferschein',
    text: 'Am Handy blätterst du Tag für Tag, je Baustelle ein Blatt mit grossen Häkchen. Am PC steht jeder Tag als Spalte.',
  },
  // Monteur: nichts Neues für ihn (Chat und Material sind bewusst nicht für den Monteur)
];

/** Was die Auswahl wissen muss — in der App aus den echten Schaltern, im Test frei gesetzt. */
export interface NeuKontext {
  ansicht: Ansicht;
  funktion: (f: Zusatzfunktion) => boolean;
  /** Seiten der Ansicht (`seitenFuer(ansicht)`) */
  seiten: readonly string[];
  /** Regie-Modus der Firma (`einstellungen().erfassung === 'regie'`) */
  regie: boolean;
  /** Ist der Live-Standort (T-20) in dieser App-Fassung schon gebaut? Der Schalter allein reicht nicht. */
  standortGebaut: boolean;
  /** Demo-Firma (`istDemoFirma()`)? Echte Firmen sehen die Einführung nur mit mindestens einer Schalter-Karte. */
  demo: boolean;
}

/** Hängt die Karte an einem Firmen-Schalter (`funk_*`)? */
function anSchalter(c: NeuKarte): boolean {
  return !!c.funktion;
}

/**
 * Die Karten für diese Ansicht und Firma — leer heisst: nichts zeigen. Höchstens `MAX_KARTEN`: zuerst die neuen, dann
 * füllen Karten der Erstfassung auf, die begleitenden Auffrischungen stehen am Schluss und zählen mit.
 */
export function kartenFuer(k: NeuKontext): NeuKarte[] {
  const gruppe = gruppeVon(k.ansicht);
  if (!gruppe) return [];
  const passend = NEU_KARTEN.filter((c) =>
    c.gruppe === gruppe
    && (!c.ansicht || c.ansicht === k.ansicht)
    && (!c.funktion || k.funktion(c.funktion))
    && (c.funktion !== 'standort' || k.standortGebaut)
    && (!c.regie || k.regie)
    && (!c.seite || k.seiten.includes(c.seite)));
  const haupt = passend.filter((c) => !c.begleitend);
  // Eine Auffrischung allein unterbricht niemanden
  if (haupt.length === 0) return [];
  const begleitend = passend.filter((c) => c.begleitend);
  const karten = [...haupt.slice(0, MAX_KARTEN - begleitend.length), ...begleitend];
  // Echte Firmen (Lead-Entscheid T-41, Gerüst GmbH «sonst gleich lassen wie jetzt»): nur, wenn mindestens eine gezeigte
  // Karte an einem eingeschalteten Firmen-Schalter hängt. Karten ohne Schalter (mehrere Tage, Posteingang, Regierapport
  // erstellen, Korrekturen) kommen nur mit.
  if (!k.demo && !karten.some(anSchalter)) return [];
  return karten;
}

/** «Ansehen ›» nur, wenn die Ansicht die Seite wirklich hat (sonst führte der Link ins Leere). */
export function ansehenZiel(c: NeuKarte, seiten: readonly string[]): string | null {
  if (!c.ansehen) return null;
  const seite = c.ansehen.split('/')[1];
  if (seite === 'karte') return seiten.includes('planung') ? c.ansehen : null;
  // Posteingang des Büros: wer die Wochenübersicht oder die Regierapporte hat (wie `empfaengerFuer` für das Büro)
  if (seite === 'posteingang') return seiten.includes('cockpit') || seiten.includes('regie') ? c.ansehen : null;
  return seiten.includes(seite) ? c.ansehen : null;
}

// ── Einmal merken ───────────────────────────────────────────────────────────

function schluessel(user: string | null, gruppe: NeuGruppe): string {
  return `${SCHLUESSEL}:${user ?? 'geraet'}:${gruppe}`;
}

/** Hat dieser Zugang die Einführung dieser Version in dieser Gruppe schon gesehen? */
export function neuGesehen(user: string | null, gruppe: NeuGruppe, version: string = NEU_VERSION): boolean {
  try { return localStorage.getItem(schluessel(user, gruppe)) === version; } catch { return true; } // ohne Speicher lieber nie zeigen als jedes Mal
}

export function neuGesehenSetzen(user: string | null, gruppe: NeuGruppe, version: string = NEU_VERSION): void {
  try { localStorage.setItem(schluessel(user, gruppe), version); } catch { /* privater Modus — dann eben nochmals */ }
}

/** Soll die Einführung jetzt von selbst erscheinen? Nicht mitten in der Erfassung, nicht auf der Ansichtswahl. */
export function vonSelbstZeigen(o: { karten: number; gesehen: boolean; pfad: string }): boolean {
  if (o.karten === 0 || o.gesehen) return false;
  return !/^\/(erfassung|ansicht|b|n)(\/|$)/.test(o.pfad);
}

/** Ereignis für «Was ist neu» im Menü — die Einführung hört darauf. */
export const NEU_ZEIGEN = 'neu-zeigen';

export function neuZeigen(): void {
  window.dispatchEvent(new Event(NEU_ZEIGEN));
}
