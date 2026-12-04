import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck, CalendarRange, Check, Trash2, ClipboardList, ClipboardPlus, CloudOff, Ellipsis, FileSignature, Mail, MapPin, MoveHorizontal, Phone, Search, Sparkles, SquareMinus, SquarePlus, TriangleAlert, Wrench, type LucideIcon } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { KennzahlPille } from '../ui/Karten';
import { TerminWahl } from '../ui/TerminWahl';
import { imTermin, istZeitraum, terminFehler, terminText } from '../lib/termin';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { alle, stuecke } from '../lib/abfrage';
import { einstellungen, funktion } from '../lib/einstellungen';
import { funktionsFehlerText } from '../lib/funktionsfehler';
import { zeitCh } from '../lib/unterschrift';
import { ausIso, iso as isoDatum, kurz } from '../lib/datum';
import { TAETIGKEITEN, TAETIGKEIT_LABEL } from '../lib/zusatzauftrag';
import {
  enqueueZusatzauftrag,
  flushNachSupabase,
  offeneAuftraege,
  type FlushErgebnis,
  type LokalerAuftrag,
} from '../lib/db';
import { baustellenSuchen } from '../lib/suche';
import { ZusatzauftragPc } from './ZusatzauftragPc';

/**
 * Stufe 1 — der Geldwert: Die Kundenbestellung wird eingetippt,
 * während der Bauleiter noch am Telefon ist. Vier Angaben, 20 Sekunden.
 * Schreibt in die Offline-Queue (CLAUDE.md #4) und sendet sofort, wenn Netz da ist.
 */

export interface Baustelle {
  id: string;
  konto_nr: string;
  bezeichnung: string | null;
  /** Bauleitung des Kunden — Vorschlag fürs Feld «Wer verlangt es?» */
  kunde: { name: string | null; ansprechperson: string | null; email: string | null } | null;
}

/** Was auf dem Gerät wartet — dieselben Felder, die enqueueZusatzauftrag bekommt */
export interface LokalPayload {
  baustelle_id?: string;
  besteller_name?: string;
  taetigkeit?: string;
}

/** Zeile aus der Sicht zusatzauftrag_stand — der Stand ist abgeleitet, nicht geklickt. */
export interface Auftrag {
  id: string;
  besteller_name: string;
  kanal: string;
  taetigkeit: string;
  geplant_fuer: string | null;
  /** 0069 (T-25): letzter Tag bei mehreren Tagen, null = ein Tag; fehlt ohne 0069 */
  geplant_bis?: string | null;
  bestellt_am: string;
  status: 'offen' | 'erledigt_ohne_regie';
  notiz: string | null;
  /** 0063: Nachtrag — 'entwurf' | 'wartet' | 'unterschrieben' | 'abgelehnt', null ohne Nachtrag */
  nachtrag_stand?: string | null;
  konto_nr: string;
  baustelle_id?: string | null;
  baustelle_bezeichnung: string | null;
  stand: 'wartet_unterschrift' | 'abgelehnt' | 'bestellt' | 'gemeldet' | 'im_regierapport' | 'beim_kunden' | 'bestaetigt' | 'erledigt_ohne_regie';
  gemeldet_am: string | null;
  gemeldet_von_team: string | null;
  regierapport_id: string | null;
  regierapport_nummer: string | null;
  regierapport_status: string | null;
  ohne_meldung: boolean;
  erledigt_grund: string | null;
  erledigt_am: string | null;
  /** 0011: Kunde */
  kunde_name: string | null;
  kunde_email: string | null;
  kunde_ansprechperson: string | null;
}


export const KANAELE = [
  ['telefon', 'Telefon'],
  ['mail', 'Mail'],
  ['vor_ort', 'vor Ort'],
] as const;

// Stand kommt aus Meldung und Regierapport (Sicht zusatzauftrag_stand). Einziger Handgriff: «erledigt ohne Regie».
const STAND_LABEL: Record<Auftrag['stand'], string> = {
  wartet_unterschrift: 'wartet auf Unterschrift',
  abgelehnt: 'Kunde: nicht so',
  bestellt: 'bestellt',
  gemeldet: 'gemeldet',
  im_regierapport: 'im Regierapport',
  beim_kunden: 'beim Kunden',
  bestaetigt: 'bestätigt',
  erledigt_ohne_regie: 'erledigt ohne Regie',
};

// Bernstein = Hinweis, Rot bleibt dem Speichern-Knopf vorbehalten.
const STAND_STIL: Record<Auftrag['stand'], string> = {
  // Nachtrag (0063): warten ist kein Auftrag ans Büro — neutral; «nicht so» ist eine Warnung — Bernstein
  wartet_unterschrift: 'bg-surface-2 text-ink2',
  abgelehnt: 'bg-amber-soft text-amber-deep',
  bestellt: 'bg-amber-soft text-amber-deep',
  gemeldet: 'bg-amber-soft text-amber-deep',
  im_regierapport: 'bg-steel-soft text-steel',
  beim_kunden: 'bg-steel-soft text-steel',
  bestaetigt: 'bg-good-soft text-good-deep',
  erledigt_ohne_regie: 'bg-ground text-ink3',
};

const GRUENDE = [
  ['abgesagt', 'Kunde hat abgesagt'],
  ['pauschale', 'war in der Pauschale'],
  ['kulanz', 'kulant, ohne Rechnung'],
  ['doppelt', 'doppelt erfasst'],
] as const;

/**
 * Ohne Regie (Gerüst GmbH, 08.10.2026: «bei Arbnor ist es einfach eine Notiz»): Der Auftrag wird abgehakt, sobald er
 * gemacht ist — der Rapport entsteht in SORBA. Gespeichert als erledigt_grund 'sorba' (Migration 0027).
 */
const GRUENDE_BASIS = [['sorba', 'erledigt'], ...GRUENDE] as const;

const GRUND_LABEL: Record<string, string> = Object.fromEntries(GRUENDE_BASIS);

// Baustellenliste lokal vorhalten, damit das Formular auch ohne Netz aufgeht.
// Kommt Netz zurück, wird der Cache beim nächsten Laden erneuert. v2: mit Kunde.
const CACHE_KEY = 'baustellen-cache-v2';

export type Rueckmeldung = { art: 'gesendet' | 'wartet'; text: string };

const SPALTEN_OHNE_NACHTRAG = 'id,besteller_name,kanal,taetigkeit,geplant_fuer,bestellt_am,status,notiz,konto_nr,baustelle_id,baustelle_bezeichnung,stand,gemeldet_am,gemeldet_von_team,regierapport_id,regierapport_nummer,regierapport_status,ohne_meldung,erledigt_grund,erledigt_am,kunde_name,kunde_email,kunde_ansprechperson';
/** 0063: mit dem Stand des Nachtrags */
const SPALTEN = SPALTEN_OHNE_NACHTRAG + ',nachtrag_stand';
/** 0069 (T-25): mit dem letzten Tag bei mehreren Tagen */
const SPALTEN_MIT_BIS = SPALTEN + ',geplant_bis';
/** Kennt die Datenbank `geplant_bis`? Gemerkt fürs Formular ohne Netz (Stand des letzten Ladens). */
const BIS_KEY = 'zusatzauftrag-bis-v1';
function bisGemerkt(): boolean {
  try { return localStorage.getItem(BIS_KEY) === '1'; } catch { return false; }
}
function bisMerken(da: boolean) {
  try { localStorage.setItem(BIS_KEY, da ? '1' : '0'); } catch { /* unkritisch */ }
}
/** Offen = fürs Team (bestellt, gemeldet) und Nachträge, die noch auf den Kunden warten oder abgelehnt sind */
const OFFEN_STAENDE: readonly Auftrag['stand'][] = ['wartet_unterschrift', 'abgelehnt', 'bestellt', 'gemeldet'];
const istOffen = (a: Auftrag) => OFFEN_STAENDE.includes(a.stand);

/** Nachtrag, wie ihn das Büro liest (Tabelle `nachtrag`, 0063 — Chefmonteur und Monteur lesen sie nicht). */
export interface NachtragInfo {
  zusatzauftrag_id: string;
  kunde_email: string | null;
  versendet_am: string | null;
  angesehen_am: string | null;
  unterschrieben_am: string | null;
  unterschrieben_von: string | null;
  pdf_pfad: string | null;
  abgelehnt_am: string | null;
  ablehnung_text: string | null;
}
/** Sicht noch ohne 0011 (Kundenspalten) */
const SPALTEN_ALT = 'id,besteller_name,kanal,taetigkeit,geplant_fuer,bestellt_am,status,notiz,konto_nr,baustelle_bezeichnung,stand,gemeldet_am,gemeldet_von_team,regierapport_id,regierapport_nummer,regierapport_status,ohne_meldung,erledigt_grund,erledigt_am';
/** Erledigte: nur die jüngsten — offene (bestellt, gemeldet) kommen immer alle */
export const ERLEDIGT_ANZAHL = 50;

/** «Alles Offene» braucht für Nachträge mehr Stände; ältere Sicht (ohne 0063) kennt sie nicht — dann eben nicht. */
const OFFEN_FILTER = OFFEN_STAENDE.join(',');

/**
 * Aufträge laden (13.10.2026): vorher die jüngsten 50 überhaupt — ein offener Auftrag von vor drei Wochen fiel so aus der
 * Liste, obwohl er noch auf das Team wartet. Jetzt alles Offene (seitenweise), vom Erledigten die jüngsten 50.
 */
async function auftraegeLaden(c: SupabaseClient, spalten: string): Promise<Auftrag[]> {
  const [offen, erledigt] = await Promise.all([
    alle<Auftrag>((von, bis) => c.from('zusatzauftrag_stand').select(spalten).in('stand', [...OFFEN_STAENDE]).order('bestellt_am', { ascending: false }).order('id').range(von, bis)),
    c.from('zusatzauftrag_stand').select(spalten).not('stand', 'in', `(${OFFEN_FILTER})`).order('bestellt_am', { ascending: false }).order('id').limit(ERLEDIGT_ANZAHL),
  ]);
  if (erledigt.error) throw new Error(erledigt.error.message);
  return [...offen, ...((erledigt.data ?? []) as unknown as Auftrag[])];
}

/** Meldungen der Baustellen dieser Aufträge von `ab` bis `bis` — in Stücken (ids in der Adresse) und seitenweise. */
async function meldungenZu<T>(c: SupabaseClient, baustellen: string[], spalten: string, ab: string, bis: string): Promise<T[]> {
  const teile = await Promise.all(stuecke(baustellen).map((ids) => alle<T>((von, zu) =>
    c.from('tagesmeldung').select(spalten).in('baustelle_id', ids).gte('datum', ab).lte('datum', bis).order('datum').order('id').range(von, zu))));
  return teile.flat();
}


/** Am PC (ab lg) die Tabelle nach Konzept B (T-26) — Handy und iPad behalten die Karten. */
const PC = '(min-width: 1024px)';
function abonnierenPc(cb: () => void) {
  const m = typeof window !== 'undefined' ? window.matchMedia?.(PC) : undefined;
  m?.addEventListener('change', cb);
  return () => m?.removeEventListener('change', cb);
}
const istPc = () => typeof window !== 'undefined' && !!window.matchMedia?.(PC).matches;

export function Zusatzauftrag() {
  const breit = useSyncExternalStore(abonnierenPc, istPc, () => false);
  // Ohne Regie gibt es in der App keinen Regierapport: Bestellt → Gemeldet → Erledigt (in SORBA rapportiert)
  const regie = einstellungen().erfassung === 'regie';
  // Nachtrag (T-9, 0063): nur mit Regie und Schalter; geprüft wird nochmals auf dem Server (RPC und Edge Function)
  const mitNachtrag = regie && funktion('nachtrag');
  const [baustellen, setBaustellen] = useState<Baustelle[]>([]);
  const [suche, setSuche] = useState('');
  const [gewaehlt, setGewaehlt] = useState<Baustelle | null>(null);
  const [besteller, setBesteller] = useState('');
  const [kanal, setKanal] = useState<string>('telefon');
  const [taetigkeit, setTaetigkeit] = useState<string>('versetzen');
  const [geplant, setGeplant] = useState('');
  // T-25 (0069): mehrere Tage — nur, wenn die Datenbank `geplant_bis` kennt; sonst wie bisher ein Tag
  const [geplantBis, setGeplantBis] = useState('');
  const [mehrereTage, setMehrereTage] = useState(false);
  const [bisDa, setBisDa] = useState(bisGemerkt);
  /** Letzter Tag fürs Speichern: nur bei «Mehrere Tage», nach dem ersten — sonst null (= ein Tag) */
  const bisWert = bisDa && mehrereTage && geplant && geplantBis > geplant ? geplantBis : null;
  const [notiz, setNotiz] = useState('');
  const [rueckmeldung, setRueckmeldung] = useState<Rueckmeldung | null>(null);
  const [fehler, setFehler] = useState('');
  const [liste, setListe] = useState<Auftrag[]>([]);
  const [listeFehler, setListeFehler] = useState('');
  /** Läuft gerade «Auftrag speichern»? Ein zweiter Tipp legte sonst einen zweiten Auftrag an (neue client_uuid je Tipp). */
  const [speichert, setSpeichert] = useState(false);
  // Offen zuerst (nach geplantem Tag), Erledigtes eingeklappt — sonst ist die Seite nach zwei Wochen eine Wand
  const [zeigeErledigte, setZeigeErledigte] = useState(false);
  const offene = useMemo(
    () => liste.filter(istOffen).sort((a, b) => (a.geplant_fuer ?? '9999').localeCompare(b.geplant_fuer ?? '9999')),
    [liste],
  );
  const erledigte = useMemo(
    () => liste.filter((a) => !istOffen(a)).sort((a, b) => b.bestellt_am.localeCompare(a.bestellt_am)),
    [liste],
  );
  const [lokal, setLokal] = useState<LokalerAuftrag[]>([]);
  const [erledigen, setErledigen] = useState<string | null>(null); // Auftrag, für den gerade der Grund gewählt wird
  const [userId, setUserId] = useState<string | null>(null);

  // Für «gemeldet»: die Meldung des Teams in der Wochenübersicht öffnen (Sicht liefert nur Datum + Teamname)
  const [meldungLinks, setMeldungLinks] = useState<Record<string, string>>({});
  async function meldungLinksLaden(auftraege: Auftrag[]) {
    if (!supabase) return;
    const gemeldet = auftraege.filter((a) => a.stand === 'gemeldet' && a.gemeldet_am && a.baustelle_id);
    if (gemeldet.length === 0) { setMeldungLinks({}); return; }
    const tage = [...new Set(gemeldet.map((a) => a.gemeldet_am as string))].sort();
    let data: { id: string; team_id: string; datum: string; baustelle_id: string }[];
    try {
      data = await meldungenZu(supabase, [...new Set(gemeldet.map((a) => a.baustelle_id as string))], 'id,team_id,datum,baustelle_id', tage[0], tage[tage.length - 1]);
    } catch {
      return; // nur der Link fehlt — die Liste steht
    }
    const links: Record<string, string> = {};
    for (const a of gemeldet) {
      const m = data.find((x) => x.baustelle_id === a.baustelle_id && x.datum === a.gemeldet_am);
      if (m) links[a.id] = `/cockpit?woche=${m.datum}&tag=${m.datum}&team=${m.team_id}&meldung=${m.id}`;
    }
    setMeldungLinks(links);
  }

  /**
   * «bestellt», aber das Team war schon da: Die Teams arbeiten meist täglich auf derselben Baustelle, darum zählt
   * erst ein Tag mit Überstunden als «gemeldet» (Sicht zusatzauftrag_stand, 0015). Ein normaler Tag ab dem geplanten
   * Tag wird hier trotzdem genannt — sonst stünde «wartet auf die Meldung», obwohl das Team gemeldet hat.
   */
  const [normalGemeldet, setNormalGemeldet] = useState<Record<string, { datum: string; team: string; link: string }>>({});
  /** E-28: Meldungen geladen? Vorher zeigt die PC-Tabelle keinen Meldungshinweis (sonst blitzte «keine Meldung» falsch auf). */
  const [meldungenGeladen, setMeldungenGeladen] = useState(false);
  // Jede Ladung bekommt eine Nummer: nur die jüngste darf den Hinweis setzen (überholte Antworten fallen weg)
  const meldungenLauf = useRef(0);
  async function normalGemeldetLaden(auftraege: Auftrag[]) {
    if (!supabase) return;
    // E-29: auch beim NEU-Laden (wieder öffnen, nach dem Erfassen) zuerst «nicht geladen» — sonst stand mit den alten
    // Meldungen kurz «keine Meldung», obwohl das Team gemeldet hat
    const lauf = ++meldungenLauf.current;
    setMeldungenGeladen(false);
    const heute = isoDatum(new Date());
    const ab = (a: Auftrag) => a.geplant_fuer ?? a.bestellt_am.slice(0, 10);
    const bestellt = auftraege.filter((a) => a.stand === 'bestellt' && a.baustelle_id && ab(a) <= heute);
    if (bestellt.length === 0) { if (lauf === meldungenLauf.current) { setNormalGemeldet({}); setMeldungenGeladen(true); } return; }
    let data: { id: string; team_id: string; datum: string; baustelle_id: string; team: { bezeichnung: string } | null }[];
    try {
      data = await meldungenZu(supabase, [...new Set(bestellt.map((a) => a.baustelle_id as string))], 'id,team_id,datum,baustelle_id,team:team_id(bezeichnung)', bestellt.map(ab).sort()[0], heute);
    } catch {
      return; // nur der Hinweis fehlt — die Liste steht
    }
    const treffer: Record<string, { datum: string; team: string; link: string }> = {};
    for (const a of bestellt) {
      const m = data.find((x) => x.baustelle_id === a.baustelle_id && x.datum >= ab(a));
      if (m) treffer[a.id] = { datum: m.datum, team: m.team?.bezeichnung ?? 'Das Team', link: `/cockpit?woche=${m.datum}&tag=${m.datum}&team=${m.team_id}&meldung=${m.id}` };
    }
    if (lauf !== meldungenLauf.current) return;
    setNormalGemeldet(treffer);
    setMeldungenGeladen(true);
  }

  async function ladeListe() {
    void offeneAuftraege().then(setLokal);
    if (!supabase) return;
    const c = supabase;
    try {
      // Sicht noch ohne 0069 (mehrere Tage)? Dann ohne `geplant_bis` und ohne Bis-Feld. Ohne 0063 (Nachtrag) auch ohne
      // `nachtrag_stand`.
      const auftraege = await auftraegeLaden(c, SPALTEN_MIT_BIS)
        .then((x) => { setBisDa(true); bisMerken(true); return x; })
        .catch(async () => {
          const x = await auftraegeLaden(c, SPALTEN).catch(() => auftraegeLaden(c, SPALTEN_OHNE_NACHTRAG));
          setBisDa(false); bisMerken(false);
          return x;
        });
      setListe(auftraege);
      setListeFehler('');
      void meldungLinksLaden(auftraege);
      void normalGemeldetLaden(auftraege);
      void nachtraegeLaden(auftraege);
    } catch {
      // Sicht noch ohne 0011? Dann ohne die Kundenspalten laden, statt gar nicht.
      try {
        const alt = await auftraegeLaden(c, SPALTEN_ALT);
        setListe(alt.map((a) => ({ ...a, kunde_email: null, kunde_name: null, kunde_ansprechperson: null })));
        setListeFehler('');
      } catch (e) {
        setListeFehler('Aufträge konnten nicht geladen werden: ' + (e instanceof Error ? e.message : String(e)));
      }
    }
  }

  /** Nachträge zu den gezeigten Aufträgen (nur das Büro liest sie; ohne 0063 bleibt es leer). */
  const [nachtraege, setNachtraege] = useState<Record<string, NachtragInfo>>({});
  async function nachtraegeLaden(auftraege: Auftrag[]) {
    if (!supabase) return;
    const ids = auftraege.filter((a) => a.nachtrag_stand).map((a) => a.id);
    if (ids.length === 0) { setNachtraege({}); return; }
    const c = supabase;
    try {
      const teile = await Promise.all(stuecke(ids).map((s) => alle<NachtragInfo>((von, bis) => c.from('nachtrag')
        .select('zusatzauftrag_id,kunde_email,versendet_am,angesehen_am,unterschrieben_am,unterschrieben_von,pdf_pfad,abgelehnt_am,ablehnung_text')
        .in('zusatzauftrag_id', s).order('zusatzauftrag_id').range(von, bis))));
      setNachtraege(Object.fromEntries(teile.flat().map((n) => [n.zusatzauftrag_id, n])));
    } catch {
      /* nur die Angaben zum Nachtrag fehlen — die Liste steht */
    }
  }

  // Aus dem Posteingang («Nachtrag unterschrieben/abgelehnt»): den Auftrag zeigen und hervorheben
  const [suchParameter] = useSearchParams();
  const hervor = suchParameter.get('auftrag');
  useEffect(() => {
    if (!hervor) return;
    const a = liste.find((x) => x.id === hervor);
    if (!a) return;
    setZeigeErledigte(!istOffen(a));
    requestAnimationFrame(() => document.getElementById(`auftrag-${hervor}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  }, [hervor, liste]);

  // ── Nachtrag erfassen (Formular) ──────────────────────────────────────────
  /** Kunde soll vor der Arbeit unterschreiben — Standard an, wenn der Schalter an ist */
  const [alsNachtrag, setAlsNachtrag] = useState(true);
  const nachtragJetzt = mitNachtrag && alsNachtrag;
  const [nachtragText, setNachtragText] = useState('');
  const [kundeMail, setKundeMail] = useState('');
  const [kundeMailBeruehrt, setKundeMailBeruehrt] = useState(false);
  /** Vorschläge: Kunden-Mail und weitere Adressen des Kunden der gewählten Baustelle */
  const [mailVorschlaege, setMailVorschlaege] = useState<string[]>([]);
  /** Dieselbe client_uuid für den zweiten Versuch nach einem Netzfehler — sonst entstünde ein zweiter Auftrag */
  const [nachtragUuid, setNachtragUuid] = useState<string | null>(null);
  useEffect(() => {
    setMailVorschlaege([]);
    if (!mitNachtrag || !gewaehlt || !supabase) return;
    const vorne = gewaehlt.kunde?.email?.trim().toLowerCase();
    if (vorne) setMailVorschlaege([vorne]);
    if (!kundeMailBeruehrt) setKundeMail(vorne ?? '');
    void supabase.from('baustelle').select('kunde:kunde_id(email,weitere_emails)').eq('id', gewaehlt.id).maybeSingle().then(({ data }) => {
      const k = (data as { kunde: { email: string | null; weitere_emails: string | null } | null } | null)?.kunde;
      if (!k) return;
      const alleMails = [k.email, ...String(k.weitere_emails ?? '').split(/[,;\s]+/)]
        .map((m) => (m ?? '').trim().toLowerCase()).filter((m) => m.includes('@'));
      setMailVorschlaege([...new Set(alleMails)]);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gewaehlt?.id, mitNachtrag]);

  useEffect(() => {
    try {
      const c = localStorage.getItem(CACHE_KEY);
      if (c) setBaustellen(JSON.parse(c) as Baustelle[]);
    } catch {
      /* Cache nicht verfügbar — dann eben nur online */
    }
    if (supabase) {
      // Alle laufenden Baustellen, seitenweise (über die Jahre werden es mehr als 1000) — abgeschlossene bestellt niemand mehr
      const c = supabase;
      void alle<Baustelle>((von, bis) => c
        .from('baustelle')
        .select('id,konto_nr,bezeichnung,kunde:kunde_id(name,ansprechperson,email)')
        .neq('status', 'abgeschlossen')
        .order('bezeichnung')
        .order('id')
        .range(von, bis))
        .then((data) => {
          setBaustellen(data);
          try {
            localStorage.setItem(CACHE_KEY, JSON.stringify(data));
          } catch {
            /* voll oder blockiert — unkritisch */
          }
        }, () => { /* keine Verbindung — der Zwischenspeicher bleibt */ });
    }
    void ladeListe();
    if (supabase) void supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Anfang zuerst (lib/suche.ts): «c» bringt Namen mit C, nicht «Archivstrasse»
  const treffer = useMemo(() => baustellenSuchen(baustellen, suche, 8), [suche, baustellen]);

  async function speichern() {
    if (speichert) return;
    setFehler('');
    if (!gewaehlt) {
      setFehler('Zuerst die Baustelle wählen.');
      return;
    }
    if (!besteller.trim()) {
      setFehler('Wer hat die Arbeit verlangt? Name eintragen.');
      return;
    }
    if (nachtragJetzt) {
      if (!nachtragText.trim()) { setFehler('Was genau soll gemacht werden? Der Kunde unterschreibt diesen Text.'); return; }
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(kundeMail.trim())) { setFehler('E-Mail des Kunden eintragen — dorthin geht der Link zum Unterschreiben.'); return; }
      if (!supabase || !navigator.onLine) { setFehler('Für den Nachtrag braucht es Netz — sonst bekommt der Kunde keinen Link.'); return; }
    }
    const terminProblem = bisDa && mehrereTage ? terminFehler(geplant, geplantBis) : null;
    if (terminProblem) { setFehler(terminProblem); return; }
    setSpeichert(true);
    try {
      if (nachtragJetzt) await nachtragAnlegen(gewaehlt);
      else await speichernUndSenden(gewaehlt);
    } catch (e) {
      setFehler('Nicht gespeichert: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSpeichert(false);
    }
  }

  async function speichernUndSenden(gewaehlt: Baustelle) {
    const clientUuid = await enqueueZusatzauftrag({
      baustelle_id: gewaehlt.id,
      besteller_name: besteller.trim(),
      kanal,
      taetigkeit,
      geplant_fuer: geplant || null,
      ...(bisWert ? { geplant_bis: bisWert } : {}),
      notiz: notiz.trim() || null,
      status: 'offen',
    });
    // Erst lokal, dann senden — und ehrlich sagen, ob es angekommen ist (nie «Gespeichert ✓» bei gescheitertem Versand).
    let erg: FlushErgebnis | null = null;
    if (supabase && navigator.onLine) {
      try { erg = await flushNachSupabase(supabase); } catch (e) { erg = { gesendet: 0, fehler: 1, verworfen: 0, fehlerText: e instanceof Error ? e.message : String(e) }; }
    }
    const nochLokal = (await offeneAuftraege()).some((a) => a.client_uuid === clientUuid);
    if (!nochLokal && erg && erg.gesendet > 0) {
      setRueckmeldung({ art: 'gesendet', text: 'Gespeichert ✓ und gesendet' });
    } else {
      const grund = erg?.fehlerText ?? (!supabase ? 'keine Datenbank eingerichtet' : !navigator.onLine ? 'kein Netz' : 'wird beim nächsten Netz gesendet');
      setRueckmeldung({ art: 'wartet', text: `Auf dem Gerät gespeichert, noch nicht gesendet: ${grund}` });
    }
    setTimeout(() => setRueckmeldung(null), 6000);
    setGewaehlt(null);
    setSuche('');
    setBesteller('');
    setGeplant('');
    setGeplantBis('');
    setMehrereTage(false);
    setNotiz('');
    setTaetigkeit('versetzen');
    setKanal('telefon');
    void ladeListe();
  }

  /**
   * Nachtrag (0063): Auftrag + Nachtrag in einem Schritt auf dem Server (`nachtrag_anlegen`), danach der Link an den
   * Kunden (`nachtrag-senden`). Ohne Netz geht das nicht — der Kunde braucht den Link (bewusst nicht über die
   * Offline-Warteschlange). Scheitert nur der Versand, steht der Auftrag als «noch nicht gesendet» in der Liste.
   */
  async function nachtragAnlegen(gewaehlt: Baustelle) {
    if (!supabase) return;
    const uuid = nachtragUuid ?? crypto.randomUUID();
    setNachtragUuid(uuid);
    const { data: id, error } = await supabase.rpc('nachtrag_anlegen', {
      p_client_uuid: uuid,
      p_baustelle: gewaehlt.id,
      p_besteller: besteller.trim(),
      p_besteller_rolle: null,
      p_kanal: kanal,
      p_taetigkeit: taetigkeit,
      p_geplant: geplant || null,
      p_text: nachtragText.trim(),
      p_email: kundeMail.trim(),
      ...(bisWert ? { p_geplant_bis: bisWert } : {}),
    });
    if (error && bisWert && /nachtrag_anlegen|schema cache/i.test(error.message)) {
      // Datenbank ohne 0069: nicht still auf einen Tag kürzen — sagen und das Bis-Feld wegnehmen
      setBisDa(false); bisMerken(false);
      throw new Error('Die Datenbank kennt mehrere Tage noch nicht (Migration 0069 fehlt) — bitte einen Tag wählen.');
    }
    if (error) throw new Error(/nachtrag_anlegen|schema cache/i.test(error.message) ? 'Die Datenbank kennt den Nachtrag noch nicht (Migration 0063 fehlt).' : error.message);
    const versand = await nachtragSenden(id as string, kundeMail.trim());
    setNachtragUuid(null);
    setGewaehlt(null);
    setSuche('');
    setBesteller('');
    setGeplant('');
    setGeplantBis('');
    setMehrereTage(false);
    setNotiz('');
    setNachtragText('');
    setKundeMail('');
    setKundeMailBeruehrt(false);
    setTaetigkeit('versetzen');
    setKanal('telefon');
    if (versand) {
      setFehler('Nachtrag gespeichert, aber nicht gesendet: ' + versand + ' Unten in der Liste nochmals senden.');
    } else {
      setRueckmeldung({ art: 'gesendet', text: 'Nachtrag gesendet ✓' });
      setTimeout(() => setRueckmeldung(null), 6000);
    }
    void ladeListe();
  }

  /** Link an den Kunden senden (auch «nochmals senden»). Gibt den Fehlertext zurück oder null. */
  async function nachtragSenden(id: string, mail?: string): Promise<string | null> {
    if (!supabase) return 'keine Datenbank eingerichtet';
    const { data, error } = await supabase.functions.invoke('nachtrag-senden', { body: { zusatzauftrag_id: id, ...(mail ? { kunde_email: mail } : {}) } });
    return await funktionsFehlerText(data, error, 'Nicht gesendet');
  }

  // Nochmals senden / anpassen und neu senden (vor der Unterschrift)
  const [neuSenden, setNeuSenden] = useState<{ id: string; text: string; mail: string } | null>(null);
  const [neuSendenFehler, setNeuSendenFehler] = useState('');
  const [sendetNeu, setSendetNeu] = useState<string | null>(null);
  async function nochmalsSenden(a: Auftrag, text?: string, mail?: string) {
    if (!supabase || sendetNeu) return;
    setNeuSendenFehler('');
    setSendetNeu(a.id);
    try {
      if (text !== undefined && text.trim() !== (a.notiz ?? '').trim()) {
        if (!text.trim()) { setNeuSendenFehler('Der Text darf nicht leer sein.'); return; }
        const { error } = await supabase.from('zusatzauftrag').update({ notiz: text.trim() }).eq('id', a.id);
        if (error) { setNeuSendenFehler('Nicht gesendet: ' + error.message); return; }
      }
      const f = await nachtragSenden(a.id, mail?.trim() || undefined);
      if (f) { setNeuSendenFehler(f); return; }
      setNeuSenden(null);
      void ladeListe();
    } finally {
      setSendetNeu(null);
    }
  }

  /** Unterschriebenes PDF öffnen (Signatur-Link, eine Stunde gültig). */
  async function pdfOeffnen(pfad: string) {
    if (!supabase) return;
    // Fenster SOFORT beim Klick öffnen: nach dem await gilt es nicht mehr als Klick, Safari/Handy blockierten es und es
    // passierte nichts (04.12.2026, Amir: «sehe das PDF nicht»). Der Link kommt danach ins schon offene Fenster.
    const fenster = window.open('', '_blank');
    const { data, error } = await supabase.storage.from('anhaenge').createSignedUrl(pfad, 3600);
    if (error || !data?.signedUrl) {
      fenster?.close();
      setFehler('PDF nicht gefunden: ' + (error?.message ?? ''));
      return;
    }
    if (fenster) { fenster.opener = null; fenster.location.href = data.signedUrl; }
    else window.location.assign(data.signedUrl); // Fenster ganz gesperrt (z. B. installierte App): im selben Fenster
  }

  /** Der einzige Handgriff: bestellt, aber es gibt keine Regie — mit Pflichtgrund, wer, wann. */

  async function ohneRegieErledigen(a: Auftrag, grund: string) {
    if (!supabase) return;
    const { error } = await supabase
      .from('zusatzauftrag')
      .update({ status: 'erledigt_ohne_regie', erledigt_grund: grund, erledigt_am: new Date().toISOString(), erledigt_von: userId })
      .eq('id', a.id);
    if (error) {
      setFehler(grund === 'sorba' && /erledigt_grund|check/i.test(error.message)
        ? 'Die Datenbank kennt «erledigt» ohne Regie noch nicht — Migration 0027 fehlt.'
        : 'Konnte nicht abschliessen: ' + error.message);
      return;
    }
    setErledigen(null);
    void ladeListe();
  }

  /** Auftrag löschen (08.10.2026, Amir) — nur ohne Regierapport; hängt einer daran, lehnt die Datenbank ab (Fremdschlüssel). */
  const [loeschFrage, setLoeschFrage] = useState<string | null>(null);
  const [loeschFehler, setLoeschFehler] = useState('');
  async function loeschen(a: Auftrag) {
    if (!supabase) return;
    const { error } = await supabase.from('zusatzauftrag').delete().eq('id', a.id);
    if (error) { setLoeschFehler('Konnte nicht löschen: ' + error.message); return; }
    setLoeschFrage(null);
    setLoeschFehler('');
    void ladeListe();
  }

  /** Versehentlich erledigt → wieder offen; der Stand ergibt sich dann wieder aus den Daten. */
  async function wiederOeffnen(a: Auftrag) {
    if (!supabase) return;
    const { error } = await supabase
      .from('zusatzauftrag')
      .update({ status: 'offen', erledigt_grund: null, erledigt_am: null, erledigt_von: null })
      .eq('id', a.id);
    // Nie still scheitern (T-4, 03.12.2026)
    if (error) setFehler('Konnte nicht wieder öffnen: ' + error.message);
    void ladeListe();
  }

  const heuteIso = isoDatum(new Date());
  const heuteGeplant = offene.filter((a) => imTermin(heuteIso, a.geplant_fuer, a.geplant_bis)).length;
  const ohneMeldung = offene.filter((a) => a.ohne_meldung).length;
  const sichtbar = zeigeErledigte ? erledigte : offene;

  // ── Teile einer Auftragskarte — am Handy/iPad in der Karte, am PC in der aufgeklappten Tabellenzeile (T-26) ─────
  const merkmale = (a: Auftrag) => ({
    n: nachtraege[a.id] as NachtragInfo | undefined,
    offen: a.stand === 'bestellt' || a.stand === 'gemeldet',
    // Nachtrag (0063): vor der Unterschrift ist der Auftrag nicht freigegeben
    vorUnterschrift: a.stand === 'wartet_unterschrift' || a.stand === 'abgelehnt',
    unterschrieben: a.nachtrag_stand === 'unterschrieben',
  });

  /** Woher der Stand kommt (benannte Quelle statt Urteil). */
  const quelle = (a: Auftrag) => {
    const { vorUnterschrift } = merkmale(a);
    return (
      <>
        {a.stand === 'gemeldet' && a.gemeldet_am && (
          <>
            gemeldet am {kurz(ausIso(a.gemeldet_am))}{a.gemeldet_von_team ? ` von ${a.gemeldet_von_team}` : ''} ·{' '}
            {meldungLinks[a.id]
              ? <Link to={meldungLinks[a.id]} className="font-semibold text-steel" title="Meldung ansehen und Regierapport vorrechnen">Meldung ansehen ›</Link>
              : <Link to={`/cockpit?woche=${a.gemeldet_am}&tag=${a.gemeldet_am}`} className="font-semibold text-steel">in der Wochenübersicht ansehen ›</Link>}
          </>
        )}
        {(a.stand === 'im_regierapport' || a.stand === 'beim_kunden' || a.stand === 'bestaetigt') && a.regierapport_id && (
          <Link to={`/regie/${a.regierapport_id}`} className="font-semibold text-steel">Regierapport {a.regierapport_nummer ?? ''} ›</Link>
        )}
        {a.stand === 'bestellt' && normalGemeldet[a.id] && (
          <>
            {normalGemeldet[a.id].team} hat am {kurz(ausIso(normalGemeldet[a.id].datum))} hier gemeldet — ohne Überstunden ·{' '}
            <Link to={normalGemeldet[a.id].link} className="font-semibold text-steel" title="Meldung ansehen: Zusatzarbeit gemacht?">Meldung ansehen ›</Link>
          </>
        )}
        {a.stand === 'bestellt' && !normalGemeldet[a.id] && a.ohne_meldung && (
          <span className="font-semibold text-amber-deep">{istZeitraum(a.geplant_fuer, a.geplant_bis) ? 'Geplante Tage vorbei' : 'Geplanter Tag vorbei'}, noch keine Meldung vom Team — nachfragen?</span>
        )}
        {a.stand === 'bestellt' && !normalGemeldet[a.id] && !a.ohne_meldung && <>wartet auf die Meldung des Teams</>}
        {a.stand === 'erledigt_ohne_regie' && (
          <>{GRUND_LABEL[a.erledigt_grund ?? ''] ?? a.erledigt_grund}{a.erledigt_am ? ` · ${kurz(new Date(a.erledigt_am))}` : ''}</>
        )}
        {vorUnterschrift && <>Erst mit der Unterschrift fürs Team freigegeben</>}
      </>
    );
  };

  const anpassenOeffnen = (a: Auftrag, n: NachtragInfo | undefined) => {
    setNeuSendenFehler('');
    setNeuSenden({ id: a.id, text: a.notiz ?? '', mail: n?.kunde_email ?? a.kunde_email ?? '' });
  };

  /** Die Handgriffe: löschen, (neu) senden, ohne Regie erledigen, abhaken, wieder öffnen. */
  const aktionen = (a: Auftrag) => {
    const { n, offen, vorUnterschrift, unterschrieben } = merkmale(a);
    return (
      <>
        {/* Unterschriebener Nachtrag bleibt als Beleg — kein Löschen (die Datenbank lehnt es auch ab) */}
        {!a.regierapport_id && !unterschrieben && loeschFrage !== a.id && (
          <button type="button" onClick={() => { setLoeschFrage(a.id); setLoeschFehler(''); }} aria-label="Auftrag löschen" title="Auftrag löschen"
            className="grid h-8 w-8 place-items-center rounded-full text-ink3 transition hover:bg-accent-soft hover:text-accent-deep">
            <Trash2 size={15} aria-hidden="true" />
          </button>
        )}
        {vorUnterschrift && neuSenden?.id !== a.id && (
          a.nachtrag_stand === 'entwurf' ? (
            <button type="button" disabled={sendetNeu === a.id} onClick={() => void nochmalsSenden(a)}
              className="rounded-full bg-accent px-3.5 py-1.5 font-semibold text-white shadow-sm transition hover:bg-accent-deep disabled:opacity-60">
              {sendetNeu === a.id ? 'Sendet …' : 'An den Kunden senden'}
            </button>
          ) : (
            <button type="button" onClick={() => anpassenOeffnen(a, n)}
              className={a.stand === 'abgelehnt'
                ? 'rounded-full bg-accent px-3.5 py-1.5 font-semibold text-white shadow-sm transition hover:bg-accent-deep'
                : 'rounded-full px-2.5 py-1.5 font-semibold text-steel transition hover:bg-steel-soft'}>
              {a.stand === 'abgelehnt' ? 'Anpassen und neu senden' : 'nochmals senden …'}
            </button>
          )
        )}
        {(offen || vorUnterschrift) && erledigen !== a.id && neuSenden?.id !== a.id && (
          <button type="button" onClick={() => setErledigen(a.id)} className="rounded-full px-2.5 py-1.5 font-medium text-ink3 transition hover:bg-surface-2 hover:text-ink">{regie ? 'erledigt ohne Regie …' : 'anderer Grund …'}</button>
        )}
        {/* Ohne Regie: abhaken mit einem Klick */}
        {!regie && offen && erledigen !== a.id && (
          <button type="button" onClick={() => void ohneRegieErledigen(a, 'sorba')} className="inline-flex items-center gap-1 rounded-full bg-good px-3.5 py-1.5 font-semibold text-white shadow-sm transition hover:bg-good-deep">
            <Check size={13} strokeWidth={3} aria-hidden="true" />Erledigt
          </button>
        )}
        {a.stand === 'erledigt_ohne_regie' && (
          <button type="button" onClick={() => void wiederOeffnen(a)} className="rounded-full px-2.5 py-1.5 font-semibold text-steel transition hover:bg-steel-soft">wieder öffnen</button>
        )}
      </>
    );
  };

  /** Text und Adresse anpassen, dann neu senden (vor der Unterschrift). */
  const neuSendenBox = (a: Auftrag, rahmen = 'mx-4 mb-3') => neuSenden?.id === a.id && (
    <div className={rahmen + ' space-y-2 rounded-[12px] bg-ground p-3'}>
      <label className="lbl" htmlFor={`neu-text-${a.id}`}>Text für den Kunden</label>
      <textarea id={`neu-text-${a.id}`} value={neuSenden.text} onChange={(e) => setNeuSenden({ ...neuSenden, text: e.target.value })} rows={3} maxLength={1000} className="field resize-none" />
      <label className="lbl" htmlFor={`neu-mail-${a.id}`}>E-Mail des Kunden</label>
      <input id={`neu-mail-${a.id}`} type="email" value={neuSenden.mail} onChange={(e) => setNeuSenden({ ...neuSenden, mail: e.target.value })} className="field" />
      {neuSendenFehler && <p className="text-xs font-semibold text-accent-deep" role="alert">{neuSendenFehler}</p>}
      <div className="flex items-center justify-end gap-2">
        <button type="button" onClick={() => { setNeuSenden(null); setNeuSendenFehler(''); }} className="text-xs font-semibold text-ink3 hover:text-ink">Abbrechen</button>
        <button type="button" disabled={sendetNeu === a.id} onClick={() => void nochmalsSenden(a, neuSenden.text, neuSenden.mail)}
          className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-accent-deep disabled:opacity-60">
          {sendetNeu === a.id ? 'Sendet …' : 'Neu senden'}
        </button>
      </div>
    </div>
  );

  /** Grund wählen: erledigt ohne Regie / anderer Grund. */
  const erledigenBox = (a: Auftrag, rahmen = 'mx-4 mb-3') => erledigen === a.id && (
    <div className={rahmen + ' space-y-2 rounded-[12px] bg-ground p-3'}>
      <p className="text-xs font-semibold">{regie ? 'Warum gibt es keine Regie?' : 'Warum fällt der Auftrag weg?'}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {GRUENDE.map(([code, text]) => (
          <button key={code} type="button" onClick={() => void ohneRegieErledigen(a, code)} className="chip text-xs">{text}</button>
        ))}
      </div>
      <button type="button" onClick={() => setErledigen(null)} className="text-xs text-ink3">Abbrechen</button>
    </div>
  );

  /** Rückfrage vor dem Löschen. */
  const loeschLeiste = (a: Auftrag, rahmen = 'border-t border-accent/30') => loeschFrage === a.id && (
    <div className={rahmen + ' flex flex-wrap items-center justify-between gap-2 bg-accent-soft px-4 py-2.5 text-xs'}>
      <span className="font-semibold text-accent-deep">{loeschFehler || 'Diesen Auftrag löschen? Das lässt sich nicht rückgängig machen.'}</span>
      <span className="flex items-center gap-2">
        <button type="button" onClick={() => { setLoeschFrage(null); setLoeschFehler(''); }} className="font-semibold text-ink3 hover:text-ink">Abbrechen</button>
        <button type="button" onClick={() => void loeschen(a)} className="rounded-full bg-accent px-3.5 py-1.5 font-semibold text-white shadow-sm hover:bg-accent-deep">Löschen</button>
      </span>
    </div>
  );

  /** «Unterschrieben von … · Zeit · PDF ›» */
  const unterschriftZeile = (a: Auftrag) => {
    const { n, unterschrieben } = merkmale(a);
    return unterschrieben && n?.unterschrieben_am && (
      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-good-deep">
        <span><Check size={13} strokeWidth={3} className="-mt-0.5 mr-1 inline" aria-hidden="true" />Unterschrieben von <strong className="font-semibold">{n.unterschrieben_von}</strong> · {zeitCh(n.unterschrieben_am)} Uhr</span>
        {n.pdf_pfad && <button type="button" onClick={() => void pdfOeffnen(n.pdf_pfad as string)} className="font-semibold text-steel">PDF ›</button>}
      </p>
    );
  };

  // PC-Ansicht (T-26, E-26): «Weiter ›» aufgeklappt und die offene Tabellenzeile hier halten statt in ZusatzauftragPc —
  // fällt die Breite kurz unter 1024 px (Zoom, Fenster einrasten), überstehen sie den Wechsel Handy ↔ PC.
  const [pcAufgeklappt, setPcAufgeklappt] = useState(false);
  const [pcOffenId, setPcOffenId] = useState<string | null>(null);
  // Aus dem Posteingang (?auftrag=…): die Zeile gleich aufgeklappt zeigen; «Anpassen und neu senden» braucht sie auch
  useEffect(() => { if (hervor) setPcOffenId(hervor); }, [hervor]);
  const neuSendenId = neuSenden?.id ?? null;
  useEffect(() => { if (neuSendenId) setPcOffenId(neuSendenId); }, [neuSendenId]);

  if (breit) {
    return (
      <Shell zurueck breitAbPc>
        <ZusatzauftragPc
          regie={regie} mitNachtrag={mitNachtrag} nachtragJetzt={nachtragJetzt}
          formular={{
            suche, setSuche, treffer, gewaehlt, setGewaehlt, besteller, setBesteller, kanal, setKanal, taetigkeit, setTaetigkeit,
            geplant, setGeplant, geplantBis, setGeplantBis, mehrereTage, setMehrereTage, bisDa, notiz, setNotiz, alsNachtrag, setAlsNachtrag, nachtragText, setNachtragText, kundeMail, setKundeMail,
            setKundeMailBeruehrt, mailVorschlaege, fehler, setFehler, rueckmeldung, speichert, speichern,
            aufgeklappt: pcAufgeklappt, setAufgeklappt: setPcAufgeklappt,
          }}
          liste={{
            offene, erledigte, lokal, baustellen, zeigeErledigte, setZeigeErledigte, listeFehler, nachtraege, heuteIso, hervor,
            anpassenOeffnen, pdfOeffnen, ohneRegieErledigen, normalGemeldet, meldungenGeladen, offenId: pcOffenId, setOffenId: setPcOffenId,
          }}
          teile={{ merkmale, quelle, aktionen, neuSendenBox, erledigenBox, loeschLeiste, unterschriftZeile }}
        />
      </Shell>
    );
  }

  return (
    <Shell zurueck>
      <div className="space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="lbl mb-0.5">Tagesgeschäft</p>
            <h1 className="font-display text-2xl font-semibold">Zusatzaufträge</h1>
            <p className="mt-1 text-sm text-ink3">Was der Kunde zusätzlich bestellt — erfassen, solange er noch am Telefon ist.{regie ? '' : ' Den Rapport schreibst du wie gewohnt in SORBA.'}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <KennzahlPille wert={String(offene.length + lokal.length)} text="offen" icon={ClipboardList} />
            <KennzahlPille wert={String(heuteGeplant)} text="heute geplant" icon={CalendarCheck} farbe="blau" />
            {ohneMeldung > 0 && <KennzahlPille wert={String(ohneMeldung)} text="ohne Meldung" icon={TriangleAlert} farbe="gelb" />}
          </div>
        </header>

        <div className="space-y-6">
          {/* ── Neuer Auftrag ─────────────────────────────────────────────── */}
          <section className="card p-5 lg:p-7">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-accent text-white shadow-[0_4px_10px_-4px_rgb(224_48_30/0.6)]">
                <ClipboardPlus size={19} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <span>
                <span className="block font-display text-lg font-semibold">Neuer Auftrag</span>
                <span className="block text-xs text-ink3">{nachtragJetzt ? 'Der Kunde unterschreibt vor der Arbeit' : 'Vier Angaben, zwanzig Sekunden'}</span>
              </span>
            </div>

            <div className="mt-5 grid gap-x-8 gap-y-5 lg:grid-cols-2">
            <div className="space-y-5">
            <Schritt nr={1} titel="Baustelle">
              {gewaehlt ? (
                <button
                  type="button"
                  onClick={() => { setGewaehlt(null); setSuche(''); }}
                  className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-accent/40 bg-gradient-to-br from-white to-accent-soft px-3.5 py-3 text-left"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-display text-[15px] font-semibold">{gewaehlt.bezeichnung}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-ink3"><span className="knr">{gewaehlt.konto_nr}</span>{gewaehlt.kunde?.name}</span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-steel">ändern</span>
                </button>
              ) : (
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
                  <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Strasse, Name oder Kontonummer …" className="field pl-10" />
                  {treffer.length > 0 && (
                    <div className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-[14px] border border-line bg-white shadow-[0_16px_40px_-12px_rgb(17_17_19/0.25)]">
                      {treffer.map((b) => (
                        <button key={b.id} type="button" onClick={() => setGewaehlt(b)} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-ground">
                          <span className="knr">{b.konto_nr}</span>
                          <span className="truncate font-medium">{b.bezeichnung}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </Schritt>

            <Schritt nr={2} titel="Wer verlangt es?">
              {gewaehlt?.kunde?.ansprechperson && (
                <button
                  type="button"
                  onClick={() => setBesteller(gewaehlt.kunde?.ansprechperson ?? '')}
                  className={'chip mb-2 rounded-full px-3 py-1 text-xs font-semibold ' + (besteller.trim() === gewaehlt.kunde.ansprechperson.trim() ? 'chip-on' : '')}
                  title={gewaehlt.kunde.email ?? undefined}
                >
                  Bauleitung: {gewaehlt.kunde.ansprechperson}
                </button>
              )}
              <input id="besteller" value={besteller} onChange={(e) => setBesteller(e.target.value)} placeholder="z. B. M. Huber, Bauleitung" className="field" />
              <div className="mt-2 grid grid-cols-3 gap-1.5 rounded-[14px] bg-surface-2 p-1" role="group" aria-label="Wie bestellt">
                {KANAELE.map(([wert, label]) => {
                  const Icon = KANAL_ICON[wert];
                  const an = kanal === wert;
                  return (
                    <button key={wert} type="button" onClick={() => setKanal(wert)} aria-pressed={an}
                      className={'flex items-center justify-center gap-1.5 rounded-[11px] py-2 text-xs font-semibold transition ' + (an ? 'bg-white text-ink shadow-[0_1px_2px_rgb(17_17_19/0.08),0_4px_10px_-6px_rgb(17_17_19/0.3)]' : 'text-ink3 hover:text-ink')}>
                      <Icon size={14} aria-hidden="true" />{label}
                    </button>
                  );
                })}
              </div>
            </Schritt>
            </div>

            <div className="space-y-5">
            <Schritt nr={3} titel="Was ist zu tun?">
              <div className="grid grid-cols-3 gap-2">
                {TAETIGKEITEN.map(([wert, label]) => {
                  const Icon = TAETIGKEIT_ICON[wert] ?? Ellipsis;
                  const an = taetigkeit === wert;
                  return (
                    <button key={wert} type="button" onClick={() => setTaetigkeit(wert)} aria-pressed={an}
                      className={'chip flex flex-col items-center gap-1.5 py-3 text-xs font-semibold ' + (an ? 'chip-on' : '')}>
                      <Icon size={18} strokeWidth={2} className={an ? 'text-accent' : 'text-ink3'} aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </Schritt>

            <Schritt nr={4} titel="Wann?">
              <TerminWahl von={geplant} bis={geplantBis} aendernVon={(t) => { setGeplant(t); setFehler(''); }} aendernBis={(t) => { setGeplantBis(t); setFehler(''); }}
                mehrere={mehrereTage} setMehrere={setMehrereTage} mitBis={bisDa}
                label={nachtragJetzt ? 'Gewünschter Termin (freiwillig)' : 'Geplant für'}
                daneben={nachtragJetzt ? undefined : <input value={notiz} onChange={(e) => setNotiz(e.target.value)} placeholder="Notiz (freiwillig)" className="field" aria-label="Notiz (optional)" />} />
            </Schritt>

            {/* Nachtrag (0063): der Kunde unterschreibt, bevor gearbeitet wird — kein Preis */}
            {mitNachtrag && (
              <Schritt nr={5} titel="Unterschrift vom Kunden">
                <div className="grid grid-cols-2 gap-1.5 rounded-[14px] bg-surface-2 p-1" role="group" aria-label="Unterschrift vom Kunden">
                  {([[true, 'Ja, vor der Arbeit'], [false, 'Nein, nur erfassen']] as const).map(([wert, label]) => {
                    const an = alsNachtrag === wert;
                    return (
                      <button key={label} type="button" onClick={() => { setAlsNachtrag(wert); setFehler(''); }} aria-pressed={an}
                        className={'rounded-[11px] py-2 text-xs font-semibold transition ' + (an ? 'bg-white text-ink shadow-[0_1px_2px_rgb(17_17_19/0.08),0_4px_10px_-6px_rgb(17_17_19/0.3)]' : 'text-ink3 hover:text-ink')}>
                        {label}
                      </button>
                    );
                  })}
                </div>
                {alsNachtrag && (
                  <div className="mt-3 space-y-3">
                    <div>
                      <label className="lbl" htmlFor="nachtrag-text">Was genau? Das liest und unterschreibt der Kunde</label>
                      <textarea id="nachtrag-text" value={nachtragText} onChange={(e) => { setNachtragText(e.target.value); setFehler(''); }} rows={3} maxLength={1000}
                        placeholder="z. B. Konsole Ostseite für den Dachdecker, 3 Felder" className="field resize-none" />
                    </div>
                    <div>
                      <label className="lbl" htmlFor="nachtrag-mail">E-Mail des Kunden</label>
                      {mailVorschlaege.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {mailVorschlaege.map((m) => (
                            <button key={m} type="button" onClick={() => { setKundeMail(m); setKundeMailBeruehrt(true); setFehler(''); }}
                              className={'chip rounded-full px-3 py-1 text-xs font-semibold ' + (kundeMail.trim().toLowerCase() === m ? 'chip-on' : '')}>
                              {m}
                            </button>
                          ))}
                        </div>
                      )}
                      <input id="nachtrag-mail" type="email" inputMode="email" autoComplete="off" value={kundeMail}
                        onChange={(e) => { setKundeMail(e.target.value); setKundeMailBeruehrt(true); setFehler(''); }}
                        placeholder="bauleitung@kunde.ch" className="field" />
                      <p className="mt-1 text-[11px] text-ink3">Dorthin geht der Link. Erst mit der Unterschrift ist der Auftrag fürs Team freigegeben.</p>
                    </div>
                  </div>
                )}
              </Schritt>
            )}

            </div>
            </div>

            <div className="mt-6 flex flex-col-reverse gap-3 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
              <p className="flex items-center gap-1.5 text-xs text-ink3">
                {nachtragJetzt
                  ? <><FileSignature size={13} aria-hidden="true" />Der Kunde bekommt einen Link und unterschreibt am Handy oder Computer.</>
                  : <><CloudOff size={13} aria-hidden="true" />Ohne Netz wird lokal gespeichert und gesendet, sobald Empfang da ist.</>}
              </p>
              <div className="flex flex-col gap-2 sm:items-end">
                {fehler && <p className="text-sm font-semibold text-accent-deep">{fehler}</p>}
                {rueckmeldung?.art === 'wartet' && (
                  <p role="status" className="rounded-[12px] bg-amber-soft px-3 py-2 text-sm font-semibold text-amber-deep">{rueckmeldung.text}</p>
                )}
                <button type="button" onClick={() => void speichern()} disabled={speichert} className={'cta disabled:opacity-60 sm:w-auto sm:px-10 ' + (rueckmeldung?.art === 'gesendet' ? 'cta-good' : '')}>
                  {speichert ? (nachtragJetzt ? 'Sendet …' : 'Speichert …') : rueckmeldung?.art === 'gesendet' ? rueckmeldung.text : nachtragJetzt ? 'Nachtrag senden' : 'Auftrag speichern'}
                </button>
              </div>
            </div>
          </section>

          {/* ── Aufträge ──────────────────────────────────────────────────── */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex schiene" role="group" aria-label="Auswahl">
                {([[false, `Offen · ${offene.length + lokal.length}`], [true, `Erledigt · ${erledigte.length}`]] as const).map(([erl, label]) => (
                  <button key={label} type="button" onClick={() => setZeigeErledigte(erl)} aria-pressed={zeigeErledigte === erl}
                    className={'rounded-full px-3.5 py-1.5 text-xs font-semibold transition ' + (zeigeErledigte === erl ? 'schiene-an' : '')}>
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink3">{regie ? 'Der Stand ergibt sich aus Meldung und Regierapport.' : 'Abhaken, sobald die Arbeit gemacht und in SORBA rapportiert ist.'}</p>
            </div>

            {listeFehler && <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">{listeFehler}</p>}
            {zeigeErledigte && erledigte.length >= ERLEDIGT_ANZAHL && <p className="text-xs text-ink3">Die letzten {ERLEDIGT_ANZAHL} erledigten Aufträge.</p>}

            <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
            {!zeigeErledigte && lokal.map((e) => {
              const p = e.payload as LokalPayload;
              const b = baustellen.find((x) => x.id === p.baustelle_id);
              return (
                <div key={e.client_uuid} className="rounded-[18px] border border-dashed border-amber/50 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-[15px] font-semibold">{b?.bezeichnung ?? b?.konto_nr ?? 'Baustelle'}</span>
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-deep"><CloudOff size={13} aria-hidden="true" />wartet auf Netz</span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink2">
                    {b && <span className="knr">{b.konto_nr}</span>}
                    <span>{TAETIGKEIT_LABEL[p.taetigkeit ?? ''] ?? p.taetigkeit ?? '—'}</span>
                    <span className="text-ink3">·</span>
                    <span>{p.besteller_name ?? '—'}</span>
                  </p>
                </div>
              );
            })}

            {sichtbar.length === 0 && (zeigeErledigte || lokal.length === 0) && (
              <div className="card text-sm text-ink3 lg:col-span-2">
                {zeigeErledigte ? 'Noch nichts erledigt.' : erledigte.length > 0 ? 'Nichts offen — alles im Regierapport oder beim Kunden.' : 'Noch keine — der nächste Kundenanruf landet hier.'}
              </div>
            )}

            {sichtbar.map((a) => {
              const KanalIcon = KANAL_ICON[a.kanal] ?? Phone;
              const { n, vorUnterschrift } = merkmale(a);
              const standText = a.stand === 'wartet_unterschrift' && a.nachtrag_stand === 'entwurf' ? 'noch nicht gesendet'
                : !regie && a.stand === 'erledigt_ohne_regie' ? 'erledigt' : (STAND_LABEL[a.stand] ?? a.stand);
              return (
                <article key={a.id} id={`auftrag-${a.id}`} className={'overflow-hidden rounded-[18px] border bg-white shadow-[0_1px_2px_rgb(17_17_19/0.04),0_10px_28px_-18px_rgb(17_17_19/0.28)] ' + (a.ohne_meldung || a.stand === 'abgelehnt' ? 'border-amber/50' : 'border-ink/[0.06]') + (hervor === a.id ? ' ring-2 ring-steel/50' : '')}>
                  <div className="flex gap-4 p-4">
                    <DatumKachel iso={a.geplant_fuer} heuteIso={heuteIso} warn={a.ohne_meldung} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="min-w-0 truncate font-display text-[15px] font-semibold">{a.baustelle_bezeichnung ?? a.konto_nr}</h3>
                        <span className={'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ' + (STAND_STIL[a.stand] ?? 'bg-ground text-ink3')}>
                          <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
                          {standText}
                        </span>
                      </div>
                      <p className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink2">
                        <span className="knr">{a.konto_nr}</span>
                        <span className="font-semibold text-ink">{TAETIGKEIT_LABEL[a.taetigkeit] ?? a.taetigkeit}</span>
                        <span className="inline-flex items-center gap-1"><KanalIcon size={12} className="text-ink3" aria-hidden="true" />{a.besteller_name}</span>
                        {istZeitraum(a.geplant_fuer, a.geplant_bis) && (
                          <span className="inline-flex items-center gap-1 font-semibold text-ink"><CalendarRange size={12} className="text-ink3" aria-hidden="true" />{terminText(a.geplant_fuer, a.geplant_bis)}</span>
                        )}
                        {a.notiz && !a.nachtrag_stand && <span className="text-ink3">«{a.notiz}»</span>}
                        {a.nachtrag_stand && (
                          <span className="inline-flex items-center gap-1 font-semibold text-steel"><FileSignature size={12} aria-hidden="true" />Nachtrag</span>
                        )}
                      </p>
                      {a.notiz && a.nachtrag_stand && <p className="mt-1.5 whitespace-pre-line text-[13px] leading-snug text-ink2">{a.notiz}</p>}
                      {/* Ohne Regie ist der Auftrag eine Notiz — kein Fortschritt über Rapport und Kunde */}
                      {regie && a.stand !== 'erledigt_ohne_regie' && !vorUnterschrift && <Fortschritt stand={a.stand} />}
                      {vorUnterschrift && <NachtragStand a={a} n={n} />}
                      {unterschriftZeile(a)}
                    </div>
                  </div>

                  {neuSendenBox(a)}
                  {erledigenBox(a)}

                  {/* Fusszeile: woher der Stand kommt (benannte Quelle statt Urteil) und der eine Handgriff */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line bg-surface-2/40 px-4 py-2.5 text-xs">
                    <span className="min-w-0 text-ink3">{quelle(a)}</span>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">{aktionen(a)}</span>
                  </div>
                  {loeschLeiste(a)}
                </article>
              );
            })}
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}

export const KANAL_ICON: Record<string, LucideIcon> = { telefon: Phone, mail: Mail, vor_ort: MapPin };
export const TAETIGKEIT_ICON: Record<string, LucideIcon> = {
  versetzen: MoveHorizontal, ergaenzen: SquarePlus, reparieren: Wrench, teilabbau: SquareMinus, reinigen: Sparkles, anderes: Ellipsis,
};

/** Wo der Nachtrag steht, solange der Kunde nicht unterschrieben hat (0063). */
export function NachtragStand({ a, n }: { a: Auftrag; n: NachtragInfo | undefined }) {
  if (a.stand === 'abgelehnt') {
    return (
      <div className="mt-2.5 rounded-[12px] bg-amber-soft px-3 py-2 text-xs text-amber-deep">
        <p className="font-semibold">Kunde: «Nicht so — bitte melden»{n?.abgelehnt_am ? ` · ${zeitCh(n.abgelehnt_am)} Uhr` : ''}</p>
        {n?.ablehnung_text && <p className="mt-0.5 whitespace-pre-line">«{n.ablehnung_text}»</p>}
        <p className="mt-0.5">Kunde anrufen, Text anpassen und neu senden.</p>
      </div>
    );
  }
  if (a.nachtrag_stand === 'entwurf' || !n?.versendet_am) {
    return <p className="mt-2.5 text-xs text-ink3">Noch nicht an den Kunden gesendet.</p>;
  }
  return (
    <p className="mt-2.5 text-xs text-ink2">
      Gesendet {zeitCh(n.versendet_am)} Uhr{n.kunde_email ? ` an ${n.kunde_email}` : ''} ·{' '}
      {n.angesehen_am ? <>vom Kunden geöffnet {zeitCh(n.angesehen_am)} Uhr</> : <span className="text-ink3">noch nicht geöffnet</span>}
    </p>
  );
}

/** Nummerierter Formularschritt. */
function Schritt({ nr, titel, children }: { nr: number; titel: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-ink">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{nr}</span>
        {titel}
      </p>
      {children}
    </div>
  );
}

/** Geplanter Tag als kleines Kalenderblatt — heute rot, verpasst bernstein, ohne Datum ein Strich. */
function DatumKachel({ iso, heuteIso, warn }: { iso: string | null; heuteIso: string; warn: boolean }) {
  if (!iso) {
    return <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[14px] bg-surface-2 text-xs text-ink3" aria-label="ohne Datum">—</span>;
  }
  const d = ausIso(iso);
  const tage = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  const heute = iso === heuteIso;
  const stil = warn ? 'bg-amber-soft text-amber-deep ring-amber/40' : heute ? 'bg-accent-soft text-accent-deep ring-accent/30' : 'bg-white text-ink ring-ink/10';
  return (
    <span className={'flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[14px] ring-1 ' + stil}>
      <span className="text-[10px] font-semibold uppercase tracking-wide opacity-80">{heute ? 'heute' : tage[d.getDay()]}</span>
      <span className="font-display text-[17px] font-semibold leading-tight tabular-nums">{d.getDate()}.{d.getMonth() + 1}.</span>
    </span>
  );
}

const STUFEN: { stand: Auftrag['stand']; label: string }[] = [
  { stand: 'bestellt', label: 'Bestellt' },
  { stand: 'gemeldet', label: 'Gemeldet' },
  { stand: 'im_regierapport', label: 'Rapport' },
  { stand: 'beim_kunden', label: 'Kunde' },
  { stand: 'bestaetigt', label: 'Bestätigt' },
];

/** Wo der Auftrag steht — fünf Stufen, die erreichten ausgefüllt. */
export function Fortschritt({ stand, stufen = STUFEN }: { stand: Auftrag['stand']; stufen?: typeof STUFEN }) {
  const erreicht = stufen.findIndex((s) => s.stand === stand);
  const fertig = erreicht === stufen.length - 1;
  return (
    <ol className="mt-3 flex items-center gap-1" aria-label={`Stand: ${STAND_LABEL[stand]}`}>
      {stufen.map((s, i) => (
        <li key={s.stand} className="flex min-w-0 flex-1 flex-col gap-1">
          <span className={'h-1.5 rounded-full ' + (i <= erreicht ? (fertig ? 'bg-good' : 'bg-steel') : 'bg-ink/10')} />
          <span className={'truncate text-[10px] ' + (i === erreicht ? 'font-semibold text-ink' : 'text-ink3')}>{s.label}</span>
        </li>
      ))}
    </ol>
  );
}
