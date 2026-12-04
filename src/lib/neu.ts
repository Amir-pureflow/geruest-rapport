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
 * Hier nur Daten und Regeln (getestet in neu.test.ts); Bilder und Ablauf in `ui/NeuEinfuehrung.tsx`.
 */
import type { Ansicht } from './ansicht';
import type { Zusatzfunktion } from './einstellungen';

/** Version dieser Einführung. Neue Karten für ein neues Update → neue Version, sonst sieht sie niemand. */
export const NEU_VERSION = '2026-12';

const SCHLUESSEL = 'neu-gesehen';

/** Wer welche Karten sieht: das Büro (Bauführer, Sekretariat, Firmen-Zugang) teilt sich eine Folge. */
export type NeuGruppe = 'buero' | 'chef' | 'lager' | 'monteur';

export function gruppeVon(a: Ansicht): NeuGruppe | null {
  if (a === 'bauf' || a === 'sekretariat') return 'buero';
  if (a === 'chef' || a === 'lager' || a === 'monteur') return a;
  return null; // «Kunde» ist kein Zugang
}

/** Welches Bild die Karte zeigt (gezeichnet in NeuEinfuehrung.tsx — Nachbau des echten Bedienelements). */
export type NeuBild =
  | 'unterschrift' | 'nachtrag' | 'material-buero' | 'serien' | 'chat-buero' | 'standort-buero'
  | 'nachfrage' | 'betrag' | 'aufgeraeumt'
  | 'material-chef' | 'chat-chef' | 'standort-chef' | 'material-lager';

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
  /** Zusatzfunktion, die eingeschaltet sein muss (0061) */
  funktion?: Zusatzfunktion;
  /** Seite, die die Ansicht haben muss (`seitenFuer`) — z. B. «regie» nur mit Regie-Modus */
  seite?: string;
  /** Nur zusammen mit anderen Karten: eine Auffrischung allein ist kein Grund, jemanden zu unterbrechen */
  begleitend?: boolean;
}

/**
 * Alle Karten in der Reihenfolge, in der sie erscheinen: die grossen Funktionen zuerst, die kleinen Verbesserungen danach.
 * Texte: Nutzen zuerst, kurz. Büro in der Sie-Form, Baustelle per du (wie die übrige App). Chefmonteur- und Lager-Texte
 * stehen zusätzlich in `albanisch_woerter.ts`.
 */
export const NEU_KARTEN: readonly NeuKarte[] = [
  // ── Büro ──
  {
    id: 'unterschrift', bild: 'unterschrift', gruppe: 'buero', funktion: 'unterschrift', seite: 'regie', ansehen: '/regie',
    ort: 'Regierapporte',
    titel: 'Der Kunde unterschreibt den Rapport',
    text: 'Die Bauleitung unterschreibt im Link mit dem Finger. Das PDF mit Unterschrift laden Sie mit einem Klick herunter.',
  },
  {
    id: 'nachtrag', bild: 'nachtrag', gruppe: 'buero', funktion: 'nachtrag', seite: 'zusatzauftrag', ansehen: '/zusatzauftrag',
    ort: 'Zusatzauftrag',
    titel: 'Nachtrag: erst unterschreiben, dann arbeiten',
    text: 'Will der Kunde etwas zusätzlich, geht der Nachtrag per Link an ihn. Er unterschreibt vor der Arbeit — Sie sehen den Stand in der Liste.',
  },
  {
    id: 'material', bild: 'material-buero', gruppe: 'buero', funktion: 'material', seite: 'material', ansehen: '/material',
    ort: 'Material',
    titel: 'Materiallisten von den Teams',
    text: 'Der Chefmonteur meldet am Handy, was sein Team braucht. Das Lager hakt ab, was bereit ist — mit eigenem Zugang als Lagerist.',
  },
  {
    id: 'serien', bild: 'serien', gruppe: 'buero', funktion: 'serien', seite: 'planung', ansehen: '/planung',
    ort: 'Planung',
    titel: 'Wiederkehrende Einsätze als Serie',
    text: '«Jeden Freitag Gerüstkontrolle» einmal planen statt zehnmal. Feiertage und Tage, an denen das Team schon woanders ist, sagt die Vorschau an.',
  },
  {
    id: 'chat', bild: 'chat-buero', gruppe: 'buero', funktion: 'chat', seite: 'chat', ansehen: '/chat',
    ort: 'Baustellen-Chat',
    titel: 'Ein Chat je Baustelle',
    text: 'Schreiben Sie dem Chefmonteur direkt, mit Fotos und Dateien. Pläne legen Sie unter «Unterlagen» ab — das Team hat sie am Handy.',
  },
  {
    id: 'standort', bild: 'standort-buero', gruppe: 'buero', funktion: 'standort', seite: 'planung', ansehen: '/karte',
    ort: 'Karte',
    titel: 'Wo die Teams gerade sind',
    text: 'Während der Arbeitszeit zeigt die Karte den Standort der Teamgeräte. Ohne Verlauf — und das Team kann jederzeit pausieren.',
  },
  {
    id: 'nachfrage', bild: 'nachfrage', gruppe: 'buero', seite: 'regie', ansehen: '/regie',
    ort: 'Regierapporte',
    titel: 'Nachfragen, wenn die Frist abläuft',
    text: 'Hat der Kunde nicht reagiert, geht mit einem Klick eine Mail mit neuer Frist hinaus — oder Sie schicken den Link per WhatsApp.',
  },
  {
    id: 'betrag', bild: 'betrag', gruppe: 'buero', seite: 'regie', ansehen: '/regie',
    ort: 'Regierapporte',
    titel: 'Beträge selbst anpassen',
    text: 'Im Entwurf den Betrag einer Position antippen und ändern. Angepasste Zeilen sind markiert, das Total rechnet mit.',
  },
  {
    id: 'aufgeraeumt', bild: 'aufgeraeumt', gruppe: 'buero', seite: 'cockpit', ansehen: '/cockpit', begleitend: true,
    ort: 'Wochenübersicht',
    titel: 'Ruhiger auf einen Blick',
    text: 'Der Stand eines Tages steht als feiner Farbstrich in einer weissen Kachel. Kontonummern treten leiser hinter die Baustelle.',
  },

  // ── Chefmonteur (Teamgerät und persönlicher Zugang) ──
  {
    id: 'chef-material', bild: 'material-chef', gruppe: 'chef', funktion: 'material', seite: 'material', ansehen: '/material',
    ort: 'Material',
    titel: 'Material beim Lager bestellen',
    text: 'Schreib je Baustelle auf, was ihr heute oder am nächsten Arbeitstag braucht — das Lager stellt es bereit.',
  },
  {
    id: 'chef-chat', bild: 'chat-chef', gruppe: 'chef', funktion: 'chat', seite: 'chat', ansehen: '/chat',
    ort: 'Baustellen-Chat',
    titel: 'Chat mit dem Büro',
    text: 'Schreib dem Büro je Baustelle und schick Fotos. Pläne vom Büro findest du unter «Unterlagen».',
  },
  {
    id: 'chef-standort', bild: 'standort-chef', gruppe: 'chef', funktion: 'standort',
    ort: 'Oben in der App',
    titel: 'Standort teilen',
    text: 'Während der Arbeitszeit sieht das Büro, wo dein Team ist. Du entscheidest selbst und kannst jederzeit pausieren.',
  },

  // ── Lagerist (T-17) ──
  {
    id: 'lager-material', bild: 'material-lager', gruppe: 'lager', funktion: 'material',
    ort: 'Materiallisten',
    titel: 'Listen der Teams abhaken',
    text: 'Nach Tag und Baustelle sortiert. Hak ab, was bereit ist — oder gib die Liste per WhatsApp oder Mail weiter.',
  },
  // Monteur: nichts Neues für ihn (Chat und Material sind bewusst nicht für den Monteur)
];

/** Was die Auswahl wissen muss — in der App aus den echten Schaltern, im Test frei gesetzt. */
export interface NeuKontext {
  ansicht: Ansicht;
  funktion: (f: Zusatzfunktion) => boolean;
  /** Seiten der Ansicht (`seitenFuer(ansicht)`) */
  seiten: readonly string[];
  /** Ist der Live-Standort (T-20) in dieser App-Fassung schon gebaut? Der Schalter allein reicht nicht. */
  standortGebaut: boolean;
}

/** Die Karten für diese Ansicht und Firma — leer heisst: nichts zeigen. */
export function kartenFuer(k: NeuKontext): NeuKarte[] {
  const gruppe = gruppeVon(k.ansicht);
  if (!gruppe) return [];
  const passend = NEU_KARTEN.filter((c) =>
    c.gruppe === gruppe
    && (!c.funktion || k.funktion(c.funktion))
    && (c.funktion !== 'standort' || k.standortGebaut)
    && (!c.seite || k.seiten.includes(c.seite)));
  // Eine Auffrischung allein unterbricht niemanden
  return passend.some((c) => !c.begleitend) ? passend : [];
}

/** «Ansehen ›» nur, wenn die Ansicht die Seite wirklich hat (sonst führte der Link ins Leere). */
export function ansehenZiel(c: NeuKarte, seiten: readonly string[]): string | null {
  if (!c.ansehen) return null;
  const seite = c.ansehen.split('/')[1];
  if (seite === 'karte') return seiten.includes('planung') ? c.ansehen : null;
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
