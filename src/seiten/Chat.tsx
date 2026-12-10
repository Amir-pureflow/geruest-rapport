/**
 * Baustellen-Chat und Unterlagen (T-19, Migration 0066, Schalter `funk_chat`; Bildschirm T-22).
 *
 *   /chat       Liste: zuerst «Aktiv» (Gespräche, neueste Nachricht oben, Vorschau, ungelesen), darunter leise «Noch kein
 *               Gespräch» (nur Name + Konto-Nr., gekürzt mit «+ n weitere»). Büro: alle mit Chat oder heute ±2 Wochen
 *               eingeplant, dazu Suche nach jeder Baustelle. Teamgerät/Chefmonteur: die Baustellen des Teams.
 *   /chat/:id   Eine Baustelle: «Nachrichten» (neueste unten, Zeit und Absender, Fotos, Dateien) und «Unterlagen»
 *               (Büro legt ab, Team öffnet).
 *
 * Büro am Bildschirm (ab 1024 px, T-22 — Amir 04.12.2026: «sieht nicht clean aus und wie Handyformat», Konzept B):
 * eine Seite über die ganze Breite — links die Liste, in der Mitte das Gespräch mit festem Kopf und fester Eingabe,
 * ab 1280 px rechts die Infospalte (Teams auf der Baustelle mit ihren Leuten — T-52 —, Unterlagen, Fotos, Ort); darunter «Infos» als Schublade und die
 * Unterlagen als Reiter. `/chat` öffnet dort gleich die oberste aktive Baustelle (ersetzt den Verlauf, «Zurück» verlässt
 * den Chat). Handy und Chefmonteur: wie bisher erst Liste, dann Gespräch.
 *
 * Senden geht immer über die Warteschlange (db.ts) — auch ohne Netz; die Nachricht steht sofort da mit «wartet» und
 * geht hinaus, sobald Netz da ist. Nachrichteninhalt, Baustelle und Dateinamen bleiben in der albanischen Oberfläche wie
 * geschrieben (`data-bleibt-deutsch`).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Segment, SegmentZahl } from '../ui/Segment';
import { Wisch } from '../ui/Wisch';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowUp, Camera, Clock, Eye, EyeOff, FileText, Image as BildIcon, Info, MapPin, MessagesSquare, Paperclip,
  Search, Undo2, Upload, X,
} from 'lucide-react';
import { Shell } from '../ui/Shell';
import { BautagebuchKnopf } from '../ui/BautagebuchWahl';
import { supabase } from '../lib/supabase';
import { seitenFuer, useAnsicht, type Ansicht } from '../lib/ansicht';
import { zugang } from '../lib/zugang';
import { fotoVerkleinern } from '../lib/foto';
import { chatDateiLesen, chatNochmals, enqueueChat, flushNachSupabase, wartendeChat, warteschlangeBeobachten, type ChatPayload } from '../lib/db';
import { posteingangLaden } from '../lib/posteingang';
import { vorratLesen, vorratSchreiben } from '../lib/vorrat';
import {
  absenderText, bildLinks, chatPfad, dateiPruefen, endung, filterZahlen, fotosAus, gekuerzt,
  chatTeamsAus, gelesenSetzen, listenTeamsLaden, groesseText, heuteChip, teamNamenText, teamsLaden, teamText, tagText, istBild, istEigene, kuerzelVon, listeGruppieren, listenZeit, nachTagen,
  nachrichtenLaden, SCHNELL_ANTWORTEN, SCHNELL_ANTWORTEN_BUERO, spaeterGesendet, titelAusName, tonVon, uebersichtLaden,
  uhr, unterlageAblegen, unterlageAusblenden, unterlagenLaden, useChatLive, vorschauText, zurueckziehbar, zurueckziehen,
  zusammenfuehren, MAX_BYTES, type ChatNachricht, type ChatZeile, type BaustellenTeam, type Ich, type ListenFilter, type Unterlage,
} from '../lib/chat';

// Kartenausschnitt nur am Bildschirm und erst, wenn er gebraucht wird (MapLibre ist gross)
const OrtVorschau = lazy(() => import('../ui/OrtVorschau').then((m) => ({ default: m.OrtVorschau })));

const TEAM_KEY = 'teamgeraet-team-id';

/** Wer schaut: Büro oder das Team des Geräts. Chefmonteur ohne gewähltes Team: null (erst auf der Startseite wählen). */
function ichFuer(ansicht: Ansicht | null): Ich | null {
  if (ansicht === 'bauf' || ansicht === 'sekretariat') return { seite: 'buero' };
  if (ansicht === 'chef') {
    let team: string | null = null;
    try { team = localStorage.getItem(TEAM_KEY); } catch { /* privater Modus */ }
    return team ? { seite: 'team', team } : null;
  }
  return null;
}
const teamVon = (ich: Ich | null) => (ich?.seite === 'team' ? ich.team : null);

/** Bildschirm mindestens so breit (Tailwind lg = 1024, xl = 1280) — für Dinge, die nicht nur CSS sind. */
function useBreite(px: number): boolean {
  const q = `(min-width: ${px}px)`;
  const [an, setAn] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q);
    if (!m) return;
    const neu = () => setAn(m.matches);
    neu();
    m.addEventListener('change', neu);
    return () => m.removeEventListener('change', neu);
  }, [q]);
  return an;
}

function Hinweis({ ton = 'amber', children }: { ton?: 'amber' | 'grau'; children: ReactNode }) {
  return (
    <p className={'rounded-mittel px-4 py-2.5 text-[13px] leading-snug ' + (ton === 'amber' ? 'border border-amber/40 bg-amber-soft text-amber-deep' : 'bg-surface-2 text-ink2')} role="status">
      {children}
    </p>
  );
}

function OhneTeam() {
  return (
    <Shell>
      <div className="card space-y-3">
        <p className="text-[15px] font-semibold">Zuerst das Team wählen</p>
        <p className="text-sm text-ink3">Der Chat zeigt die Baustellen deines Teams.</p>
        <Link to="/" className="btn-ghost">Zur Startseite</Link>
      </div>
    </Shell>
  );
}

/** Kleine Überschrift in Liste und Infospalte («AKTIV», «UNTERLAGEN · 3») */
function Titelchen({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <h2 className={'text-[11px] font-semibold uppercase leading-[1.5] tracking-[0.06em] text-ink3 ' + className}>{children}</h2>;
}

// Farben wie im Konzept B (Amir 04.12.2026: «genau gleich wie das Konzept») — dieselbe Baustelle sieht immer gleich aus
const TOENE = ['#2b6cb0', '#1f9d55', '#d9930f', '#7c5cc4', '#e0301e', '#0e8a8a'];

function Kuerzel({ text, schluessel, leise = false, klein = false }: { text: string; schluessel: string; leise?: boolean; klein?: boolean }) {
  return (
    <span
      className={'grid shrink-0 place-items-center rounded-mittel font-bold text-white ' + (klein ? 'h-[30px] w-[30px] text-[11px]' : 'h-9 w-9 text-[12px]')}
      style={{ background: leise ? '#cfcac1' : TOENE[tonVon(schluessel) % TOENE.length] }}
      aria-hidden="true"
    >
      {text}
    </span>
  );
}

/** Ungelesen-Zahl: rot, weil jemand hinschauen muss */
function Ungelesen({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-accent px-[5px] text-[11px] font-bold leading-none text-white" aria-label={`${n} ungelesen`}>
      {n > 99 ? '99+' : n}
    </span>
  );
}

// ── Liste ────────────────────────────────────────────────────────────────────────────────────

/** Suchtext für PostgREST: nur Buchstaben, Ziffern, Leerzeichen, Punkt und Bindestrich (Komma/Klammern brächen `.or()`). */
const suchSicher = (s: string) => s.replace(/[^\p{L}\p{N}\s.-]/gu, '').trim().slice(0, 40);

type Weitere = { id: string; konto_nr: string; bezeichnung: string | null };

/** Liste laden (mit Vorrat), live nachladen und — fürs Büro — jede Baustelle der Firma per Suche finden. */
function useChatListe(ich: Ich | null) {
  const team = teamVon(ich);
  const [liste, setListe] = useState<ChatZeile[] | null>(() => vorratLesen<ChatZeile[]>(`chatliste:${team ?? 'buero'}`));
  const [offline, setOffline] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [weitere, setWeitere] = useState<Weitere[]>([]);

  const laden = useCallback(async () => {
    if (!ich) return;
    const r = await uebersichtLaden(team);
    setListe(r.liste);
    setOffline(r.offline || !navigator.onLine);
    setFehler(r.offline ? null : r.fehler);
  }, [team, ich?.seite]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void laden(); }, [laden]);
  useChatLive(null, laden);

  // Büro: jede Baustelle der Firma finden, auch ohne Chat — «Chat beginnen»
  const q = suchSicher(suche);
  useEffect(() => {
    if (ich?.seite !== 'buero' || q.length < 2 || !supabase) { setWeitere([]); return; }
    let weg = false;
    const t = setTimeout(() => {
      void supabase!.from('baustelle').select('id,konto_nr,bezeichnung').or(`konto_nr.ilike.%${q}%,bezeichnung.ilike.%${q}%`).order('konto_nr').limit(8)
        .then(({ data }) => { if (!weg) setWeitere((data ?? []) as Weitere[]); });
    }, 250);
    return () => { weg = true; clearTimeout(t); };
  }, [q, ich?.seite]); // eslint-disable-line react-hooks/exhaustive-deps

  // Büro: je Baustelle das Team, das am ehesten dazugehört (T-52) — «#901675 · Team 1 · Büro: Danke»
  const [teams, setTeams] = useState<Record<string, string>>(() => (ich?.seite === 'buero' ? vorratLesen<Record<string, string>>('chatliste:teams') ?? {} : {}));
  const ids = (liste ?? []).map((z) => z.baustelle_id).join(',');
  const mitChat = (liste ?? []).filter((z) => z.nachrichten > 0).map((z) => z.baustelle_id).join(',');
  useEffect(() => {
    if (ich?.seite !== 'buero' || !ids) return;
    let aktiv = true;
    void listenTeamsLaden(ids.split(','), mitChat ? mitChat.split(',') : []).then((t) => { if (aktiv && t) setTeams(t); });
    return () => { aktiv = false; };
  }, [ids, mitChat, ich?.seite]);

  const zusaetzlich = weitere.filter((b) => !(liste ?? []).some((z) => z.baustelle_id === b.id));
  return { liste, offline, fehler, suche, setSuche, q, zusaetzlich, laden, teams };
}
type ListeStand = ReturnType<typeof useChatListe>;

/** Eine Zeile mit Gespräch: Kürzel, Name, Zeit, Konto-Nr. · Absender: Vorschau, Ungelesen; gewählt mit rotem Strich. */
function ZeileAktiv({ z, jetzt, an, ersetzen, team }: { z: ChatZeile; jetzt: Date; an: boolean; ersetzen: boolean; team?: string }) {
  const vorschau = vorschauText(z.letzte_art, z.letzte_art === 'foto' ? null : z.letzte_text, z.letzte_text);
  return (
    <li>
      <Link
        to={`/chat/${z.baustelle_id}`}
        replace={ersetzen}
        aria-current={an ? 'page' : undefined}
        className={'relative flex items-start gap-[11px] px-[18px] py-[11px] transition-colors ' + (an ? 'bg-[#fbf3f1]' : 'hover:bg-[#faf9f6]')}
      >
        {an && <span className="absolute bottom-[10px] left-0 top-[10px] w-[3px] rounded-r-[3px] bg-accent" aria-hidden="true" />}
        <Kuerzel text={kuerzelVon(z.bezeichnung, z.konto_nr)} schluessel={z.baustelle_id} />
        <span className="min-w-0 flex-1 leading-[1.5]">
          <span className="flex items-baseline gap-1.5">
            <span className="min-w-0 truncate text-[13.5px] font-semibold text-ink" data-bleibt-deutsch>{z.bezeichnung ?? z.adresse ?? 'Baustelle'}</span>
            {z.letzte_am && <span className="ml-auto shrink-0 text-[11.5px] text-ink3">{listenZeit(z.letzte_am, jetzt)}</span>}
          </span>
          <span className="mt-[3px] flex items-center gap-1.5">
            <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink3">
              <span className="knr text-[12px]" data-bleibt-deutsch>{z.konto_nr}</span>
              {team && <> · <span className="text-ink2" data-bleibt-deutsch>{team}</span></>}
              {/* letzte_zurueck: nur aus altem Vorrat/vor 0073 — dann keine Vorschau statt «zurückgezogen» (T-50) */}
              {!z.letzte_zurueck && <> · <span data-bleibt-deutsch>{z.letzte_von ? `${z.letzte_von}: ` : ''}{vorschau}</span></>}
            </span>
            <Ungelesen n={z.ungelesen} />
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Noch kein Gespräch: leise, nur Name und Konto-Nr. (heute eingeplant und Unterlagen als kleine Zeichen) */
function ZeileLeise({ z, an, ersetzen, team }: { z: ChatZeile; an: boolean; ersetzen: boolean; team?: string }) {
  return (
    <li>
      <Link
        to={`/chat/${z.baustelle_id}`}
        replace={ersetzen}
        aria-current={an ? 'page' : undefined}
        className={'relative flex items-start gap-[11px] px-[18px] py-[11px] transition-colors ' + (an ? 'bg-[#fbf3f1]' : 'hover:bg-[#faf9f6]')}
        title={z.eingeplant ? 'Heute eingeplant' : undefined}
      >
        {an && <span className="absolute bottom-[10px] left-0 top-[10px] w-[3px] rounded-r-[3px] bg-accent" aria-hidden="true" />}
        <Kuerzel text={kuerzelVon(z.bezeichnung, z.konto_nr)} schluessel={z.baustelle_id} leise />
        <span className="min-w-0 flex-1 leading-[1.5]" data-bleibt-deutsch>
          <span className="block truncate text-[13.5px] font-medium text-ink2">{z.bezeichnung ?? z.adresse ?? 'Baustelle'}</span>
          <span className="mt-[3px] block truncate text-[12.5px] text-ink3"><span className="knr text-[12px]">{z.konto_nr}</span>{team && <> · <span className="text-ink2">{team}</span></>}</span>
        </span>
      </Link>
    </li>
  );
}

function FilterPillen({ wert, aendern, liste }: { wert: ListenFilter; aendern: (f: ListenFilter) => void; liste: ChatZeile[] }) {
  const zahl = filterZahlen(liste);
  const pillen: { f: ListenFilter; text: string; n?: number }[] = [
    { f: 'alle', text: 'Alle' },
    { f: 'ungelesen', text: 'Ungelesen', n: zahl.ungelesen },
    { f: 'heute', text: 'Heute eingeplant', n: zahl.heute },
  ];
  // Grauer Schalter mit weissem gewähltem Teil (T-36) — vorher «Alle» als schwarze Pille
  return (
    <Segment label="Filter" klein wert={wert} aendern={aendern}
      optionen={pillen.map((p) => ({ wert: p.f, text: p.n ? <span className="inline-flex items-center gap-1.5">{p.text}<SegmentZahl n={p.n} an={wert === p.f} /></span> : p.text }))} />
  );
}

/**
 * Inhalt der Liste in zwei Gruppen. `pc`: flach in der Spalte (Bildschirm), sonst je Gruppe eine Karte (Handy).
 * `ersetzen`: am Bildschirm ersetzt die Wahl den Eintrag im Verlauf — «Zurück» verlässt den Chat statt durch alle
 * angeklickten Baustellen zu springen.
 */
function ListenInhalt({ l, ich, filter, aktivId, pc }: { l: ListeStand; ich: Ich; filter: ListenFilter; aktivId: string | null; pc: boolean }) {
  const [offen, setOffen] = useState(false);
  const jetzt = new Date();
  const { aktiv, ohne } = listeGruppieren(l.liste ?? [], filter, l.q);
  // Wenige zeigen, wenn es Gespräche gibt — sonst ist «Noch kein Gespräch» die ganze Liste. Die gewählte nie verstecken.
  const max = aktiv.length ? (pc ? 4 : 3) : 8;
  const gewaehltDahinter = ohne.findIndex((z) => z.baustelle_id === aktivId) >= max;
  const kurz = gekuerzt(ohne, max, offen || !!l.q || gewaehltDahinter);
  const gruppe = (titel: string, zeilen: ReactNode, fuss?: ReactNode) => pc ? (
    <section>
      <Titelchen className="px-[18px] pb-1.5 pt-[14px]">{titel}</Titelchen>
      <ul>{zeilen}</ul>
      {fuss}
    </section>
  ) : (
    <section>
      <Titelchen className="mb-1.5 px-1">{titel}</Titelchen>
      <ul className="card divide-y divide-line overflow-hidden p-0">{zeilen}</ul>
      {fuss}
    </section>
  );

  if (l.liste === null) return <p className={pc ? 'px-4 py-6 text-sm text-ink3' : 'card text-sm text-ink3'}>Lädt …</p>;
  if (aktiv.length === 0 && ohne.length === 0 && l.zusaetzlich.length === 0) {
    const text = l.q ? 'Keine Baustelle gefunden.'
      : filter === 'ungelesen' ? 'Alles gelesen.'
      : filter === 'heute' ? 'Heute ist keine dieser Baustellen eingeplant.'
      : ich.seite === 'buero'
        ? 'Noch kein Chat. Eine Baustelle suchen und die erste Nachricht schreiben — der Chefmonteur des eingeplanten Teams sieht sie am Handy.'
        : 'Hier erscheinen die Baustellen, auf denen euer Team eingeplant ist.';
    return pc
      ? <p className="px-5 py-8 text-center text-[13px] leading-relaxed text-ink3">{text}</p>
      : <div className="card flex items-start gap-3"><MessagesSquare size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" /><p className="text-sm text-ink2">{text}</p></div>;
  }
  return (
    <div className={pc ? '' : 'space-y-5'}>
      {aktiv.length > 0 && gruppe('Aktiv', aktiv.map((z) => <ZeileAktiv key={z.baustelle_id} z={z} jetzt={jetzt} an={z.baustelle_id === aktivId} ersetzen={pc} team={l.teams[z.baustelle_id]} />))}
      {ohne.length > 0 && gruppe(
        'Noch kein Gespräch',
        kurz.zeigen.map((z) => <ZeileLeise key={z.baustelle_id} z={z} an={z.baustelle_id === aktivId} ersetzen={pc} team={l.teams[z.baustelle_id]} />),
        (kurz.weitere > 0 || (offen && !l.q && ohne.length > max + 1)) && (
          <button type="button" onClick={() => setOffen((o) => !o)} className={'tippflaeche block text-left text-[12px] leading-[1.5] text-ink3 hover:text-ink ' + (pc ? 'px-[18px] pb-[14px] pt-1' : 'mt-1.5 px-1 py-1')}>
            {kurz.weitere > 0 ? `+ ${kurz.weitere} weitere Baustellen` : 'Weniger zeigen'}
          </button>
        ),
      )}
      {l.zusaetzlich.length > 0 && gruppe(
        'Weitere Baustellen — Chat beginnen',
        l.zusaetzlich.map((b) => (
          <li key={b.id}>
            <Link to={`/chat/${b.id}`} replace={pc} className="flex items-start gap-[11px] px-[18px] py-[11px] transition-colors hover:bg-[#faf9f6]">
              <Kuerzel text={kuerzelVon(b.bezeichnung, b.konto_nr)} schluessel={b.id} leise />
              <span className="min-w-0 flex-1 leading-[1.5]" data-bleibt-deutsch>
                <span className="block truncate text-[13.5px] font-medium text-ink2">{b.bezeichnung ?? ''}</span>
                <span className="mt-[3px] block text-[12.5px]"><span className="knr text-[12px]">{b.konto_nr}</span></span>
              </span>
            </Link>
          </li>
        )),
      )}
    </div>
  );
}

function SuchFeld({ l, pc }: { l: ListeStand; pc: boolean }) {
  return (
    <label className="relative block">
      <Search size={pc ? 14 : 15} className={'pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink3 ' + (pc ? 'left-3' : 'left-3.5')} aria-hidden="true" />
      <input
        className={pc
          ? 'h-[38px] w-full rounded-mittel border border-transparent bg-surface-2 pl-[34px] pr-3 text-[13px] text-ink outline-none transition placeholder:text-ink3 focus:border-line-strong focus:bg-surface'
          : 'field pl-10'}
        type="search"
        value={l.suche}
        onChange={(e) => l.setSuche(e.target.value)}
        placeholder="Baustelle oder Konto-Nr."
        aria-label="Baustelle suchen"
      />
    </label>
  );
}

export function ChatListe() {
  const ansicht = useAnsicht();
  const ich = ichFuer(ansicht);
  const pc = useBreite(1024) && ich?.seite === 'buero';
  if (!ich) return <OhneTeam />;
  if (pc) return <ChatBildschirm id={null} />;
  return <ChatListeHandy ich={ich} />;
}

/** Handy, iPad hochkant und Chefmonteur: die Liste als eigene Seite (wie bisher), mit Gruppen und Filtern. */
function ChatListeHandy({ ich }: { ich: Ich }) {
  const l = useChatListe(ich);
  const [filter, setFilter] = useState<ListenFilter>('alle');
  const ungelesen = (l.liste ?? []).reduce((s, z) => s + z.ungelesen, 0);
  return (
    <Shell schmal>
      <div className="space-y-5">
        <header>
          <h1 className="font-display text-2xl font-semibold">Baustellen-Chat</h1>
          <p className="text-sm text-ink3">
            {ich.seite === 'buero' ? 'Nachrichten, Fotos und Unterlagen je Baustelle — mit den Chefmonteuren.' : 'Nachrichten und Unterlagen vom Büro — je Baustelle.'}
            {/* ein Textknoten, damit die albanische Oberfläche ihn als Ganzes findet (E-12) */}
            {ungelesen > 0 && <> · <span className="font-semibold text-accent-deep">{`${ungelesen} ungelesen`}</span></>}
          </p>
        </header>

        {l.offline && <Hinweis>Ohne Netz — gezeigt wird der letzte Stand.</Hinweis>}
        {l.fehler && !l.offline && <Hinweis><span>Liste konnte nicht geladen werden.</span> {l.fehler}</Hinweis>}

        <div className="space-y-3">
          {ich.seite === 'buero' && <SuchFeld l={l} pc={false} />}
          {(l.liste?.length ?? 0) > 0 && <FilterPillen wert={filter} aendern={setFilter} liste={l.liste ?? []} />}
        </div>

        <ListenInhalt l={l} ich={ich} filter={filter} aktivId={null} pc={false} />
      </div>
    </Shell>
  );
}

// ── Ein Gespräch: Laden, Senden (für Handy und Bildschirm gleich) ──────────────────────────────

interface Kopf { id: string; konto_nr: string; bezeichnung: string | null; strasse: string | null; plz: string | null; ort: string | null; lat?: number | null; lon?: number | null }

function useGespraech(id: string, ich: Ich | null, ansicht: Ansicht | null, onGelesen?: () => void) {
  const team = teamVon(ich);
  const [kopf, setKopf] = useState<Kopf | null>(() => vorratLesen<Kopf>(`baustelle:${id}`));
  const [server, setServer] = useState<ChatNachricht[] | null>(() => vorratLesen<ChatNachricht[]>(`chat:${id}`));
  const [lokal, setLokal] = useState<ChatNachricht[]>([]);
  const [lokalBilder, setLokalBilder] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [unterlagen, setUnterlagen] = useState<Unterlage[] | null>(() => vorratLesen<Unterlage[]>(`unterlagen:${id}`));
  const [offline, setOffline] = useState(!navigator.onLine);
  const [fehler, setFehler] = useState<string | null>(null);
  const [anzahl, setAnzahl] = useState(200);
  const [mehr, setMehr] = useState(false);
  const [sendFehler, setSendFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState<ChatNachricht | null>(null);
  const [jetzt, setJetzt] = useState(() => new Date());
  const gelesenRef = useRef(onGelesen);
  useEffect(() => { gelesenRef.current = onGelesen; });

  // Kopf der Baustelle (jede Rolle der Firma liest Baustellen)
  useEffect(() => {
    if (!supabase || !id) return;
    void supabase.from('baustelle').select('id,konto_nr,bezeichnung,strasse,plz,ort,lat,lon').eq('id', id).maybeSingle().then(({ data }) => {
      if (data) { setKopf(data as Kopf); vorratSchreiben(`baustelle:${id}`, data); }
    });
  }, [id]);

  const lokalLaden = useCallback(async () => {
    const w = await wartendeChat(id);
    const z = zugang();
    const liste: ChatNachricht[] = w.map(({ payload: p, erstellt, fehler: f }) => ({
      id: p.id, baustelle_id: p.baustelle_id, seite: p.seite, team_id: p.team_id, team_name: null,
      absender_konto: z?.user ?? null, absender_name: null, art: p.art, text: p.text, datei_pfad: p.datei_pfad,
      datei_name: p.datei_name, datei_typ: p.datei_typ, datei_groesse: p.datei_groesse,
      geschrieben_am: p.geschrieben_am, erstellt_am: new Date(erstellt).toISOString(), zurueckgezogen_am: null,
      lokal: f ? { fehler: f } : {},
    }));
    setLokal(liste);
    // Vorschau der wartenden Fotos direkt vom Gerät
    const bilder: Record<string, string> = {};
    for (const n of liste) {
      if (n.art !== 'foto') continue;
      const b = await chatDateiLesen(n.id);
      if (b) bilder[n.id] = URL.createObjectURL(b);
    }
    setLokalBilder((alt) => { Object.values(alt).forEach((u) => URL.revokeObjectURL(u)); return bilder; });
  }, [id]);

  const laden = useCallback(async () => {
    if (!id) return;
    const [r, u] = await Promise.all([nachrichtenLaden(id, anzahl), unterlagenLaden(id)]);
    setServer(r.liste);
    setMehr(r.mehr);
    setUnterlagen(u.liste);
    setOffline(r.offline || !navigator.onLine);
    setFehler(r.offline ? null : r.fehler);
    setJetzt(new Date());
    await lokalLaden();
    // Links für Fotos, Dateien und Unterlagen (10 Minuten gültig, beim nächsten Laden neu)
    if (!r.offline) {
      const pfade = [...r.liste.filter((n) => n.datei_pfad && n.art !== 'text').map((n) => n.datei_pfad!), ...u.liste.map((x) => x.datei_pfad)];
      setLinks(await bildLinks(pfade));
    }
    if (!r.offline && !r.fehler && document.visibilityState === 'visible') {
      void gelesenSetzen(id, team).then(() => { gelesenRef.current?.(); return posteingangLaden(ansicht); });
    }
  }, [id, anzahl, team, ansicht, lokalLaden]);

  useEffect(() => { void laden(); }, [laden]);
  useChatLive(id, laden);
  // Die Warteschlange hat gesendet (oder es kam etwas dazu): Stand vom Gerät und vom Server neu
  useEffect(() => warteschlangeBeobachten((erg) => { void (erg && erg.gesendet > 0 ? laden() : lokalLaden()); }), [laden, lokalLaden]);
  // «Zurückziehen» verschwindet nach 5 Minuten von selbst
  useEffect(() => { const t = setInterval(() => setJetzt(new Date()), 30 * 1000); return () => clearInterval(t); }, []);

  const alle = useMemo(() => zusammenfuehren(server ?? [], lokal), [server, lokal]);
  const tage = useMemo(() => nachTagen(alle, jetzt), [alle, jetzt]);

  async function senden(p: Omit<ChatPayload, 'id' | 'baustelle_id' | 'seite' | 'team_id' | 'geschrieben_am'> & { id?: string }, datei?: Blob) {
    if (!ich) return;
    setSendFehler(null);
    const payload: ChatPayload = {
      id: p.id ?? crypto.randomUUID(), baustelle_id: id, seite: ich.seite, team_id: teamVon(ich),
      art: p.art, text: p.text, datei_pfad: p.datei_pfad, datei_name: p.datei_name, datei_typ: p.datei_typ, datei_groesse: p.datei_groesse,
      geschrieben_am: new Date().toISOString(),
    };
    try {
      await enqueueChat(payload, datei);
    } catch (e) {
      setSendFehler('Konnte nicht auf dem Gerät abgelegt werden: ' + (e instanceof Error ? e.message : String(e)));
      return;
    }
    await lokalLaden();
    if (supabase && navigator.onLine) void flushNachSupabase(supabase).catch(() => undefined);
  }

  async function textSenden(t: string) {
    const s = t.trim();
    if (!s) return;
    await senden({ art: 'text', text: s.slice(0, 4000), datei_pfad: null, datei_name: null, datei_typ: null, datei_groesse: null });
  }

  async function dateiSenden(f: File | null) {
    if (!f) return;
    const p = dateiPruefen(f);
    if (!p.ok) { setSendFehler(p.fehler); return; }
    const nid = crypto.randomUUID();
    if (p.art === 'foto') {
      let bild: Blob;
      try { bild = await fotoVerkleinern(f); } catch { setSendFehler('Das Bild liess sich nicht lesen.'); return; }
      const name = f.name.replace(/\.[a-z0-9]{1,8}$/i, '') + '.jpg';
      await senden({ id: nid, art: 'foto', text: null, datei_pfad: chatPfad(id, nid, crypto.randomUUID(), 'jpg'), datei_name: name.slice(0, 200), datei_typ: 'image/jpeg', datei_groesse: bild.size }, bild);
    } else {
      if (f.size > MAX_BYTES) { setSendFehler(`Zu gross (${groesseText(f.size)}) — höchstens 20 MB.`); return; }
      await senden({ id: nid, art: 'datei', text: null, datei_pfad: chatPfad(id, nid, crypto.randomUUID(), endung(f.name)), datei_name: f.name.slice(0, 200), datei_typ: f.type || null, datei_groesse: f.size }, f);
    }
  }

  async function zurueckBestaetigt(n: ChatNachricht) {
    setFrage(null);
    const f = await zurueckziehen(n.id);
    if (f) setSendFehler(f);
    void laden();
  }

  function nochmals(n: ChatNachricht) {
    void chatNochmals(n.id).then(() => supabase && flushNachSupabase(supabase)).then(() => lokalLaden());
  }

  const bildVon = (n: ChatNachricht) => (n.lokal ? lokalBilder[n.id] : n.datei_pfad ? links[n.datei_pfad] : undefined);

  return {
    kopf, server, lokal, alle, tage, links, unterlagen, offline, fehler, mehr, setAnzahl, sendFehler, frage, setFrage, jetzt,
    laden, textSenden, dateiSenden, zurueckBestaetigt, nochmals, bildVon,
  };
}
type Gespraech = ReturnType<typeof useGespraech>;

const titelVon = (k: Kopf | null) => k?.bezeichnung ?? k?.konto_nr ?? 'Baustelle';
const adresseVon = (k: Kopf | null) => (k ? [k.strasse, [k.plz, k.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '');

// ── Bausteine des Gesprächs ──────────────────────────────────────────────────────────────────

/** Dateizeichen: PDF in Firmenrot, Bilder blau, sonst die Endung */
function DateiMarke({ name, typ }: { name: string | null; typ?: string | null }) {
  const pdf = /pdf/i.test(typ ?? '') || /\.pdf$/i.test(name ?? '');
  if (pdf) return <span className="grid h-10 w-[34px] shrink-0 place-items-center rounded-[6px] bg-accent-soft text-[9px] font-extrabold text-accent" aria-hidden="true">PDF</span>;
  if (istBild(typ, name ?? '')) return <span className="grid h-10 w-[34px] shrink-0 place-items-center rounded-[6px] bg-steel-soft text-steel" aria-hidden="true"><BildIcon size={16} /></span>;
  const e = endung(name ?? '');
  return (
    <span className="grid h-10 w-[34px] shrink-0 place-items-center rounded-[6px] bg-surface-2 text-[9px] font-extrabold uppercase text-ink2" aria-hidden="true">
      {e === 'bin' ? <FileText size={16} /> : e.slice(0, 4)}
    </span>
  );
}

/** Foto gross über der Seite — Klick daneben, × oder Esc schliesst. */
function Gross({ src, onZu }: { src: string; onZu: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onZu(); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onZu]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/80 p-4 sm:p-10" role="dialog" aria-label="Foto" onClick={onZu}>
      <img src={src} alt="Foto im Chat" className="max-h-full max-w-full rounded-mittel object-contain shadow-[0_30px_80px_-20px_rgb(0_0_0/0.6)]" onClick={(e) => e.stopPropagation()} />
      <button type="button" onClick={onZu} className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-white/90 text-ink hover:bg-white" aria-label="Schliessen">
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Chefmonteur je Team — Ersatz für den Absender, wenn das Teamgerät mit dem Firmen-Zugang schreibt und die Datenbank
 * keine Person kennt (sonst stand nur «Team 1», 04.12.2026, Amir: «man soll wissen, welche Person es ist»).
 */
let chefCache: Record<string, string> | null = null;
function useChefJeTeam(): Record<string, string> {
  const [m, setM] = useState<Record<string, string>>(chefCache ?? {});
  useEffect(() => {
    if (chefCache || !supabase) return;
    void supabase.from('team').select('id,chefmonteur:chefmonteur_id(name)').then(({ data }) => {
      const r: Record<string, string> = {};
      for (const t of (data ?? []) as unknown as { id: string; chefmonteur: { name: string | null } | null }[]) {
        if (t.chefmonteur?.name) r[t.id] = t.chefmonteur.name;
      }
      chefCache = r;
      setM(r);
    });
  }, []);
  return m;
}

function Blase({ n, eigen, ich, konto, jetzt, bild, mitKopf, onZurueck, onNochmals, onGross }: {
  n: ChatNachricht; eigen: boolean; ich: Ich; konto: string | null; jetzt: Date; bild?: string; mitKopf: boolean;
  onZurueck: (n: ChatNachricht) => void; onNochmals: (n: ChatNachricht) => void; onGross: (src: string) => void;
}) {
  // Zurückgezogene kommen hier nicht an — zusammenfuehren/nachTagen lassen sie weg (T-50)
  const andererTeam = ich.seite === 'team' && n.seite === 'team' && !eigen;
  const zeit = uhr(n.lokal ? n.geschrieben_am : n.erstellt_am);
  // Eigene Nachricht im Büro: «Sie»; Team: fett der Team-Name, dahinter der Vorname; Büro: fett der Name
  const sie = eigen && ich.seite === 'buero' && !!konto && (n.absender_konto === konto || !!n.lokal);
  const chefJeTeam = useChefJeTeam();
  // Person: wer geschrieben hat; schrieb das Teamgerät ohne persönliches Konto, der Chefmonteur des Teams
  const person = n.absender_name?.trim() || (n.seite === 'team' && n.team_id ? chefJeTeam[n.team_id] ?? null : null);
  const fett = n.seite === 'team' ? (n.team_name ?? 'Team') : (n.absender_name?.trim() || 'Büro');
  const zusatz = n.seite === 'team' && person ? ` · ${person}` : '';
  return (
    <div className={'flex max-w-[85%] flex-col gap-1 sm:max-w-[62%] ' + (eigen ? 'items-end self-end ' : 'items-start self-start ') + (mitKopf ? 'mt-[10px] first:mt-0' : 'mt-1')}>
      {mitKopf && (
        <span className="flex items-center gap-1 px-1 text-[11.5px] leading-[1.5] text-ink3">
          {sie ? <span>Sie</span> : <><span className="font-semibold text-ink2" data-bleibt-deutsch>{fett}</span>{zusatz && <span data-bleibt-deutsch>{zusatz}</span>}</>}
          {andererTeam && <span>{' · anderes Team'}</span>}
          <span aria-hidden="true">·</span>
          {!n.lokal && spaeterGesendet(n) && <span>{`geschrieben ${uhr(n.geschrieben_am)} ·`}</span>}
          <span className="tabular-nums">{zeit}</span>
          {n.lokal && !n.lokal.fehler && <Clock size={11} className="text-amber-deep" aria-label="wartet" />}
        </span>
      )}

      {n.art === 'foto' && (bild
        ? <button type="button" onClick={() => onGross(bild)} className="block h-[150px] w-[240px] max-w-full overflow-hidden rounded-gross bg-surface-2" title={zeit}>
            <img src={bild} alt="Foto im Chat" className="h-full w-full object-cover" loading="lazy" />
          </button>
        : <span className="grid h-[150px] w-[240px] place-items-center rounded-gross bg-surface-2 text-ink3"><BildIcon size={22} aria-hidden="true" /></span>)}

      {n.art === 'datei' && (
        <a href={bild ?? undefined} target="_blank" rel="noreferrer" title={zeit}
          className={'flex w-[280px] max-w-full items-center gap-2.5 rounded-gross border border-line bg-surface px-3 py-2.5 transition-colors hover:border-line-strong ' + (bild ? '' : 'pointer-events-none')}>
          <DateiMarke name={n.datei_name} typ={n.datei_typ} />
          <span className="min-w-0 leading-[1.5]">
            <span className="block truncate text-[13px] font-semibold text-ink" data-bleibt-deutsch>{titelAusName(n.datei_name ?? 'Datei')}</span>
            <span className="block text-[11.5px] text-ink3">{endung(n.datei_name ?? '').toUpperCase()} · {groesseText(n.datei_groesse)}</span>
          </span>
        </a>
      )}

      {n.text && (
        <p
          title={zeit}
          dir="auto"
          data-bleibt-deutsch
          className={
            'max-w-full whitespace-pre-wrap break-words border px-[13px] py-[10px] text-[13.5px] leading-[1.45] ' +
            (eigen ? 'rounded-[16px_16px_6px_16px] border-ink bg-ink text-[#f5f3ef]' : 'rounded-[16px_16px_16px_6px] border-line bg-surface text-ink')
          }
        >
          {n.text}
        </p>
      )}

      {n.lokal?.fehler && (
        <p className="text-right text-[11.5px] text-amber-deep">
          <span>Nicht gesendet:</span> {n.lokal.fehler}{' '}
          <button type="button" className="font-semibold underline" onClick={() => onNochmals(n)}>Nochmals</button>
        </p>
      )}
      {n.lokal && !n.lokal.fehler && <span className="px-1 text-[11px] text-amber-deep">wartet — geht raus, sobald Netz da ist</span>}
      {zurueckziehbar(n, konto, jetzt) && (
        <button type="button" onClick={() => onZurueck(n)} className="inline-flex items-center gap-1 px-1 text-[11px] font-semibold text-ink3 hover:text-ink">
          <Undo2 size={11} aria-hidden="true" /> Zurückziehen
        </button>
      )}
    </div>
  );
}

/** Der Verlauf mit Tagestrennern. `trennerOben`: am Handy kleben die Trenner unter der Kopfzeile; am Bildschirm stehen sie fest wie im Konzept. */
function Verlauf({ g, ich, trennerOben }: { g: Gespraech; ich: Ich; trennerOben: string }) {
  const konto = zugang()?.user ?? null;
  const ende = useRef<HTMLDivElement | null>(null);
  const erstesMal = useRef(true);
  const [gross, setGross] = useState<string | null>(null);
  const zu = useCallback(() => setGross(null), []);

  // Nach unten: beim ersten Laden und wenn eine neue Nachricht dazukommt
  // Nur wenn die neueste Nachricht wirklich neuer ist: wird die letzte zurückgezogen (T-50), rückt die vorherige nach —
  // das ist kein Grund zu scrollen (sonst springt der Verlauf nach unten, wenn man weiter oben liest).
  const neueste = g.alle.length ? g.alle.reduce((a, b) => (a.erstellt_am > b.erstellt_am ? a : b)) : null;
  const letzte = neueste?.id ?? '';
  const bisher = useRef('');
  useEffect(() => {
    if (!neueste) return;
    const zeit = neueste.erstellt_am;
    if (!erstesMal.current && zeit <= bisher.current) return;
    bisher.current = zeit;
    ende.current?.scrollIntoView({ block: 'end', behavior: erstesMal.current ? 'auto' : 'smooth' });
    erstesMal.current = false;
  }, [letzte]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section aria-label="Nachrichten" className="flex flex-col">
      {g.mehr && (
        <div className="pb-2 text-center">
          <button type="button" className="btn-ghost text-xs" onClick={() => g.setAnzahl((a) => a + 200)}>Ältere Nachrichten laden</button>
        </div>
      )}
      {g.server === null && g.lokal.length === 0 ? <p className="py-10 text-center text-sm text-ink3">Lädt …</p>
        : g.alle.length === 0 ? (
          <div className="mx-auto flex max-w-sm flex-col items-center py-14 text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-surface text-ink3 ring-1 ring-line"><MessagesSquare size={20} aria-hidden="true" /></span>
            <p className="mt-3 text-[14px] font-semibold text-ink">Noch keine Nachricht</p>
            <p className="mt-1 text-[13px] leading-relaxed text-ink3">
              {ich.seite === 'buero'
                ? 'Was hier steht, sieht der Chefmonteur jedes Teams, das auf dieser Baustelle eingeplant ist — am Handy, mit Benachrichtigung.'
                : 'Was hier steht, sieht das Büro sofort.'}
            </p>
          </div>
        ) : g.tage.map((t) => (
          <div key={t.tag} className="flex flex-col">
            <div className={'z-10 flex justify-center pb-[10px] pt-1.5 first:pt-0 ' + trennerOben}>
              <span className="rounded-full border border-line bg-surface px-[10px] py-[3px] text-[11.5px] leading-[1.5] text-ink3">{t.tag}</span>
            </div>
            {t.nachrichten.map((n, i) => {
              const vor = t.nachrichten[i - 1];
              const eigen = istEigene(n, ich);
              // Wie im Konzept: jede Nachricht mit Absender und Zeit — ausser sie folgt in derselben Minute vom selben Absender
              const mitKopf = !vor || vor.seite !== n.seite || vor.team_id !== n.team_id || vor.absender_name !== n.absender_name
                || uhr(vor.erstellt_am) !== uhr(n.erstellt_am) || vor.art !== 'text';
              return (
                <Blase key={n.id} n={n} eigen={eigen} ich={ich} konto={konto} jetzt={g.jetzt} bild={g.bildVon(n)} mitKopf={mitKopf}
                  onZurueck={g.setFrage} onNochmals={g.nochmals} onGross={setGross} />
              );
            })}
          </div>
        ))}
      <div ref={ende} className="h-1" />
      {gross && <Gross src={gross} onZu={zu} />}
    </section>
  );
}

function ZurueckFrage({ g }: { g: Gespraech }) {
  if (!g.frage) return null;
  const n = g.frage;
  return (
    <div className="card mb-3 space-y-2 border-line-strong" role="alertdialog" aria-label="Zurückziehen?">
      <p className="text-[14px] font-semibold">Nachricht zurückziehen?</p>
      <p className="text-[13px] text-ink3">Sie bleibt durchgestrichen sichtbar — gelöscht wird nichts.</p>
      <div className="flex gap-2">
        <button type="button" className="btn-ghost flex-1" onClick={() => g.setFrage(null)}>Abbrechen</button>
        <button type="button" className="btn-ghost flex-1 text-accent-deep" onClick={() => void g.zurueckBestaetigt(n)}>Zurückziehen</button>
      </div>
    </div>
  );
}

/** Schreiben: Schnellantworten darüber, dann ein Feld mit Kamera, Anhang und Senden (Masse wie Konzept B). */
function Eingabe({ g, schnell, platzhalter, gross, pc = false }: { g: Gespraech; schnell: readonly string[]; platzhalter: string; gross: boolean; pc?: boolean }) {
  const [text, setText] = useState('');
  const kamera = useRef<HTMLInputElement | null>(null);
  const anhang = useRef<HTMLInputElement | null>(null);
  const feld = useRef<HTMLTextAreaElement | null>(null);
  // Am Handy grössere Tasten (Daumen, Handschuhe), am Bildschirm wie im Konzept
  const ik = gross ? 'h-11 w-11' : 'h-[34px] w-[34px]';
  const senden = gross ? 'h-11 w-11' : 'h-9 w-9';

  function schicken(t: string) {
    if (!t.trim()) return;
    setText('');
    if (feld.current) feld.current.style.height = '';
    void g.textSenden(t);
  }

  return (
    <div>
      {schnell.length > 0 && (
        /* Wischbar mit weichem Rand und Pfeil (T-36: die letzte Antwort war ohne Hinweis abgeschnitten) */
        <Wisch className={'pb-[10px] ' + (pc ? 'px-7' : '')}>
          <div className="flex w-max gap-1.5">
          {schnell.map((s) => (
            <button key={s} type="button" className="shrink-0 rounded-full border border-line bg-surface px-[11px] py-1.5 text-[12px] leading-[1.5] text-ink2 transition-colors hover:border-line-strong hover:text-ink max-sm:min-h-11 max-sm:px-3.5 max-sm:text-[13px]" onClick={() => schicken(s)}>{s}</button>
          ))}
          </div>
        </Wisch>
      )}
      {g.sendFehler && <p className={'mb-2 text-[12.5px] text-accent-deep ' + (pc ? 'px-7' : '')} role="alert">{g.sendFehler}</p>}
      <div className={'flex items-center gap-2 rounded-gross ' + (pc ? 'mx-6 mb-5 ' : '') + ' border border-line bg-surface py-2 pl-3.5 pr-2 shadow-[0_8px_24px_-16px_rgb(17_17_19/0.25)] focus-within:border-line-strong'}>
        <input ref={kamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void g.dateiSenden(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        <input ref={anhang} type="file" accept="image/*,application/pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.txt" className="hidden" onChange={(e) => { void g.dateiSenden(e.target.files?.[0] ?? null); e.target.value = ''; }} />
        <button type="button" onClick={() => kamera.current?.click()} className={'grid shrink-0 place-items-center self-end rounded-mittel text-ink3 transition-colors hover:bg-surface-2 hover:text-ink ' + ik} aria-label="Foto aufnehmen" title="Foto">
          <Camera size={18} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => anhang.current?.click()} className={'grid shrink-0 place-items-center self-end rounded-mittel text-ink3 transition-colors hover:bg-surface-2 hover:text-ink ' + ik} aria-label="Datei anhängen" title="Datei oder Plan (bis 20 MB)">
          <Paperclip size={18} strokeWidth={1.7} aria-hidden="true" />
        </button>
        <textarea
          ref={feld}
          rows={1}
          value={text}
          maxLength={4000}
          onChange={(e) => { setText(e.target.value); e.target.style.height = ''; e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px'; }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); schicken(text); } }}
          placeholder={platzhalter}
          aria-label="Nachricht schreiben"
          className={'min-w-0 flex-1 resize-none bg-transparent py-1.5 text-ink outline-none placeholder:text-ink3 ' + (gross ? 'text-[15px] leading-snug' : 'text-[13.5px] leading-[1.5]')}
        />
        <button type="button" onClick={() => schicken(text)} disabled={!text.trim()} className={'grid shrink-0 place-items-center self-end rounded-mittel bg-gradient-to-br from-[#ff6d4c] via-accent to-[#9c1409] text-white shadow-[0_10px_22px_-10px_rgb(224_48_30/0.7)] transition hover:brightness-105 disabled:cursor-default ' + senden} aria-label="Senden">
          <ArrowUp size={18} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

// ── Unterlagen ───────────────────────────────────────────────────────────────────────────────

/** Unterlage ablegen und aus-/einblenden — gemeinsam für den Reiter und die Infospalte. */
function useAblegen(baustelle: string, onNeu: () => void) {
  const [datei, setDatei] = useState<File | null>(null);
  const [titel, setTitel] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; ok: boolean } | null>(null);
  const eingabe = useRef<HTMLInputElement | null>(null);

  function waehlen(f: File | null) {
    setMeldung(null);
    if (!f) { setDatei(null); return; }
    const p = dateiPruefen(f);
    if (!p.ok) { setMeldung({ text: p.fehler, ok: false }); return; }
    if (f.size > MAX_BYTES) { setMeldung({ text: `Zu gross (${groesseText(f.size)}) — höchstens 20 MB.`, ok: false }); return; }
    setDatei(f);
    setTitel(titelAusName(f.name));
  }
  function abbrechen() {
    setDatei(null);
    setTitel('');
    if (eingabe.current) eingabe.current.value = '';
  }
  async function ablegen() {
    if (!datei) return;
    setLaeuft(true);
    const f = await unterlageAblegen(baustelle, datei, titel);
    setLaeuft(false);
    if (f) { setMeldung({ text: f, ok: false }); return; }
    setMeldung({ text: `«${titel || datei.name}» ist abgelegt — das Team sieht es am Handy.`, ok: true });
    abbrechen();
    onNeu();
  }
  async function umschalten(u: Unterlage) {
    const f = await unterlageAusblenden(u.id, !u.ausgeblendet_am);
    if (f) setMeldung({ text: f, ok: false });
    onNeu();
  }
  return { datei, titel, setTitel, laeuft, meldung, eingabe, waehlen, abbrechen, ablegen, umschalten };
}

const DATEI_ARTEN = 'application/pdf,image/*,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.txt';

function AusblendenKnopf({ u, onKlick, klein = false }: { u: Unterlage; onKlick: () => void; klein?: boolean }) {
  return (
    <button
      type="button"
      onClick={onKlick}
      className={'grid shrink-0 place-items-center rounded-mittel text-ink3 transition-colors hover:bg-surface-2 hover:text-ink ' + (klein ? 'h-8 w-8' : 'h-9 w-9 bg-surface-2 text-ink2')}
      aria-label={u.ausgeblendet_am ? 'Wieder einblenden' : 'Ausblenden'}
      title={u.ausgeblendet_am ? 'Wieder einblenden' : 'Ausblenden — das Team sieht sie nicht mehr, gelöscht wird nichts'}
    >
      {u.ausgeblendet_am ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
    </button>
  );
}

/** Reiter «Unterlagen» (Handy, und am Bildschirm unter 1280 px) */
function Unterlagen({ baustelle, buero, liste, links, offline, onNeu }: {
  baustelle: string; buero: boolean; liste: Unterlage[] | null; links: Record<string, string>; offline: boolean; onNeu: () => void;
}) {
  const a = useAblegen(baustelle, onNeu);
  const [alteZeigen, setAlteZeigen] = useState(false);
  const sichtbar = (liste ?? []).filter((u) => !u.ausgeblendet_am);
  const ausgeblendet = (liste ?? []).filter((u) => u.ausgeblendet_am);
  const zeile = (u: Unterlage) => {
    const link = links[u.datei_pfad];
    return (
      <li key={u.id} className={'flex items-center gap-3 px-4 py-3 ' + (u.ausgeblendet_am ? 'opacity-60' : '')}>
        <DateiMarke name={u.datei_name} typ={u.datei_typ} />
        <a href={link} target="_blank" rel="noreferrer" className={'min-w-0 flex-1 ' + (link ? '' : 'pointer-events-none')}>
          <span className="block truncate text-[14.5px] font-medium text-ink" data-bleibt-deutsch>{u.titel}</span>
          <span className="block truncate text-[11.5px] text-ink3">
            <span data-bleibt-deutsch>{u.datei_name}</span> · {groesseText(u.datei_groesse)} · {listenZeit(u.erstellt_am, new Date())}{u.von_name ? ` · ${u.von_name}` : ''}
          </span>
        </a>
        {buero
          ? <AusblendenKnopf u={u} onKlick={() => void a.umschalten(u)} />
          : link && <span className="link shrink-0 text-[12px]">Öffnen</span>}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {buero && (
        <section className="card space-y-3">
          <p className="text-[15px] font-semibold">Unterlage ablegen</p>
          <p className="text-[13px] text-ink3">Pläne, PDFs, Fotos — bis 20 MB. Der Chefmonteur des eingeplanten Teams öffnet sie am Handy.</p>
          {offline ? <Hinweis>Zum Ablegen braucht es Netz.</Hinweis> : (
            <>
              <input ref={a.eingabe} type="file" className="block w-full text-[13px] text-ink2 file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-ink"
                accept={DATEI_ARTEN} onChange={(e) => a.waehlen(e.target.files?.[0] ?? null)} aria-label="Datei wählen" />
              {a.datei && (
                <>
                  <label className="block">
                    <span className="lbl">Titel</span>
                    <input className="field" value={a.titel} maxLength={120} onChange={(e) => a.setTitel(e.target.value)} />
                  </label>
                  <button type="button" className="cta flex items-center justify-center gap-2" disabled={a.laeuft || !a.titel.trim()} onClick={() => void a.ablegen()}>
                    <Upload size={17} aria-hidden="true" /> {a.laeuft ? 'Wird abgelegt …' : `Ablegen (${groesseText(a.datei.size)})`}
                  </button>
                </>
              )}
            </>
          )}
          {a.meldung && <p className={'text-[13px] ' + (a.meldung.ok ? 'text-good-deep' : 'text-accent-deep')} role="status">{a.meldung.text}</p>}
        </section>
      )}

      {liste === null ? <p className="card text-sm text-ink3">Lädt …</p>
        : sichtbar.length === 0 && ausgeblendet.length === 0 ? (
          <div className="card flex items-start gap-3">
            <FileText size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" />
            <p className="text-sm text-ink2">{buero ? 'Noch keine Unterlagen zu dieser Baustelle.' : 'Das Büro hat noch keine Unterlagen abgelegt.'}</p>
          </div>
        ) : (
          <>
            {sichtbar.length > 0 && <ul className="card divide-y divide-line overflow-hidden p-0">{sichtbar.map(zeile)}</ul>}
            {buero && ausgeblendet.length > 0 && (
              <div>
                <button type="button" className="px-1 text-xs font-semibold text-ink3 hover:text-ink" onClick={() => setAlteZeigen((x) => !x)}>
                  {alteZeigen ? 'Ausgeblendete verbergen' : `${ausgeblendet.length} ausgeblendet — zeigen`}
                </button>
                {alteZeigen && <ul className="card mt-2 divide-y divide-line overflow-hidden p-0">{ausgeblendet.map(zeile)}</ul>}
              </div>
            )}
          </>
        )}
      {!buero && offline && (liste?.length ?? 0) > 0 && <p className="px-1 text-[12px] text-ink3">Ohne Netz — zum Öffnen braucht es Netz.</p>}
    </div>
  );
}

// ── Infospalte (Bildschirm) ──────────────────────────────────────────────────────────────────

function InfoInhalt({ id, g, teams }: { id: string; g: Gespraech; teams: BaustellenTeam[] | null }) {
  const ansicht = useAnsicht();
  const planung = !!ansicht && seitenFuer(ansicht).includes('planung');
  const a = useAblegen(id, () => void g.laden());
  const [alteZeigen, setAlteZeigen] = useState(false);
  const [alleFotos, setAlleFotos] = useState(false);
  const [gross, setGross] = useState<string | null>(null);
  const zu = useCallback(() => setGross(null), []);
  const jetzt = new Date();
  const sichtbar = (g.unterlagen ?? []).filter((u) => !u.ausgeblendet_am);
  const ausgeblendet = (g.unterlagen ?? []).filter((u) => u.ausgeblendet_am);
  const fotos = fotosAus(g.alle);
  const zeigeFotos = alleFotos ? fotos : fotos.slice(0, 6);
  const k = g.kopf;
  const adresse = adresseVon(k);
  const karte = 'flex items-center gap-2.5 rounded-mittel border border-line bg-surface px-3 py-2.5';
  const leer = 'text-[12px] leading-[1.5] text-ink3';

  const karteU = (u: Unterlage) => {
    const link = g.links[u.datei_pfad];
    return (
      <li key={u.id} className={'group ' + karte + ' transition-colors hover:border-line-strong ' + (u.ausgeblendet_am ? 'opacity-60' : '')}>
        <DateiMarke name={u.datei_name} typ={u.datei_typ} />
        <a href={link} target="_blank" rel="noreferrer" className={'min-w-0 flex-1 leading-[1.5] ' + (link ? '' : 'pointer-events-none')} title={`${u.datei_name} · ${groesseText(u.datei_groesse)}`}>
          <span className="block truncate text-[13px] font-semibold text-ink" data-bleibt-deutsch>{u.titel}</span>
          <span className="block truncate text-[11.5px] text-ink3">{tagText(u.erstellt_am, jetzt)}{u.von_name ? ` · ${u.von_name}` : ''}</span>
        </a>
        <span className="opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
          <AusblendenKnopf u={u} onKlick={() => void a.umschalten(u)} klein />
        </span>
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <section>
        <Titelchen className="mb-2">Teams auf der Baustelle</Titelchen>
        {teams === null ? <p className={leer}>Lädt …</p>
          : teams.length === 0 ? (
            <p className={leer}>
              Noch kein Team auf dieser Baustelle.
              {planung && <> <Link to="/planung" className="font-medium text-ink2 underline-offset-2 hover:text-ink hover:underline">In der Planung einteilen ›</Link></>}
            </p>
          ) : (
            <ul className="flex flex-col gap-1.5">
              {teams.map((t) => {
                const namen = teamNamenText(t);
                return (
                  <li key={t.team_id} className={karte}>
                    <Kuerzel text={kuerzelVon(t.team)} schluessel={t.team_id} klein />
                    <span className="min-w-0 leading-[1.5]">
                      <span className="block truncate text-[13px] font-semibold text-ink">{t.team}</span>
                      <span className="block truncate text-[11.5px] text-ink3">{teamText(t)}</span>
                      {namen && <span className="mt-0.5 block text-[11.5px] leading-[1.45] text-ink2" data-bleibt-deutsch>{namen}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between gap-2">
          <Titelchen>{`Unterlagen · ${sichtbar.length}`}</Titelchen>
          {!g.offline && (
            <button type="button" onClick={() => a.eingabe.current?.click()} className="inline-flex items-center gap-1 text-[11.5px] font-medium text-ink3 transition-colors hover:text-ink" title="Plan oder PDF ablegen — das Team öffnet es am Handy">
              <Upload size={12} aria-hidden="true" /> Hochladen
            </button>
          )}
          <input ref={a.eingabe} type="file" className="hidden" accept={DATEI_ARTEN} onChange={(e) => a.waehlen(e.target.files?.[0] ?? null)} aria-label="Datei wählen" />
        </div>
        {a.datei && (
          <div className="mb-1.5 space-y-2 rounded-mittel border border-line bg-ground p-2.5">
            <label className="block">
              <span className="mb-1 block text-[11.5px] text-ink3">Titel — das Team sieht ihn am Handy</span>
              <input className="field py-2 text-[13px]" value={a.titel} maxLength={120} onChange={(e) => a.setTitel(e.target.value)} autoFocus />
            </label>
            <div className="flex gap-1.5">
              <button type="button" className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-gradient-to-br from-[#ff6d4c] via-accent to-[#9c1409] text-white shadow-[0_10px_22px_-10px_rgb(224_48_30/0.7)] px-3 py-2 text-[12.5px] font-semibold disabled:opacity-50" disabled={a.laeuft || !a.titel.trim()} onClick={() => void a.ablegen()}>
                <Upload size={14} aria-hidden="true" /> {a.laeuft ? 'Wird abgelegt …' : `Ablegen (${groesseText(a.datei.size)})`}
              </button>
              <button type="button" className="rounded-mittel px-3 py-2 text-[12.5px] font-medium text-ink2 hover:bg-surface-2" onClick={a.abbrechen}>Abbrechen</button>
            </div>
          </div>
        )}
        {a.meldung && <p className={'mb-1.5 text-[12px] ' + (a.meldung.ok ? 'text-good-deep' : 'text-accent-deep')} role="status">{a.meldung.text}</p>}
        {g.unterlagen === null ? <p className={leer}>Lädt …</p>
          : sichtbar.length === 0 && !a.datei ? <p className={leer}>Noch keine Unterlagen. Pläne und PDFs hier ablegen — das Team öffnet sie am Handy.</p>
          : <ul className="flex flex-col gap-1.5">{sichtbar.map(karteU)}</ul>}
        {ausgeblendet.length > 0 && (
          <div className="mt-1.5">
            <button type="button" className="text-[11.5px] text-ink3 hover:text-ink" onClick={() => setAlteZeigen((x) => !x)}>
              {alteZeigen ? 'Ausgeblendete verbergen' : `${ausgeblendet.length} ausgeblendet — zeigen`}
            </button>
            {alteZeigen && <ul className="mt-1.5 flex flex-col gap-1.5">{ausgeblendet.map(karteU)}</ul>}
          </div>
        )}
      </section>

      <section>
        <Titelchen className="mb-2">{`Fotos · ${fotos.length}`}</Titelchen>
        {fotos.length === 0 ? <p className={leer}>Noch keine Fotos im Chat.</p> : (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {zeigeFotos.map((f) => {
                const src = g.bildVon(f);
                return src
                  ? <button key={f.id} type="button" onClick={() => setGross(src)} className="aspect-square overflow-hidden rounded-klein bg-surface-2 transition hover:opacity-90" title={`${absenderText(f)} · ${listenZeit(f.erstellt_am, jetzt)}`}>
                      <img src={src} alt="Foto im Chat" className="h-full w-full object-cover" loading="lazy" />
                    </button>
                  : <span key={f.id} className="grid aspect-square place-items-center rounded-klein bg-surface-2 text-ink3"><BildIcon size={16} aria-hidden="true" /></span>;
              })}
            </div>
            {fotos.length > 6 && (
              <button type="button" className="mt-1.5 text-[11.5px] text-ink3 hover:text-ink" onClick={() => setAlleFotos((x) => !x)}>
                {alleFotos ? 'Weniger zeigen' : `Alle ${fotos.length} zeigen`}
              </button>
            )}
          </>
        )}
      </section>

      <section>
        <Titelchen className="mb-2">Ort</Titelchen>
        {k?.lat != null && k?.lon != null ? (
          <Suspense fallback={<div className="h-[110px] rounded-mittel bg-surface-2" />}>
            <OrtVorschau lat={k.lat} lon={k.lon} titel={adresse} />
          </Suspense>
        ) : (
          <p className={'flex items-start gap-1.5 ' + leer}>
            <MapPin size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span data-bleibt-deutsch>{adresse || 'Kein Ort hinterlegt — in Verwaltung → Baustellen nachtragen.'}</span>
          </p>
        )}
      </section>
      {/* Bautagebuch dieser Baustelle (T-69, nur mit funk_bautagebuch — der Knopf prüft es selbst) */}
      <BautagebuchKnopf baustelle={{ id, name: titelVon(k) }} />
      {gross && <Gross src={gross} onZu={zu} />}
    </div>
  );
}

// ── Bildschirm: Liste | Gespräch | Infos ─────────────────────────────────────────────────────

/** Büro am Bildschirm (ab 1024 px): eine Seite über die ganze Breite. `id` null: noch keine Baustelle gewählt. */
function ChatBildschirm({ id }: { id: string | null }) {
  const ich: Ich = { seite: 'buero' };
  const l = useChatListe(ich);
  const [filter, setFilter] = useState<ListenFilter>('alle');
  const navigate = useNavigate();
  const xl = useBreite(1280);

  // /chat ohne Wahl: gleich die oberste aktive Baustelle öffnen (ersetzt den Eintrag — «Zurück» verlässt den Chat)
  const oberste = l.liste ? listeGruppieren(l.liste).aktiv[0]?.baustelle_id ?? null : null;
  useEffect(() => {
    if (!id && oberste) navigate(`/chat/${oberste}`, { replace: true });
  }, [id, oberste, navigate]);

  return (
    <Shell vollbild krume="Gespräch">
      {/* Masse wie Konzept B (Amir 04.12.2026): Liste 340, Infos 300 ab 1280 px, Gespräch dazwischen */}
      <div className="grid h-dvh grid-cols-[340px_minmax(0,1fr)] bg-ground xl:grid-cols-[340px_minmax(0,1fr)_300px]">
        <aside className="flex min-h-0 flex-col border-r border-line bg-surface" aria-label="Baustellen">
          <div className="px-[18px] pb-3 pt-5">
            <h1 className="text-[18px] font-bold leading-[1.15] tracking-[-0.01em] text-ink">Baustellen-Chat</h1>
            <p className="mt-0.5 text-[12.5px] leading-[1.5] text-ink3">Mit den Chefmonteuren, je Baustelle</p>
            <div className="mt-3"><SuchFeld l={l} pc /></div>
            {(l.liste?.length ?? 0) > 0 && <div className="mt-[10px]"><FilterPillen wert={filter} aendern={setFilter} liste={l.liste ?? []} /></div>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
            {l.offline && <div className="px-4 pt-2"><Hinweis>Ohne Netz — gezeigt wird der letzte Stand.</Hinweis></div>}
            {l.fehler && !l.offline && <div className="px-4 pt-2"><Hinweis><span>Liste konnte nicht geladen werden.</span> {l.fehler}</Hinweis></div>}
            <ListenInhalt l={l} ich={ich} filter={filter} aktivId={id} pc />
          </div>
        </aside>

        {id ? <GespraechBildschirm key={id} id={id} xl={xl} onGelesen={() => void l.laden()} /> : (
          <section className="grid place-items-center xl:col-span-2">
            <div className="max-w-xs text-center">
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-surface text-ink3 ring-1 ring-line"><MessagesSquare size={22} aria-hidden="true" /></span>
              <p className="mt-4 text-[15px] font-semibold text-ink">{l.liste === null ? 'Lädt …' : 'Baustelle wählen'}</p>
              {l.liste !== null && <p className="mt-1 text-[13px] leading-relaxed text-ink3">Links eine Baustelle antippen oder suchen — Nachrichten, Fotos und Pläne gehen an die Chefmonteure der eingeplanten Teams.</p>}
            </div>
          </section>
        )}
      </div>
    </Shell>
  );
}

function GespraechBildschirm({ id, xl, onGelesen }: { id: string; xl: boolean; onGelesen: () => void }) {
  const ansicht = useAnsicht();
  const ich: Ich = { seite: 'buero' };
  const g = useGespraech(id, ich, ansicht, onGelesen);
  const [params, setParams] = useSearchParams();
  const [teams, setTeams] = useState<BaustellenTeam[] | null>(() => vorratLesen<BaustellenTeam[]>(`teams:${id}`));
  const [infoOffen, setInfoOffen] = useState(false);

  // Teams, die hier geschrieben haben, zählen auch (T-52) — neu laden, wenn ein weiteres Team dazukommt
  const chatTeams = useMemo(() => chatTeamsAus(g.alle), [g.alle]);
  const chatSchluessel = chatTeams.map((x) => x.team_id).sort().join(',');
  const chatTeamsRef = useRef(chatTeams);
  useEffect(() => { chatTeamsRef.current = chatTeams; }, [chatTeams]);
  useEffect(() => {
    let aktiv = true;
    void teamsLaden(id, chatTeamsRef.current).then((t) => { if (aktiv) setTeams(t ?? []); });
    return () => { aktiv = false; };
  }, [id, chatSchluessel]);
  useEffect(() => {
    if (!infoOffen) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setInfoOffen(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [infoOffen]);
  useEffect(() => { if (xl) setInfoOffen(false); }, [xl]);

  // Ab 1280 px stehen die Unterlagen rechts — der Reiter fällt weg
  const tab: 'nachrichten' | 'unterlagen' = !xl && params.get('tab') === 'unterlagen' ? 'unterlagen' : 'nachrichten';
  const sichtbareUnterlagen = (g.unterlagen ?? []).filter((u) => !u.ausgeblendet_am).length;
  const chip = heuteChip(teams ?? []);
  const titel = titelVon(g.kopf);
  const adresse = adresseVon(g.kopf);

  return (
    <>
      <section className="flex min-h-0 min-w-0 flex-col" aria-label={titel}>
        <header className="flex h-[72px] shrink-0 items-center gap-[14px] border-b border-line bg-white/70 px-6">
          <div className="min-w-0 flex-1" data-bleibt-deutsch>
            <div className="flex min-w-0 items-baseline gap-2">
              {g.kopf && <span className="knr shrink-0 text-[12px]">{g.kopf.konto_nr}</span>}
              <h2 className="truncate text-[16px] font-bold leading-[1.5] tracking-[-0.01em] text-ink">{titel}</h2>
            </div>
            {adresse && <p className="mt-px truncate text-[12.5px] leading-[1.5] text-ink3">{adresse}</p>}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {/* Unter 1280 px stehen die Teams in der Schublade «Infos» — der Platz gehört dem Namen der Baustelle */}
            {chip && xl && (
              <span className="inline-flex max-w-[260px] items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-surface px-[10px] py-[5px] text-[12px] leading-[1.5] text-ink2" title={chip}>
                <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-good" aria-hidden="true" />
                <span className="truncate">{chip}</span>
              </span>
            )}
            {!xl && (
              <>
                <Segment
                  label="Bereich"
                  wert={tab}
                  aendern={(w) => setParams(w === 'unterlagen' ? { tab: 'unterlagen' } : {}, { replace: true })}
                  optionen={[
                    { wert: 'nachrichten', text: 'Nachrichten' },
                    { wert: 'unterlagen', text: <>Unterlagen{sichtbareUnterlagen > 0 && <span className="zahl opacity-60">{sichtbareUnterlagen}</span>}</> },
                  ]}
                />
                <button type="button" onClick={() => setInfoOffen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] font-semibold text-ink2 transition-colors hover:border-line-strong hover:text-ink" aria-expanded={infoOffen}>
                  <Info size={15} aria-hidden="true" /> Infos
                </button>
              </>
            )}
          </div>
        </header>

        {tab === 'unterlagen' ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 lg:px-8">
            <div className="mx-auto max-w-2xl">
              <Unterlagen baustelle={id} buero liste={g.unterlagen} links={g.links} offline={g.offline} onNeu={() => void g.laden()} />
            </div>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-[10px] pt-[22px]">
              {(g.offline || g.fehler) && (
                <div className="pb-3">
                  {g.offline && <Hinweis>Ohne Netz — gezeigt wird der letzte Stand. Neue Nachrichten gehen raus, sobald Netz da ist.</Hinweis>}
                  {g.fehler && !g.offline && <Hinweis><span>Chat konnte nicht geladen werden.</span> {/Berechtigung|permission|row-level/i.test(g.fehler) ? 'Kein Zugang zu dieser Baustelle.' : g.fehler}</Hinweis>}
                </div>
              )}
              <Verlauf g={g} ich={ich} trennerOben="" />
            </div>
            <div className="shrink-0 pt-[10px]">
              <div className="px-7"><ZurueckFrage g={g} /></div>
              <Eingabe g={g} schnell={SCHNELL_ANTWORTEN_BUERO} platzhalter="Nachricht an die Chefmonteure dieser Baustelle …" gross={false} pc />
            </div>
          </>
        )}
      </section>

      {xl && (
        <aside className="min-h-0 overflow-y-auto border-l border-line bg-surface px-[18px] py-5 [scrollbar-width:thin]" aria-label="Infos zur Baustelle">
          <InfoInhalt id={id} g={g} teams={teams} />
        </aside>
      )}

      {!xl && infoOffen && (
        <div className="fixed inset-0 z-40" role="dialog" aria-label="Infos zur Baustelle">
          <button type="button" className="absolute inset-0 h-full w-full cursor-default bg-ink/20" aria-label="Schliessen" onClick={() => setInfoOffen(false)} />
          <div className="schublade-rein absolute inset-y-0 right-0 w-[340px] max-w-[90vw] overflow-y-auto bg-surface px-5 pb-8 pt-5 shadow-[-30px_0_60px_-20px_rgb(17_17_19/0.35)]">
            <div className="mb-5 flex items-center justify-between">
              <p className="text-[15px] font-semibold text-ink">Infos zur Baustelle</p>
              <button type="button" onClick={() => setInfoOffen(false)} className="grid h-8 w-8 place-items-center rounded-full text-ink3 hover:bg-surface-2 hover:text-ink" aria-label="Schliessen">
                <X size={17} aria-hidden="true" />
              </button>
            </div>
            <InfoInhalt id={id} g={g} teams={teams} />
          </div>
        </div>
      )}
    </>
  );
}

// ── Eine Baustelle (Route /chat/:id) ─────────────────────────────────────────────────────────

export function ChatBaustelle() {
  const { id = '' } = useParams();
  const ansicht = useAnsicht();
  const ich = ichFuer(ansicht);
  const pc = useBreite(1024) && ich?.seite === 'buero';
  if (!ich) return <OhneTeam />;
  if (pc) return <ChatBildschirm id={id} />;
  return <ChatBaustelleHandy key={id} id={id} ich={ich} />;
}

/** Handy, iPad hochkant und Chefmonteur: ein Gespräch als eigene Seite (wie bisher). */
function ChatBaustelleHandy({ id, ich }: { id: string; ich: Ich }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const ansicht = useAnsicht();
  const g = useGespraech(id, ich, ansicht);
  const tab: 'nachrichten' | 'unterlagen' = params.get('tab') === 'unterlagen' ? 'unterlagen' : 'nachrichten';
  const titel = titelVon(g.kopf);
  const adresse = adresseVon(g.kopf);
  const sichtbareUnterlagen = (g.unterlagen ?? []).filter((u) => ich.seite === 'buero' || !u.ausgeblendet_am).length;

  return (
    <Shell schmal krume={titel}>
      <div className="space-y-4">
        <header className="space-y-3">
          <div className="min-w-0" data-bleibt-deutsch>
            {g.kopf && <span className="knr">{g.kopf.konto_nr}</span>}
            <h1 className="font-display text-[22px] font-semibold leading-tight">{titel}</h1>
            {adresse && <p className="truncate text-sm text-ink3">{adresse}</p>}
          </div>
          <Segment
            label="Bereich"
            wert={tab}
            aendern={(w) => setParams(w === 'unterlagen' ? { tab: 'unterlagen' } : {}, { replace: true })}
            optionen={[
              { wert: 'nachrichten', text: 'Nachrichten' },
              { wert: 'unterlagen', text: <>Unterlagen{sichtbareUnterlagen > 0 && <span className="zahl opacity-60">{sichtbareUnterlagen}</span>}</> },
            ]}
          />
        </header>

        {g.offline && <Hinweis>Ohne Netz — gezeigt wird der letzte Stand. Neue Nachrichten gehen raus, sobald Netz da ist.</Hinweis>}
        {g.fehler && !g.offline && <Hinweis><span>Chat konnte nicht geladen werden.</span> {/Berechtigung|permission|row-level/i.test(g.fehler) ? 'Kein Zugang zu dieser Baustelle.' : g.fehler}</Hinweis>}

        {tab === 'unterlagen' ? (
          <Unterlagen baustelle={id} buero={ich.seite === 'buero'} liste={g.unterlagen} links={g.links} offline={g.offline} onNeu={() => void g.laden()} />
        ) : (
          <>
            <Verlauf g={g} ich={ich} trennerOben={'sticky top-14 ' + (ich.seite === 'buero' ? 'lg:top-2' : '')} />
            {/* Schreiben — klebt unten, am Handy mit dem Daumen erreichbar */}
            <div className={'sticky bottom-0 z-10 -mx-5 border-t border-line bg-ground/95 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur ' + (ich.seite === 'buero' ? 'md:-mx-8 md:px-8 lg:-mx-12 lg:px-12' : '')}>
              <ZurueckFrage g={g} />
              <Eingabe g={g} schnell={ich.seite === 'team' ? SCHNELL_ANTWORTEN : []} platzhalter="Nachricht" gross />
            </div>
          </>
        )}
        {!g.kopf && !g.server?.length && g.fehler && <button type="button" className="btn-ghost" onClick={() => navigate('/chat')}>Zur Liste</button>}
      </div>
    </Shell>
  );
}
