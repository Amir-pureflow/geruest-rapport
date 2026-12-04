/**
 * Posteingang (Migration 0051, 24.10.2026 — Caturix-Analyse Schritt 4): eine Glocke für das, was jemand wissen muss,
 * ohne danach zu suchen. Geschrieben wird nur von der Datenbank (Auslöser); die App liest, zeigt und setzt «gelesen».
 *
 *   Teamgerät / Chefmonteur: Plan für heute oder den nächsten Arbeitstag geändert, Leute dazu oder weg, jemand fehlt,
 *     Stunden vom Büro korrigiert.
 *   Monteur mit eigenem Zugang: in einem anderen Team eingeteilt, eigene Stunden korrigiert.
 *   Büro: Rückfrage des Kunden, Regierapport bestätigt, Frist abgelaufen, Meldung mit Abweichung, «fehlt» vom Team (0053),
 *   Nachtrag vom Kunden unterschrieben oder «Nicht so» (0063).
 *   Büro und Team: neue Nachricht im Baustellen-Chat (0066, gebündelt je Baustelle — «3 neue Nachrichten»).
 *
 * Die Bündel tragen den Stand vorher und nachher (`inhalt.posten`); den Satz dazu baut `eintragText()` hier — so
 * bleibt die Sprache in der App und die Datenbank speichert nur Daten. Ohne Netz zeigt die Glocke den letzten Stand
 * (Vorrat). Fehlt die Tabelle (0051 nicht eingespielt), gibt es keine Glocke.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { supabase } from './supabase';
import { vorratLesen, vorratSchreiben } from './vorrat';
import { addTage, ausIso, iso, kurz, montag, stunden } from './datum';
import { artText } from './abwesenheit';
import { uhrzeit } from './zeiten';
import { festeAnsicht, seitenFuer, type Ansicht } from './ansicht';
import { useAuffrischen } from './auffrischen';
import { TAETIGKEIT_LABEL } from './zusatzauftrag';

export type PostArt = 'plan' | 'korrektur' | 'rueckfrage' | 'bestaetigt' | 'frist' | 'abweichung' | 'fehlt' | 'nachtrag' | 'chat';

/** Ein Posten eines Bündels: Stand vor der ersten Änderung und jetzt (null = gab es nicht / gibt es nicht mehr). */
export interface Posten {
  titel?: string | null;
  vorher: unknown;
  nachher: unknown;
  zeit?: string;
}

export interface Eintrag {
  id: string;
  an: 'buero' | 'team' | 'person';
  team_id: string | null;
  mitarbeiter_id: string | null;
  art: PostArt;
  tag: string | null;
  bezug_id: string | null;
  inhalt: Record<string, unknown>;
  erstellt_am: string;
  geaendert_am: string;
  erledigt_am: string | null;
  /** wer «Als erledigt markieren» gedrückt hat (0068); null = von der Datenbank erledigt (bestätigt, neu gesendet …) */
  erledigt_von?: string | null;
  /** von diesem Zugang gelesen */
  gelesen: boolean;
}

export interface EintragText {
  titel: string;
  zeilen: string[];
  /** wohin ein Tipp führt */
  ziel: string;
}

// ── Texte ────────────────────────────────────────────────────────────────────────────────────

const TAGE_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const TAGE_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** «heute», «morgen», sonst «Montag 26.10.» */
export function tagWort(tag: string, heuteIso: string): string {
  if (tag === heuteIso) return 'heute';
  if (tag === iso(addTage(ausIso(heuteIso), 1))) return 'morgen';
  const d = ausIso(tag);
  return `${TAGE_LANG[d.getDay()]} ${kurz(d)}`;
}

const tagKurz = (tag: string) => { const d = ausIso(tag); return `${TAGE_KURZ[d.getDay()]} ${kurz(d)}`; };

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === 'object' ? (x as Record<string, unknown>) : null);
const text = (x: unknown): string | null => (typeof x === 'string' && x.trim() ? x.trim() : null);
const zahl = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

function postenVon(e: Eintrag): [string, Posten][] {
  const p = obj(e.inhalt.posten);
  if (!p) return [];
  return Object.entries(p)
    .map(([k, v]) => [k, (obj(v) ?? { vorher: null, nachher: null }) as unknown as Posten] as [string, Posten])
    .sort((a, b) => (a[1].zeit ?? '').localeCompare(b[1].zeit ?? ''));
}

const TREFFPUNKT: Record<string, string> = { werkhof: 'Werkhof', baustelle: 'auf der Baustelle' };
const treffpunkt = (x: unknown) => TREFFPUNKT[String(x)] ?? 'auf der Baustelle';

/** Was sich an einem Einsatz geändert hat (Baustelle gleich, Beginn/Treffpunkt/Hinweis anders). */
function einsatzAenderungen(vor: Record<string, unknown>, nach: Record<string, unknown>): string[] {
  const z: string[] = [];
  const bv = zahl(vor.beginn), bn = zahl(nach.beginn);
  if (bv !== bn) z.push(bn === null ? 'Beginn wieder wie immer' : `Beginn ${uhrzeit(bn)}` + (bv === null ? '' : ` statt ${uhrzeit(bv)}`));
  if ((vor.treffpunkt ?? null) !== (nach.treffpunkt ?? null)) z.push(`Treffpunkt ${treffpunkt(nach.treffpunkt)}` + (vor.treffpunkt ? ` statt ${treffpunkt(vor.treffpunkt)}` : ''));
  const hv = text(vor.hinweis), hn = text(nach.hinweis);
  if (hv !== hn) z.push(hn ? `Hinweis: «${hn}»` : 'Hinweis entfernt');
  return z;
}

/** Zusatz zu einer neuen Baustelle: ab wann und wo man sich trifft, wenn gesetzt. */
function einsatzDetails(n: Record<string, unknown>): string {
  const t: string[] = [];
  const b = zahl(n.beginn);
  if (b !== null) t.push(`ab ${uhrzeit(b)}`);
  if (n.treffpunkt === 'werkhof') t.push('Treffpunkt Werkhof');
  return t.length ? ` (${t.join(', ')})` : '';
}

function personZeile(name: string, vor: Record<string, unknown> | null, nach: Record<string, unknown> | null): string | null {
  const sv = vor?.s, sn = nach?.s;
  if (sn === 'abwesend') return `${name} fehlt (${artText(String(nach?.art ?? '')).toLowerCase()})`;
  if (sn === 'weg') return `${name} ist bei ${text(nach?.nach) ?? 'einem anderen Team'}`;
  if (sn === 'da' && sv === 'abwesend') return `${name} ist doch da`;
  if (sn === 'da' && sv === 'weg') return `${name} ist wieder bei euch`;
  if (sn === 'da') return `${name} kommt dazu`;
  if (sn === 'nicht') return `${name} ist nicht mehr eingeteilt`;
  return null;
}

function planZeilen(e: Eintrag): string[] {
  const posten = postenVon(e);
  const baustellen = posten.filter(([k]) => k.startsWith('b:'));
  // Baustellen nach Beginnzeit (ohne Zeit = am Morgen), nicht «Neu» vor «geändert» (23.11.2026: 13:00 stand vor 7:00)
  const gruppen: { zeit: number; zeilen: string[] }[] = [];
  const zeitVon = (p: Posten) => zahl((obj(p.nachher) ?? obj(p.vorher))?.beginn) ?? 0;
  const weg = baustellen.filter(([, p]) => obj(p.vorher) && !obj(p.nachher));
  const neu = baustellen.filter(([, p]) => !obj(p.vorher) && obj(p.nachher));
  const name = (p: Posten) => text(obj(p.nachher)?.baustelle) ?? text(obj(p.vorher)?.baustelle) ?? text(p.titel) ?? 'Baustelle';
  if (weg.length === 1 && neu.length === 1) {
    gruppen.push({ zeit: zeitVon(neu[0][1]), zeilen: [`${name(neu[0][1])} statt ${name(weg[0][1])}${einsatzDetails(obj(neu[0][1].nachher)!)}`] });
  } else {
    for (const [, p] of neu) gruppen.push({ zeit: zeitVon(p), zeilen: [`Neu: ${name(p)}${einsatzDetails(obj(p.nachher)!)}`] });
    for (const [, p] of weg) gruppen.push({ zeit: zeitVon(p), zeilen: [`Fällt weg: ${name(p)}`] });
  }
  const geaendert = baustellen.filter(([, p]) => obj(p.vorher) && obj(p.nachher));
  for (const [, p] of geaendert) {
    const aenderungen = einsatzAenderungen(obj(p.vorher)!, obj(p.nachher)!);
    // Mehrere Baustellen im Bündel: sagen, welche gemeint ist
    const vor = baustellen.length > 1 ? `${name(p)}: ` : '';
    gruppen.push({ zeit: zeitVon(p), zeilen: aenderungen.map((a) => vor + a) });
  }
  // sort ist stabil: bei gleicher Zeit bleibt Neu → Fällt weg → geändert
  const z: string[] = gruppen.sort((x, y) => x.zeit - y.zeit).flatMap((g) => g.zeilen);
  for (const [k, p] of posten) {
    if (!k.startsWith('m:')) continue;
    const s = personZeile(text(p.titel) ?? 'Jemand', obj(p.vorher), obj(p.nachher));
    if (s) z.push(s);
  }
  return z;
}

const FELD: Record<string, string> = { normal_min: 'Normal', ueber_min: 'Überstunden', zeiten: 'Zeiten' };

function korrekturZeilen(e: Eintrag): string[] {
  const z: string[] = [];
  for (const [feld, p] of postenVon(e)) {
    const alt = text(p.vorher), neu = text(p.nachher);
    if (feld === 'normal_min' || feld === 'ueber_min') {
      const h = (s: string | null) => (s !== null && /^-?\d+$/.test(s) ? `${stunden(Number(s))} h` : s ?? '—');
      z.push(`${FELD[feld]} ${h(alt)} → ${h(neu)}`);
    } else {
      z.push(`${FELD[feld] ?? feld} ${alt ?? '—'} → ${neu ?? '—'}`);
    }
  }
  const grund = text(e.inhalt.grund);
  if (grund) z.push(`Grund: ${grund}`);
  return z;
}

const ABWEICHUNG: Record<string, string> = { zusaetzlich: 'Zusatzarbeit', warten: 'Warten müssen', kaputt: 'Etwas kaputt', laenger: 'Länger gearbeitet' };
const GEWOLLT: Record<string, string> = { kunde: 'vom Kunden gewollt', chef: 'vom Chefmonteur entschieden', niemand: 'niemand hat es verlangt' };

/** Titel, Zeilen und Ziel eines Eintrags — die ganze Sprache des Posteingangs an einer Stelle (getestet). */
export function eintragText(e: Eintrag, heuteIso: string): EintragText {
  const i = e.inhalt;
  const nummer = text(i.nummer) ?? 'Regierapport';
  const baustelle = text(i.baustelle);
  const regie = e.bezug_id ? `/regie/${e.bezug_id}` : '/regie';
  switch (e.art) {
    case 'plan': {
      const tag = e.tag ? tagWort(e.tag, heuteIso) : '';
      if (e.an === 'person') {
        const p = postenVon(e).find(([k]) => k === 'team')?.[1];
        const vor = obj(p?.vorher), nach = obj(p?.nachher);
        const zeile = nach
          ? `Du bist bei ${text(nach.team) ?? 'einem anderen Team'}${text(nach.baustelle) ? ` · ${text(nach.baustelle)}` : ''}` + (vor && text(vor.team) !== text(nach.team) ? ` (statt ${text(vor.team)})` : '')
          : 'Du bist in keinem Team eingeteilt';
        return { titel: `Einteilung für ${tag} geändert`, zeilen: [zeile], ziel: '/' };
      }
      return { titel: `Plan für ${tag} geändert`, zeilen: planZeilen(e), ziel: '/' };
    }
    case 'korrektur': {
      const wann = e.tag ? tagKurz(e.tag) : '';
      const titel = e.an === 'person' ? `Deine Stunden vom ${wann} korrigiert` : `Stunden korrigiert: ${text(i.name) ?? 'Jemand'}, ${wann}`;
      return { titel, zeilen: korrekturZeilen(e), ziel: '/' };
    }
    case 'rueckfrage': {
      const z = [baustelle, text(i.kommentar) ? `«${text(i.kommentar)}»` : null, text(i.von) ? `von ${text(i.von)}` : null];
      return { titel: `Rückfrage zu ${nummer}`, zeilen: z.filter((x): x is string => !!x), ziel: regie };
    }
    case 'bestaetigt': {
      const z = [baustelle, text(i.von) ? `von ${text(i.von)}` : null];
      return { titel: `${nummer} bestätigt`, zeilen: z.filter((x): x is string => !!x), ziel: regie };
    }
    case 'frist': {
      const frist = text(i.frist_bis);
      // Erledigt (bestätigt oder von Hand): «noch nicht bestätigt» wäre dann vielleicht falsch — nur die Frist
      const z = e.erledigt_am
        ? [baustelle, frist ? `Frist bis ${tagKurz(frist)}` : null]
        : [baustelle, frist ? `Frist bis ${tagKurz(frist)} — noch nicht bestätigt` : 'Noch nicht bestätigt'];
      return { titel: `Frist abgelaufen: ${nummer}`, zeilen: z.filter((x): x is string => !!x), ziel: regie };
    }
    case 'fehlt': {
      // Vom Team gemeldet (0053): in die Planung der Woche — dort steht es zuoberst unter «Zu lösen», mit Ersatzvorschlag
      const tag = e.tag;
      const um = text(i.gemeldet_am) ? (() => { const d = new Date(String(i.gemeldet_am)); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; })() : null;
      return {
        titel: `${text(i.team) ?? 'Ein Team'}: ${text(i.name) ?? 'Jemand'} fehlt ${tag ? tagWort(tag, heuteIso) : ''}`.trim(),
        // Erledigt steht genau einmal — als Zustand in Liste und Vorschau, nicht nochmals als Zeile (E-24)
        zeilen: [um ? `Vom Team gemeldet um ${um}` : 'Vom Team gemeldet', ...(e.erledigt_am ? [] : ['Ersatz vorschlagen und eintragen →'])],
        ziel: tag ? `/planung?woche=${iso(montag(ausIso(tag)))}` : '/planung',
      };
    }
    case 'nachtrag': {
      // Kunde hat den Nachtrag unterschrieben (→ einplanen) oder «Nicht so — bitte melden» (→ anrufen), 0063
      const arbeit = TAETIGKEIT_LABEL[String(i.taetigkeit)] ?? text(i.taetigkeit);
      const kopf = [baustelle, arbeit].filter(Boolean).join(' · ') || null;
      const ziel = e.bezug_id ? `/zusatzauftrag?auftrag=${e.bezug_id}` : '/zusatzauftrag';
      if (i.ergebnis === 'abgelehnt') {
        // «Neu gesendet» nur, wenn die Datenbank erledigt hat (neuer Nachtrag gesendet); von Hand erledigt (E-23) ist nichts
        // gesendet — dann keine Zeile, der Zustand «Erledigt» steht in Liste und Vorschau
        const schritt = !e.erledigt_am ? 'Kunde anrufen, anpassen und neu senden →' : e.erledigt_von ? null : 'Neu gesendet';
        const z = [kopf, text(i.text) ? `«${text(i.text)}»` : null, schritt];
        return { titel: 'Nachtrag abgelehnt', zeilen: z.filter((x): x is string => !!x), ziel };
      }
      const z = [kopf, text(i.von) ? `unterschrieben von ${text(i.von)}` : null, 'Jetzt einplanen →'];
      return { titel: 'Nachtrag unterschrieben', zeilen: z.filter((x): x is string => !!x), ziel };
    }
    case 'chat': {
      // Baustellen-Chat (0066): je Baustelle ein Bündel, die letzte Nachricht mit Absender — Inhalt wie geschrieben.
      // Titel ohne Konto-Nr. (T-24, Konzept A: «3 neue Nachrichten · Kramgasse 41») — die Nummer steht im Fuss der Vorschau
      const n = zahl(i.anzahl) ?? 1;
      const kopf = baustelle ?? 'Baustelle';
      const von = text(i.von);
      const was = text(i.text);
      return {
        titel: n > 1 ? `${n} neue Nachrichten · ${kopf}` : `Neue Nachricht · ${kopf}`,
        zeilen: was ? [von ? `${von}: ${was}` : was] : [],
        ziel: e.bezug_id ? `/chat/${e.bezug_id}` : '/chat',
      };
    }
    case 'abweichung': {
      const typ = ABWEICHUNG[String(i.typ)] ?? 'Abweichung';
      const tag = e.tag;
      const z = [
        [baustelle, tag ? tagKurz(tag) : null].filter(Boolean).join(' · ') || null,
        GEWOLLT[String(i.wer)] ? GEWOLLT[String(i.wer)][0].toUpperCase() + GEWOLLT[String(i.wer)].slice(1) : null,
        text(i.text) ? `«${text(i.text)}»` : null,
      ];
      const q = new URLSearchParams();
      if (tag) { q.set('woche', iso(montag(ausIso(tag)))); q.set('tag', tag); }
      if (text(i.team_id)) q.set('team', String(i.team_id));
      if (e.bezug_id) q.set('meldung', e.bezug_id);
      return { titel: `${text(i.team) ?? 'Ein Team'} meldet: ${typ}`, zeilen: z.filter((x): x is string => !!x), ziel: `/cockpit?${q}` };
    }
  }
}

/** Zählt für die Glocke: ungelesen und nicht schon erledigt (eine beantwortete Rückfrage muss niemand mehr sehen). */
export function istNeu(e: Eintrag): boolean {
  return !e.gelesen && !e.erledigt_am;
}

/** «vor 5 Min.», «14:20», «gestern 16:05», «Mi 21.10.» */
export function wannText(zeit: string, jetzt: Date): string {
  const t = new Date(zeit);
  const min = Math.round((jetzt.getTime() - t.getTime()) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const uhr = `${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}`;
  if (iso(t) === iso(jetzt)) return uhr;
  if (iso(t) === iso(addTage(jetzt, -1))) return `gestern ${uhr}`;
  return tagKurz(iso(t));
}

// ── Wer liest was ────────────────────────────────────────────────────────────────────────────

const TEAM_KEY = 'teamgeraet-team-id';
const MONTEUR_KEY = 'monteur-id';

export type Empfaenger = { art: 'buero' } | { art: 'baustelle'; team: string | null; person: string | null };

/**
 * Für welche Einträge diese Ansicht zuständig ist. Das Büro liest die Büro-Einträge (das Sekretariat nur, wenn es
 * Wochenübersicht oder Regie sieht — sonst führten die Einträge ins Leere); das Teamgerät die seines Teams und die der
 * angemeldeten Person; der Monteur die eigenen. Kein Posteingang für die Kunden-Ansicht.
 */
export function empfaengerFuer(ansicht: Ansicht | null, lies: (k: string) => string | null = (k) => localStorage.getItem(k)): Empfaenger | null {
  // Lager (T-17): kein Posteingang — die Einträge handeln von Plan und Stunden
  if (!ansicht || ansicht === 'kunde' || ansicht === 'lager') return null;
  if (ansicht === 'bauf') return { art: 'buero' };
  if (ansicht === 'sekretariat') return seitenFuer('sekretariat').some((s) => s === 'cockpit' || s === 'regie') ? { art: 'buero' } : null;
  let team: string | null = null, person: string | null = null;
  try {
    team = ansicht === 'chef' ? lies(TEAM_KEY) : null;
    // Teamgerät mit Firmen-Zugang: keine Person — sonst stünden die Einträge eines Monteurs, der hier einmal gewählt
    // wurde, auf dem Gerät des Teams
    person = ansicht === 'monteur' || festeAnsicht() ? lies(MONTEUR_KEY) : null;
  } catch { /* privater Modus */ }
  return { art: 'baustelle', team, person };
}

const schluessel = (e: Empfaenger | null) => (!e ? '' : e.art === 'buero' ? 'buero' : `t:${e.team ?? '-'}|p:${e.person ?? '-'}`);

// ── Laden und Zustand (eine Quelle für Glocke und Seite) ─────────────────────────────────────

interface Stand {
  schluessel: string;
  eintraege: Eintrag[];
  geladen: boolean;
  /** Tabelle fehlt (0051 nicht eingespielt) — dann keine Glocke */
  fehlt: boolean;
  fehler: string | null;
  /** «Als erledigt markieren» geht (0068 eingespielt: Spalte `erledigt_von` gelesen) */
  kannErledigen: boolean;
}

let stand: Stand = { schluessel: '', eintraege: [], geladen: false, fehlt: false, fehler: null, kannErledigen: false };
const hoerer = new Set<() => void>();
const setzen = (s: Stand) => { stand = s; hoerer.forEach((h) => h()); };

const SPALTEN = 'id,an,team_id,mitarbeiter_id,art,tag,bezug_id,inhalt,erstellt_am,geaendert_am,erledigt_am,gelesen:posteingang_gelesen(gelesen_am)';
/** Mit 0068: wer erledigt hat. Fehlt die Spalte (0068 nicht eingespielt), wird ohne sie geladen und es gibt keinen Knopf. */
const SPALTEN_0068 = SPALTEN.replace('erledigt_am,', 'erledigt_am,erledigt_von,');
let ohne0068 = false;
/** Was älter ist, braucht niemand mehr in der Glocke (die Datenbank räumt nach 90 Tagen auf) */
const TAGE_ZURUECK = 30;

type Zeile = Omit<Eintrag, 'gelesen'> & { gelesen?: { gelesen_am: string }[] | null };

const tabelleFehlt = (err: { code?: string; message?: string }) =>
  err.code === '42P01' || err.code === 'PGRST205' || /could not find the table|relation .* does not exist/i.test(err.message ?? '');
const spalteFehlt = (err: { code?: string; message?: string }) =>
  err.code === '42703' || err.code === 'PGRST204' || /erledigt_von/i.test(err.message ?? '');

let laeuft: Promise<void> | null = null;
let laeuftFuer = '';

/** Lädt die Einträge für die Ansicht. Still: ohne «Lädt …», Fehler bleiben im Zustand. */
export function posteingangLaden(ansicht: Ansicht | null): Promise<void> {
  const emp = empfaengerFuer(ansicht);
  const key = schluessel(emp);
  if (key !== stand.schluessel) {
    // andere Ansicht oder anderes Team: erst den Vorrat zeigen, nicht die Einträge der vorigen
    const v = key ? vorratLesen<Eintrag[]>(`posteingang:${key}`) : null;
    setzen({ schluessel: key, eintraege: v ?? [], geladen: !!v, fehlt: false, fehler: null, kannErledigen: stand.kannErledigen });
  }
  if (!emp || !supabase || (emp.art === 'baustelle' && !emp.team && !emp.person)) {
    if (stand.schluessel === key && !stand.geladen) setzen({ ...stand, geladen: true });
    return Promise.resolve();
  }
  if (laeuft) return laeuftFuer === key ? laeuft : laeuft.then(() => posteingangLaden(ansicht));
  const client = supabase;
  laeuftFuer = key;
  laeuft = (async () => {
    try {
      const seit = addTage(new Date(), -TAGE_ZURUECK).toISOString();
      const abfrage = (spalten: string) => {
        let q = client.from('posteingang').select(spalten).gte('geaendert_am', seit).order('geaendert_am', { ascending: false }).limit(100);
        if (emp.art === 'buero') q = q.eq('an', 'buero');
        else {
          const teile: string[] = [];
          if (emp.team) teile.push(`and(an.eq.team,team_id.eq.${emp.team})`);
          if (emp.person) teile.push(`and(an.eq.person,mitarbeiter_id.eq.${emp.person})`);
          q = q.or(teile.join(','));
        }
        return q;
      };
      let { data, error } = await abfrage(ohne0068 ? SPALTEN : SPALTEN_0068);
      if (error && !ohne0068 && spalteFehlt(error)) {
        ohne0068 = true;
        ({ data, error } = await abfrage(SPALTEN));
      }
      if (schluessel(empfaengerFuer(ansicht)) !== key) return; // inzwischen gewechselt
      if (error) {
        if (tabelleFehlt(error)) setzen({ ...stand, eintraege: [], geladen: true, fehlt: true, fehler: null });
        else setzen({ ...stand, geladen: true, fehler: error.message });
        return;
      }
      const roh = ((data ?? []) as unknown as Zeile[]).map(({ gelesen, ...z }) => ({ ...z, gelesen: (gelesen?.length ?? 0) > 0 }));
      // Eben als gelesen markiert, die Antwort war schneller als das Speichern: gelesen bleibt gelesen
      const schonGelesen = new Set(stand.eintraege.filter((x) => x.gelesen).map((x) => x.id));
      for (const x of roh) if (schonGelesen.has(x.id)) x.gelesen = true;
      // Erledigt/Rückgängig noch nicht gespeichert (ohne Netz): bleibt, wie getippt
      const eintraege = offeneAnwenden(roh, offeneLesen());
      vorratSchreiben(`posteingang:${key}`, eintraege);
      setzen({ schluessel: key, eintraege, geladen: true, fehlt: false, fehler: null, kannErledigen: !ohne0068 });
      void offeneSenden();
    } catch (err) {
      setzen({ ...stand, geladen: true, fehler: err instanceof Error ? err.message : String(err) });
    } finally {
      laeuft = null;
    }
  })();
  return laeuft;
}

/** Als gelesen markieren — sofort in der Anzeige, gespeichert im Hintergrund (ohne Netz beim nächsten Mal nochmals). */
export async function alsGelesen(ids: string[]): Promise<void> {
  const offen = ids.filter((id) => stand.eintraege.some((e) => e.id === id && !e.gelesen));
  if (offen.length === 0) return;
  const eintraege = stand.eintraege.map((e) => (offen.includes(e.id) ? { ...e, gelesen: true } : e));
  setzen({ ...stand, eintraege });
  vorratSchreiben(`posteingang:${stand.schluessel}`, eintraege);
  if (!supabase) return;
  await supabase.from('posteingang_gelesen').upsert(offen.map((id) => ({ eintrag_id: id })), { onConflict: 'eintrag_id,konto', ignoreDuplicates: true });
}

// ── Als erledigt markieren (T-24, Migration 0068, Konzept A) ───────────────────────────────────
// Wie «gelesen»: sofort in der Anzeige, im Hintergrund gespeichert. Ohne Netz bleibt der Wunsch im Gerät liegen
// (`vorrat:posteingang-erledigt`) und geht beim nächsten Laden raus. Erledigt gilt für den Eintrag, nicht je Zugang —
// wie die Erledigung durch die Datenbank (Rückfrage beantwortet …). Erledigte zählen nicht für die Glocke (`istNeu`).

/** Was das Gerät noch senden muss: je Eintrag «erledigt» oder «offen» (Rückgängig) */
export type OffeneErledigung = Record<string, 'erledigt' | 'offen'>;
const OFFEN_KEY = 'posteingang-erledigt';
/** Steht für «von mir» bis zum nächsten Laden (dann liefert die Datenbank das Konto) */
export const ICH = 'ich';

const offeneLesen = (): OffeneErledigung => vorratLesen<OffeneErledigung>(OFFEN_KEY) ?? {};
const offeneSchreiben = (o: OffeneErledigung) => vorratSchreiben(OFFEN_KEY, o);

/** Knopf «Als erledigt markieren»: nur, solange der Eintrag offen ist. */
export const kannErledigen = (e: Pick<Eintrag, 'erledigt_am'>): boolean => !e.erledigt_am;
/** «Rückgängig» nur, wenn jemand von Hand erledigt hat — was die Datenbank erledigt hat (bestätigt, neu gesendet), bleibt. */
export const kannRueckgaengig = (e: Pick<Eintrag, 'erledigt_am' | 'erledigt_von'>): boolean => !!e.erledigt_am && !!e.erledigt_von;

/** Wendet noch nicht gespeicherte Erledigungen auf geladene Einträge an (rein, getestet). */
export function offeneAnwenden(eintraege: Eintrag[], offen: OffeneErledigung, jetzt: Date = new Date()): Eintrag[] {
  if (Object.keys(offen).length === 0) return eintraege;
  return eintraege.map((e) => {
    const w = offen[e.id];
    if (w === 'erledigt' && !e.erledigt_am) return { ...e, erledigt_am: jetzt.toISOString(), erledigt_von: ICH };
    if (w === 'offen' && e.erledigt_am && e.erledigt_von) return { ...e, erledigt_am: null, erledigt_von: null };
    return e;
  });
}

let sendetGerade = false;
async function offeneSenden(): Promise<void> {
  if (!supabase || sendetGerade || ohne0068) return;
  const offen = offeneLesen();
  const ids = Object.keys(offen);
  if (ids.length === 0) return;
  sendetGerade = true;
  let neuLaden = false;
  try {
    const erledigen = ids.filter((id) => offen[id] === 'erledigt');
    const fertig: string[] = [];
    if (erledigen.length) {
      const { data, error } = await supabase.rpc('posteingang_erledigen', { p_ids: erledigen });
      // Ohne Netz kommt kein Code — dann beim nächsten Mal nochmals. Mit Code (gesperrt …) gilt die Antwort der Datenbank,
      // ebenso wenn weniger erledigt wurde als gewünscht (nicht erlaubt oder schon von der Datenbank erledigt).
      if (!error || error.code) { fertig.push(...erledigen); if (error || (typeof data === 'number' && data < erledigen.length)) neuLaden = true; }
    }
    for (const id of ids.filter((i) => offen[i] === 'offen')) {
      const { data, error } = await supabase.rpc('posteingang_wieder_offen', { p_id: id });
      if (!error || error.code) { fertig.push(id); if (error || data === false) neuLaden = true; }
    }
    if (fertig.length) {
      const rest = offeneLesen();
      // nur entfernen, was inzwischen nicht nochmals getippt wurde
      for (const id of fertig) if (rest[id] === offen[id]) delete rest[id];
      offeneSchreiben(rest);
    }
  } catch { /* ohne Netz: bleibt liegen */ } finally {
    sendetGerade = false;
  }
  if (neuLaden) void posteingangNeuLaden();
}

/** Nach einer Ablehnung: den Stand der Datenbank zeigen (ohne Vorrat-Umweg). */
let zuletztAnsicht: Ansicht | null = null;
const posteingangNeuLaden = () => posteingangLaden(zuletztAnsicht);

function erledigungSetzen(ids: string[], wunsch: 'erledigt' | 'offen'): void {
  const offen = offeneLesen();
  for (const id of ids) offen[id] = wunsch;
  offeneSchreiben(offen);
  const eintraege = offeneAnwenden(stand.eintraege, Object.fromEntries(ids.map((id) => [id, wunsch])));
  setzen({ ...stand, eintraege });
  vorratSchreiben(`posteingang:${stand.schluessel}`, eintraege);
  void offeneSenden();
}

/** «Als erledigt markieren» — sofort in der Anzeige, gespeichert im Hintergrund (ohne Netz beim nächsten Laden). */
export function alsErledigt(ids: string[]): void {
  const offen = ids.filter((id) => stand.eintraege.some((e) => e.id === id && kannErledigen(e)));
  if (offen.length) erledigungSetzen(offen, 'erledigt');
}

/** «Rückgängig» — nur für von Hand erledigte Einträge. */
export function wiederOffen(id: string): void {
  if (stand.eintraege.some((e) => e.id === id && kannRueckgaengig(e))) erledigungSetzen([id], 'offen');
}

function abonnieren(h: () => void) { hoerer.add(h); return () => { hoerer.delete(h); }; }

/**
 * Zustand des Posteingangs für die Ansicht — lädt beim ersten Gebrauch, bei Rückkehr auf die Seite und jede Minute
 * (die Glocke soll eine Umplanung zeigen, bevor das Team losfährt). Glocke und Seite teilen sich einen Zustand.
 */
export function usePosteingang(ansicht: Ansicht | null): Stand & { neu: number } {
  const s = useSyncExternalStore(abonnieren, () => stand);
  // Auch beim Wechsel des Teams neu laden (Teamgerät: Team erst nach dem Start gewählt — sonst blieb die Glocke leer)
  const key = schluessel(empfaengerFuer(ansicht));
  zuletztAnsicht = ansicht;
  useEffect(() => { void posteingangLaden(ansicht); }, [ansicht, key]);
  useAuffrischen(() => posteingangLaden(ansicht), 60 * 1000);
  const aktuell = s.schluessel === key;
  const eintraege = aktuell ? s.eintraege : [];
  return { ...s, eintraege, neu: eintraege.filter(istNeu).length };
}

// ── Liste und Vorschau (T-23, Konzept A «Liste und Vorschau», Amir 04.12.2026) ───────────────────────────────

/** Filter-Pillen über der Liste: eingeteilt nach `art`. */
export type PostFilter = 'regie' | 'team' | 'chat' | 'plan';
export const FILTER_VON: Record<PostArt, PostFilter> = {
  rueckfrage: 'regie', bestaetigt: 'regie', frist: 'regie', nachtrag: 'regie',
  fehlt: 'team', abweichung: 'team', korrektur: 'team',
  chat: 'chat', plan: 'plan',
};
export const FILTER_TEXT: Record<PostFilter, string> = { regie: 'Regie', team: 'Team', chat: 'Chat', plan: 'Plan' };
const FILTER_REIHE: PostFilter[] = ['regie', 'team', 'chat', 'plan'];
/** Nur die Filter, zu denen es Einträge gibt — in fester Reihenfolge. */
export function filterDa(eintraege: Pick<Eintrag, 'art'>[]): PostFilter[] {
  const da = new Set(eintraege.map((e) => FILTER_VON[e.art]));
  return FILTER_REIHE.filter((f) => da.has(f));
}

/**
 * Zeichen je Eintrag (Fläche + Farbe): Regie/Rückfrage blau, bestätigt grün, Chat lila, fehlt/Abweichung Bernstein,
 * Frist und abgelehnter Nachtrag rot, Plan neutral, Stundenkorrektur blau.
 */
export type Zeichen = 'regie' | 'ok' | 'chat' | 'fehlt' | 'abweichung' | 'frist' | 'plan' | 'korrektur' | 'abgelehnt';
export function zeichenVon(e: Pick<Eintrag, 'art' | 'inhalt'>): Zeichen {
  switch (e.art) {
    case 'rueckfrage': return 'regie';
    case 'bestaetigt': return 'ok';
    case 'nachtrag': return e.inhalt.ergebnis === 'abgelehnt' ? 'abgelehnt' : 'ok';
    case 'chat': return 'chat';
    case 'fehlt': return 'fehlt';
    case 'abweichung': return 'abweichung';
    case 'frist': return 'frist';
    case 'plan': return 'plan';
    case 'korrektur': return 'korrektur';
  }
}

/** Art in Worten über dem Titel der Vorschau («Regie · heute 08:51»). */
export const ART_NAME: Record<PostArt, string> = {
  rueckfrage: 'Regie', bestaetigt: 'Regie', frist: 'Regie', nachtrag: 'Nachtrag', fehlt: 'Team', abweichung: 'Meldung',
  korrektur: 'Stunden', chat: 'Chat', plan: 'Plan',
};

const hhmm = (t: Date) => `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;

/** Zeit rechts in der Zeile: heute «09:42», gestern «Gestern», diese Woche «Mi», älter «2.12.». */
export function listenZeit(zeit: string, jetzt: Date): string {
  const t = new Date(zeit);
  if (iso(t) === iso(jetzt)) return hhmm(t);
  if (iso(t) === iso(addTage(jetzt, -1))) return 'Gestern';
  const tage = Math.round((ausIso(iso(jetzt)).getTime() - ausIso(iso(t)).getTime()) / 86_400_000);
  if (tage > 0 && tage < 7) return TAGE_KURZ[t.getDay()];
  return kurz(t);
}

/** Zeit in der Vorschau: «heute 08:51», «gestern 16:05», «Mi 2.12. 07:30». */
export function zeitLang(zeit: string, jetzt: Date): string {
  const t = new Date(zeit);
  if (iso(t) === iso(jetzt)) return `heute ${hhmm(t)}`;
  if (iso(t) === iso(addTage(jetzt, -1))) return `gestern ${hhmm(t)}`;
  return `${tagKurz(iso(t))} ${hhmm(t)}`;
}

/** Gruppe «Heute» oder «Früher» — nach dem Tag der letzten Änderung. */
export function istVonHeute(e: Pick<Eintrag, 'geaendert_am'>, jetzt: Date): boolean {
  return iso(new Date(e.geaendert_am)) === iso(jetzt);
}

/** Eine Zeile Inhalt unter dem Titel: Rückfrage «Huber: «…»», sonst die Zeilen ohne die Baustelle (steht im Titel/Fuss). */
export function einzeiler(e: Eintrag, t: EintragText): string {
  const i = e.inhalt;
  if (e.art === 'rueckfrage' && text(i.kommentar)) return text(i.von) ? `${text(i.von)}: «${text(i.kommentar)}»` : `«${text(i.kommentar)}»`;
  // ohne Baustelle (steht im Titel oder ist bekannt) und ohne «… →» (das ist der Schritt, nicht der Inhalt)
  const ohne = t.zeilen.filter((z) => z !== text(i.baustelle) && !z.endsWith('→'));
  return (ohne.length ? ohne : t.zeilen).join(' · ');
}

/** Der nächste Schritt als Knopf in der Vorschau — führt zu `ziel` aus `eintragText()`. */
export function naechsterSchritt(e: Pick<Eintrag, 'art' | 'an' | 'inhalt'>): string {
  switch (e.art) {
    case 'rueckfrage': return 'Rapport öffnen und korrigieren';
    case 'bestaetigt': return 'Rapport öffnen';
    case 'frist': return 'Rapport öffnen und nachfragen';
    case 'nachtrag': return e.inhalt.ergebnis === 'abgelehnt' ? 'Nachtrag anpassen' : 'Nachtrag einplanen';
    case 'chat': return 'Antworten';
    case 'fehlt': return 'Planung öffnen';
    case 'abweichung': return 'Meldung ansehen';
    case 'korrektur': return 'Stunden ansehen';
    case 'plan': return 'Plan ansehen';
  }
}

/**
 * Inhalt der weissen Karte in der Vorschau: wer schreibt (Rückfrage, Chat), alle Zeilen (ohne Baustelle und ohne den
 * «… →»-Hinweis, den übernimmt der Knopf), unten leise Konto-Nr., Baustelle, Team und Tag.
 */
export function vorschau(e: Eintrag, t: EintragText): { kopf: string | null; zeilen: string[]; konto: string | null; fuss: string[] } {
  const i = e.inhalt;
  const baustelle = text(i.baustelle);
  const team = e.art === 'chat' ? (text(i.person) ? text(i.von) : null) : text(i.team);
  const fuss = [baustelle, team, e.tag ? tagKurz(e.tag) : null].filter((x): x is string => !!x);
  const konto = text(i.konto_nr);
  if (e.art === 'rueckfrage') {
    return { kopf: text(i.von) ? `${text(i.von)} schreibt` : null, zeilen: [text(i.kommentar) ? `«${text(i.kommentar)}»` : 'Rückfrage ohne Text'], konto, fuss };
  }
  if (e.art === 'chat') {
    const von = text(i.person) ?? text(i.von);
    return { kopf: von ? `${von} schreibt` : null, zeilen: [text(i.text) ?? ''].filter(Boolean), konto, fuss };
  }
  // Baustelle steht schon unten im Fuss — auch nicht als Anfang einer Zeile («Baustelle · aufbau», Nachtrag) doppelt
  const vorne = baustelle ? `${baustelle} · ` : null;
  const zeilen = t.zeilen
    .map((z) => (vorne && z.startsWith(vorne) ? z.slice(vorne.length) : z))
    .filter((z) => z !== baustelle && !z.endsWith('→'));
  return { kopf: null, zeilen, konto, fuss };
}
