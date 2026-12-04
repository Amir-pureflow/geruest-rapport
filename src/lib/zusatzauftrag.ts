import { istZeitraum, terminText } from './termin';

/** Tätigkeiten eines Zusatzauftrags: Code in der Datenbank → Wort in der App. Eine Quelle für alle Seiten. */
export const TAETIGKEITEN = [
  ['versetzen', 'versetzen'],
  ['ergaenzen', 'ergänzen'],
  ['reparieren', 'reparieren'],
  ['teilabbau', 'Teilabbau'],
  ['reinigen', 'reinigen'],
  ['anderes', 'anderes'],
] as const;

export const TAETIGKEIT_LABEL: Record<string, string> = Object.fromEntries(TAETIGKEITEN);

/** Code → Wort; unbekannte Codes kommen so zurück, wie sie sind. */
export function taetigkeitText(code: string | null | undefined): string {
  return code ? TAETIGKEIT_LABEL[code] ?? code : '—';
}

// ── Tabelle am PC (T-26, Konzept B) ─────────────────────────────────────────────────────────────────────────────

const WOCHENTAG = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/**
 * Termin eines Auftrags, wie er in der Tabelle steht — die EINZIGE Stelle dafür: «heute», «Mo 7.12.», mehrere Tage
 * (T-25, `geplant_bis`) «Di 8.12. – Fr 11.12.», ohne Tag «ohne Termin». Im laufenden Jahr ohne Jahreszahl (die Spalte
 * «Wer · Wann» bricht nicht um); sonst und für die ausführliche Anzeige `terminText(von, bis)` aus lib/termin.
 */
export function auftragTermin(von: string | null | undefined, bis: string | null | undefined, heuteIso: string): string {
  if (!von) return 'ohne Termin';
  const jahr = heuteIso.slice(0, 4);
  const zeitraum = istZeitraum(von, bis);
  if (von.slice(0, 4) !== jahr || (zeitraum && (bis as string).slice(0, 4) !== jahr)) return terminText(von, bis);
  const tag = (t: string) => {
    const [j, m, d] = t.split('-').map(Number);
    return `${WOCHENTAG[new Date(j, m - 1, d, 12).getDay()]} ${d}.${m}.`;
  };
  if (!zeitraum) return von === heuteIso ? 'heute' : tag(von);
  return `${tag(von)} – ${tag(bis as string)}`;
}

export type StandPunkt = 'amber' | 'steel' | 'good' | 'grau';

/** Die fünf Stufen des Balkens: Bestellt → Gemeldet → Rapport → Kunde → Bestätigt. */
export const STUFEN_STAENDE = ['bestellt', 'gemeldet', 'im_regierapport', 'beim_kunden', 'bestaetigt'] as const;

/**
 * Etikett und Balken für die Spalte «Stand» (Konzept B): Text, Farbe des Punkts und wie viele der fünf Stufen erreicht
 * sind (`stufe` 0–4; null = kein Balken). Ohne Regie gibt es keinen Balken (der Auftrag ist eine Notiz, der Rapport
 * entsteht in SORBA), ebenso nicht bei «erledigt ohne Regie». Vor der Unterschrift ist der Auftrag noch nicht bestellt —
 * der Balken steht leer.
 */
export function standAnzeige(stand: string, nachtragStand: string | null | undefined, regie: boolean):
  { text: string; punkt: StandPunkt; stufe: number | null } {
  const stufe = (s: string) => (regie ? Math.max(-1, STUFEN_STAENDE.indexOf(s as (typeof STUFEN_STAENDE)[number])) : null);
  switch (stand) {
    case 'wartet_unterschrift':
      return { text: nachtragStand === 'entwurf' ? 'noch nicht gesendet' : 'wartet auf Unterschrift', punkt: 'steel', stufe: regie ? -1 : null };
    case 'abgelehnt':
      return { text: 'Kunde: nicht so', punkt: 'amber', stufe: regie ? -1 : null };
    case 'bestellt':
      return nachtragStand === 'unterschrieben'
        ? { text: 'unterschrieben', punkt: 'good', stufe: stufe(stand) }
        : { text: 'bestellt', punkt: 'amber', stufe: stufe(stand) };
    case 'gemeldet':
      return { text: 'gemeldet', punkt: 'steel', stufe: stufe(stand) };
    case 'im_regierapport':
      return { text: 'im Regierapport', punkt: 'steel', stufe: stufe(stand) };
    case 'beim_kunden':
      return { text: 'Rapport beim Kunden', punkt: 'amber', stufe: stufe(stand) };
    case 'bestaetigt':
      return { text: 'bestätigt', punkt: 'good', stufe: stufe(stand) };
    case 'erledigt_ohne_regie':
      return { text: regie ? 'erledigt ohne Regie' : 'erledigt', punkt: 'grau', stufe: null };
    default:
      return { text: stand, punkt: 'grau', stufe: null };
  }
}

/** Erste Zeile der Spalte «Auftrag»: der Text (beim Nachtrag das, was der Kunde unterschreibt), sonst die Tätigkeit. */
export function auftragTitel(notiz: string | null | undefined, taetigkeit: string): string {
  const t = (notiz ?? '').trim();
  if (t) return t;
  const w = taetigkeitText(taetigkeit);
  return w.charAt(0).toUpperCase() + w.slice(1);
}

/** Zweite Zeile: «Nachtrag · ergänzen» bzw. die Tätigkeit — leer, wenn die Tätigkeit schon der Titel ist. */
export function auftragUnterzeile(notiz: string | null | undefined, taetigkeit: string, nachtrag: boolean): string {
  if (nachtrag) return `Nachtrag · ${taetigkeitText(taetigkeit)}`;
  return (notiz ?? '').trim() ? taetigkeitText(taetigkeit) : '';
}

/** «Marco Huber» → «M. Huber» (Spalte «Unterschrift», wie im Konzept); ein Wort bleibt, wie es ist. */
export function kurzName(name: string): string {
  const teile = name.trim().split(/\s+/);
  if (teile.length < 2) return name.trim();
  return `${teile[0].charAt(0).toUpperCase()}. ${teile.slice(1).join(' ')}`;
}

/**
 * Hinweis zur Meldung in der PC-Tabelle (T-26, E-25) — dieselbe Quelle wie die Handy-Karte: Hat das Team ab dem
 * geplanten Tag auf der Baustelle normal gemeldet (ohne Überstunden, `normal`), steht ruhig «normal gemeldet 3.12.» (passt in die feste Spalte; der Tooltip nennt Team und «ohne Überstunden»). «keine
 * Meldung» (bernstein) nur, wenn wirklich keine Meldung da ist — und erst, wenn die Meldungen geladen sind (`geladen`).
 */
export function meldungHinweis(
  stand: string, ohneMeldung: boolean, normal: { datum: string; team: string } | null | undefined, zeitraum = false,
  geladen = true,
): { text: string; titel: string; warn: boolean } | null {
  // E-28: Solange die Meldungen noch nicht geladen sind, gar keinen Hinweis — sonst blitzte «keine Meldung» falsch auf
  if (!geladen) return null;
  if (stand === 'bestellt' && normal) {
    const [, m, t] = normal.datum.split('-');
    const tag = `${Number(t)}.${Number(m)}.`;
    return { text: `normal gemeldet ${tag}`, titel: `${normal.team} hat am ${tag} hier gemeldet — ohne Überstunden`, warn: false };
  }
  if (ohneMeldung) return { text: 'keine Meldung', titel: `${zeitraum ? 'Geplante Tage' : 'Geplanter Tag'} vorbei, noch keine Meldung vom Team`, warn: true };
  return null;
}

/**
 * Pfeiltasten in einer Auswahlliste (T-26, E-27): neuer aktiver Eintrag oder `null`, wenn die Taste nicht zur
 * Liste gehört. Ohne aktiven Eintrag (-1) beginnt Pfeil runter oben und Pfeil hoch unten; am Ende geht es rundum.
 */
export function listenSchritt(taste: string, aktiv: number, anzahl: number): number | null {
  if (anzahl <= 0) return null;
  switch (taste) {
    case 'ArrowDown': return aktiv < 0 ? 0 : (aktiv + 1) % anzahl;
    case 'ArrowUp': return aktiv < 0 ? anzahl - 1 : (aktiv - 1 + anzahl) % anzahl;
    case 'Home': return 0;
    case 'End': return anzahl - 1;
    default: return null;
  }
}
