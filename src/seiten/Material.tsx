/**
 * Materialliste (T-17, Migration 0064) — nur mit der Zusatzfunktion `funk_material` (0061).
 *
 *   /material als Chefmonteur  Listen des eigenen Teams für heute und den nächsten Arbeitstag, neue Liste, ändern bis
 *                              das Lager abgehakt hat, zurückziehen. Schreiben über die Warteschlange (offline zuerst).
 *   /material im Büro          alle Listen der Firma: offen / erledigt, nach Tag und Baustelle, abhaken, teilen.
 *   Startseite «Lager»         dasselbe, schlank fürs Handy (StartLager). Der Lagerist sieht nichts anderes.
 *
 * Texte der Chefmonteur- und Lager-Seiten stehen auch in `albanisch_woerter.ts` (Oberfläche auf Albanisch). Was geteilt
 * wird (Mail, WhatsApp), bleibt deutsch — es geht ans Lager bzw. an den Lieferanten.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Wisch } from '../ui/Wisch';
import { Link } from 'react-router-dom';
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Clock, Mail, MapPin, MessageCircle, MessageSquareText, Package, Plus, RotateCcw, Share2, Trash2, X } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { supabase } from '../lib/supabase';
import { useAnsicht } from '../lib/ansicht';
import { funktion } from '../lib/einstellungen';
import { useAuffrischen } from '../lib/auffrischen';
import { addTage, iso } from '../lib/datum';
import { vorratLesen, vorratSchreiben } from '../lib/vorrat';
import { baustellenSuchen } from '../lib/suche';
import { teamKurz, teamTon } from '../lib/teamStil';
import { Blaettern } from '../ui/Segment';
import {
  enqueueMaterial, flushNachSupabase, materialVergessen, wartendeMaterial, warteschlangeBeobachten, type LokaleMaterialliste,
} from '../lib/db';
import {
  abhaken, abhakenLokal, adresseZeile, aenderbar, bestellZeit, boardSpalten, favoritEinfuegen, favoritenLaden, fortschritt,
  blaetternZiel, handyStartTag, handyTage, listenLaden, mailLink, mitWarteschlange, nachTagUndBaustelle, positionenBereinigen, stand, tagKurz,
  tagTitel, tagWahl, teilenText, textBereinigen, whatsappLink, zurueckziehbar, zusammenfassung, MAX_BEMERKUNG, MAX_BEZEICHNUNG,
  MAX_MENGE, type BoardSpalte, type Favorit, type ListeFassung, type MaterialBaustelle, type Materialliste,
} from '../lib/material';
import { Daten } from '../ui/Daten';

/** Dieselben Schlüssel wie StartChef.tsx / Erfassung.tsx. */
const TEAM_KEY = 'teamgeraet-team-id';
/** Neue Listen und Abhaken sofort sehen (0064 nimmt beide Tabellen in die Live-Publikation). */
const LIVE = ['materialliste', 'materialposition'] as const;

// ════════════════════════════════════════════════════════════════════════════════════════════
// Seite /material
// ════════════════════════════════════════════════════════════════════════════════════════════

export function Material() {
  const ansicht = useAnsicht();
  if (ansicht === 'chef') return <ChefMaterial />;
  return (
    <Shell board>
      <LagerSeite titel="Material" />
    </Shell>
  );
}

/** Startseite der Rolle «Lager»: nur die Materiallisten, sonst nichts. */
export function StartLager() {
  return (
    <Shell board>
      {funktion('material')
        ? <LagerSeite titel="Materiallisten" />
        : (
          <div className="space-y-5">
            <header>
              <p className="lbl mb-0.5">Lager</p>
              <h1 className="font-display text-2xl font-semibold">Materiallisten</h1>
            </header>
            <p className="card text-sm text-ink3">Die Materialliste ist für eure Firma nicht eingeschaltet. Bitte im Büro melden.</p>
          </div>
        )}
    </Shell>
  );
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// Lager und Büro (T-29): am PC ein Board mit einer Spalte je Tag (Konzept A «Kommissionier-Board»),
// am Handy/iPad ein Tag nach dem anderen, je Baustelle ein Blatt (Konzept C «Tagesplan / Lieferschein»).
// Beide zeigen jede Bestellung gleich: Team, Baustelle, Balken, Abhak-Zeilen, Bemerkung, «Alles bereit».
// ════════════════════════════════════════════════════════════════════════════════════════════

const PC = '(min-width: 1024px)';
function useAbPc(): boolean {
  const [an, setAn] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(PC).matches);
  useEffect(() => {
    const m = typeof window !== 'undefined' ? window.matchMedia?.(PC) : undefined;
    if (!m) return;
    const f = () => setAn(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return an;
}

type Haken_ = (l: Materialliste, positionId: string | null, erledigt: boolean) => void;

function LagerSeite({ titel }: { titel: string }) {
  const [listen, setListen] = useState<Materialliste[] | null>(() => vorratLesen<Materialliste[]>('material:lager'));
  const [fehler, setFehler] = useState<string | null>(null);
  const [reiter, setReiter] = useState<'offen' | 'erledigt'>('offen');
  const [stand_, setStand] = useState<string | null>(null);
  const laeuft = useRef(0);
  const pc = useAbPc();

  const laden = useCallback(async () => {
    if (!supabase) return;
    if (laeuft.current > 0) return; // während eines Abhakens nicht mit älterem Stand überschreiben
    try {
      const l = await listenLaden(supabase, { von: iso(addTage(new Date(), -14)) });
      if (laeuft.current > 0) return;
      setListen(l);
      setFehler(null);
      setStand(null);
      vorratSchreiben('material:lager', l);
    } catch (e) {
      const m = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
      setFehler(navigator.onLine ? m : null);
      setStand(navigator.onLine ? null : 'Ohne Netz — gezeigt wird der letzte Stand.');
    }
  }, []);
  useEffect(() => { void laden(); }, [laden]);
  useAuffrischen(laden, undefined, LIVE);

  async function haken(l: Materialliste, positionId: string | null, erledigt: boolean) {
    if (!supabase) return;
    const vorher = listen;
    setListen((a) => (a ?? []).map((x) => (x.id === l.id ? abhakenLokal(x, positionId, erledigt) : x)));
    laeuft.current += 1;
    try {
      await abhaken(supabase, l.id, positionId, erledigt);
      setFehler(null);
    } catch (e) {
      setListen(vorher);
      setFehler(e instanceof Error ? e.message : String(e));
    } finally {
      laeuft.current -= 1;
    }
    if (laeuft.current === 0) void laden();
  }

  const heute = new Date();
  const offen = useMemo(() => (listen ?? []).filter((l) => !l.erledigt_am), [listen]);
  const erledigt = useMemo(() => (listen ?? []).filter((l) => l.erledigt_am), [listen]);
  const sicht = reiter === 'offen' ? offen : erledigt;
  const z = zusammenfassung(listen ?? [], heute);
  const onHaken: Haken_ = (l, p, e) => void haken(l, p, e);

  return (
    <div className="space-y-5 lg:space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <p className="lbl mb-0.5">Lager</p>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] lg:text-[26px] lg:font-bold">{titel}</h1>
          {listen !== null && (
            <p className="mt-1.5 text-sm text-ink3">
              {z.listen === 0 ? 'Keine offenen Listen' : (
                <>
                  <b className="font-semibold text-ink">{`${z.listen} ${z.listen === 1 ? 'Liste' : 'Listen'}`}</b>
                  {' offen · '}
                  <b className="font-semibold text-ink tabular-nums">{`${z.erledigt} von ${z.total}`}</b>
                  {' Positionen bereit'}
                  {z.ueberfaellig > 0 && <span className="whitespace-nowrap text-amber-deep">{` · ${z.ueberfaellig} überfällig`}</span>}
                </>
              )}
            </p>
          )}
        </div>
        <div className="inline-flex schiene" role="tablist" aria-label="Stand">
          <button type="button" role="tab" aria-selected={reiter === 'offen'} onClick={() => setReiter('offen')} className={'text-sm ' + (reiter === 'offen' ? 'schiene-an' : '')}>
            <span>Offen</span>{offen.length > 0 && <span className="zahl">{offen.length}</span>}
          </button>
          <button type="button" role="tab" aria-selected={reiter === 'erledigt'} onClick={() => setReiter('erledigt')} className={'text-sm ' + (reiter === 'erledigt' ? 'schiene-an' : '')}>
            <span>Erledigt</span>{erledigt.length > 0 && <span className="zahl">{erledigt.length}</span>}
          </button>
        </div>
      </header>

      {fehler && <p className="rounded-mittel border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep" role="alert">{fehler}</p>}
      {stand_ && <p className="text-[11px] text-amber-deep">{stand_}</p>}

      {listen === null ? (
        <p className="text-sm text-ink3">Lädt …</p>
      ) : sicht.length === 0 ? (
        <div className="card flex items-center gap-3 text-sm text-ink3">
          <Package size={18} strokeWidth={1.7} aria-hidden="true" />
          <span>{reiter === 'offen' ? 'Keine offenen Listen. Neue erscheinen hier, sobald ein Team bestellt.' : 'In den letzten zwei Wochen nichts erledigt.'}</span>
        </div>
      ) : pc ? (
        <Board spalten={boardSpalten(sicht, heute, reiter)} heute={heute} onHaken={onHaken} />
      ) : (
        <Tagesplan key={reiter} listen={sicht} reiter={reiter} heute={heute} onHaken={onHaken} />
      )}
    </div>
  );
}

// ── PC: Kommissionier-Board ──────────────────────────────────────────────────────────────────

function Board({ spalten, heute, onHaken }: { spalten: BoardSpalte[]; heute: Date; onHaken: Haken_ }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [rand, setRand] = useState({ links: false, rechts: false });
  const messen = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setRand({ links: el.scrollLeft > 4, rechts: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);
  useEffect(() => {
    messen();
    window.addEventListener('resize', messen);
    return () => window.removeEventListener('resize', messen);
  }, [messen, spalten.length]);
  const schieben = (r: -1 | 1) => ref.current?.scrollBy({ left: r * 356, behavior: 'smooth' });
  return (
    // Mehr als drei Spalten: waagrecht weiter (nicht quetschen) — mindestens 340 px je Spalte, Pfeil am Rand
    <div className="relative">
      <div ref={ref} onScroll={messen} className="-mx-10 overflow-x-auto px-10 pb-3 [scrollbar-width:thin]">
        <div className="grid grid-flow-col items-start gap-4" style={{ gridAutoColumns: 'minmax(340px, calc((100% - 32px) / 3))' }}>
          {spalten.map((s) => <BoardSpalteAnsicht key={s.schluessel} s={s} heute={heute} onHaken={onHaken} />)}
        </div>
      </div>
      {rand.links && <RandPfeil seite="links" onClick={() => schieben(-1)} />}
      {rand.rechts && <RandPfeil seite="rechts" onClick={() => schieben(1)} />}
    </div>
  );
}

function RandPfeil({ seite, onClick }: { seite: 'links' | 'rechts'; onClick: () => void }) {
  const rechts = seite === 'rechts';
  return (
    <div className={'pointer-events-none absolute inset-y-0 flex w-20 items-start pt-3 ' + (rechts ? '-right-10 justify-end bg-gradient-to-l pr-4' : '-left-10 justify-start bg-gradient-to-r pl-4') + ' from-ground via-ground/70 to-transparent'}>
      <button type="button" onClick={onClick} aria-label={rechts ? 'Weitere Tage' : 'Frühere Tage'}
        className="pointer-events-auto grid h-9 w-9 place-items-center rounded-full border border-line bg-surface text-ink2 shadow-[0_4px_14px_-6px_rgb(17_17_19/0.3)] transition-colors hover:text-ink">
        {rechts ? <ChevronRight size={18} aria-hidden="true" /> : <ChevronLeft size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function BoardSpalteAnsicht({ s, heute, onHaken }: { s: BoardSpalte; heute: Date; onHaken: Haken_ }) {
  const t = s.ueberfaellig
    ? { wort: 'Überfällig', datum: s.tage.length === 1 ? tagKurz(s.tage[0]) : `${tagKurz(s.tage[0])} – ${tagKurz(s.tage[s.tage.length - 1])}` }
    : tagTitel(s.schluessel, heute);
  const n = s.listen.length;
  return (
    <section
      className={'rounded-[20px] p-2 ' + (s.ueberfaellig
        ? 'bg-amber/[0.075] shadow-[inset_0_0_0_1px_rgb(217_147_15/0.18)]'
        : 'bg-ink/[0.035] shadow-[inset_0_0_0_1px_rgb(26_25_23/0.04)]')}
      aria-label={`${t.wort} ${t.datum}`}
    >
      <header className="px-2.5 pb-3.5 pt-2.5">
        <div className="flex items-baseline gap-2">
          {s.ueberfaellig && <AlertTriangle size={15} className="self-center text-amber-deep" aria-hidden="true" />}
          <h2 className={'text-base font-semibold tracking-[-0.01em] ' + (s.ueberfaellig ? 'text-amber-deep' : 'text-ink')}>{t.wort}</h2>
          <span className="text-[13px] text-ink3">{t.datum}</span>
          <span className={'ml-auto self-center rounded-full px-[7px] py-px text-[11px] font-semibold tabular-nums ' + (s.ueberfaellig ? 'bg-amber/15 text-amber-deep' : 'bg-surface-2 text-ink3')}>
            {`${n} ${n === 1 ? 'Liste' : 'Listen'}`}
          </span>
        </div>
        <Stand erledigt={s.erledigt} total={s.total} className="mt-2.5" />
      </header>
      <div className="space-y-2">
        {s.listen.map((l) => (
          <Packliste key={l.id} liste={l} heute={heute} onHaken={(p, e) => onHaken(l, p, e)} fuerTag={s.ueberfaellig && s.tage.length > 1 ? l.tag : undefined} />
        ))}
      </div>
    </section>
  );
}

/** Balken mit «4/6 bereit» daneben. */
function Stand({ erledigt, total, className = '' }: { erledigt: number; total: number; className?: string }) {
  return (
    <div className={'flex items-center gap-2.5 text-[12.5px] text-ink3 ' + className}>
      <Balken anteil={total > 0 ? erledigt / total : 0} />
      <span className="whitespace-nowrap"><b className="font-semibold tabular-nums text-ink">{`${erledigt}/${total}`}</b>{' bereit'}</span>
    </div>
  );
}

function Balken({ anteil, className = '' }: { anteil: number; className?: string }) {
  return (
    <span className={'block h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#eeebe5] ' + className} aria-hidden="true">
      <span className="block h-full rounded-full bg-gradient-to-r from-[#3fc27a] to-good transition-[width] duration-300" style={{ width: `${Math.round(anteil * 100)}%` }} />
    </span>
  );
}

function TeamZeichen({ name, gross = false }: { name: string; gross?: boolean }) {
  return (
    <span className={'grid shrink-0 place-items-center rounded-lg font-bold text-white ' + (gross ? 'h-7 w-7 text-[11.5px]' : 'h-[26px] w-[26px] text-[11px]')}
      style={{ background: teamTon(name) }} aria-hidden="true">
      <Daten>{teamKurz(name)}</Daten>
    </span>
  );
}

function Bemerkung({ text, className = '' }: { text: string; className?: string }) {
  return (
    <p className={'flex items-start gap-2 rounded-mittel bg-amber-soft px-3 py-2 text-[13px] leading-[1.45] text-[#6f4a06] ' + className}>
      <MessageSquareText size={15} className="mt-px shrink-0 text-amber-deep" aria-hidden="true" />
      <span className="min-w-0 break-words" dir="auto">{text}</span>
    </p>
  );
}

/**
 * Eine Bestellung als Packliste (Board am PC, Chefmonteur): Team mit Kürzel, Bestellzeit, Teilen; Baustelle als Titel
 * mit Konto-Nr. und Adresse; Balken; Abhak-Zeilen; Bemerkung; «Alles bereit». `onHaken` fehlt = nur lesen.
 */
function Packliste({ liste: l, heute, onHaken, aktionen, fuerTag }: {
  liste: Materialliste;
  heute: Date;
  onHaken?: (positionId: string | null, erledigt: boolean) => void;
  aktionen?: ReactNode;
  /** In der Überfällig-Spalte mit mehreren Tagen: für welchen Tag bestellt */
  fuerTag?: string;
}) {
  const f = fortschritt(l);
  const s = stand(l);
  const team = l.team?.bezeichnung ?? 'Team';
  const adr = adresseZeile(l.baustelle);
  return (
    <article className={'card px-4 pb-3.5 pt-4 ' + (s === 'erledigt' ? 'opacity-90' : '')}>
      <div className="flex min-w-0 items-center gap-2 text-[13px]">
        <TeamZeichen name={team} />
        <b className="shrink-0 font-semibold text-ink">{team}</b>
        {l.erstellt_von_name && <span className="min-w-0 truncate text-ink3" data-bleibt-deutsch>{`· ${l.erstellt_von_name}`}</span>}
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {l.lokal ? (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-deep"><Clock size={13} aria-hidden="true" /><span>wartet</span></span>
          ) : (
            <span className="text-[12.5px] tabular-nums text-ink3" title="bestellt">{bestellZeit(l.erstellt_am, heute)}</span>
          )}
          <TeilenKnoepfe liste={l} />
        </span>
      </div>

      <h3 className="mt-2.5 break-words text-[15.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink" data-bleibt-deutsch>{l.baustelle?.bezeichnung ?? 'Baustelle'}</h3>
      <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink3" data-bleibt-deutsch>
        {l.baustelle && <span className="knr">{l.baustelle.konto_nr}</span>}
        {adr && <><span aria-hidden="true">·</span><MapPin size={13} className="shrink-0" aria-hidden="true" /><span className="min-w-0 truncate">{adr}</span></>}
      </p>
      {fuerTag && <p className="mt-1.5"><span className="rounded-md bg-amber-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-deep">{`für ${tagKurz(fuerTag)}`}</span></p>}

      <Stand erledigt={f.erledigt} total={f.total} className="mt-3" />

      <Zeilen liste={l} onHaken={onHaken} />

      {l.bemerkung && <Bemerkung text={l.bemerkung} className="mt-3" />}

      {s === 'erledigt' ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-good-deep">
            <Check size={14} strokeWidth={2.4} aria-hidden="true" />
            <span>{`Erledigt ${bestellZeit(l.erledigt_am, heute)}`}</span>
            {l.erledigt_von ? <span className="font-normal text-ink3" data-bleibt-deutsch>{`· ${l.erledigt_von}`}</span> : null}
          </p>
          {onHaken && <button type="button" onClick={() => onHaken(null, false)} className="btn-ghost inline-flex items-center gap-1.5 text-xs"><RotateCcw size={13} aria-hidden="true" /><span>Wieder öffnen</span></button>}
        </div>
      ) : onHaken && (
        <button type="button" onClick={() => onHaken(null, true)}
          className="mt-3 flex h-10 w-full items-center justify-center gap-1.5 rounded-xl bg-good-soft text-sm font-semibold text-good-deep shadow-[inset_0_0_0_1px_rgb(31_157_85/0.22)] transition-colors hover:bg-[#d3efdd]">
          <Check size={16} strokeWidth={2.4} aria-hidden="true" /><span>Alles bereit</span>
        </button>
      )}
      {aktionen && <div className="mt-3 flex flex-wrap items-center justify-end gap-2">{aktionen}</div>}
    </article>
  );
}

/** Menge nur aus Ziffern steht in der Mengenspalte rechtsbündig; «2 Rollen» steht fett vor dem Material. */
const nurZahl = (m: string | null) => !!m && /^\d+([.,]\d+)?$/.test(m.trim());

/** Abhak-Zeilen — dieselbe Darstellung am PC (kompakt) und am Handy (`gross`: Handschuh-tauglich). */
function Zeilen({ liste: l, onHaken, gross = false }: {
  liste: Materialliste;
  onHaken?: (positionId: string | null, erledigt: boolean) => void;
  gross?: boolean;
}) {
  const raster = gross
    ? 'grid min-h-14 w-full grid-cols-[26px_44px_minmax(0,1fr)] items-center gap-3 px-4 text-left text-base md:px-6'
    : 'grid min-h-[38px] w-full grid-cols-[20px_34px_minmax(0,1fr)] items-center gap-2.5 py-1.5 text-left text-sm';
  return (
    <ul className={gross ? '' : 'mt-2.5 border-t border-line/80'}>
      {l.positionen.map((p) => {
        const inhalt = (
          <>
            <Haken an={p.erledigt} gross={gross} leer={!onHaken} />
            <span className={'text-right font-semibold tabular-nums ' + (gross ? 'text-[17px] font-bold ' : 'text-[13.5px] ') + (p.erledigt ? 'text-ink3' : 'text-ink')} data-bleibt-deutsch>
              {nurZahl(p.menge) ? p.menge : ''}
            </span>
            <span className={'min-w-0 break-words ' + (p.erledigt ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch dir="auto">
              {p.menge && !nurZahl(p.menge) && <b className="font-semibold">{`${p.menge} `}</b>}
              {p.bezeichnung}
            </span>
          </>
        );
        return (
          <li key={p.id} className={'border-b ' + (gross ? 'border-line/75' : 'border-line/60')}>
            {onHaken
              ? <button type="button" onClick={() => onHaken(p.id, !p.erledigt)} aria-pressed={p.erledigt} className={raster}>{inhalt}</button>
              : <div className={raster}>{inhalt}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function Haken({ an, gross = false, leer = false }: { an: boolean; gross?: boolean; leer?: boolean }) {
  return (
    <span className={'grid shrink-0 place-items-center border transition-colors '
      + (gross ? 'h-[26px] w-[26px] rounded-klein ' : 'h-5 w-5 rounded-[6px] ')
      + (an ? 'border-good bg-good text-white' : leer ? 'border-line bg-surface' : 'border-line-strong bg-surface')} aria-hidden="true">
      {an && <Check size={gross ? 16 : 13} strokeWidth={3} />}
    </span>
  );
}

function PositionZeile({ bezeichnung, menge, erledigt }: { bezeichnung: string; menge: string | null; erledigt: boolean }) {
  return (
    <span className={'flex min-w-0 flex-1 items-baseline gap-2 text-[15px] ' + (erledigt ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch>
      {menge && <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">{menge}</span>}
      <span className="min-w-0 break-words" dir="auto">{bezeichnung}</span>
    </span>
  );
}

/** Mail, WhatsApp, und — wo das Gerät es kann — «Teilen» (Systemdialog). */
function TeilenKnoepfe({ liste }: { liste: Materialliste }) {
  const [offen, setOffen] = useState(false);
  const kannTeilen = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  async function systemTeilen() {
    try { await navigator.share({ title: 'Materialliste', text: teilenText(liste) }); } catch { /* abgebrochen */ }
    setOffen(false);
  }
  return (
    <span className="relative">
      <button type="button" onClick={() => setOffen((o) => !o)} aria-expanded={offen} aria-label="Liste teilen" title="Teilen — Mail oder WhatsApp"
        className="grid h-8 w-8 place-items-center rounded-mittel text-ink3 transition-colors hover:bg-surface-2 hover:text-ink">
        <Share2 size={15} aria-hidden="true" />
      </button>
      {offen && (
        <span className="absolute right-0 top-9 z-10 flex w-44 flex-col overflow-hidden rounded-mittel border border-line bg-surface py-1 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.25)]" role="menu">
          <a role="menuitem" href={mailLink(liste)} onClick={() => setOffen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2"><Mail size={15} className="text-ink3" aria-hidden="true" /><span>Per Mail</span></a>
          <a role="menuitem" href={whatsappLink(liste)} target="_blank" rel="noreferrer" onClick={() => setOffen(false)} className="flex items-center gap-2 px-3 py-2 text-sm hover:bg-surface-2"><MessageCircle size={15} className="text-ink3" aria-hidden="true" /><span>Per WhatsApp</span></a>
          {kannTeilen && <button type="button" role="menuitem" onClick={() => void systemTeilen()} className="flex items-center gap-2 px-3 py-2 text-left text-sm hover:bg-surface-2"><Share2 size={15} className="text-ink3" aria-hidden="true" /><span>Andere App …</span></button>}
        </span>
      )}
    </span>
  );
}

// ── Handy und iPad: Tagesplan, je Baustelle ein Blatt ────────────────────────────────────────

function Tagesplan({ listen, reiter, heute, onHaken }: { listen: Materialliste[]; reiter: 'offen' | 'erledigt'; heute: Date; onHaken: Haken_ }) {
  const tage = handyTage(listen, heute, reiter);
  const [wahl, setWahl] = useState<string | null>(null);
  const tag = wahl && tage.some((t) => t.tag === wahl) ? wahl : handyStartTag(tage, heute, reiter);
  const i = tage.findIndex((t) => t.tag === tag);
  const davor = blaetternZiel(tage, tag, -1);
  const danach = blaetternZiel(tage, tag, 1);
  const h = iso(heute);
  if (!tag) return null;
  const t = tagTitel(tag, heute);
  const blaetter = nachTagUndBaustelle(listen.filter((l) => l.tag === tag), 'auf')[0]?.baustellen ?? [];

  return (
    <div className="space-y-3.5">
      <div className="[&>.leiste]:flex [&>.leiste]:w-full">
        <Blaettern
          titel={`${t.wort} · ${t.datum}`}
          zurueck={() => { if (davor) setWahl(davor); }}
          vor={() => { if (danach) setWahl(danach); }}
          zurueckGesperrt={!davor}
          vorGesperrt={!danach}
          labelZurueck="Tag davor" labelVor="Nächster Tag"
          // «Heute» nur als Rückweg (wie Vorlage C) — steht man schon auf heute, sagte die Leiste sonst «Heute | Heute»
          heute={reiter === 'offen' && tag !== h ? { da: false, los: () => setWahl(h) } : undefined}
          datumImmer
          breite="min-w-0 flex-1"
        />
      </div>

      {tage.length > 1 && (
        /* Einheitliche Auswahl (T-36/E-45): graue Tage, der gewählte weiss — vorher schwarz gefüllt; wischbar mit Randhinweis */
        <Wisch className="-mx-5 md:-mx-8" innen="px-5 pb-1 md:px-8">
        <div className="flex w-max gap-2" role="group" aria-label="Tage mit Listen">
          {tage.map((x) => {
            const an = x.tag === tag;
            return (
              <button key={x.tag} type="button" aria-pressed={an} onClick={() => setWahl(x.tag)}
                className={'tipp44 inline-flex shrink-0 items-center gap-1.5 rounded-mittel border px-3 py-1.5 text-[13px] font-semibold tabular-nums transition-colors '
                  + (an ? 'fett-ohne-sprung border-line-strong bg-white text-ink shadow-[0_1px_2px_rgb(20_20_19/0.1)]' : x.ueberfaellig ? 'border-amber/45 bg-amber-soft text-amber-deep' : 'border-transparent bg-surface-3 text-ink2 hover:text-ink')}>
                <span>{tagKurz(x.tag)}</span>
                <span className={'rounded-full px-1.5 text-[11px] ' + (an ? 'bg-surface-3 text-ink' : x.ueberfaellig ? 'bg-amber/20 text-amber-deep' : 'bg-white/70 text-ink3')}>{x.anzahl}</span>
              </button>
            );
          })}
        </div>
        </Wisch>
      )}

      {tage[i]?.ueberfaellig && (
        <p className="flex items-center gap-2 rounded-mittel bg-amber-soft px-3.5 py-2.5 text-[13px] font-semibold text-amber-deep">
          <AlertTriangle size={15} aria-hidden="true" /><span>Überfällig — dieser Tag ist vorbei.</span>
        </p>
      )}

      {blaetter.length === 0 ? (
        <div className="card flex items-center gap-3 text-sm text-ink3">
          <Package size={18} strokeWidth={1.7} aria-hidden="true" />
          <span>{tag === h ? 'Für heute ist nichts bestellt.' : 'An diesem Tag ist nichts bestellt.'}</span>
        </div>
      ) : blaetter.map((b) => <Blatt key={b.baustelle_id} baustelle={b.baustelle} listen={b.listen} heute={heute} onHaken={onHaken} />)}
    </div>
  );
}

/** Lieferschein einer Baustelle: Adresse gross, darunter die Listen der Teams. */
function Blatt({ baustelle: b, listen, heute, onHaken }: { baustelle: MaterialBaustelle | null; listen: Materialliste[]; heute: Date; onHaken: Haken_ }) {
  const adr = adresseZeile(b);
  return (
    <article className="card p-0">
      <header className="px-4 pb-3.5 pt-4 md:px-6 md:pt-5" data-bleibt-deutsch>
        {b && <span className="knr">{b.konto_nr}</span>}
        <h2 className="mt-0.5 break-words text-lg font-semibold leading-[1.2] tracking-[-0.02em] text-ink md:text-xl">{b?.bezeichnung ?? 'Baustelle'}</h2>
        {adr && <p className="mt-1.5 flex items-center gap-1.5 text-[13.5px] text-ink2"><MapPin size={14} className="shrink-0 text-ink3" aria-hidden="true" /><span className="min-w-0 break-words">{adr}</span></p>}
      </header>
      {listen.map((l) => <TeamListe key={l.id} liste={l} heute={heute} onHaken={(p, e) => onHaken(l, p, e)} />)}
    </article>
  );
}

function TeamListe({ liste: l, heute, onHaken }: { liste: Materialliste; heute: Date; onHaken: (positionId: string | null, erledigt: boolean) => void }) {
  const f = fortschritt(l);
  const s = stand(l);
  const team = l.team?.bezeichnung ?? 'Team';
  const kannTeilen = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  return (
    // Die Leiste mit «Alles bereit» klebt unten, solange diese Liste im Bild ist — mit Handschuhen nicht erst scrollen
    <section className="relative border-t border-line" aria-label={team}>
      <div className="flex min-w-0 items-center gap-2 border-b border-line bg-[#fbfaf8] px-4 py-2.5 text-[13px] md:px-6">
        <TeamZeichen name={team} />
        <b className="shrink-0 font-semibold text-ink">{team}</b>
        <span className="min-w-0 truncate text-ink3">
          {l.erstellt_von_name && <span data-bleibt-deutsch>{`· ${l.erstellt_von_name} `}</span>}
          <span className="md:hidden">{`· ${bestellZeit(l.erstellt_am, heute)}`}</span>
          <span className="hidden md:inline">{`· bestellt ${bestellZeit(l.erstellt_am, heute)}`}</span>
        </span>
        <span className="ml-auto shrink-0 font-semibold tabular-nums text-ink">{`${f.erledigt}/${f.total}`}</span>
      </div>
      {l.bemerkung && <Bemerkung text={l.bemerkung} className="mx-4 mb-0.5 mt-3 md:mx-6" />}
      <Zeilen liste={l} onHaken={onHaken} gross />
      <div className="flex flex-wrap gap-2 px-4 pt-3 md:px-6">
        <a href={mailLink(l)} className="btn-ghost"><Mail size={15} aria-hidden="true" /><span>Per Mail</span></a>
        <a href={whatsappLink(l)} target="_blank" rel="noreferrer" className="btn-ghost"><MessageCircle size={15} aria-hidden="true" /><span>WhatsApp</span></a>
        {kannTeilen && (
          <button type="button" className="btn-ghost" onClick={() => { void navigator.share({ title: 'Materialliste', text: teilenText(l) }).catch(() => undefined); }}>
            <Share2 size={15} aria-hidden="true" /><span>Teilen</span>
          </button>
        )}
      </div>
      <div className="sticky bottom-3 z-10 px-3 pb-3 pt-3 md:px-5">
        {s === 'erledigt' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-gross bg-good-soft px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-good-deep">
              <Check size={16} strokeWidth={2.4} aria-hidden="true" /><span>{`Erledigt ${bestellZeit(l.erledigt_am, heute)}`}</span>
            </span>
            <button type="button" onClick={() => onHaken(null, false)} className="btn-ghost inline-flex items-center gap-1.5 text-xs"><RotateCcw size={13} aria-hidden="true" /><span>Wieder öffnen</span></button>
          </div>
        ) : (
          <button type="button" onClick={() => onHaken(null, true)} className="cta cta-good flex h-[50px] items-center justify-center gap-2 text-base shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)]">
            <Check size={19} strokeWidth={2.4} aria-hidden="true" /><span>{`Alles bereit · ${team}`}</span>
          </button>
        )}
      </div>
    </section>
  );
}

// ════════════════════════════════════════════════════════════════════════════════════════════
// Chefmonteur: Listen des Teams, neue Liste, ändern, zurückziehen
// ════════════════════════════════════════════════════════════════════════════════════════════

interface BaustelleWahl { id: string; konto_nr: string; bezeichnung: string | null }
type Fassung = { art: 'speichern' | 'loeschen'; fassung?: ListeFassung; id: string };

function ChefMaterial() {
  const teamId = (() => { try { return localStorage.getItem(TEAM_KEY); } catch { return null; } })();
  const [team, setTeam] = useState<string | null>(null);
  const [server, setServer] = useState<Materialliste[]>(() => (teamId ? vorratLesen<Materialliste[]>(`material:${teamId}`) ?? [] : []));
  const [warte, setWarte] = useState<LokaleMaterialliste[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [bearbeiten, setBearbeiten] = useState<Materialliste | 'neu' | null>(null);
  const [favoriten, setFavoriten] = useState<Favorit[]>(() => vorratLesen<Favorit[]>('material:favoriten') ?? []);
  const heute = new Date();
  const ab = iso(heute);

  const laden = useCallback(async () => {
    setWarte(await wartendeMaterial().catch(() => []));
    if (!supabase || !teamId) return;
    try {
      const [l, f, t] = await Promise.all([
        listenLaden(supabase, { von: iso(addTage(new Date(), -1)), teamId }),
        favoritenLaden(supabase).catch(() => null),
        supabase.from('team').select('bezeichnung').eq('id', teamId).maybeSingle(),
      ]);
      setServer(l);
      vorratSchreiben(`material:${teamId}`, l);
      if (f) { setFavoriten(f); vorratSchreiben('material:favoriten', f); }
      if (t.data) setTeam((t.data as { bezeichnung: string }).bezeichnung);
      setFehler(null);
    } catch (e) {
      if (navigator.onLine) setFehler(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
    }
  }, [teamId]);
  useEffect(() => { void laden(); }, [laden]);
  useEffect(() => warteschlangeBeobachten(() => { void laden(); }), [laden]);
  useAuffrischen(laden, undefined, LIVE);

  const vorrat = teamId ? vorratLesen<{ kacheln: BaustelleWahl[]; geplant: BaustelleWahl[] }>(`team:${teamId}`) : null;
  const bekannt = useMemo(() => {
    const m = new Map<string, MaterialBaustelle>();
    for (const b of [...(vorrat?.kacheln ?? []), ...(vorrat?.geplant ?? [])]) m.set(b.id, b);
    for (const l of server) if (l.baustelle) m.set(l.baustelle.id, l.baustelle);
    return m;
  }, [server, vorrat]);

  const lokal: Fassung[] = warte.filter((w) => w.status === 'lokal').map((w) => {
    const p = w.payload as { art: 'speichern' | 'loeschen'; fassung?: ListeFassung };
    return { art: p.art, fassung: p.fassung, id: w.client_uuid };
  });
  const verworfen = warte.filter((w) => w.status === 'verworfen');
  const listen = mitWarteschlange(server, lokal, bekannt, new Map(teamId && team ? [[teamId, team]] : []))
    .filter((l) => l.tag >= ab && (!teamId || l.team_id === teamId));

  if (!teamId) {
    return (
      <Shell>
        <div className="space-y-4">
          <h1 className="font-display text-2xl font-semibold">Material</h1>
          <p className="card text-sm text-ink3">Zuerst auf der Startseite das Team wählen.</p>
          <Link to="/" className="btn-ghost block w-full text-center">Zur Startseite</Link>
        </div>
      </Shell>
    );
  }

  if (bearbeiten) {
    return (
      <Shell>
        <ListeEditor
          teamId={teamId}
          liste={bearbeiten === 'neu' ? null : bearbeiten}
          favoriten={favoriten}
          vorrat={vorrat}
          onFertig={() => { setBearbeiten(null); void laden(); }}
        />
      </Shell>
    );
  }

  const tage = nachTagUndBaustelle(listen, 'auf');

  return (
    <Shell>
      <div className="space-y-5">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="lbl mb-0.5">{team ?? 'Team'}</p>
            <h1 className="font-display text-2xl font-semibold">Material</h1>
            <p className="mt-1 text-sm text-ink3">Was ihr vom Lager braucht — für heute oder den nächsten Arbeitstag.</p>
          </div>
        </header>

        {verworfen.map((w) => (
          <section key={w.client_uuid} className="space-y-2 rounded-mittel border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep" role="alert">
            <p>{w.fehlerText ?? 'Eine Änderung kam nicht durch.'}</p>
            <button type="button" className="btn-ghost text-xs" onClick={() => void materialVergessen(w.client_uuid).then(laden)}>Verstanden</button>
          </section>
        ))}
        {fehler && <p className="rounded-mittel border border-amber/40 bg-amber-soft px-4 py-3 text-sm text-amber-deep">{fehler}</p>}

        <button type="button" onClick={() => setBearbeiten('neu')} className="cta flex items-center justify-center gap-2 py-4 text-[17px]">
          <Plus size={20} strokeWidth={2.2} aria-hidden="true" /><span>Material bestellen</span>
        </button>

        {tage.length === 0 ? (
          <p className="text-center text-sm text-ink3">Noch keine Liste für heute oder morgen.</p>
        ) : tage.map((g) => {
          const t = tagTitel(g.tag, heute);
          return (
            <section key={g.tag} className="space-y-2.5" aria-label={`${t.wort} ${t.datum}`}>
              <h2 className="flex items-baseline gap-2 border-b border-line pb-1.5">
                <span className="text-[15px] font-semibold text-ink">{t.wort}</span>
                <span className="text-xs text-ink3">{t.datum}</span>
              </h2>
              {g.baustellen.flatMap((b) => b.listen).map((l) => (
                <Packliste key={l.id} liste={l} heute={heute} aktionen={(zurueckziehbar(l) || aenderbar(l)) ? (
                  <>
                    {zurueckziehbar(l) && <Zurueckziehen onJa={() => void enqueueMaterial(l.id, { art: 'loeschen' }).then(() => { if (supabase) void flushNachSupabase(supabase).catch(() => undefined); void laden(); })} />}
                    {aenderbar(l) && <button type="button" onClick={() => setBearbeiten(l)} className="btn-ghost text-xs font-semibold">Ändern</button>}
                  </>
                ) : undefined} />
              ))}
            </section>
          );
        })}
        {listen.some((l) => !aenderbar(l)) && <p className="text-center text-[11px] text-ink3">Abgehakte Listen lassen sich nicht mehr ändern — für Nachschub eine neue Liste.</p>}
      </div>
    </Shell>
  );
}

function Zurueckziehen({ onJa }: { onJa: () => void }) {
  const [frage, setFrage] = useState(false);
  if (!frage) {
    return <button type="button" onClick={() => setFrage(true)} className="btn-ghost inline-flex items-center gap-1 text-xs text-ink3" aria-label="Liste zurückziehen"><Trash2 size={13} aria-hidden="true" /><span>Zurückziehen</span></button>;
  }
  return (
    <span className="flex items-center gap-2 text-xs">
      <span>Liste zurückziehen?</span>
      <button type="button" onClick={onJa} className="btn-ghost text-xs font-semibold text-accent-deep">Ja</button>
      <button type="button" onClick={() => setFrage(false)} className="btn-ghost text-xs">Nein</button>
    </span>
  );
}

interface EntwurfPosition { id: string; bezeichnung: string; menge: string | null; erledigt: boolean }

function ListeEditor({ teamId, liste, favoriten, vorrat, onFertig }: {
  teamId: string;
  liste: Materialliste | null;
  favoriten: Favorit[];
  vorrat: { kacheln: BaustelleWahl[]; geplant: BaustelleWahl[] } | null;
  onFertig: () => void;
}) {
  const heute = new Date();
  const tage = tagWahl(heute);
  const [tag, setTag] = useState<string>(liste?.tag ?? tage[0].tag);
  const [baustelle, setBaustelle] = useState<BaustelleWahl | null>(liste?.baustelle ?? null);
  const [positionen, setPositionen] = useState<EntwurfPosition[]>(() => (liste?.positionen ?? []).map((p) => ({ id: p.id, bezeichnung: p.bezeichnung, menge: p.menge, erledigt: p.erledigt })));
  const [bemerkung, setBemerkung] = useState(liste?.bemerkung ?? '');
  const [neu, setNeu] = useState('');
  const [neuMenge, setNeuMenge] = useState('');
  const [geplant, setGeplant] = useState<BaustelleWahl[]>([]);
  const [suche, setSuche] = useState('');
  const [treffer, setTreffer] = useState<BaustelleWahl[]>([]);
  const [suchen, setSuchen] = useState(false);
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const mengeRef = useRef<Record<string, HTMLInputElement | null>>({});
  const neuRef = useRef<HTMLInputElement | null>(null);

  // Geplante Baustellen des Teams am gewählten Tag — zuerst, dann die zuletzt gebrauchten (Vorrat der Erfassung)
  useEffect(() => {
    if (!supabase) return;
    let weg = false;
    void supabase.from('jahresplan').select('baustelle:baustelle_id(id,konto_nr,bezeichnung)').eq('team_id', teamId).lte('von', tag).gte('bis', tag)
      .then(({ data }) => {
        if (weg || !data) return;
        const b = (data as unknown as { baustelle: BaustelleWahl | null }[]).map((x) => x.baustelle).filter((x): x is BaustelleWahl => !!x);
        setGeplant(b);
        if (!liste && b.length > 0) setBaustelle((alt) => alt ?? b[0]);
      });
    return () => { weg = true; };
  }, [teamId, tag, liste]);

  const vorschlaege = useMemo(() => {
    const m = new Map<string, BaustelleWahl>();
    for (const b of [...geplant, ...(vorrat?.kacheln ?? [])]) if (!m.has(b.id)) m.set(b.id, b);
    if (baustelle && !m.has(baustelle.id)) m.set(baustelle.id, baustelle);
    return [...m.values()].slice(0, 4); // Regel #3: höchstens fünf zur Wahl (vier + «Andere»)
  }, [geplant, vorrat, baustelle]);

  // Andere Baustelle: Konto-Nr. ab 3 Ziffern oder Name ab 2 Buchstaben, höchstens fünf Treffer (wie die Erfassung)
  useEffect(() => {
    const q = suche.trim();
    const nurZiffern = /^\d+$/.test(q);
    if (!supabase || q.length < (nurZiffern ? 3 : 2)) { setTreffer([]); return; }
    const client = supabase;
    const t = setTimeout(() => {
      const muster = q.replace(/[,()*]/g, ' ');
      const filter = nurZiffern ? `konto_nr.like.${muster}%` : `konto_nr.like.${muster}%,bezeichnung.ilike.%${muster}%`;
      void client.from('baustelle').select('id,konto_nr,bezeichnung').or(filter).order('konto_nr').limit(60).then(({ data }) => {
        if (data) setTreffer(baustellenSuchen(data as BaustelleWahl[], q, 5));
      });
    }, 200);
    return () => clearTimeout(t);
  }, [suche]);

  const gesperrt = (p: EntwurfPosition) => p.erledigt;

  function hinzufuegen(text: string, menge: string) {
    const b = textBereinigen(text, MAX_BEZEICHNUNG);
    if (!b) return;
    setPositionen((a) => [...a, { id: crypto.randomUUID(), bezeichnung: b, menge: textBereinigen(menge, MAX_MENGE) || null, erledigt: false }]);
    setNeu('');
    setNeuMenge('');
    neuRef.current?.focus();
  }

  function favorit(bez: string) {
    const r = favoritEinfuegen(positionen, bez, () => crypto.randomUUID());
    setPositionen(r.liste as EntwurfPosition[]);
    // Menge gleich tippen können
    setTimeout(() => mengeRef.current[r.id]?.focus(), 0);
  }

  async function speichern() {
    setFehler('');
    if (!baustelle) { setFehler('Zuerst die Baustelle wählen.'); return; }
    const pos = positionenBereinigen(positionen);
    if (!pos) { setFehler('Die Liste ist noch leer.'); return; }
    const fassung: ListeFassung = {
      id: liste?.id ?? crypto.randomUUID(), baustelle_id: baustelle.id, team_id: teamId, tag,
      bemerkung: textBereinigen(bemerkung, MAX_BEMERKUNG) || null, positionen: pos,
    };
    setLaeuft(true);
    try {
      await enqueueMaterial(fassung.id, { art: 'speichern', fassung: fassung as unknown as Record<string, unknown> });
      if (supabase) void flushNachSupabase(supabase).catch(() => undefined);
      onFertig();
    } catch (e) {
      setFehler('Speichern ging nicht: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setLaeuft(false);
    }
  }

  const favoritenFrei = favoriten.filter((f) => !positionen.some((p) => p.bezeichnung.toLocaleLowerCase('de-CH') === f.bezeichnung.toLocaleLowerCase('de-CH')));

  return (
    <div className="space-y-5 pb-24">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="lbl mb-0.5">Material</p>
          <h1 className="font-display text-2xl font-semibold">{liste ? 'Liste ändern' : 'Neue Liste'}</h1>
        </div>
        <button type="button" onClick={onFertig} className="btn-ghost p-2" aria-label="Abbrechen"><X size={18} aria-hidden="true" /></button>
      </header>

      {/* Tag */}
      <section className="space-y-2">
        <p className="lbl">Für wann?</p>
        <div className="flex gap-2" role="group" aria-label="Tag">
          {tage.map((t) => (
            <button key={t.tag} type="button" onClick={() => setTag(t.tag)} aria-pressed={tag === t.tag}
              className={'chip flex-1 flex-col py-2.5 ' + (tag === t.tag ? 'chip-on' : '')}>
              <span className="block text-[15px] font-semibold">{t.wort}</span>
              <span className="block text-xs text-ink3">{tagKurz(t.tag)}</span>
            </button>
          ))}
          {liste && !tage.some((t) => t.tag === liste.tag) && (
            <button type="button" onClick={() => setTag(liste.tag)} aria-pressed={tag === liste.tag} className={'chip flex-1 flex-col py-2.5 ' + (tag === liste.tag ? 'chip-on' : '')}>
              <span className="block text-[15px] font-semibold">{tagKurz(liste.tag)}</span>
            </button>
          )}
        </div>
      </section>

      {/* Baustelle */}
      <section className="space-y-2">
        <p className="lbl">Baustelle</p>
        <div className="grid gap-2">
          {vorschlaege.map((b) => (
            <button key={b.id} type="button" onClick={() => { setBaustelle(b); setSuchen(false); }} aria-pressed={baustelle?.id === b.id}
              className={'chip justify-start gap-2.5 px-3 py-2.5 text-left ' + (baustelle?.id === b.id ? 'chip-on' : '')} data-bleibt-deutsch>
              <span className="knr">{b.konto_nr}</span>
              <span className="min-w-0 truncate text-sm font-medium">{b.bezeichnung ?? ''}</span>
            </button>
          ))}
          {!suchen ? (
            <button type="button" onClick={() => setSuchen(true)} className="text-left text-xs link">Andere Baustelle ›</button>
          ) : (
            <div className="space-y-1.5">
              <input value={suche} onChange={(e) => setSuche(e.target.value)} inputMode="search" autoFocus className="field" placeholder="Konto-Nr. oder Name" aria-label="Baustelle suchen" />
              {treffer.map((b) => (
                <button key={b.id} type="button" onClick={() => { setBaustelle(b); setSuchen(false); setSuche(''); }}
                  className="chip w-full justify-start gap-2.5 px-3 py-2 text-left" data-bleibt-deutsch>
                  <span className="knr">{b.konto_nr}</span>
                  <span className="min-w-0 truncate text-sm">{b.bezeichnung ?? ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Favoriten */}
      {favoritenFrei.length > 0 && (
        <section className="space-y-2">
          <p className="lbl">Schnellwahl</p>
          <div className="flex flex-wrap gap-1.5">
            {favoritenFrei.map((f) => (
              <button key={f.id} type="button" onClick={() => favorit(f.bezeichnung)} className="pille" data-bleibt-deutsch>
                <Plus size={13} aria-hidden="true" /><span>{f.bezeichnung}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Positionen */}
      <section className="space-y-2">
        <p className="lbl">Liste</p>
        <ul className="card divide-y divide-line/70 p-0">
          {positionen.length === 0 && <li className="px-4 py-3 text-sm text-ink3">Noch nichts — unten eintippen oder oben antippen.</li>}
          {positionen.map((p) => (
            <li key={p.id} className="flex items-center gap-2 px-3 py-2">
              {gesperrt(p) ? (
                <>
                  <Haken an />
                  <PositionZeile bezeichnung={p.bezeichnung} menge={p.menge} erledigt />
                  <span className="text-[11px] text-ink3">bereit</span>
                </>
              ) : (
                <>
                  <input ref={(el) => { mengeRef.current[p.id] = el; }} value={p.menge ?? ''} maxLength={MAX_MENGE} placeholder="Menge" aria-label={`Menge für ${p.bezeichnung}`}
                    onChange={(e) => setPositionen((a) => a.map((x) => (x.id === p.id ? { ...x, menge: e.target.value || null } : x)))}
                    className="field w-20 shrink-0 px-2 py-1.5 text-center font-mono text-sm tabular-nums" />
                  <input value={p.bezeichnung} maxLength={MAX_BEZEICHNUNG} aria-label="Bezeichnung" dir="auto"
                    onChange={(e) => setPositionen((a) => a.map((x) => (x.id === p.id ? { ...x, bezeichnung: e.target.value } : x)))}
                    className="field min-w-0 flex-1 px-2 py-1.5 text-[15px]" />
                  <button type="button" onClick={() => setPositionen((a) => a.filter((x) => x.id !== p.id))} className="grid h-9 w-9 shrink-0 place-items-center rounded-mittel text-ink3 hover:bg-surface-2 hover:text-ink" aria-label={`${p.bezeichnung} entfernen`}>
                    <X size={16} aria-hidden="true" />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); hinzufuegen(neu, neuMenge); }}>
          <input value={neuMenge} onChange={(e) => setNeuMenge(e.target.value)} maxLength={MAX_MENGE} placeholder="Menge" aria-label="Menge" className="field w-20 shrink-0 px-2 text-center font-mono tabular-nums" />
          <input ref={neuRef} value={neu} onChange={(e) => setNeu(e.target.value)} maxLength={MAX_BEZEICHNUNG} placeholder="Was braucht ihr?" aria-label="Neue Position" dir="auto" className="field min-w-0 flex-1" />
          <button type="submit" disabled={!neu.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#ff6d4c] via-accent to-[#9c1409] text-white shadow-[0_10px_22px_-10px_rgb(224_48_30/0.7)] disabled:opacity-40" aria-label="Hinzufügen"><Plus size={18} aria-hidden="true" /></button>
        </form>
      </section>

      <section className="space-y-1.5">
        <p className="lbl">Bemerkung fürs Lager <span className="font-normal normal-case text-ink3">(freiwillig)</span></p>
        <textarea value={bemerkung} onChange={(e) => setBemerkung(e.target.value)} maxLength={MAX_BEMERKUNG} rows={2} dir="auto" className="field" placeholder="z. B. Abholung 6:30 beim Tor" />
      </section>

      {fehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{fehler}</p>}

      <div className="sticky bottom-3 z-10">
        <button type="button" disabled={laeuft} onClick={() => void speichern()} className="cta cta-good flex items-center justify-center gap-2 py-4 text-[17px] shadow-[0_10px_30px_-12px_rgba(0,0,0,0.35)]">
          <Check size={20} strokeWidth={2.2} aria-hidden="true" /><span>{liste ? 'Änderung senden' : 'An das Lager senden'}</span>
        </button>
      </div>
    </div>
  );
}
