/**
 * Kachel «Regie» und Karte «Regie und Zusatzaufträge» der Bauführer-Startseite (Konzept A, Amir 03.12.2026: «zu
 * verwirrend, vor allem die Zusatzaufträge … Zusatzaufträge cleaner»).
 *
 * Statt fünf Balken drei Stufen und höchstens drei nächste Schritte. Der Stand wird nicht neu erfunden: Aufträge kommen
 * aus der Sicht `zusatzauftrag_stand` (abgeleitet, nie geklickt), Rapporte mit ihrem Status aus `regierapport`.
 *
 * **Die Zahlen stimmen überein** (Entscheid Lead 03.12.2026): «Beim Kunden» in der Karte = Kachel «Regie» = Spalte
 * «Beim Kunden» der Regie-Liste — alle Rapporte beim Kunden, auch ohne Auftrag, ohne Zeitgrenze. Darum zählen die Stufen
 * Rapporte, und Aufträge nur, solange es noch keinen Rapport gibt:
 *  - Offen = Zusatzaufträge der letzten 60 Tage ohne Rapport (bestellt, gemeldet) + Regierapporte im Entwurf
 *  - Beim Kunden = Regierapporte versendet / Rückfrage / Frist abgelaufen
 *  - Bestätigt = Regierapporte, die in den letzten 60 Tagen bestätigt wurden (die Abfrage begrenzt)
 * Ein Auftrag «im Regierapport» zählt über seinen Entwurf — nie doppelt.
 *
 * Nachtrag (T-9, 0063): Ein Auftrag, den der Kunde noch nicht unterschrieben hat («wartet_unterschrift»), ist NICHT
 * offen fürs Team und ist auch kein Schritt fürs Büro — er steht nur als Zeile «n Nachträge warten auf die Unterschrift».
 * Unterschrieben → Stand «bestellt» und der Schritt «Nachtrag unterschrieben — einplanen», bis der Tag vorbei ist oder
 * das Team gemeldet hat. «Nicht so» vom Kunden («abgelehnt») → dringender Schritt «Kunde anrufen».
 *
 * Reine Funktionen — die Abfragen stehen in kennzahlen.ts (`regieStart`). Nur im Regie-Modus; die Gerüst GmbH sieht
 * nichts davon.
 */
import { taetigkeitText } from './zusatzauftrag';
import { ausIso, iso, montag } from './datum';
import { istZeitraum, letzterTag, terminKurz } from './termin';
import { formatChf } from './tarif';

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
  /** 0063: Tag, für den der Auftrag geplant ist (gewünschter Termin) */
  geplant_fuer?: string | null;
  /** 0069 (T-25): letzter Tag bei mehreren Tagen — null = ein Tag, fehlt ohne 0069 */
  geplant_bis?: string | null;
  /** 0063: 'entwurf' | 'wartet' | 'unterschrieben' | 'abgelehnt' — null ohne Nachtrag */
  nachtrag_stand?: string | null;
}

/** Spalten für die Abfrage von `zusatzauftrag_stand` — passend zu `AuftragStand`. */
export const AUFTRAG_SPALTEN = 'id,stand,bestellt_am,taetigkeit,baustelle_bezeichnung,konto_nr,kunde_name,gemeldet_am,regierapport_id,regierapport_status,geplant_fuer,nachtrag_stand';
/** 0069 (T-25): dazu der letzte Tag bei mehreren Tagen */
export const AUFTRAG_SPALTEN_MIT_BIS = 'id,stand,bestellt_am,taetigkeit,baustelle_bezeichnung,konto_nr,kunde_name,gemeldet_am,regierapport_id,regierapport_status,geplant_fuer,nachtrag_stand,geplant_bis';
/** Sicht noch ohne 0063 (kein `nachtrag_stand`) — dann eben ohne Nachträge */
export const AUFTRAG_SPALTEN_OHNE_NACHTRAG = 'id,stand,bestellt_am,taetigkeit,baustelle_bezeichnung,konto_nr,kunde_name,gemeldet_am,regierapport_id,regierapport_status,geplant_fuer';

/** Regierapport — aus `regierapport`, liest nur das Büro. */
export interface RapportZeile {
  id: string;
  status: string;
  betrag_rappen: number | null;
  frist_bis: string | null;
  nummer?: string | null;
  zusatzauftrag_id?: string | null;
  versendet_am?: string | null;
  erstellt_am?: string | null;
  bestaetigt_am?: string | null;
  baustelle?: { bezeichnung: string | null; konto_nr: string | null } | null;
}

/** Spalten für die Abfrage der Regierapporte — passend zu `RapportZeile`. */
export const RAPPORT_SPALTEN = 'id,status,betrag_rappen,frist_bis,nummer,zusatzauftrag_id,versendet_am,erstellt_am,bestaetigt_am,baustelle:baustelle_id(bezeichnung,konto_nr)';

export const BEIM_KUNDEN_STATUS = ['versendet', 'rueckfrage', 'frist_abgelaufen'] as const;
const beimKunden = (status: string) => (BEIM_KUNDEN_STATUS as readonly string[]).includes(status);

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

export function regieKachel(rapporte: RapportZeile[], heuteIso: string): RegieKachel {
  const beim = rapporte.filter((r) => beimKunden(r.status));
  return {
    anzahl: beim.length,
    rappen: beim.reduce((s, r) => s + (r.betrag_rappen ?? 0), 0),
    fristAbgelaufen: beim.filter((r) => fristAbgelaufen(r.status, r.frist_bis, heuteIso)).length,
  };
}

export type StufeKey = 'offen' | 'beim_kunden' | 'bestaetigt';

export interface Stufen extends Record<StufeKey, number> {
  /** davon in «Offen»: Aufträge ohne Rapport — die übrigen sind Entwürfe. Bestimmt, wohin «Offen» führt. */
  offenAuftraege: number;
  /** Nachträge, die auf die Unterschrift des Kunden warten (0063) — zählen nicht als offen, das Büro wartet nur */
  wartetUnterschrift: number;
}

/**
 * Drei Stufen (siehe oben). `rapporte` = alle offenen Rapporte + die in den letzten 60 Tagen bestätigten;
 * «Erledigt ohne Regie» zählt nirgends — dort ist nichts mehr zu tun.
 */
export function stufenZaehlen(auftraege: AuftragStand[], rapporte: RapportZeile[]): Stufen {
  const offenAuftraege = auftraege.filter((a) => a.stand === 'bestellt' || a.stand === 'gemeldet').length;
  return {
    offen: offenAuftraege + rapporte.filter((r) => r.status === 'entwurf').length,
    beim_kunden: rapporte.filter((r) => beimKunden(r.status)).length,
    bestaetigt: rapporte.filter((r) => r.status === 'bestaetigt').length,
    offenAuftraege,
    wartetUnterschrift: auftraege.filter((a) => a.stand === 'wartet_unterschrift').length,
  };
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
  // Nachtrag (0063): «Nicht so» vom Kunden — anrufen; unterschrieben — einplanen (bis der Tag vorbei ist)
  if (a.stand === 'abgelehnt') return { text: 'Nachtrag abgelehnt — Kunde anrufen', zu: `/zusatzauftrag?auftrag=${a.id}`, dringend: true };
  // Mehrere Tage (0069): bis der LETZTE Tag vorbei ist; läuft der Zeitraum schon, die Woche von heute
  const ende = letzterTag(a.geplant_fuer, a.geplant_bis);
  if (a.stand === 'bestellt' && a.nachtrag_stand === 'unterschrieben' && (!ende || ende >= heuteIso)) {
    const tag = a.geplant_fuer && a.geplant_fuer > heuteIso ? a.geplant_fuer : heuteIso;
    const zeitraum = istZeitraum(a.geplant_fuer, a.geplant_bis) ? ` · ${terminKurz(a.geplant_fuer, a.geplant_bis)}` : '';
    return { text: `Nachtrag unterschrieben — einplanen${zeitraum}`, zu: `/planung?woche=${iso(montag(ausIso(tag)))}`, dringend: false };
  }
  if (a.stand === 'gemeldet' && a.gemeldet_am) {
    // Der Rapport entsteht in der Wochenübersicht am gemeldeten Tag (wie «in der Wochenübersicht ansehen» in Zusatzauftrag.tsx)
    return { text: `${gross(taetigkeitText(a.taetigkeit))} — Rapport erstellen`, zu: `/cockpit?woche=${a.gemeldet_am}&tag=${a.gemeldet_am}`, dringend: false };
  }
  return null; // bestellt: das Team ist dran, nicht das Büro
}

/**
 * Regierapporte, die zu keinem gezeigten Auftrag gehören (ohne Auftrag, z. B. aus «War das Regie?» bei Überstunden,
 * oder Auftrag älter als der Zeitraum): Frist abgelaufen, Rückfrage, Entwurf. Entscheid Lead 03.12.2026: jeder Hinweis
 * der Kachel «Regie» und jede Zahl der Stufen braucht eine passende Zeile.
 */
function rapportSchritte(rapporte: RapportZeile[], auftraege: AuftragStand[], heuteIso: string): { datum: string; schritt: NaechsterSchritt }[] {
  const auftragIds = new Set(auftraege.map((a) => a.id));
  const rapportIds = new Set(auftraege.map((a) => a.regierapport_id).filter(Boolean));
  const out: { datum: string; schritt: NaechsterSchritt }[] = [];
  for (const r of rapporte) {
    // steht schon beim Auftrag
    if ((r.zusatzauftrag_id && auftragIds.has(r.zusatzauftrag_id)) || rapportIds.has(r.id)) continue;
    const dringend = r.status === 'rueckfrage' || fristAbgelaufen(r.status, r.frist_bis, heuteIso);
    const was = r.status === 'rueckfrage' ? 'Rückfrage des Kunden — beantworten'
      : dringend ? 'Frist abgelaufen — beim Kunden nachfragen'
        : r.status === 'entwurf' ? 'Rapport senden' : null;
    if (!was) continue;
    out.push({
      datum: r.versendet_am ?? r.erstellt_am ?? '',
      schritt: {
        id: `rapport-${r.id}`,
        titel: r.baustelle?.bezeichnung || r.baustelle?.konto_nr || 'Baustelle',
        text: `${r.nummer ? `Regierapport ${r.nummer}` : 'Regierapport'} · ${was}`,
        zu: `/regie/${r.id}`,
        dringend,
      },
    });
  }
  return out;
}

/**
 * Höchstens `max` nächste Schritte: Fristen und Rückfragen zuerst, dann die ältesten (Auftrag: bestellt am; Rapport
 * ohne Auftrag: versendet am, sonst erstellt am). `rapporte` liefern die Fristen und die Zeilen ohne Auftrag.
 */
export function naechsteSchritte(auftraege: AuftragStand[], rapporte: RapportZeile[], heuteIso: string, max = 3): NaechsterSchritt[] {
  const fristen = new Map(rapporte.map((r) => [r.id, r.frist_bis]));
  const ausAuftraegen = auftraege.flatMap((a) => {
    const s = schrittVon(a, fristen, heuteIso);
    if (!s) return [];
    const titel = a.baustelle_bezeichnung || a.kunde_name || a.konto_nr || 'Baustelle';
    return [{ datum: a.bestellt_am, schritt: { id: a.id, titel, ...s } }];
  });
  return [...ausAuftraegen, ...rapportSchritte(rapporte, auftraege, heuteIso)]
    .sort((x, y) => Number(y.schritt.dringend) - Number(x.schritt.dringend) || x.datum.localeCompare(y.datum) || x.schritt.id.localeCompare(y.schritt.id))
    .slice(0, max)
    .map((x) => x.schritt);
}

/** Alles, was die Karte «Regie und Zusatzaufträge» zeigt. */
export interface ZusatzUebersicht {
  stufen: Stufen;
  schritte: NaechsterSchritt[];
}

export function zusatzUebersicht(auftraege: AuftragStand[], rapporte: RapportZeile[], heuteIso: string): ZusatzUebersicht {
  return { stufen: stufenZaehlen(auftraege, rapporte), schritte: naechsteSchritte(auftraege, rapporte, heuteIso) };
}

/**
 * Karte «Braucht dich» im Leitstand (T-27, Konzept B): was das Büro jetzt tun muss — aus denselben Daten wie Kachel und
 * Stufen. Rot: Frist abgelaufen, Rückfrage, Nachtrag abgelehnt. Bernstein: Nachtrag unterschrieben — einplanen (bis der
 * letzte geplante Tag vorbei ist). Rot zuerst, dann das Älteste. Fristen kommen direkt von den Rapporten (mit oder ohne
 * Auftrag) — so stimmt die Zahl mit «1 Frist abgelaufen» in der Zahlenleiste überein.
 */
export interface BrauchtDich {
  id: string;
  dringend: boolean;
  titel: string;
  unter: string;
  /** Text des Links, z. B. «Kunde nachfragen» */
  aktion: string;
  zu: string;
}

export function brauchtDich(auftraege: AuftragStand[], rapporte: RapportZeile[], heuteIso: string): BrauchtDich[] {
  const out: { datum: string; b: BrauchtDich }[] = [];
  const ort = (r: RapportZeile) => r.baustelle?.bezeichnung || r.baustelle?.konto_nr || 'Baustelle';
  for (const r of rapporte) {
    const rueck = r.status === 'rueckfrage';
    if (!rueck && !fristAbgelaufen(r.status, r.frist_bis, heuteIso)) continue;
    out.push({
      datum: r.versendet_am ?? r.erstellt_am ?? '',
      b: {
        id: `rapport-${r.id}`,
        dringend: true,
        titel: `${rueck ? 'Rückfrage' : 'Frist abgelaufen'}: ${r.nummer || 'Regierapport'}`,
        unter: `${ort(r)} · ${formatChf(r.betrag_rappen ?? 0)}`,
        aktion: rueck ? 'Beantworten' : 'Kunde nachfragen',
        zu: `/regie/${r.id}`,
      },
    });
  }
  for (const a of auftraege) {
    const ortA = a.baustelle_bezeichnung || a.kunde_name || a.konto_nr || 'Baustelle';
    if (a.stand === 'abgelehnt') {
      out.push({ datum: a.bestellt_am, b: { id: a.id, dringend: true, titel: 'Nachtrag abgelehnt', unter: ortA, aktion: 'Kunde anrufen', zu: `/zusatzauftrag?auftrag=${a.id}` } });
      continue;
    }
    const ende = letzterTag(a.geplant_fuer, a.geplant_bis);
    if (a.stand === 'bestellt' && a.nachtrag_stand === 'unterschrieben' && (!ende || ende >= heuteIso)) {
      const tag = a.geplant_fuer && a.geplant_fuer > heuteIso ? a.geplant_fuer : heuteIso;
      const termin = a.geplant_fuer ? ` · ${terminKurz(a.geplant_fuer, a.geplant_bis)}` : '';
      out.push({ datum: a.bestellt_am, b: { id: a.id, dringend: false, titel: 'Nachtrag unterschrieben', unter: ortA + termin, aktion: 'Einplanen', zu: `/planung?woche=${iso(montag(ausIso(tag)))}` } });
    }
  }
  return out
    .sort((x, y) => Number(y.b.dringend) - Number(x.b.dringend) || x.datum.localeCompare(y.datum) || x.b.id.localeCompare(y.b.id))
    .map((x) => x.b);
}

/**
 * Was Kachel und Karte zeigen (Einwand E-2, 03.12.2026: vorher blieb bei einem Fehler die Kachel still ein Platzhalter):
 * - `laedt`: noch nichts da, kein Fehler — Platzhalter
 * - `daten`: frisch geladen
 * - `veraltet`: Laden fehlgeschlagen, aber ein früherer Stand ist da — den zeigen, mit dezentem Hinweis
 * - `fehler`: Laden fehlgeschlagen, nichts da — «–» in der Kachel, «Konnte nicht laden» in der Karte
 */
export type RegieZustand = 'laedt' | 'daten' | 'veraltet' | 'fehler';

export function regieZustand(hatDaten: boolean, fehler: string): RegieZustand {
  if (fehler) return hatDaten ? 'veraltet' : 'fehler';
  return hatDaten ? 'daten' : 'laedt';
}
