/**
 * Texte der Regierapporte-Liste (Handy-Karten und PC-Tabelle, T-30). Keine Urteile, nur Stände (CLAUDE.md #1).
 */
export type Gruppe = 'entwurf' | 'kunde' | 'bestaetigt';

export interface RapportStand {
  status: string;
  frist_bis: string | null;
  erstellt_am: string;
  versendet_am: string | null;
  bestaetigt_am: string | null;
}

export const GRUPPE_VON: Record<string, Gruppe> = {
  entwurf: 'entwurf',
  versendet: 'kunde',
  rueckfrage: 'kunde',
  frist_abgelaufen: 'kunde',
  bestaetigt: 'bestaetigt',
};

export type Warn = 'rot' | 'gelb' | null;

/** «4.12.» — Datum oder Zeitstempel kurz, nach Ortszeit */
export function kurz(ts: string): string {
  const d = new Date(ts.length === 10 ? ts + 'T12:00:00' : ts);
  return `${d.getDate()}.${d.getMonth() + 1}.`;
}

/** Zweite Zeile je Rapport (Handy): Datum des Standes — beim Kunden die Frist, in Worten und in Rot, wenn sie verstrichen ist. */
export function zeile2(z: RapportStand, gruppe: Gruppe, heuteIso: string): { text: string; warn: Warn } {
  if (gruppe === 'entwurf') return { text: kurz(z.erstellt_am), warn: null };
  if (gruppe === 'bestaetigt') return { text: kurz(z.bestaetigt_am ?? z.versendet_am ?? z.erstellt_am), warn: null };
  if (z.status === 'rueckfrage') return { text: 'Rückfrage des Kunden', warn: 'gelb' };
  const tage = z.frist_bis ? Math.round((new Date(z.frist_bis + 'T12:00:00').getTime() - new Date(heuteIso + 'T12:00:00').getTime()) / 86400000) : null;
  if (z.status === 'frist_abgelaufen' || (tage !== null && tage < 0)) return { text: `Frist verstrichen · ${z.frist_bis ? kurz(z.frist_bis) : ''}`.trim(), warn: 'rot' };
  if (tage === null) return { text: z.versendet_am ? `verschickt ${kurz(z.versendet_am)}` : 'verschickt', warn: null };
  return { text: tage === 0 ? 'Frist heute' : tage === 1 ? 'noch 1 Tag' : `noch ${tage} Tage`, warn: tage === 0 ? 'gelb' : null };
}

/** Spalte «Erstellt · Versand» der PC-Tabelle: «24.11. · 27.11.», noch nicht verschickt «4.12. · —». */
export function erstelltVersand(z: RapportStand): string {
  return `${kurz(z.erstellt_am)} · ${z.versendet_am ? kurz(z.versendet_am) : '—'}`;
}

/**
 * Spalte «Frist» der PC-Tabelle: Entwurf «—», beim Kunden die Frist (offene Rückfrage geht vor), bestätigt das Datum der
 * Bestätigung. `rueckfrageAm` = Zeitpunkt der offenen Rückfrage, falls es eine gibt.
 */
export function fristSpalte(z: RapportStand, gruppe: Gruppe, heuteIso: string, rueckfrageAm?: string | null): { text: string; warn: Warn } {
  if (gruppe === 'entwurf') return rueckfrageAm ? { text: `Rückfrage · ${kurz(rueckfrageAm)}`, warn: 'gelb' } : { text: '—', warn: null };
  if (gruppe === 'bestaetigt') return { text: z.bestaetigt_am ? `bestätigt ${kurz(z.bestaetigt_am)}` : 'bestätigt', warn: null };
  if (rueckfrageAm) return { text: `Rückfrage · ${kurz(rueckfrageAm)}`, warn: 'gelb' };
  return zeile2(z, gruppe, heuteIso);
}

/** Frist verstrichen? Dieselbe Regel wie die Regierapporte-Liste (rot in `zeile2`): Status oder Frist-Datum vor heute. */
export function fristVerstrichen(z: RapportStand, heuteIso: string): boolean {
  return GRUPPE_VON[z.status] === 'kunde' && zeile2(z, 'kunde', heuteIso).warn === 'rot';
}

/** Monat eines Rapports wie in der Sicht `regie_auswertung` (0009): Monatsanfang von Versand, sonst Erstellung, Ortszeit. */
export function auswertungsMonat(z: Pick<RapportStand, 'erstellt_am' | 'versendet_am'>): string {
  const d = new Date(z.versendet_am ?? z.erstellt_am);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

/** Text der Frist-Spalte geteilt in Wort und Datum («Frist verstrichen», «22.11.») — das Datum wird nie gekürzt (E-44). */
export function fristTeile(text: string): { wort: string; datum: string | null } {
  const i = text.lastIndexOf(' · ');
  return i > 0 && /\d/.test(text.slice(i + 3)) ? { wort: text.slice(0, i), datum: text.slice(i + 3) } : { wort: text, datum: null };
}
