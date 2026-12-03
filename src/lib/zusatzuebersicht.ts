/**
 * Karte «Zusatzaufträge» und Kachel «Regie» der Bauführer-Startseite (Konzept A, Amir 03.12.2026: «zu verwirrend,
 * vor allem die Zusatzaufträge … Zusatzaufträge cleaner»).
 *
 * Statt fünf Balken drei Stufen und höchstens drei nächste Schritte. Der Stand selbst wird nicht neu erfunden: er kommt
 * aus der Sicht `zusatzauftrag_stand` (bestellt → gemeldet → im Regierapport → beim Kunden → bestätigt, abgeleitet,
 * nie geklickt). Hier wird er nur zu drei Stufen zusammengefasst. Reine Funktionen — die Abfragen stehen in Start.tsx.
 *
 * Nur im Regie-Modus (Firmen-Schalter `modus_erfassung = regie`); die Gerüst GmbH sieht nichts davon.
 */
import { taetigkeitText } from './zusatzauftrag';

/** Zeile aus `zusatzauftrag_stand` — nur die Spalten, die die Startseite braucht. */
export interface AuftragStand {
  id: string;
  stand: string;
  bestellt_am: string;
  taetigkeit: string | null;
  baustelle_bezeichnung: string | null;
  konto_nr: string | null;
  kunde_name: string | null;
  gemeldet_am: string | null;
  regierapport_id: string | null;
  regierapport_status: string | null;
}

/** Spalten für die Abfrage von `zusatzauftrag_stand` — passend zu `AuftragStand`. */
export const AUFTRAG_SPALTEN = 'id,stand,bestellt_am,taetigkeit,baustelle_bezeichnung,konto_nr,kunde_name,gemeldet_am,regierapport_id,regierapport_status';

/** Rapport beim Kunden (versendet, Rückfrage, Frist abgelaufen) — aus `regierapport`, liest nur das Büro. */
export interface RapportBeimKunden {
  id: string;
  status: string;
  betrag_rappen: number | null;
  frist_bis: string | null;
  nummer?: string | null;
  zusatzauftrag_id?: string | null;
  versendet_am?: string | null;
  erstellt_am?: string | null;
  baustelle?: { bezeichnung: string | null; konto_nr: string | null } | null;
}

/** Spalten für die Abfrage der Rapporte beim Kunden — passend zu `RapportBeimKunden`. */
export const RAPPORT_SPALTEN = 'id,status,betrag_rappen,frist_bis,nummer,zusatzauftrag_id,versendet_am,erstellt_am,baustelle:baustelle_id(bezeichnung,konto_nr)';

export const BEIM_KUNDEN_STATUS = ['versendet', 'rueckfrage', 'frist_abgelaufen'] as const;

/**
 * Frist abgelaufen: entweder hat die Datenbank den Stand schon gesetzt, oder der Rapport ist versendet und die Frist
 * liegt vor heute (dieselbe Regel wie die frühere Kachel «Fristen» und die Regie-Liste).
 */
export function fristAbgelaufen(status: string | null, fristBis: string | null | undefined, heuteIso: string): boolean {
  if (status === 'frist_abgelaufen') return true;
  return status === 'versendet' && !!fristBis && fristBis < heuteIso;
}

/** Kachel «Regie»: Betrag und Zahl der Rapporte beim Kunden, davon mit abgelaufener Frist. */
export interface RegieKachel {
  anzahl: number;
  rappen: number;
  fristAbgelaufen: number;
}

export function regieKachel(rapporte: RapportBeimKunden[], heuteIso: string): RegieKachel {
  const beim = rapporte.filter((r) => (BEIM_KUNDEN_STATUS as readonly string[]).includes(r.status));
  return {
    anzahl: beim.length,
    rappen: beim.reduce((s, r) => s + (r.betrag_rappen ?? 0), 0),
    fristAbgelaufen: beim.filter((r) => fristAbgelaufen(r.status, r.frist_bis, heuteIso)).length,
  };
}

export type StufeKey = 'offen' | 'beim_kunden' | 'bestaetigt';

/**
 * Drei Stufen statt fünf: Offen = bestellt, gemeldet oder Rapport im Entwurf (das Büro ist dran); Beim Kunden =
 * versendet, Rückfrage, Frist abgelaufen; Bestätigt. «Erledigt ohne Regie» zählt nirgends — dort ist nichts mehr zu tun.
 */
export function stufeVon(stand: string): StufeKey | null {
  if (stand === 'bestellt' || stand === 'gemeldet' || stand === 'im_regierapport') return 'offen';
  if (stand === 'beim_kunden') return 'beim_kunden';
  if (stand === 'bestaetigt') return 'bestaetigt';
  return null;
}

export function stufenZaehlen(auftraege: AuftragStand[]): Record<StufeKey, number> {
  const n: Record<StufeKey, number> = { offen: 0, beim_kunden: 0, bestaetigt: 0 };
  for (const a of auftraege) {
    const s = stufeVon(a.stand);
    if (s) n[s] += 1;
  }
  return n;
}

export interface NaechsterSchritt {
  id: string;
  /** Baustelle, sonst Kunde */
  titel: string;
  /** Was zu tun ist, kurz */
  text: string;
  /** Wohin «Öffnen ›» führt */
  zu: string;
  /** Frist oder Rückfrage — Bernstein-Punkt */
  dringend: boolean;
}

const gross = (t: string) => (t ? t[0].toUpperCase() + t.slice(1) : t);

/** Der nächste Schritt zu einem Auftrag — oder null, wenn das Büro gerade nichts tun muss. */
export function schrittVon(a: AuftragStand, fristen: ReadonlyMap<string, string | null>, heuteIso: string): Omit<NaechsterSchritt, 'id' | 'titel'> | null {
  const rapport = a.regierapport_id ? `/regie/${a.regierapport_id}` : '/regie';
  if (a.stand === 'beim_kunden') {
    if (a.regierapport_status === 'rueckfrage') return { text: 'Rückfrage des Kunden — beantworten', zu: rapport, dringend: true };
    const frist = a.regierapport_id ? fristen.get(a.regierapport_id) : null;
    if (fristAbgelaufen(a.regierapport_status, frist, heuteIso)) return { text: 'Frist abgelaufen — beim Kunden nachfragen', zu: rapport, dringend: true };
    return null; // wartet auf die Unterschrift, Frist läuft noch
  }
  if (a.stand === 'im_regierapport') return { text: 'Rapport senden', zu: rapport, dringend: false };
  if (a.stand === 'gemeldet' && a.gemeldet_am) {
    // Der Rapport entsteht in der Wochenübersicht am gemeldeten Tag (wie «in der Wochenübersicht ansehen» in Zusatzauftrag.tsx)
    return { text: `${gross(taetigkeitText(a.taetigkeit))} — Rapport erstellen`, zu: `/cockpit?woche=${a.gemeldet_am}&tag=${a.gemeldet_am}`, dringend: false };
  }
  return null; // bestellt: das Team ist dran, nicht das Büro
}

/**
 * Regierapporte beim Kunden, die zu keinem der gezeigten Zusatzaufträge gehören (ohne Auftrag, z. B. aus «War das
 * Regie?» bei Überstunden, oder Auftrag älter als der Zeitraum), aber eine abgelaufene Frist oder eine Rückfrage haben.
 * Entscheid Lead 03.12.2026: jeder Hinweis der Kachel «Regie» braucht eine passende Zeile in der Karte.
 */
function rapportSchritte(rapporte: RapportBeimKunden[], auftraege: AuftragStand[], heuteIso: string): { datum: string; schritt: NaechsterSchritt }[] {
  const auftragIds = new Set(auftraege.map((a) => a.id));
  const rapportIds = new Set(auftraege.map((a) => a.regierapport_id).filter(Boolean));
  const out: { datum: string; schritt: NaechsterSchritt }[] = [];
  for (const r of rapporte) {
    // steht schon beim Auftrag
    if ((r.zusatzauftrag_id && auftragIds.has(r.zusatzauftrag_id)) || rapportIds.has(r.id)) continue;
    const was = r.status === 'rueckfrage' ? 'Rückfrage des Kunden — beantworten'
      : fristAbgelaufen(r.status, r.frist_bis, heuteIso) ? 'Frist abgelaufen — beim Kunden nachfragen' : null;
    if (!was) continue;
    out.push({
      datum: r.versendet_am ?? r.erstellt_am ?? '',
      schritt: {
        id: `rapport-${r.id}`,
        titel: r.baustelle?.bezeichnung || r.baustelle?.konto_nr || 'Baustelle',
        text: `${r.nummer ? `Regierapport ${r.nummer}` : 'Regierapport'} · ${was}`,
        zu: `/regie/${r.id}`,
        dringend: true,
      },
    });
  }
  return out;
}

/**
 * Höchstens `max` nächste Schritte: Fristen und Rückfragen zuerst, dann die ältesten (Auftrag: bestellt am; Rapport
 * ohne Auftrag: versendet am). `rapporte` = alle Rapporte beim Kunden — liefern die Fristen und die Zeilen ohne Auftrag.
 */
export function naechsteSchritte(auftraege: AuftragStand[], rapporte: RapportBeimKunden[], heuteIso: string, max = 3): NaechsterSchritt[] {
  const fristen = new Map(rapporte.map((r) => [r.id, r.frist_bis]));
  const ausAuftraegen = auftraege.flatMap((a) => {
    const s = schrittVon(a, fristen, heuteIso);
    if (!s) return [];
    const titel = a.baustelle_bezeichnung || a.kunde_name || a.konto_nr || 'Baustelle';
    return [{ datum: a.bestellt_am, schritt: { id: a.id, titel, ...s } }];
  });
  const ausRapporten = rapportSchritte(rapporte, auftraege, heuteIso);
  return [...ausAuftraegen, ...ausRapporten]
    .sort((x, y) => Number(y.schritt.dringend) - Number(x.schritt.dringend) || x.datum.localeCompare(y.datum) || x.schritt.id.localeCompare(y.schritt.id))
    .slice(0, max)
    .map((x) => x.schritt);
}

/** Alles, was die Karte «Zusatzaufträge» zeigt. */
export interface ZusatzUebersicht {
  stufen: Record<StufeKey, number>;
  schritte: NaechsterSchritt[];
}

export function zusatzUebersicht(auftraege: AuftragStand[], rapporte: RapportBeimKunden[], heuteIso: string): ZusatzUebersicht {
  return { stufen: stufenZaehlen(auftraege), schritte: naechsteSchritte(auftraege, rapporte, heuteIso) };
}
