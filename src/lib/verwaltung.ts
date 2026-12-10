/**
 * Verwaltung einfacher (T-70, Amir 09.12.2026: «die Verwaltung bzw. Einstellungen ist viel zu kompliziert und viel zu
 * viel»). Reine Hilfen ohne Oberfläche — welche Reiter eine Firma sieht, wohin alte Links (#kunden, #material …) führen,
 * wann der Lieferwagen überhaupt eine Rolle spielt, wie der Arbeitstag als Zeitleiste aussieht und wie ein Fehler ohne
 * Technik-Wörter lautet. Getestet in verwaltung.test.ts.
 */

/** Die Reiter der Verwaltung. Kunden stehen unter «Baustellen», die Material-Schnellwahl unter «Einstellungen». */
export type Reiter = 'mitarbeiter' | 'teams' | 'abwesenheiten' | 'baustellen' | 'einstellungen' | 'demo';

/** Unterbereich im Reiter «Baustellen»: die Baustellen selbst oder die Kunden, denen sie gehören. */
export type BaustellenTeil = 'baustellen' | 'kunden';

export interface Ziel {
  reiter: Reiter;
  /** nur beim Reiter «Baustellen» */
  teil: BaustellenTeil;
  /** Stelle in den Einstellungen, zu der gescrollt wird (alter Reiter «Material») */
  anker: 'material' | null;
}

export interface ReiterEintrag {
  id: Reiter;
  text: string;
  /** Kleiner Zusatz am Ende der Reihe, abgesetzt (nur Demo-Firmen) */
  zusatz?: boolean;
}

/** Fünf Reiter für jede Firma; die Demo-Firma bekommt «Demo» als kleinen Zusatz dahinter. */
export function reiterListe(o: { demo: boolean }): ReiterEintrag[] {
  const liste: ReiterEintrag[] = [
    { id: 'mitarbeiter', text: 'Mitarbeitende' },
    { id: 'teams', text: 'Teams' },
    { id: 'abwesenheiten', text: 'Abwesenheiten' },
    { id: 'baustellen', text: 'Baustellen' },
    { id: 'einstellungen', text: 'Einstellungen' },
  ];
  return o.demo ? [...liste, { id: 'demo', text: 'Demo', zusatz: true }] : liste;
}

/**
 * Wohin ein Link der Verwaltung führt. Alte Adressen bleiben gültig: #kunden → Baustellen/Kunden, #material →
 * Einstellungen (Material-Schnellwahl, nur mit `funk_material`), #demo nur in der Demo-Firma. Unbekanntes →
 * Mitarbeitende (wie bisher).
 */
export function zielAusHash(hash: string, o: { demo: boolean; material: boolean }): Ziel {
  const h = hash.replace(/^#/, '').trim().toLowerCase();
  const ziel = (reiter: Reiter, teil: BaustellenTeil = 'baustellen', anker: Ziel['anker'] = null): Ziel => ({ reiter, teil, anker });
  switch (h) {
    case 'mitarbeiter': case 'teams': case 'abwesenheiten': case 'einstellungen':
      return ziel(h);
    case 'baustellen': return ziel('baustellen', 'baustellen');
    case 'kunden': return ziel('baustellen', 'kunden');
    case 'material': return ziel('einstellungen', 'baustellen', o.material ? 'material' : null);
    case 'demo': return o.demo ? ziel('demo') : ziel('mitarbeiter');
    default: return ziel('mitarbeiter');
  }
}

/** Die Adresse (#…) für einen Reiter — beim Reiter «Baustellen» je nach Unterbereich #baustellen oder #kunden. */
export function hashFuer(reiter: Reiter, teil: BaustellenTeil = 'baustellen'): string {
  return '#' + (reiter === 'baustellen' ? teil : reiter);
}

/**
 * Lieferwagen für Subunternehmer: nur zeigen, wenn es die Firma betrifft — es gibt aktive Leute mit Anstellung
 * «extern», oder es ist schon ein Betrag gesetzt (dann muss man ihn auch wieder ausschalten können). Kennt die
 * Datenbank die Spalte nicht (`rp` null), gibt es nichts einzustellen. Ist die Zahl der Externen unbekannt (null,
 * Ladefehler), lieber zeigen als eine Einstellung verstecken.
 */
export function lieferwagenZeigen(rp: number | null, externe: number | null): boolean {
  if (rp === null) return false;
  if (rp !== 0) return true;
  return externe === null || externe > 0;
}

/**
 * Fehler ohne Technik: Meldungen der Einstellungen nennen sonst Migrationsnummern («— Migration 0026 fehlt.»).
 * Das Büro kann damit nichts anfangen — es bekommt einen Satz, was los ist und was zu tun ist. Andere Fehler bleiben.
 */
export function ohneTechnik(f: string): string {
  if (/Migration\s+\d{4}/i.test(f)) return 'Das lässt sich hier noch nicht speichern — für eure Firma ist es noch nicht eingerichtet. Bitte PureFlow melden.';
  return f;
}

export interface LeistenTeil {
  art: 'arbeit' | 'pause' | 'mittag' | 'ueber';
  von: number;
  bis: number;
  /** Pause, die nicht abgezogen wird (nur «− Pause» beim Melden) — zählt als Arbeit, steht aber da */
  bezahlt?: boolean;
}

export interface Leiste {
  teile: LeistenTeil[];
  /** Uhrzeit, zu der der normale Arbeitstag voll ist — danach zählen Überstunden */
  voll: number;
  /** Anfang und Ende der Leiste */
  von: number;
  bis: number;
}

/**
 * Wie der Tag aussieht (Zeitleiste in Einstellungen → Arbeitstag): Arbeitsbeginn, Pause am Morgen, Mittag und der
 * Zeitpunkt, an dem der normale Arbeitstag voll ist. Gezählt wird wie in der Erfassung: die Pause nur, wenn sie
 * immer abgezogen wird; der Mittag nie. Die Leiste reicht bis «voll» (oder bis zum Feierabend, wenn der später ist).
 */
export function arbeitstagLeiste(
  a: { beginn: number; mittagVon: number; mittagBis: number },
  z: { von: number; bis: number; immer: boolean },
  normaltagMin: number,
  feierabend: number | null = null,
): Leiste {
  const pauseDrin = z.von >= a.beginn && z.bis <= a.mittagVon && z.bis > z.von;
  // Spannen, die als Arbeit zählen
  const zaehlt: [number, number][] = pauseDrin && z.immer
    ? [[a.beginn, z.von], [z.bis, a.mittagVon]]
    : [[a.beginn, a.mittagVon]];
  let rest = normaltagMin;
  let voll = a.mittagBis;
  let gefunden = false;
  for (const [s, e] of zaehlt) {
    if (rest <= e - s) { voll = s + rest; gefunden = true; break; }
    rest -= e - s;
  }
  if (!gefunden) voll = a.mittagBis + rest;
  const bis = Math.max(voll, feierabend ?? 0, a.mittagBis);

  const teile: LeistenTeil[] = [];
  if (pauseDrin) {
    if (z.von > a.beginn) teile.push({ art: 'arbeit', von: a.beginn, bis: z.von });
    teile.push({ art: 'pause', von: z.von, bis: z.bis, bezahlt: !z.immer });
    if (a.mittagVon > z.bis) teile.push({ art: 'arbeit', von: z.bis, bis: a.mittagVon });
  } else {
    teile.push({ art: 'arbeit', von: a.beginn, bis: a.mittagVon });
  }
  teile.push({ art: 'mittag', von: a.mittagVon, bis: a.mittagBis });
  // Nach dem Mittag: Arbeit bis «voll», danach (nur bis zum späteren Feierabend) Überstunden
  if (voll > a.mittagBis) teile.push({ art: 'arbeit', von: a.mittagBis, bis: voll });
  const ueberAb = Math.max(voll, a.mittagBis);
  if (bis > ueberAb) teile.push({ art: 'ueber', von: ueberAb, bis });
  return { teile, voll, von: a.beginn, bis };
}

/**
 * Briefkopf in Einstellungen → Firma (eingeklappt, «Bearbeiten»). E-83: Die Zeile zeigt immer den **gespeicherten**
 * Stand, nie den Entwurf. «Schliessen» ohne Änderung klappt zu; mit ungespeicherten Änderungen fragt die Zeile
 * «Änderungen verwerfen?» — «Verwerfen» stellt den gespeicherten Stand wieder her, «Weiter bearbeiten» lässt offen.
 */
export interface BriefkopfZustand<B extends { [K in keyof B]: string }> {
  gespeichert: B;
  entwurf: B;
  offen: boolean;
  /** Rückfrage «Änderungen verwerfen?» sichtbar */
  fragen: boolean;
}

export type BriefkopfAktion<B extends { [K in keyof B]: string }> =
  | { typ: 'oeffnen' }
  | { typ: 'aendern'; feld: keyof B; wert: string }
  | { typ: 'schliessen' }
  | { typ: 'verwerfen' }
  | { typ: 'weiter' }
  | { typ: 'gespeichert' };

export function briefkopfGeaendert<B extends { [K in keyof B]: string }>(a: B, b: B): boolean {
  return (Object.keys({ ...a, ...b }) as (keyof B)[]).some((k) => (a[k] ?? '') !== (b[k] ?? ''));
}

export function briefkopfStart<B extends { [K in keyof B]: string }>(gespeichert: B): BriefkopfZustand<B> {
  return { gespeichert, entwurf: gespeichert, offen: false, fragen: false };
}

export function briefkopfSchritt<B extends { [K in keyof B]: string }>(z: BriefkopfZustand<B>, a: BriefkopfAktion<B>): BriefkopfZustand<B> {
  switch (a.typ) {
    case 'oeffnen': return { ...z, entwurf: z.gespeichert, offen: true, fragen: false };
    case 'aendern': return { ...z, entwurf: { ...z.entwurf, [a.feld]: a.wert }, fragen: false };
    case 'schliessen':
      return briefkopfGeaendert(z.entwurf, z.gespeichert) ? { ...z, fragen: true } : { ...z, offen: false, fragen: false };
    case 'verwerfen': return { ...z, entwurf: z.gespeichert, offen: false, fragen: false };
    case 'weiter': return { ...z, fragen: false };
    case 'gespeichert': return { gespeichert: z.entwurf, entwurf: z.entwurf, offen: false, fragen: false };
  }
}

/** Kurzfassung für die Zeile: Firmenname · Adresse — aus dem gespeicherten Stand. */
export function briefkopfKurz(b: { name?: string; adresse?: string }): string {
  return [b.name ?? '', b.adresse ?? ''].map((x) => x.trim()).filter(Boolean).join(' · ');
}
