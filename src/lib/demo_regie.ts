/**
 * Demodaten für den Regie-Modus — Zusatzaufträge, Regierapporte, Positionen, Zustellnachweise.
 *
 * Steht bewusst neben `demo.ts` und nicht darin: Firmen ohne Regie (`MODUS_ERFASSUNG = wochenblatt`)
 * laden diese Zeilen nie, und der Wochenblatt-Demobetrieb bleibt unverändert (Entscheid 02.10.2026).
 *
 * Angehängt wird an die Meldungen, die schon Überstunden haben — genau dort entsteht im echten Ablauf
 * der Regieverdacht: Team meldet Überstunden mit Sprachnotiz, der Bauführer rechnet daraus einen
 * Regierapport vor. Dazu kommen offene Zusatzaufträge für heute und die nächsten Tage sowie einer,
 * der nie Regie wurde (Kunde hat abgesagt).
 *
 * Nachtrag (T-9, 0063, nur mit der Zusatzfunktion): drei Nachträge in den drei Ständen — wartet auf die Unterschrift,
 * unterschrieben (mit gezeichneter Beispiel-Unterschrift) und «Nicht so» vom Kunden. Namen und Texte erfunden.
 *
 * Gleicher Seed = gleiche Daten. Kunden-Mails enden in der Demo auf «.example» — aus einer Demo darf
 * nie eine Mail an eine echte fremde Adresse gehen; die Rapporte hier werden auch nie verschickt,
 * nur als bereits verschickt dargestellt.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addTage, iso, montag } from './datum';
import { tarifNachCode, positionBetrag, materialmiete, ETAPPE_MIN_RAPPEN, RUECKFALL_ANSATZ_RAPPEN, rundTotal } from './tarif';
import type { DemoBetrieb, Protokoll } from './demo';
import { funktion } from './einstellungen';
import { demoStriche, unterschriftPng } from './unterschrift';

export interface ZusatzauftragRow {
  id: string; client_uuid: string; baustelle_id: string; besteller_name: string; besteller_rolle: string;
  bestellt_am: string; kanal: string; taetigkeit: string; geplant_fuer: string; notiz: string | null;
  status: 'offen' | 'erledigt_ohne_regie';
  erledigt_grund?: 'abgesagt' | 'pauschale' | 'kulanz' | 'doppelt' | null; erledigt_am?: string | null; erledigt_von?: string | null;
}
export interface RegierapportRow {
  id: string; zusatzauftrag_id: string | null; tagesmeldung_id: string | null; baustelle_id: string; nummer: string;
  status: string; betrag_rappen: number; frist_bis: string | null; erstellt_am: string; versendet_am: string | null;
  bestaetigt_am: string | null; empfaenger_email: string;
}
export interface RegiePositionRow {
  id: string; regierapport_id: string; tarif_code: string; bezeichnung: string;
  menge_hundertstel: number; ansatz_rappen: number; betrag_rappen: number;
}
export interface ZustellungRow {
  id: string; regierapport_id: string; an: string; ereignis: string; zeitpunkt: string;
  detail?: { kommentar?: string; unterschrieben_von?: string; unterschrift?: boolean } | null;
}
/** Beispiel-Unterschrift eines bestätigten Demo-Rapports (Zusatzfunktion «Unterschrift», 0062) — erfundener Name. */
export interface DemoUnterschrift { regierapport_id: string; name: string }

/** Nachtrag der Demo (0063). Eingefügt wird er «gesendet»; Unterschrift bzw. «Nicht so» kommen danach als Änderung —
 * so entstehen die Einträge im Posteingang wie im echten Ablauf (Auslöser `posteingang_nachtrag`). */
export interface DemoNachtrag {
  zusatzauftrag_id: string;
  kunde_email: string;
  inhalt: Record<string, unknown>;
  versendet_am: string;
  angesehen_am: string | null;
  verlauf: Record<string, unknown>[];
  /** danach: unterschrieben (mit Name) oder abgelehnt (mit Text) */
  danach: { unterschrieben_am: string; unterschrieben_von: string } | { abgelehnt_am: string; ablehnung_text: string } | null;
}

/** Was die Bauleitung im Demo-Nachtrag zusätzlich bestellt — erfunden. */
const NACHTRAG_TEXTE = [
  ['ergaenzen', 'Konsole auf der Ostseite für den Dachdecker, 3 Felder, Belag auf 7.5 m.'],
  ['versetzen', 'Eckfeld Nordwest um 2 m zurückversetzen, damit der Kran schwenken kann.'],
  ['ergaenzen', 'Zusätzlicher Treppenturm an der Südfassade für die Fensterbauer.'],
] as const;

/** Was die Bauleitung bei einer Rückfrage schreibt — so steht es im Kasten oben am Rapport. */
const RUECKFRAGE_TEXT = 'Die Zusatzarbeit haben wir so verlangt, das stimmt. Aber waren dafür wirklich zwei Mann nötig? Bitte kurz begründen, dann bestätige ich.';

export interface DemoRegie {
  zusatzauftraege: ZusatzauftragRow[];
  regierapporte: RegierapportRow[];
  positionen: RegiePositionRow[];
  zustellungen: ZustellungRow[];
  /** Nur mit `unterschrift: true` gefüllt: wer welchen bestätigten Rapport unterschrieben hat */
  unterschriften: DemoUnterschrift[];
  /** Nur mit `nachtrag: true` gefüllt (0063) */
  nachtraege: DemoNachtrag[];
  /**
   * T-31 (0071): ein Regierapport «vom Büro erfasst» — das Team hat an dem Tag keine Regie gemeldet, der Bauführer hat
   * Leute und Stunden selbst eingetragen. Ohne Meldung, mit Arbeitstag; Entwurf. Eigenes Feld, weil die Spalten erst mit
   * 0071 kommen (fehlen sie, wird er übersprungen).
   */
  bueroRapport: { rapport: RegierapportRow & { arbeitstag: string; erfasst_vom_buero: true; beschrieb: string; beschrieb_quelle: 'hand' }; positionen: RegiePositionRow[] } | null;
}

/** Derselbe Zufall wie in demo.ts (mulberry32) — eigener Seed, damit die Grunddaten unberührt bleiben. */
class Zufall {
  private s: number;
  constructor(seed: number) { this.s = seed >>> 0; }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(min: number, max: number): number { return min + Math.floor(this.next() * (max - min + 1)); }
  pick<T>(arr: readonly T[]): T { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p: number): boolean { return this.next() < p; }
  uuid(): string {
    const h = () => Math.floor(this.next() * 16).toString(16);
    const s = (n: number) => Array.from({ length: n }, h).join('');
    return `${s(8)}-${s(4)}-4${s(3)}-${['8', '9', 'a', 'b'][this.int(0, 3)]}${s(3)}-${s(12)}`;
  }
}

/** Samstag/Sonntag → folgender Montag. */
function werktag(d: Date): Date {
  const wt = d.getDay();
  return wt === 6 ? addTage(d, 2) : wt === 0 ? addTage(d, 1) : d;
}

function ts(d: Date, h: number, m: number): string {
  const x = new Date(d);
  x.setHours(h, m, 0, 0);
  return x.toISOString();
}

/** «M. Huber» → «Marco Huber»: in Druckschrift steht ein ganzer Name. Erfunden wie die Demo-Kunden selbst. */
const VORNAMEN: Record<string, string> = {
  A: 'Andrea', B: 'Beat', C: 'Claudia', D: 'Daniel', E: 'Esther', F: 'Fabian', G: 'Gabriel', H: 'Hans', J: 'Jürg',
  K: 'Karin', L: 'Lukas', M: 'Marco', N: 'Nadine', O: 'Oliver', P: 'Peter', R: 'Reto', S: 'Sandra', T: 'Thomas',
  U: 'Urs', V: 'Vera', W: 'Walter', Y: 'Yvonne', Z: 'Zoe', I: 'Iris', Q: 'Quirin', X: 'Xaver',
};
export function demoDruckname(ansprechperson: string): string {
  const m = /^([A-ZÄÖÜ])\.\s*(.+)$/.exec(ansprechperson.trim());
  return m ? `${VORNAMEN[m[1]] ?? m[1] + '.'} ${m[2]}` : ansprechperson.trim();
}

const TAETIGKEITEN = ['versetzen', 'ergaenzen', 'teilabbau', 'reparieren'] as const;
const NOTIZEN = ['Maurer blockiert', 'Fenstermontage braucht Platz', 'Sturmschaden Ostseite', 'Dachdecker braucht Zugang'] as const;

/**
 * Regie-Demodaten aus einem fertigen Demobetrieb ableiten.
 *
 * `heute` steuert, wie alt die Rapporte sind — davon hängt ihr Stand ab: frisch = Entwurf oder
 * versendet, nach vier Tagen auch Rückfragen, nach zehn Tagen bestätigt oder Frist abgelaufen.
 * So ist auf der Regierapporte-Seite jede Spalte besetzt.
 */
export function erzeugeDemoRegie(d: DemoBetrieb, opts: { heute: Date; userId: string; seed?: number; unterschrift?: boolean; nachtrag?: boolean }): DemoRegie {
  const z = new Zufall(opts.seed ?? 20261002);
  const jetzt = new Date(opts.heute);
  const heute = new Date(opts.heute);
  heute.setHours(12, 0, 0, 0);

  const zusatzauftraege: ZusatzauftragRow[] = [];
  const regierapporte: RegierapportRow[] = [];
  const positionen: RegiePositionRow[] = [];
  const zustellungen: ZustellungRow[] = [];
  const unterschriften: DemoUnterschrift[] = [];

  const kundeVon = (baustelleId: string) => {
    const b = d.baustellen.find((x) => x.id === baustelleId);
    return d.kunden.find((k) => k.id === b?.kunde_id);
  };
  const ansatzVon = (funktion: string) => {
    try { return tarifNachCode(funktion).ansatz_rappen; } catch { return RUECKFALL_ANSATZ_RAPPEN; }
  };

  // Die Meldungen mit Überstunden sind die Regieverdachtsfälle — älteste zuerst, damit die Nummern stimmen
  const mitUeber = d.meldungen
    .filter((m) => m.normalfall && d.eintraege.some((e) => e.tagesmeldung_id === m.id && e.ueber_min > 0))
    .sort((a, b) => a.datum.localeCompare(b.datum));

  // Stand je Fall (06.10.2026, fürs Video): ältere Wochen sind erledigt — fast alles bestätigt, genau
  // eine Rückfrage und genau eine abgelaufene Frist. In der Vorwoche sind die ersten drei Fälle schon
  // Rapport (gestern verschickt bzw. Entwurf), die übrigen warten auf den Entscheid des Bauführers.
  // Diese Woche: noch kein Rapport — nur der Zusatzauftrag.
  const wochenStart = montag(heute);
  const vorwoche = iso(addTage(wochenStart, -7));
  const diese = iso(wochenStart);
  const aeltere = mitUeber.filter((m) => m.datum < vorwoche);
  const standAelter = new Map<string, string>();
  aeltere.forEach((m, i) => standAelter.set(m.id, i === aeltere.length - 1 ? 'rueckfrage' : i === aeltere.length - 3 ? 'frist_abgelaufen' : 'bestaetigt'));
  const vorwochenFaelle = mitUeber.filter((m) => m.datum >= vorwoche && m.datum < diese);
  const standVorwoche = new Map<string, string>();
  const klein = d.umfang === 'klein';
  const vorwochenStaende = klein ? ['versendet', 'entwurf'] : ['versendet', 'entwurf', 'versendet'];
  vorwochenFaelle.slice(0, vorwochenStaende.length).forEach((m, i) => standVorwoche.set(m.id, vorwochenStaende[i]));
  // Vorführung (08.10.2026, Amir): Auf der Zusatzauftrag-Seite stehen nur Aufträge, die die Bauleitung wirklich bestellt hat.
  // Überstunden, die das Team meldet, sind Regieverdacht in der Wochenübersicht — kein Zusatzauftrag. Zwei Fälle
  // zeigen trotzdem den ganzen Weg Bestellung → Meldung → Rapport → Kunde: der erste ältere und der erste der Vorwoche.
  const mitBestellung = new Set(klein ? [aeltere[0]?.id, vorwochenFaelle[0]?.id].filter(Boolean) : mitUeber.map((m) => m.id));

  let nummer = 31;
  for (const m of mitUeber) {
    const k = kundeVon(m.baustelle_id);
    if (!k) continue;
    const tag = new Date(m.datum + 'T12:00:00');
    const alterTage = Math.round((heute.getTime() - tag.getTime()) / 86400000);
    const geplanterStand = standAelter.get(m.id) ?? standVorwoche.get(m.id) ?? null;

    // Der Kunde hat am Vortag angerufen — das ist der Zusatzauftrag zur Überstunde
    const za: ZusatzauftragRow | null = !mitBestellung.has(m.id) ? null : {
      id: z.uuid(), client_uuid: z.uuid(), baustelle_id: m.baustelle_id,
      besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung',
      bestellt_am: ts(addTage(tag, -1), z.int(8, 16), z.int(0, 59)),
      kanal: z.chance(0.7) ? 'telefon' : 'mail',
      taetigkeit: z.pick(TAETIGKEITEN), geplant_fuer: m.datum, notiz: null,
      // Der Stand («gemeldet», «im Regierapport») wird abgeleitet, nie gespeichert (Regel aus CLAUDE.md)
      status: 'offen',
    };
    if (za) zusatzauftraege.push(za);
    if (alterTage < 1 || !geplanterStand) continue; // noch kein Rapport: frisch oder wartet auf den Entscheid

    // Positionen: die Überstunden je Funktion, dazu Lieferwagen, Etappenzuschlag, Materialmiete
    const rid = z.uuid();
    const pos: RegiePositionRow[] = [];
    const proFunktion = new Map<string, number>();
    for (const e of d.eintraege.filter((x) => x.tagesmeldung_id === m.id && x.ueber_min > 0)) {
      const f = d.mitarbeiter.find((p) => p.id === e.mitarbeiter_id)?.funktion ?? 'monteur';
      proFunktion.set(f, (proFunktion.get(f) ?? 0) + e.ueber_min);
    }
    for (const [f, min] of proFunktion) {
      let bezeichnung = `Monteur ${(min / 60).toFixed(1)} h`;
      try { bezeichnung = `${tarifNachCode(f).bezeichnung} ${(min / 60).toFixed(1)} h`; } catch { /* unbekannte Funktion */ }
      const p = { code: f, bezeichnung, mengeHundertstel: Math.round((min / 60) * 100), ansatzRappen: ansatzVon(f) };
      pos.push({ id: z.uuid(), regierapport_id: rid, tarif_code: f, bezeichnung, menge_hundertstel: p.mengeHundertstel, ansatz_rappen: p.ansatzRappen, betrag_rappen: positionBetrag(p) });
    }
    if (pos.length === 0) continue;
    if (z.chance(0.7)) {
      const lw = tarifNachCode('lieferwagen_35');
      pos.push({ id: z.uuid(), regierapport_id: rid, tarif_code: 'lieferwagen_35', bezeichnung: 'Lieferwagen 1.0 h', menge_hundertstel: 100, ansatz_rappen: lw.ansatz_rappen, betrag_rappen: lw.ansatz_rappen });
    }
    if (z.chance(0.6)) pos.push({ id: z.uuid(), regierapport_id: rid, tarif_code: 'etappe', bezeichnung: 'Etappenzuschlag', menge_hundertstel: 100, ansatz_rappen: ETAPPE_MIN_RAPPEN, betrag_rappen: ETAPPE_MIN_RAPPEN });
    const basis = pos.reduce((sum, p) => sum + p.betrag_rappen, 0);
    const miete = materialmiete(basis);
    pos.push({ id: z.uuid(), regierapport_id: rid, tarif_code: 'materialmiete', bezeichnung: 'Materialmiete 9 %', menge_hundertstel: 100, ansatz_rappen: miete, betrag_rappen: miete });
    positionen.push(...pos);

    const status = geplanterStand;
    // Vorwoche: gestern vorbereitet und verschickt — die Frist läuft noch, und «Verschickt» im Monat ist nicht leer
    const ausVorwoche = standVorwoche.has(m.id);
    const erstellt = ausVorwoche ? addTage(heute, -1) : addTage(tag, 1);
    const versendet = ausVorwoche ? addTage(heute, -1) : addTage(tag, z.int(1, 2));
    const frist = addTage(versendet, 3);
    const bestaetigt = status === 'bestaetigt' ? addTage(versendet, z.int(0, 2)) : null;

    regierapporte.push({
      id: rid, zusatzauftrag_id: za?.id ?? null, tagesmeldung_id: m.id, baustelle_id: m.baustelle_id,
      nummer: `RR-2026-${String(nummer++).padStart(4, '0')}`,
      status, betrag_rappen: rundTotal(basis + miete) /* Total auf 5 Rappen wie echte Rapporte (0056) */, frist_bis: status === 'entwurf' ? null : iso(frist),
      erstellt_am: ts(erstellt, 9, z.int(0, 59)),
      versendet_am: status === 'entwurf' ? null : ts(versendet, 10, z.int(0, 59)),
      bestaetigt_am: bestaetigt ? ts(bestaetigt, 14, z.int(0, 59)) : null,
      empfaenger_email: k.email,
    });

    if (status !== 'entwurf') {
      const an = k.email;
      zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'gesendet', zeitpunkt: ts(versendet, 10, z.int(0, 59)) });
      zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'zugestellt', zeitpunkt: ts(versendet, 10, 59) });
      if (status !== 'frist_abgelaufen' || z.chance(0.5)) {
        zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'geoeffnet', zeitpunkt: ts(addTage(versendet, z.int(0, 1)), z.int(11, 18), z.int(0, 59)) });
      }
      if (status === 'bestaetigt' && bestaetigt) {
        zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'link_geklickt', zeitpunkt: ts(bestaetigt, 14, z.int(0, 30)) });
        // Mit Zusatzfunktion «Unterschrift»: die Bauleitung (erfundene Demo-Person) hat im Link unterschrieben. Der Zeitpunkt
        // der Unterschrift ist bestaetigt_am; der Eintrag im Verlauf trägt den Namen wie beim echten Kundenlink.
        const signiert = opts.unterschrift ? demoDruckname(k.ansprechperson) : null;
        if (signiert) unterschriften.push({ regierapport_id: rid, name: signiert });
        zustellungen.push({
          id: z.uuid(), regierapport_id: rid, an, ereignis: 'bestaetigt', zeitpunkt: ts(bestaetigt, 14, z.int(31, 59)),
          ...(signiert ? { detail: { unterschrieben_von: signiert, unterschrift: true } } : {}),
        });
      }
      if (status === 'rueckfrage') zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'rueckfrage', zeitpunkt: ts(addTage(versendet, 1), 9, z.int(0, 59)), detail: { kommentar: RUECKFRAGE_TEXT } });
      if (status === 'frist_abgelaufen') zustellungen.push({ id: z.uuid(), regierapport_id: rid, an, ereignis: 'erinnert', zeitpunkt: ts(frist, 8, 0) });
    }
  }

  // Offene Zusatzaufträge: heute und die nächsten Tage — damit die Startseite offene Zusatzaufträge zeigt
  const aktive = d.baustellen.filter((b) => b.status === 'aktiv');
  const fertige = d.baustellen.filter((b) => b.status === 'fertig_gemeldet');
  if (aktive.length > 0) {
    // Klein: keiner für heute — den legt Amir in der Vorführung live an, er soll der einzige von heute sein (08.10.2026)
    const offen = klein ? [1, 3] : [0, 0, 1, 2, 4, 6];
    offen.forEach((inTagen, i) => {
      // Der letzte an einer fertig gemeldeten Baustelle — das ist der Fall, über den die Bauleitung nochmals bestellt
      const bs = i === offen.length - 1 && fertige.length > 0 ? fertige[0] : z.pick(aktive);
      const k = kundeVon(bs.id);
      if (!k) return;
      // Nie in der Zukunft bestellt, auch wenn die Demo morgens geladen wird
      const bestellt = new Date(Math.min(new Date(ts(addTage(heute, -z.int(0, 2)), z.int(8, 17), z.int(0, 59))).getTime(), jetzt.getTime() - 3600000));
      zusatzauftraege.push({
        id: z.uuid(), client_uuid: z.uuid(), baustelle_id: bs.id, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung',
        bestellt_am: bestellt.toISOString(),
        kanal: z.pick(['telefon', 'telefon', 'mail', 'vor_ort']),
        // Nie aufs Wochenende geplant — «So 11.10.» fiel in der Vorführung auf (08.10.2026): Sa/So → Montag
        taetigkeit: z.pick(TAETIGKEITEN), geplant_fuer: iso(werktag(addTage(heute, inTagen))),
        notiz: z.chance(0.5) ? z.pick(NOTIZEN) : null,
        status: 'offen',
      });
    });

    // Ein Auftrag, der bestellt war, aber nie Regie wurde (Kunde hat abgesagt) — mit Grund, wer, wann
    const bs = z.pick(aktive);
    const k = kundeVon(bs.id);
    if (k) {
      zusatzauftraege.push({
        id: z.uuid(), client_uuid: z.uuid(), baustelle_id: bs.id, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung',
        bestellt_am: ts(addTage(heute, -6), 9, 15), kanal: 'telefon', taetigkeit: 'versetzen', geplant_fuer: iso(werktag(addTage(heute, -4))),
        notiz: 'Fenstermontage verschoben', status: 'erledigt_ohne_regie',
        erledigt_grund: 'abgesagt', erledigt_am: ts(addTage(heute, -5), 16, 40), erledigt_von: opts.userId,
      });
    }
  }

  // Nachträge (0063) — zuletzt erzeugt, damit die übrigen Demodaten mit und ohne Schalter dieselben bleiben
  const nachtraege: DemoNachtrag[] = [];
  if (opts.nachtrag) {
    const mitKunde = d.baustellen.filter((b) => b.status === 'aktiv' && kundeVon(b.id));
    const vor = (tage: number, h: number, m: number) => new Date(Math.min(new Date(ts(addTage(heute, -tage), h, m)).getTime(), jetzt.getTime() - 600000)).toISOString();
    (['wartet', 'unterschrieben', 'abgelehnt'] as const).forEach((stand, i) => {
      const bs = mitKunde[i % Math.max(1, mitKunde.length)];
      const k = bs ? kundeVon(bs.id) : undefined;
      if (!bs || !k) return;
      const [taetigkeit, text] = NACHTRAG_TEXTE[i];
      const bestellt = vor(stand === 'wartet' ? 1 : 3, 9 + i, 10);
      const versendet = vor(stand === 'wartet' ? 1 : 3, 9 + i, 18);
      const geplant = iso(werktag(addTage(heute, stand === 'unterschrieben' ? 2 : 4)));
      const id = z.uuid();
      zusatzauftraege.push({
        id, client_uuid: z.uuid(), baustelle_id: bs.id, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung',
        bestellt_am: bestellt, kanal: i === 1 ? 'mail' : 'telefon', taetigkeit, geplant_fuer: geplant, notiz: text, status: 'offen',
      });
      const druck = demoDruckname(k.ansprechperson);
      nachtraege.push({
        zusatzauftrag_id: id,
        kunde_email: k.email,
        inhalt: {
          baustelle: bs.bezeichnung, konto_nr: bs.konto_nr,
          adresse: [bs.strasse, [bs.plz, bs.ort].filter(Boolean).join(' ')].filter((x) => x && String(x).trim()).join('\n') || null,
          taetigkeit, text, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung', kanal: i === 1 ? 'mail' : 'telefon',
          bestellt_am: bestellt, geplant_fuer: geplant, firma: null, kunde: k.name,
        },
        versendet_am: versendet,
        angesehen_am: stand === 'wartet' ? null : vor(2, 8, 5 + i),
        verlauf: [{ ereignis: 'gesendet', zeit: versendet, an: k.email, simuliert: true }],
        danach: stand === 'unterschrieben' ? { unterschrieben_am: vor(2, 8, 12), unterschrieben_von: druck }
          : stand === 'abgelehnt' ? { abgelehnt_am: vor(1, 16, 40), ablehnung_text: 'Bitte nur bis zur Ecke Süd, nicht ganz herum. Rufen Sie mich kurz an?' }
            : null,
      });
    });
  }

  return { zusatzauftraege, regierapporte, positionen, zustellungen, unterschriften, nachtraege, bueroRapport: demoBueroRapport(d, heute, nummer, kundeVon) };
}

/**
 * T-31: ein Regierapport «vom Büro erfasst» (ohne Meldung). Ohne Zufall — die übrigen Demodaten bleiben gleich.
 * Tag: der vorletzte Arbeitstag (Mo–Fr) vor heute; Baustelle: die erste aktive mit Kunde, auf der das Team an dem Tag
 * nichts gemeldet hat; Leute: ein Gruppenleiter und ein Monteur, je 2.5 h.
 */
function demoBueroRapport(d: DemoBetrieb, heute: Date, nummer: number, kundeVon: (b: string) => { email: string } | undefined): DemoRegie['bueroRapport'] {
  let tag = addTage(heute, -2);
  while (tag.getDay() === 0 || tag.getDay() === 6) tag = addTage(tag, -1);
  const tagIso = iso(tag);
  const bs = d.baustellen.find((b) => b.status === 'aktiv' && kundeVon(b.id) && !d.meldungen.some((m) => m.baustelle_id === b.id && m.datum === tagIso));
  const chef = d.mitarbeiter.find((m) => m.aktiv && m.funktion === 'gruppe');
  const monteur = d.mitarbeiter.find((m) => m.aktiv && m.funktion === 'monteur');
  if (!bs || !chef || !monteur) return null;
  const k = kundeVon(bs.id)!;
  const rid = 'b0b0b0b0-0000-4000-8000-0000000b2031';
  const positionen: RegiePositionRow[] = [chef, monteur].map((m, i) => {
    let ansatz = RUECKFALL_ANSATZ_RAPPEN;
    try { ansatz = tarifNachCode(m.funktion).ansatz_rappen; } catch { /* Monteursansatz */ }
    const p = { code: m.funktion, bezeichnung: '', mengeHundertstel: 250, ansatzRappen: ansatz };
    return { id: `b0b0b0b0-0000-4000-8000-0000000b203${i + 2}`, regierapport_id: rid, tarif_code: m.funktion, bezeichnung: `${m.name} · 2.5 h`, menge_hundertstel: 250, ansatz_rappen: ansatz, betrag_rappen: positionBetrag(p) };
  });
  const erstellt = new Date(Math.min(new Date(ts(addTage(tag, 1), 16, 20)).getTime(), heute.getTime()));
  return {
    rapport: {
      id: rid, zusatzauftrag_id: null, tagesmeldung_id: null, baustelle_id: bs.id, nummer: `RR-2026-${String(nummer).padStart(4, '0')}`,
      status: 'entwurf', betrag_rappen: rundTotal(positionen.reduce((s, p) => s + p.betrag_rappen, 0)), frist_bis: null,
      erstellt_am: erstellt.toISOString(), versendet_am: null, bestaetigt_am: null, empfaenger_email: k.email,
      arbeitstag: tagIso, erfasst_vom_buero: true, beschrieb_quelle: 'hand',
      beschrieb: 'Gerüst an der Nordseite auf Wunsch der Bauleitung um ein Feld verlängert, damit der Spengler die Rinne montieren kann.',
    },
    positionen,
  };
}

/** Die vier Regie-Tabellen füllen. Wird nur im Regie-Modus aufgerufen (siehe `demoLaden`). */
export async function demoRegieLaden(
  client: SupabaseClient,
  d: DemoBetrieb,
  userId: string,
  log: Protokoll,
): Promise<{ auftraege: number; rapporte: number }> {
  const r = erzeugeDemoRegie(d, { heute: new Date(), userId, unterschrift: funktion('unterschrift'), nachtrag: funktion('nachtrag') });
  const einfuegen = async (tabelle: string, rows: object[]) => {
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await client.from(tabelle).insert(rows.slice(i, i + 200) as Record<string, unknown>[]);
      if (error) throw new Error(`${tabelle}: ${error.message}`);
    }
    log(`${tabelle}: ${rows.length}`);
  };
  await einfuegen('zusatzauftrag', r.zusatzauftraege);
  await einfuegen('regierapport', r.regierapporte);
  await einfuegen('regie_position', r.positionen);
  await einfuegen('zustellung_log', r.zustellungen);
  if (r.unterschriften.length > 0) await demoUnterschriftenLaden(client, r.unterschriften, log);
  if (r.nachtraege.length > 0) await demoNachtraegeLaden(client, r.nachtraege, log);
  if (r.bueroRapport) {
    // T-31: Rapport «vom Büro erfasst» — die Spalten kommen mit 0071; fehlen sie, ohne ihn weiter
    const { error } = await client.from('regierapport').insert(r.bueroRapport.rapport);
    if (error && (error.code === '42703' || error.code === 'PGRST204')) log('Rapport «vom Büro erfasst» übersprungen — Migration 0071 fehlt noch');
    else if (error) throw new Error('regierapport (Büro): ' + error.message);
    else await einfuegen('regie_position', r.bueroRapport.positionen);
  }
  return { auftraege: r.zusatzauftraege.length, rapporte: r.regierapporte.length };
}

/**
 * Demo-Nachträge (0063): erst «gesendet» einfügen, dann Unterschrift (gezeichnetes PNG im Ordner des Nachtrags) bzw.
 * «Nicht so» setzen — das darf nur die Demo-Firma (`nachtrag_schutz`). Fehlt 0063, werden sie übersprungen; die
 * Aufträge stehen dann als gewöhnliche Zusatzaufträge da.
 */
export async function demoNachtraegeLaden(client: SupabaseClient, liste: DemoNachtrag[], log: Protokoll): Promise<void> {
  const lauf = Date.now().toString(36);
  for (const n of liste) {
    const { danach, ...zeile } = n;
    const { error } = await client.from('nachtrag').insert(zeile);
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /nachtrag/.test(error.message) && /schema cache|does not exist/.test(error.message)) {
        log('Nachträge übersprungen — Migration 0063 fehlt noch');
        return;
      }
      throw new Error('nachtrag: ' + error.message);
    }
    if (!danach) continue;
    let aenderung: Record<string, unknown> = { ...danach };
    if ('unterschrieben_von' in danach) {
      const png = unterschriftPng(demoStriche(danach.unterschrieben_von));
      if (!png) { log('Nachtrag-Unterschrift übersprungen — dieser Browser kann nicht zeichnen'); continue; }
      const pfad = `nachtraege/${n.zusatzauftrag_id}/unterschrift-demo-${lauf}.png`;
      const blob = await (await fetch(png)).blob();
      const { error: e1 } = await client.storage.from('anhaenge').upload(pfad, blob, { contentType: 'image/png', upsert: false });
      if (e1 && !/already exists|409/i.test(e1.message)) throw new Error('Nachtrag-Unterschrift: ' + e1.message);
      aenderung = { ...aenderung, unterschrift_pfad: pfad };
    }
    const ereignis = 'unterschrieben_von' in danach
      ? { ereignis: 'unterschrieben', zeit: danach.unterschrieben_am, name: danach.unterschrieben_von }
      : { ereignis: 'abgelehnt', zeit: danach.abgelehnt_am, text: danach.ablehnung_text };
    const { error: e2 } = await client.from('nachtrag').update({ ...aenderung, verlauf: [...n.verlauf, ereignis] }).eq('zusatzauftrag_id', n.zusatzauftrag_id);
    if (e2) throw new Error('nachtrag: ' + e2.message);
  }
  log(`Nachträge: ${liste.length}`);
}

/**
 * Beispiel-Unterschriften der bestätigten Demo-Rapporte (0062): im Browser gezeichnet (`demoStriche` → PNG), in den
 * Ordner des Rapports gelegt, dann Name und Pfad am Rapport gesetzt — das darf nur die Demo-Firma (Auslöser
 * `regierapport_unterschrift_schutz`). Jede Ladung bekommt eigene Dateinamen (nie überschreiben, Regel #8).
 * Fehlt 0062 (Spalte unbekannt), wird die Unterschrift übersprungen, der Rest der Demo bleibt.
 */
async function demoUnterschriftenLaden(client: SupabaseClient, liste: DemoUnterschrift[], log: Protokoll): Promise<void> {
  const lauf = Date.now().toString(36);
  let gesetzt = 0;
  for (let i = 0; i < liste.length; i += 6) {
    const ergebnisse = await Promise.all(liste.slice(i, i + 6).map(async (u) => {
      const png = unterschriftPng(demoStriche(u.name));
      if (!png) return 'ohne_canvas';
      const pfad = `rapporte/${u.regierapport_id}/unterschrift-demo-${lauf}.png`;
      const blob = await (await fetch(png)).blob();
      const { error: e1 } = await client.storage.from('anhaenge').upload(pfad, blob, { contentType: 'image/png', upsert: false });
      if (e1 && !/already exists|409/i.test(e1.message)) return 'Datei: ' + e1.message;
      const { error: e2 } = await client.from('regierapport').update({ unterschrieben_von: u.name, unterschrift_pfad: pfad }).eq('id', u.regierapport_id);
      if (e2) return e2.code === '42703' || e2.code === 'PGRST204' ? 'spalte_fehlt' : 'Rapport: ' + e2.message;
      return 'ok';
    }));
    gesetzt += ergebnisse.filter((x) => x === 'ok').length;
    const fehler = ergebnisse.find((x) => x !== 'ok');
    if (fehler === 'spalte_fehlt') { log('Unterschriften übersprungen — Migration 0062 fehlt noch'); return; }
    if (fehler === 'ohne_canvas') { log('Unterschriften übersprungen — dieser Browser kann nicht zeichnen'); return; }
    if (fehler) throw new Error('Unterschrift: ' + fehler);
  }
  log(`Unterschriften: ${gesetzt}`);
}
