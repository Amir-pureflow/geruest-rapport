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
 * Termin eines Auftrags, wie er in der Tabelle steht: «heute», «Mo 7.12.», im anderen Jahr «Mo 7.12.2027», ohne Tag
 * «ohne Termin». Die EINZIGE Stelle für Termine in der Liste — mit «mehrere Tage» (T-25, `geplant_bis`) ruft sie
 * `terminText(von, bis)` auf, ohne dass die Seite sich ändert.
 */
export function auftragTermin(von: string | null | undefined, heuteIso: string): string {
  if (!von) return 'ohne Termin';
  if (von === heuteIso) return 'heute';
  const [j, m, t] = von.split('-').map(Number);
  const d = new Date(j, m - 1, t, 12);
  const jahr = j !== Number(heuteIso.slice(0, 4)) ? String(j) : '';
  return `${WOCHENTAG[d.getDay()]} ${t}.${m}.${jahr}`;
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
