import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, Building2, Clock, Download, FileSpreadsheet, Handshake, HardHat, Users, type LucideIcon } from 'lucide-react';
import { lieferwagenTagRp } from '../lib/einstellungen';
import { Shell } from '../ui/Shell';
import { supabase } from '../lib/supabase';
import { addTage, ausIso, iso, kw, stunden, WOCHENTAGE } from '../lib/datum';
import { useAnsicht } from '../lib/ansicht';
import { MONATE } from '../ui/Karten';
import { Kennzahl, LEISTE_KZ, type KennzahlDaten } from '../ui/Kennzahl';
import { Blaettern, Segment, SegmentZahl } from '../ui/Segment';
import { Schalter } from '../ui/Schalter';
import { bueroExcel, rapportExcel } from '../lib/excel';
import { lieferwagenTage, type LieferZeile } from '../lib/lieferwagen';
import { ARTEN, artText, amTagImTeam, type Einteilung, type Mitgliedschaft } from '../lib/abwesenheit';
import { alle } from '../lib/abfrage';
import { useNeuesteAnfrage } from '../lib/auffrischen';
import { ankerAusUrl, ankerFuer, jahresBereich, monatBlaettern, type ZeitraumArt } from '../lib/zeitraum';
import { ArtPille } from '../ui/ArtPille';
import { Auswahl } from '../ui/Auswahl';
import {
  lohnZeilen,
  mitAbwesenheiten,
  monatsGrenzen,
  monatsSpalten,
  subunternehmerBlaetter,
  temporaerBueroBlaetter,
  ueberstunden,
  wochenImMonat,
  wochenSpalten,
  wochenTitel,
  OHNE_BUERO,
  OHNE_FIRMA,
  type BueroBlatt,
  type LohnEintrag,
  type LohnPerson,
  type LohnZeile,
} from '../lib/lohn';

/**
 * Phase 5 — Übergabe. SORBA hat keinen Import (Arbnor, 27.08.):
 * Die Rasteransicht zeigt die freigegebenen Zahlen im Layout des Tagesrapports,
 * damit der Bauführer sehend tippt statt suchend. Das Excel geht ans Sekretariat
 * (Lohn, Überstunden) und ans Temporärbüro — je Büro ein Blatt, Person × Tag × Konto.
 *
 * Rechte (Bauführer 20.09.: «Bauführer kein zugriff hier drauf»): Der Bauführer sieht nur das
 * SORBA-Raster — Lohnstunden, Überstunden und Temporärbüros gehören dem Sekretariat. Das
 * Sekretariat kann je Temporärbüro ein eigenes Excel ziehen (nur deren Leute), zum Weiterschicken.
 * Gleich für die Subunternehmer (13.10.2026, Amir: «für Subunternehmer auch Export-Liste wie Temporärbüro»):
 * je Firma eine Karte, ein Blatt im Gesamt-Excel und ein eigenes Excel — gruppiert nach der Firma bei der Person.
 *
 * Die Rechnerei liegt in src/lib/lohn.ts (mit Tests); hier nur Laden und Anzeigen. Das Excel selbst
 * (Aufbau, Farben, Formeln, Druck) baut src/lib/excel.ts mit ExcelJS — nachgeladen erst beim Klick.
 *
 * Frisch, nicht von heute Morgen (13.10.2026): Vor jedem Excel wird neu geladen, «Stand» auf den Blättern ist der
 * Zeitpunkt dieser Ladung. Bildschirm und Excel rechnen aus derselben Ladung (`auswerten`), Daten einer anderen
 * Woche oder eines anderen Teams werden nie unter dem neuen Titel gezeigt.
 */

interface Zeile {
  normal_min: number; ueber_min: number; oev: boolean; km: number; status: string; konto_nr: string | null;
  mitarbeiter: { id: string; name: string; typ: string; funktion: string; temporaerbuero: string | null; subunternehmer_firma: string | null };
  tagesmeldung: { datum: string; normalfall: boolean; team_id: string | null; baustelle: { konto_nr: string; bezeichnung: string | null } | null };
}
interface JahresZeile {
  ueber_min: number; status: string;
  mitarbeiter: { id: string; name: string; typ: string; temporaerbuero: string | null };
  tagesmeldung: { datum: string };
}
interface Team { id: string; bezeichnung: string }
type Zeitraum = ZeitraumArt;
/** Reiter der Export-Seite (06.10.2026): eine Tabelle auf einmal statt vier Blöcke untereinander */
type Tab = 'lohn' | 'ueber' | 'abw' | 'bueros' | 'sub' | 'liefer' | 'raster';
/** Abwesenheitstag aus der Verwaltung (0036) */
interface AbwZeile { datum: string; art: string; minuten: number; mitarbeiter: { id: string; name: string; typ: string; temporaerbuero: string | null; subunternehmer_firma: string | null } }
/** Eine Ladung — gehört zu genau einer Abfrage (Zeitraum, Team, Filter) und weiss, wann sie lief: das ist der «Stand». */
interface Daten {
  schluessel: string; stand: Date; zeilen: Zeile[]; jahr: JahresZeile[]; liefer: LieferZeile[]; abw: AbwZeile[];
  /** Wofür geladen wurde — damit eine stehen gebliebene Ladung beim Umschalten in ihrer eigenen Form gezeigt wird */
  zeitraum: Zeitraum; wochen: Date[]; anker: Date;
}

const ALLE = 'alle';

/**
 * Zeitraum aus ?woche=JJJJ-MM-TT&zeitraum=monat — Woche: der Montag, Monat: der 1. (alte Links mit einem Montag gehen
 * weiter, siehe lib/zeitraum.ts). Ohne Datum die aktuelle Woche, am Montag und Dienstag die Vorwoche, dann wird sie noch
 * abgeschlossen (09.10.2026, Amir; gleich wie die Startseite des Sekretariats).
 */
function startAusUrl(): { anker: Date; zeitraum: Zeitraum } {
  const p = new URLSearchParams(window.location.search);
  const zeitraum: Zeitraum = p.get('zeitraum') === 'monat' ? 'monat' : 'woche';
  return { anker: ankerAusUrl(p.get('woche'), zeitraum, new Date()), zeitraum };
}

function zuEintrag(z: Zeile): LohnEintrag {
  return {
    datum: z.tagesmeldung.datum,
    mitarbeiter: { id: z.mitarbeiter.id, name: z.mitarbeiter.name, typ: z.mitarbeiter.typ, temporaerbuero: z.mitarbeiter.temporaerbuero, subunternehmer_firma: z.mitarbeiter.subunternehmer_firma },
    normal_min: z.normal_min,
    ueber_min: z.ueber_min,
    oev: z.oev,
    km: z.km,
    konto_nr: z.konto_nr ?? z.tagesmeldung.baustelle?.konto_nr ?? null,
  };
}

/** Spalte «Büro / Firma» im Lohn-Blatt und Schild in der Lohntabelle: Temporärbüro bzw. Firma des Subunternehmers. */
function firmaVon(p: LohnPerson): string | null {
  if (p.typ === 'temporaer') return p.temporaerbuero?.trim() || null;
  if (p.typ === 'extern') return p.subunternehmer_firma?.trim() || null;
  return null;
}

/** Dateiname ohne Zeichen, die Windows/macOS nicht mögen. */
function dateiName(text: string): string {
  return text.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_').trim();
}

/** Fehler einer Teilabfrage mit Namen — «Lieferwagen: …» sagt, was fehlt. */
function mitName<T>(was: string, p: Promise<T>): Promise<T> {
  return p.catch((e: unknown) => { throw new Error(`${was}: ${e instanceof Error ? e.message : String(e)}`); });
}

/**
 * Alles, was Bildschirm und Excel aus einer Ladung zeigen. Eine Rechnung für beide — so steht im Excel nie etwas
 * anderes als auf dem Bildschirm, und das Excel kann aus einer frischen Ladung rechnen, ohne auf React zu warten.
 */
function auswerten(d: Daten | null, zeitraum: Zeitraum, wochen: Date[], anker: Date, tagRp: number | null) {
  const zeilen = d?.zeilen ?? [];
  const abw = d?.abw ?? [];
  const eintraege = zeilen.map(zuEintrag);
  const lieferTage = tagRp === null ? [] : lieferwagenTage(d?.liefer ?? [], tagRp);
  // Wer nur abwesend war (eine Woche Ferien), steht trotzdem im Lohnblatt — mit seinen Abwesenheitsstunden
  const lohn = mitAbwesenheiten(lohnZeilen(eintraege), abw.filter((a) => a.mitarbeiter).map((a) => ({ datum: a.datum, mitarbeiter: a.mitarbeiter, art: a.art, minuten: a.minuten })));
  // Abwesenheiten je Person und Art — Reiter und Excel-Blatt
  const abwArten = ARTEN.filter((a) => abw.some((x) => x.art === a.wert)).map((a) => a.wert as string);
  const je = new Map<string, { person: AbwZeile['mitarbeiter']; je: Record<string, number>; tage: number; total: number }>();
  for (const a of abw) {
    if (!a.mitarbeiter) continue;
    const p = je.get(a.mitarbeiter.id) ?? { person: a.mitarbeiter, je: {}, tage: 0, total: 0 };
    p.je[a.art] = (p.je[a.art] ?? 0) + a.minuten;
    p.tage += 1;
    p.total += a.minuten;
    je.set(a.mitarbeiter.id, p);
  }
  const abwPersonen = [...je.values()].sort((a, b) => a.person.name.localeCompare(b.person.name, 'de'));
  const alleBueros = temporaerBueroBlaetter(eintraege);
  // Nur echte Büros bekommen Karte, Blatt und eigenes Excel; Temporäre ohne Büro stehen im Lohn-Blatt und als Hinweis
  const bueros = alleBueros.filter((b) => b.buero !== OHNE_BUERO);
  const ohneBuero = alleBueros.find((b) => b.buero === OHNE_BUERO);
  // Subunternehmer genauso: je Firma Karte, Blatt, eigenes Excel; ohne Firma nur Hinweis
  const alleSub = subunternehmerBlaetter(eintraege);
  const subFirmen = alleSub.filter((b) => b.buero !== OHNE_FIRMA);
  const ohneFirma = alleSub.find((b) => b.buero === OHNE_FIRMA);
  const ueber = ueberstunden(
    eintraege,
    (d?.jahr ?? []).map((j) => ({ datum: j.tagesmeldung.datum, mitarbeiter: j.mitarbeiter, normal_min: 0, ueber_min: j.ueber_min, oev: false, km: 0, konto_nr: null })),
  );
  // Spalten der Lohntabelle: Woche → Mo–So, Monat → eine je KW
  const spalten = zeitraum === 'monat' ? wochen.map((w) => `KW ${kw(w)}`) : WOCHENTAGE;
  const werte = (z: LohnZeile) => (zeitraum === 'monat' ? monatsSpalten(z, wochen) : wochenSpalten(z, anker));
  // Raster: Zeile = Konto (Zusatzarbeit aus alten Meldungen getrennt), Spalte = Person
  const personen = [...new Map(zeilen.map((z) => [z.mitarbeiter.id, z.mitarbeiter])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const vorgaenge = new Map<string, { konto: string; bezeichnung: string; regie: boolean; min: Map<string, number> }>();
  for (const z of zeilen) {
    const b = z.tagesmeldung.baustelle;
    const key = `${b?.konto_nr ?? '—'}|${z.tagesmeldung.normalfall ? 'n' : 'r'}`;
    const v = vorgaenge.get(key) ?? { konto: b?.konto_nr ?? '—', bezeichnung: b?.bezeichnung ?? 'ohne Baustelle', regie: !z.tagesmeldung.normalfall, min: new Map() };
    v.min.set(z.mitarbeiter.id, (v.min.get(z.mitarbeiter.id) ?? 0) + z.normal_min + z.ueber_min);
    vorgaenge.set(key, v);
  }
  const raster = { personen, vorgaenge: [...vorgaenge.values()].sort((a, b) => a.konto.localeCompare(b.konto) || Number(a.regie) - Number(b.regie)) };
  return { zeilen, abw, lieferTage, lohn, abwArten, abwPersonen, bueros, ohneBuero, subFirmen, ohneFirma, ueber, spalten, werte, raster };
}

export function Export() {
  // Seit 04.10.2026 nur noch fürs Sekretariat erreichbar (Bauführer hat die Seite nicht mehr);
  // die lohnSichtbar-Weiche bleibt als Sicherheitsnetz, falls der Zugang je zurückkommt.
  const lohnSichtbar = useAnsicht() === 'sekretariat';
  const [anfang] = useState(startAusUrl);
  // Woche: der Montag. Monat: der 1. des Monats (13.10.2026 — vorher immer ein Montag, «Monat ›» blieb hängen)
  const [anker, setAnker] = useState<Date>(anfang.anker);
  const [zeitraum, setZeitraum] = useState<Zeitraum>(anfang.zeitraum);
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<string>(ALLE);
  const [daten, setDaten] = useState<Daten | null>(null);
  const [nurFrei, setNurFrei] = useState(true);
  const [laedt, setLaedt] = useState(false);
  const [excelLaeuft, setExcelLaeuft] = useState(false);
  const [fehler, setFehler] = useState('');
  const [gewaehlt, setGewaehlt] = useState<Tab>('lohn');
  const anfrage = useNeuesteAnfrage();

  const monatJahr = anker.getFullYear();
  const monat = anker.getMonth();
  const wochen = useMemo(() => (zeitraum === 'monat' ? wochenImMonat(monatJahr, monat) : [anker]), [zeitraum, monatJahr, monat, anker]);
  const { vonIso, bisIso } = useMemo(() => {
    if (zeitraum === 'monat') { const g = monatsGrenzen(monatJahr, monat); return { vonIso: g.von, bisIso: g.bis }; }
    return { vonIso: iso(anker), bisIso: iso(addTage(anker, 6)) };
  }, [zeitraum, monatJahr, monat, anker]);
  // Überstunden seit 1. Januar des Jahres, in dem der Zeitraum beginnt — KW 53 gehört zum alten Jahr
  const jahrBereich = jahresBereich(vonIso, bisIso);
  const schluessel = [vonIso, bisIso, teamId, nurFrei ? 'frei' : 'alle', lohnSichtbar ? 'lohn' : 'raster'].join('|');

  // Adresse mitführen, damit man die Ansicht weitergeben oder neu laden kann
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    p.set('woche', iso(anker));
    if (zeitraum === 'monat') p.set('zeitraum', 'monat'); else p.delete('zeitraum');
    history.replaceState(null, '', `${window.location.pathname}?${p.toString()}`);
  }, [anker, zeitraum]);

  useEffect(() => {
    if (!supabase) return;
    void supabase.from('team').select('id,bezeichnung').order('bezeichnung').then(({ data }) => {
      if (data) setTeams(data.sort((a, b) => a.bezeichnung.localeCompare(b.bezeichnung, 'de', { numeric: true })));
    });
  }, []);

  /**
   * Lädt alles für den gewählten Zeitraum und gibt die Ladung zurück (das Excel rechnet direkt daraus). Auf den
   * Bildschirm kommt sie nur, wenn sie die jüngste Anfrage ist — eine langsame Antwort der vorigen Woche überschreibt
   * die neue nicht. Fehlt ein Teil (Lieferwagen, Abwesenheiten), ist das ein Fehler, keine leere Liste.
   */
  const laden = useCallback(async (): Promise<Daten | null> => {
    if (!supabase) return null;
    const c = supabase;
    const aktuell = anfrage();
    const stand = new Date();
    setLaedt(true);
    setFehler('');
    try {
      // Supabase liefert höchstens 1000 Zeilen pro Antwort — ein Monat mit 75 Leuten hat mehr. Darum seitenweise (lib/abfrage.ts).
      const [zeilen, jahr, liefer, abw] = await Promise.all([
        alle<Zeile>((von, bis) => {
          let q = c
            .from('zeiteintrag')
            .select('normal_min,ueber_min,oev,km,status,konto_nr,mitarbeiter:mitarbeiter_id(id,name,typ,funktion,temporaerbuero,subunternehmer_firma),tagesmeldung:tagesmeldung_id!inner(datum,normalfall,team_id,baustelle:baustelle_id(konto_nr,bezeichnung))')
            .gte('tagesmeldung.datum', vonIso).lte('tagesmeldung.datum', bisIso);
          if (teamId !== ALLE) q = q.eq('tagesmeldung.team_id', teamId);
          if (nurFrei) q = q.eq('status', 'freigegeben');
          return q.order('id').range(von, bis);
        }),
        // Überstunden seit Jahresbeginn: nur Zeilen mit Überstunden, unabhängig vom Team (die Person zählt) — nur fürs Sekretariat
        lohnSichtbar
          ? alle<JahresZeile>((von, bis) => {
            let q = c
              .from('zeiteintrag')
              .select('ueber_min,status,mitarbeiter:mitarbeiter_id(id,name,typ,temporaerbuero),tagesmeldung:tagesmeldung_id!inner(datum)')
              .gte('tagesmeldung.datum', jahrBereich.von).lte('tagesmeldung.datum', jahrBereich.bis).gt('ueber_min', 0);
            if (nurFrei) q = q.eq('status', 'freigegeben');
            return q.order('id').range(von, bis);
          })
          : Promise.resolve([] as JahresZeile[]),
        // Lieferwagen (0036): pro Team und Tag — ein Fehler hier ist ein Fehler, sonst fehlte der Abzug still im Excel
        lohnSichtbar && lieferwagenTagRp() !== null
          ? mitName('Lieferwagen', alle<LieferZeile>((von, bis) => {
            let q = c.from('tagesmeldung').select('datum,team_id,team:team_id(bezeichnung),baustelle:baustelle_id(konto_nr,bezeichnung),zeiteintrag(mitarbeiter:mitarbeiter_id(name,typ,subunternehmer_firma))')
              .eq('lieferwagen', true).gte('datum', vonIso).lte('datum', bisIso);
            if (teamId !== ALLE) q = q.eq('team_id', teamId);
            return q.order('datum').order('id').range(von, bis);
          }))
          : Promise.resolve([] as LieferZeile[]),
        // Abwesenheiten (0036): Ferien, Krank … — bei einem Team nur, wer AN DEM TAG zum Team gehörte (Mitgliedschaft
        // von–bis, Einteilung der Planung geht vor). Vorher galt die heutige Zugehörigkeit (Prüfung 28.11.2026).
        lohnSichtbar
          ? mitName('Abwesenheiten', (async () => {
            let mitglieder: Mitgliedschaft[] = [];
            let einteilungen: Einteilung[] = [];
            let ids: string[] | null = null;
            if (teamId !== ALLE) {
              const [tm, ep] = await Promise.all([
                c.from('team_mitglied').select('mitarbeiter_id,team_id,von,bis').eq('team_id', teamId).lte('von', bisIso).or(`bis.is.null,bis.gte.${vonIso}`),
                alle<Einteilung>((von, bis) => c.from('einsatz_person').select('mitarbeiter_id,team_id,datum').gte('datum', vonIso).lte('datum', bisIso).order('datum').order('id').range(von, bis)),
              ]);
              if (tm.error) throw new Error(tm.error.message);
              mitglieder = (tm.data ?? []) as Mitgliedschaft[];
              einteilungen = ep;
              ids = [...new Set([...mitglieder.map((x) => x.mitarbeiter_id), ...einteilungen.filter((x) => x.team_id === teamId).map((x) => x.mitarbeiter_id)])];
            }
            if (ids && ids.length === 0) return [] as AbwZeile[];
            const liste = await alle<AbwZeile>((von, bis) => {
              let q = c.from('abwesenheit').select('datum,art,minuten,mitarbeiter:mitarbeiter_id(id,name,typ,temporaerbuero,subunternehmer_firma)').gte('datum', vonIso).lte('datum', bisIso);
              if (ids) q = q.in('mitarbeiter_id', ids);
              return q.order('datum').order('id').range(von, bis);
            });
            return teamId === ALLE ? liste : liste.filter((a) => amTagImTeam(a.mitarbeiter.id, a.datum, teamId, mitglieder, einteilungen));
          })())
          : Promise.resolve([] as AbwZeile[]),
      ]);
      const d: Daten = { schluessel, stand, zeilen, jahr, liefer, abw, zeitraum, wochen, anker };
      if (aktuell()) { setDaten(d); setLaedt(false); }
      return d;
    } catch (e) {
      if (aktuell()) {
        setFehler('Laden: ' + (e instanceof Error ? e.message : String(e)));
        setDaten(null);
        setLaedt(false);
      }
      return null;
    }
  }, [schluessel, vonIso, bisIso, jahrBereich.von, jahrBereich.bis, teamId, nurFrei, lohnSichtbar, anfrage, zeitraum, wochen, anker]);
  useEffect(() => { void laden(); }, [laden]);

  const tagRp = lieferwagenTagRp();
  // Nur die Ladung zum gewählten Zeitraum zeigen — nie die alte Woche unter dem neuen Titel
  const passend = daten && daten.schluessel === schluessel ? daten : null;
  const wartet = !!supabase && !passend && !fehler;
  // Beim Umschalten (Woche ↔ Monat, Team, Filter) bleibt die bisherige Ladung stehen — abgeblendet und in ihrer eigenen
  // Form —, bis die neue da ist. Vorher sprangen die Karten kurz auf «…» und «0 Personen» (Amir 13.10.2026: «nicht so
  // clean»). Das Excel und sein «Stand» kommen weiterhin nur aus `passend`, nie aus der stehen gebliebenen Ladung.
  const anzeige = passend ?? (wartet ? daten : null);
  const veraltet = !passend && !!anzeige;
  const blende = 'transition-opacity duration-300 ' + (veraltet ? 'pointer-events-none opacity-50' : 'opacity-100');
  const { zeilen, abw, lieferTage, lohn, abwArten, abwPersonen, bueros, ohneBuero, subFirmen, ohneFirma, ueber, spalten, werte, raster } = useMemo(
    () => auswerten(anzeige, anzeige?.zeitraum ?? zeitraum, anzeige?.wochen ?? wochen, anzeige?.anker ?? anker, tagRp),
    [anzeige, zeitraum, wochen, anker, tagRp],
  );
  const summeLiefer = lieferTage.reduce((s, t) => s + t.betrag_rp, 0);
  const mitAbw = abw.length > 0;
  const summeAbw = abwPersonen.reduce((s, p) => s + p.total, 0);

  const titel = zeitraum === 'monat' ? `${MONATE[monat]} ${monatJahr}` : wochenTitel(anker);
  const dateiTeil = zeitraum === 'monat' ? `${monatJahr}-${String(monat + 1).padStart(2, '0')}` : `KW${kw(anker)}_${vonIso}`;

  function blaettern(richtung: -1 | 1) {
    if (zeitraum === 'monat') setAnker(monatBlaettern(anker, richtung));
    else setAnker(addTage(anker, 7 * richtung));
  }
  /** Woche ↔ Monat: Anker auf den Montag bzw. den 1. setzen (lib/zeitraum.ts) */
  function zeitraumWechseln(z: Zeitraum) {
    if (z === zeitraum) return;
    setAnker(ankerFuer(anker, z));
    setZeitraum(z);
  }

  const teamName = (id: string) => (id === ALLE ? 'alle Teams' : teams.find((t) => t.id === id)?.bezeichnung ?? '');
  const zeitraumText = zeitraum === 'monat' ? 'in diesem Monat' : 'in dieser Woche';
  // Untertitel auf jedem Blatt: Zeitraum, Team, Filter — das Büro sieht, was drin ist, ohne nachzufragen
  const untertitel = { zeitraum: titel, filter: [teamName(teamId), nurFrei ? 'nur Freigegebenes' : 'alle Einträge, auch nicht freigegebene'] };

  // Summen für Kopfzahlen und Fusszeile der Lohntabelle
  const summeLohn = lohn.reduce((s, l) => s + l.total_min, 0);
  const summeUeber = lohn.reduce((s, l) => s + l.ueber_min, 0);
  const summeBueros = bueros.reduce((s, b) => s + b.total_min, 0);
  const tempPersonen = bueros.reduce((s, b) => s + b.personen.length, 0);
  const spaltenSummen = spalten.map((_, k) => lohn.reduce((s, l) => s + (werte(l)[k] ?? 0), 0));
  const ueberListe = ueber.filter((u) => u.zeitraum_min > 0 || u.jahr_min > 0);
  const ueberMax = Math.max(1, ...ueberListe.map((u) => u.jahr_min));
  const tab: Tab = lohnSichtbar ? gewaehlt : 'raster';
  const leer = (was: string) => (
    <p className="px-5 py-10 text-center text-sm text-ink3">{!anzeige ? (wartet ? 'Lädt …' : 'Nicht geladen — siehe Meldung oben.') : `Keine ${nurFrei ? 'freigegebenen ' : ''}${was} ${zeitraumText} (${teamName(teamId)}).`}</p>
  );

  /** Das Excel aus einer frischen Ladung — nie aus dem, was seit dem Öffnen der Seite auf dem Bildschirm steht. */
  async function excel() {
    if (excelLaeuft) return;
    setExcelLaeuft(true);
    try {
      const d = await laden();
      if (!d) return;
      const x = auswerten(d, zeitraum, wochen, anker, lieferwagenTagRp());
      if (x.zeilen.length === 0 && x.abw.length === 0 && x.lieferTage.length === 0) {
        setFehler(`Inzwischen ist ${zeitraumText} nichts mehr da (${teamName(teamId)}) — kein Excel erstellt.`);
        return;
      }
      await rapportExcel({
        unter: { ...untertitel, stand: d.stand },
        monat: zeitraum === 'monat',
        jahr: jahrBereich.jahr,
        lohn: lohnSichtbar
          ? {
            spalten: x.spalten,
            zeilen: x.lohn.map((l) => ({ name: l.person.name, typ: l.person.typ, buero: firmaVon(l.person), werte: x.werte(l), total_min: l.total_min, ueber_min: l.ueber_min, oevTage: l.oevTage, km: l.km, abwesend_min: l.abwesend_min })),
            ueber: x.ueber.map((u) => ({ name: u.person.name, typ: u.person.typ, zeitraum_min: u.zeitraum_min, jahr_min: u.jahr_min })),
            bueros: x.bueros,
            subunternehmer: x.subFirmen,
            lieferwagen: x.lieferTage,
            abwesenheiten: {
              arten: x.abwArten.map(artText),
              personen: x.abwPersonen.map((p) => ({ name: p.person.name, typ: p.person.typ, je: x.abwArten.map((a) => p.je[a] ?? 0), tage: p.tage, total_min: p.total })),
              tage: [...x.abw].filter((a) => a.mitarbeiter).sort((a, b) => a.mitarbeiter.name.localeCompare(b.mitarbeiter.name, 'de') || a.datum.localeCompare(b.datum)).map((a) => ({ name: a.mitarbeiter.name, datum: a.datum, art: artText(a.art), min: a.minuten })),
            },
          }
          : null,
        raster: x.raster,
        dateiname: `${lohnSichtbar ? 'Rapport' : 'Stundenraster'}_${dateiTeil}.xlsx`,
      });
    } catch (e) {
      setFehler('Excel: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExcelLaeuft(false);
    }
  }

  /**
   * Nur ein Temporärbüro bzw. ein Subunternehmer, nur dessen Leute — die Datei, die das Sekretariat weiterschickt
   * (Bauführer 20.09.; Subunternehmer seit 13.10.2026). Auch frisch geladen.
   */
  async function excelGruppe(art: 'buero' | 'sub', name: string) {
    if (excelLaeuft) return;
    setExcelLaeuft(true);
    try {
      const d = await laden();
      if (!d) return;
      const x = auswerten(d, zeitraum, wochen, anker, lieferwagenTagRp());
      const b = (art === 'buero' ? x.bueros : x.subFirmen).find((y) => y.buero === name);
      if (!b) { setFehler(`${name} hat ${zeitraumText} inzwischen keine Stunden mehr — kein Excel erstellt.`); return; }
      await bueroExcel(b, { ...untertitel, stand: d.stand }, `${art === 'buero' ? 'Temporaer' : 'Subunternehmer'}_${dateiName(b.buero)}_${dateiTeil}.xlsx`);
    } catch (e) {
      setFehler('Excel: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExcelLaeuft(false);
    }
  }

  const reiter: { wert: Tab; text: string; n: number }[] = [
    { wert: 'lohn', text: 'Lohnstunden', n: lohn.length },
    { wert: 'ueber', text: 'Überstunden', n: ueberListe.length },
    ...(mitAbw ? [{ wert: 'abw' as const, text: 'Abwesenheiten', n: abwPersonen.length }] : []),
    { wert: 'bueros', text: 'Temporärbüros', n: bueros.length },
    { wert: 'sub', text: 'Subunternehmer', n: subFirmen.length },
    ...((tagRp !== null && tagRp > 0) || lieferTage.length > 0 ? [{ wert: 'liefer' as const, text: 'Lieferwagen', n: lieferTage.length }] : []),
    { wert: 'raster', text: 'Stundenraster', n: raster.vorgaenge.length },
  ];
  const kopfZelle = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-ink3';
  const excelGesperrt = laedt || excelLaeuft || !passend || (zeilen.length === 0 && abw.length === 0 && lieferTage.length === 0);

  return (
    <Shell zurueck>
      <div className="space-y-5">
        {/* Kopf: Titel links, Zeitraum rechts */}
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <p className="lbl mb-0.5">{lohnSichtbar ? 'Stunden & Daten' : 'Planung & Daten'}</p>
            <h1 className="font-display text-[26px] font-semibold tracking-tight lg:text-[28px]">{lohnSichtbar ? 'Export' : 'Stundenraster'}</h1>
            <p className="mt-1 max-w-xl text-sm text-ink3">
              {lohnSichtbar
                ? 'Die freigegebenen Stunden fürs Lohnbüro — ein Excel mit Lohn, Überstunden und je Temporärbüro und Subunternehmer einem Blatt.'
                : 'Die freigegebenen Stunden je Baustelle und Person — zum Abtippen ins Lohnsystem.'}
            </p>
          </div>
          <Blaettern titel={titel} zurueck={() => blaettern(-1)} vor={() => blaettern(1)} labelZurueck={zeitraum === 'monat' ? 'Monat zurück' : 'Woche zurück'} labelVor={zeitraum === 'monat' ? 'Monat vor' : 'Woche vor'}
            heute={{ da: iso(anker) === iso(ankerAusUrl(null, zeitraum, new Date())), los: () => setAnker(ankerAusUrl(null, zeitraum, new Date())) }} />
        </header>

        {/* Werkzeugleiste: Zeitraum, Team, Filter — und rechts die eine Hauptaktion */}
        <div className="card flex flex-wrap items-center gap-3 px-3 py-3">
          <Segment label="Zeitraum" wert={zeitraum} aendern={zeitraumWechseln} optionen={[{ wert: 'woche', text: 'Woche' }, { wert: 'monat', text: 'Monat' }]} />
          {teams.length <= 6 ? (
            <Segment label="Team" wert={teamId} aendern={setTeamId} optionen={[{ wert: ALLE, text: 'alle Teams' }, ...teams.map((t) => ({ wert: t.id, text: t.bezeichnung }))]} />
          ) : (
            <Auswahl art="pille" label="Team" icon={<Users size={15} aria-hidden="true" />} wert={teamId} aendern={setTeamId}
              optionen={[{ wert: ALLE, text: 'alle Teams', trenner: true }, ...teams.map((t) => ({ wert: t.id, text: t.bezeichnung }))]} />
          )}
          <Schalter an={nurFrei} aendern={setNurFrei} text="nur Freigegebenes" klein />
          <button type="button" onClick={() => void excel()} disabled={excelGesperrt}
            className="cta inline-flex w-full items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm disabled:opacity-50 sm:ml-auto sm:w-auto">
            <Download size={16} strokeWidth={2.4} aria-hidden="true" />
            {excelLaeuft ? 'Erstellt …' : lohnSichtbar ? 'Excel herunterladen' : 'Raster als Excel'}
          </button>
        </div>

        {fehler && <p className="rounded-mittel border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">{fehler}</p>}

        {/* Auf einen Blick — nur Sekretariat */}
        {lohnSichtbar && (
          // Kennzahl-Karten wie im Leitstand (T-37, gemeinsamer Baustein ui/Kennzahl.tsx); beim allerersten Laden die
          // Lade-Fläche statt 0 h — eine Null hiesse «nichts gearbeitet»
          <div className={LEISTE_KZ + ' grid-cols-2 lg:grid-cols-4 ' + blende}>
            <Kennzahl symbol={Clock} karte={exportKarte('Stunden', !!anzeige, stunden(summeLohn), 'h', `${lohn.length} Personen`, 'blau')} />
            <Kennzahl symbol={AlarmClock} karte={exportKarte('Überstunden', !!anzeige, stunden(summeUeber), 'h', `${ueber.filter((u) => u.zeitraum_min > 0).length} Personen`, summeUeber > 0 ? 'bernstein' : null)} />
            <Kennzahl symbol={Building2} karte={exportKarte('Temporärbüros', !!anzeige, stunden(summeBueros), 'h', `${bueros.length} Büros · ${tempPersonen} Personen`, null)} />
            <Kennzahl symbol={HardHat} karte={exportKarte('Baustellen', !!anzeige, String(raster.vorgaenge.length), undefined, 'Konten im Stundenraster', null)} />
          </div>
        )}

        {/* Eine Tabelle auf einmal — Reiter statt vier Blöcke untereinander */}
        <section className={'card overflow-hidden p-0 ' + blende}>
          {lohnSichtbar && (
            <div className="flex flex-wrap-reverse items-center justify-between gap-x-3 border-b border-line px-4 pt-1">
              {/* Reiter stehen direkt auf der Trennlinie (ohne eigene Grundlinie); wird es eng, rutscht der Satz darüber */}
              <Segment flach label="Ansicht" wert={tab} aendern={setGewaehlt}
                optionen={reiter.map((r) => ({ wert: r.wert, text: <>{r.text} <SegmentZahl n={r.n} an={tab === r.wert} /></> }))} />
              <span className="py-2 text-xs text-ink3">
                {tab === 'lohn' && 'Ein Blatt «Lohn» im Excel — Stunden je Person und Tag'}
                {tab === 'ueber' && 'Blatt «Überstunden» — Zeitraum und seit 1. Januar'}
                {tab === 'bueros' && 'Je Büro ein eigenes Blatt — oder ein eigenes Excel zum Weiterschicken'}
                {tab === 'sub' && 'Je Firma ein eigenes Blatt — oder ein eigenes Excel zum Weiterschicken'}
                {tab === 'liefer' && 'Blatt «Lieferwagen» — pro Team und Tag einmal'}
                {tab === 'abw' && 'Blatt «Abwesenheiten» — vom Sekretariat in der Verwaltung eingetragen'}
                {tab === 'raster' && 'Zeile Baustelle, Spalte Person'}
              </span>
            </div>
          )}

          {tab === 'lohn' && (lohn.length === 0 ? leer('Stunden') : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60">
                  <tr>
                    <th className={kopfZelle + ' pl-5 text-left'}>Person</th>
                    {spalten.map((t) => <th key={t} className={kopfZelle + ' text-right'}>{t}</th>)}
                    <th className={kopfZelle + ' text-right'}>{zeitraum === 'monat' ? 'Monat' : 'Total'}</th>
                    {mitAbw && <th className={kopfZelle + ' text-right'}>Abwesend</th>}
                    <th className={kopfZelle + ' pr-5 text-right'}>öV / km</th>
                  </tr>
                </thead>
                <tbody>
                  {lohn.map((l) => (
                    <tr key={l.person.id} className="border-t border-line transition-colors hover:bg-surface-2/40">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3">
                        <span className="font-medium text-ink">{l.person.name}</span>
                        {firmaVon(l.person) && <span className="ml-2 rounded-full bg-steel-soft px-2 py-0.5 text-[11px] font-semibold text-steel">{firmaVon(l.person)}</span>}
                      </td>
                      {werte(l).map((t, i) => {
                        // Woche: an einem Abwesenheitstag ohne Arbeit steht die Art statt eines Punkts
                        const ab = zeitraum === 'woche' ? l.abwesendProTag?.[iso(addTage(anker, i))] : undefined;
                        return <td key={i} className={'px-3 py-2.5 text-right tabular-nums ' + (t ? 'text-ink2' : 'text-ink/20')}>{t ? stunden(t) : ab ? <ArtPille art={ab.art} /> : '·'}</td>;
                      })}
                      <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-ink">{stunden(l.total_min)}</td>
                      {mitAbw && <td className={'px-3 py-2.5 text-right tabular-nums ' + (l.abwesend_min ? 'text-ink2' : 'text-ink/20')}>{l.abwesend_min ? stunden(l.abwesend_min) : '·'}</td>}
                      <td className="py-2.5 pl-3 pr-5 text-right text-xs text-ink3">{l.oevTage ? `öV × ${l.oevTage}` : l.km ? `${l.km} km` : ''}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-surface-2/60">
                    <td className="py-3 pl-5 pr-3 text-sm font-semibold text-ink">Total · {lohn.length} Personen</td>
                    {spaltenSummen.map((t, i) => <td key={i} className="px-3 py-3 text-right text-sm font-semibold tabular-nums text-ink2">{t ? stunden(t) : ''}</td>)}
                    <td className="px-3 py-3 text-right text-sm font-bold tabular-nums text-ink">{stunden(summeLohn)}</td>
                    {mitAbw && <td className="px-3 py-3 text-right text-sm font-semibold tabular-nums text-ink2">{stunden(summeAbw)}</td>}
                    <td className="pr-5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}

          {tab === 'ueber' && (ueberListe.length === 0 ? leer('Überstunden') : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60">
                  <tr>
                    <th className={kopfZelle + ' pl-5 text-left'}>Person</th>
                    <th className={kopfZelle + ' text-right'}>{zeitraum === 'monat' ? 'Monat' : 'Woche'}</th>
                    <th className={kopfZelle + ' w-[40%] pr-5 text-left'}>Seit 1. Januar</th>
                  </tr>
                </thead>
                <tbody>
                  {ueberListe.map((u) => (
                    <tr key={u.person.id} className="border-t border-line transition-colors hover:bg-surface-2/40">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium text-ink">{u.person.name}</td>
                      <td className={'px-3 py-2.5 text-right tabular-nums ' + (u.zeitraum_min ? 'font-semibold text-amber-deep' : 'text-ink/20')}>{u.zeitraum_min ? stunden(u.zeitraum_min) : '·'}</td>
                      <td className="py-2.5 pl-3 pr-5">
                        <span className="flex items-center gap-3">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.07]" aria-hidden="true">
                            <span className="block h-full rounded-full bg-amber" style={{ width: `${Math.max(4, (u.jahr_min / ueberMax) * 100)}%` }} />
                          </span>
                          <span className="w-12 text-right font-semibold tabular-nums text-ink">{stunden(u.jahr_min)}</span>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}

          {tab === 'bueros' && (bueros.length === 0 && !ohneBuero ? leer('Stunden von Temporären') : (
            <GruppenKarten blaetter={bueros} ohne={ohneBuero} icon={Building2} gesperrt={excelGesperrt} excel={(n) => void excelGruppe('buero', n)}
              ohneTitel="Temporär, aber kein Büro eingetragen" ohneText="Für ein eigenes Büro-Excel das Temporärbüro eintragen." />
          ))}

          {tab === 'sub' && (subFirmen.length === 0 && !ohneFirma ? leer('Stunden von Subunternehmern') : (
            <GruppenKarten blaetter={subFirmen} ohne={ohneFirma} icon={Handshake} gesperrt={excelGesperrt} excel={(n) => void excelGruppe('sub', n)}
              ohneTitel="Subunternehmer, aber keine Firma eingetragen" ohneText="Für ein eigenes Firmen-Excel bei der Person die Firma eintragen." />
          ))}

          {tab === 'abw' && (abwPersonen.length === 0 ? leer('Abwesenheiten') : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60">
                  <tr>
                    <th className={kopfZelle + ' pl-5 text-left'}>Person</th>
                    {abwArten.map((a) => <th key={a} className={kopfZelle + ' text-right'}>{artText(a)}</th>)}
                    <th className={kopfZelle + ' text-right'}>Tage</th>
                    <th className={kopfZelle + ' pr-5 text-right'}>Total h</th>
                  </tr>
                </thead>
                <tbody>
                  {abwPersonen.map((p) => (
                    <tr key={p.person.id} className="border-t border-line transition-colors hover:bg-surface-2/40">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 font-medium text-ink">{p.person.name}</td>
                      {abwArten.map((a) => <td key={a} className={'px-3 py-2.5 text-right tabular-nums ' + (p.je[a] ? 'text-ink2' : 'text-ink/20')}>{p.je[a] !== undefined ? stunden(p.je[a]) : '·'}</td>)}
                      <td className="px-3 py-2.5 text-right tabular-nums text-ink2">{p.tage}</td>
                      <td className="py-2.5 pl-3 pr-5 text-right font-semibold tabular-nums text-ink">{stunden(p.total)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-surface-2/60">
                    <td className="py-3 pl-5 pr-3 text-sm font-semibold text-ink">Total · {abwPersonen.length} Personen</td>
                    {abwArten.map((a) => <td key={a} className="px-3 py-3 text-right text-sm font-semibold tabular-nums text-ink2">{stunden(abwPersonen.reduce((s, p) => s + (p.je[a] ?? 0), 0))}</td>)}
                    <td className="px-3 py-3 text-right text-sm font-semibold tabular-nums text-ink2">{abwPersonen.reduce((s, p) => s + p.tage, 0)}</td>
                    <td className="py-3 pl-3 pr-5 text-right text-sm font-bold tabular-nums text-ink">{stunden(summeAbw)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}

          {tab === 'liefer' && (lieferTage.length === 0 ? (
            <p className="px-5 py-10 text-center text-sm text-ink3">{!anzeige ? (wartet ? 'Lädt …' : 'Nicht geladen — siehe Meldung oben.') : `Kein Team hat ${zeitraumText} den Lieferwagen angetippt (${teamName(teamId)}).`}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-2/60">
                  <tr>
                    <th className={kopfZelle + ' pl-5 text-left'}>Tag</th>
                    <th className={kopfZelle + ' text-left'}>Team</th>
                    <th className={kopfZelle + ' text-left'}>Firma</th>
                    <th className={kopfZelle + ' text-left'}>Subunternehmer</th>
                    <th className={kopfZelle + ' text-left'}>Baustelle</th>
                    <th className={kopfZelle + ' pr-5 text-right'}>Fr.</th>
                  </tr>
                </thead>
                <tbody>
                  {lieferTage.map((t) => (
                    <tr key={t.datum + t.team} className="border-t border-line transition-colors hover:bg-surface-2/40">
                      <td className="whitespace-nowrap py-2.5 pl-5 pr-3 tabular-nums text-ink2">{ausIso(t.datum).toLocaleDateString('de-CH', { weekday: 'short', day: '2-digit', month: '2-digit' })}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium text-ink">{t.team}</td>
                      <td className="px-3 py-2.5 font-medium text-ink">{t.firmen || '—'}</td>
                      <td className="px-3 py-2.5 text-ink2">{t.subunternehmer || '—'}</td>
                      <td className="px-3 py-2.5 text-ink2">{t.baustellen || '—'}</td>
                      <td className="py-2.5 pl-3 pr-5 text-right tabular-nums text-ink">{(t.betrag_rp / 100).toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-line-strong bg-surface-2/60">
                    <td colSpan={5} className="py-3 pl-5 pr-3 text-sm font-semibold text-ink">Total · {lieferTage.length} {lieferTage.length === 1 ? 'Tag' : 'Tage'}</td>
                    <td className="py-3 pl-3 pr-5 text-right text-sm font-bold tabular-nums text-ink">{(summeLiefer / 100).toFixed(2)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ))}

          {tab === 'raster' && (raster.vorgaenge.length === 0 ? leer('Einträge') : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-surface-2/60">
                  <tr>
                    <th className={kopfZelle + ' sticky left-0 bg-[#f7f6f3] pl-5 text-left'}>Baustelle</th>
                    {raster.personen.map((p) => <th key={p.id} className="px-1.5 py-2.5 text-right text-[10px] font-semibold text-ink3">{p.name.split(' ').map((s, i, a) => (i < a.length - 1 ? s[0] + '.' : s)).join(' ')}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {raster.vorgaenge.map((v) => (
                    <tr key={v.konto + v.regie} className={'border-t border-line ' + (v.regie ? 'bg-accent-soft' : 'hover:bg-surface-2/40')}>
                      <td className={'sticky left-0 whitespace-nowrap py-2 pl-5 pr-3 ' + (v.regie ? 'bg-accent-soft' : 'bg-white')}><span className="knr mr-1.5">{v.konto}</span>{v.bezeichnung}{v.regie && <span className="ml-1.5 text-[10px] font-semibold text-accent-deep">ZUSATZARBEIT</span>}</td>
                      {raster.personen.map((p) => <td key={p.id} className="px-1.5 py-2 text-right tabular-nums text-ink2">{v.min.has(p.id) ? stunden(v.min.get(p.id)!) : ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </section>

        <p className="flex items-center gap-2 text-xs text-ink3">
          <FileSpreadsheet size={14} aria-hidden="true" />
          {lohnSichtbar
            ? <>Das Excel enthält: Lohn, Überstunden, je Temporärbüro und je Subunternehmer ein Blatt (Person × Tag × Konto-Nr.){bueros.length + subFirmen.length > 0 ? ` — ${[...bueros, ...subFirmen].map((b) => b.buero).join(', ')}` : ''}{mitAbw ? ', Abwesenheiten' : ''}{lieferTage.length > 0 ? ', Lieferwagen' : ''}, Stundenraster.</>
            : <>Lohnstunden und Temporärbüro-Abrechnung liegen beim Sekretariat.</>}
        </p>
      </div>
    </Shell>
  );
}

/**
 * Karten je Temporärbüro bzw. je Subunternehmer-Firma: Stunden, Leute, eigenes Excel zum Weiterschicken.
 * `ohne` = Leute ohne eingetragenes Büro / ohne Firma — nur Hinweis, kein eigenes Excel (ihre Stunden stehen im Lohn-Blatt).
 */
function GruppenKarten({ blaetter, ohne, icon: Icon, gesperrt, excel, ohneTitel, ohneText }: {
  blaetter: BueroBlatt[]; ohne: BueroBlatt | undefined; icon: LucideIcon; gesperrt: boolean; excel: (name: string) => void;
  ohneTitel: string; ohneText: string;
}) {
  return (
    <div className="grid gap-3 p-4 sm:grid-cols-2">
      {ohne && (
        <div className="rounded-gross border border-amber/40 bg-amber-soft/60 p-4 sm:col-span-2">
          <p className="text-sm font-semibold text-amber-deep">{ohneTitel}</p>
          <p className="mt-0.5 text-xs text-ink2">
            {ohne.personen.map((p) => `${p.name} ${stunden(p.total_min)} h`).join(' · ')} — die Stunden stehen im Lohn-Blatt. {ohneText}{' '}
            <Link to="/verwaltung" className="link">Zur Verwaltung ›</Link>
          </p>
        </div>
      )}
      {blaetter.map((b) => (
        <div key={b.buero} className="flex flex-col rounded-gross border border-line bg-surface p-4">
          <div className="flex items-start justify-between gap-3">
            <span className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-9 w-9 flex-none place-items-center rounded-mittel bg-surface-3 text-ink" aria-hidden="true"><Icon size={17} strokeWidth={2.2} /></span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-ink">{b.buero}</span>
                <span className="block text-xs text-ink3">{b.personen.length} {b.personen.length === 1 ? 'Person' : 'Personen'}</span>
              </span>
            </span>
            <span className="text-[22px] font-semibold leading-none tabular-nums tracking-tight text-ink">{stunden(b.total_min)} h</span>
          </div>
          <ul className="mt-3 flex-1 space-y-1 text-[13px]">
            {b.personen.map((p) => (
              <li key={p.name} className="flex justify-between gap-3 text-ink2"><span className="truncate">{p.name}</span><span className="tabular-nums text-ink">{stunden(p.total_min)}</span></li>
            ))}
          </ul>
          <button type="button" onClick={() => excel(b.buero)} disabled={gesperrt} className="btn-ghost mt-3 self-start disabled:opacity-50">
            <Download size={14} strokeWidth={2.4} aria-hidden="true" /> Excel für {b.buero}
          </button>
        </div>
      ))}
    </div>
  );
}

/** Kennzahl-Karte im Export (T-37): Zahl mit kleiner Einheit, eine Zeile Kontext, keine Handlung, keine Pille. */
function exportKarte(titel: string, da: boolean, zahl: string, nach: string | undefined, kontext: string, ton: KennzahlDaten['ton']): KennzahlDaten {
  return { titel, wert: { zahl, nach }, kontext, zusatz: null, ton, pille: null, aktion: null, aktionFarbe: 'grau', zustand: da ? 'ok' : 'laedt' };
}
