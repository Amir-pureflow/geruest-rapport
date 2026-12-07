import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronUp, CloudOff, Ellipsis, FileSignature, Phone, X } from 'lucide-react';
import { TerminWahl } from '../ui/TerminWahl';
import { istZeitraum, terminText } from '../lib/termin';
import { ausIso, iso as isoDatum, kurz, montag } from '../lib/datum';
import {
  TAETIGKEITEN, TAETIGKEIT_LABEL, auftragTermin, auftragTitel, auftragUnterzeile, kurzName, listenSchritt, meldungHinweis, standAnzeige, type StandPunkt,
} from '../lib/zusatzauftrag';
import type { LokalerAuftrag } from '../lib/db';
import {
  ERLEDIGT_ANZAHL, Fortschritt, KANAELE, KANAL_ICON, NachtragStand, TAETIGKEIT_ICON,
  type Auftrag, type Baustelle, type LokalPayload, type NachtragInfo, type Rueckmeldung,
} from './Zusatzauftrag';
import { Daten } from '../ui/Daten';

/**
 * Zusatzaufträge am PC (T-26, Konzept B «Tabelle», 04.12.2026 von Amir gewählt): Kopf mit Offen/Erledigt rechts,
 * eine schlanke Formularzeile (Baustelle, Was, Wer, Wann, «Weiter ›» klappt den Rest auf) und alle Aufträge in einer
 * Tabelle. «Öffnen» klappt die Zeile auf: dort steht alles, was am Handy und iPad in der Karte steht (dieselben Teile
 * aus Zusatzauftrag.tsx). Zustand und Abläufe bleiben in Zusatzauftrag.tsx — hier nur die Darstellung ab lg.
 */

export interface PcFormular {
  suche: string; setSuche: (s: string) => void; treffer: Baustelle[];
  gewaehlt: Baustelle | null; setGewaehlt: (b: Baustelle | null) => void;
  besteller: string; setBesteller: (s: string) => void;
  kanal: string; setKanal: (s: string) => void;
  taetigkeit: string; setTaetigkeit: (s: string) => void;
  geplant: string; setGeplant: (s: string) => void;
  /** T-25 (0069): mehrere Tage — `bisDa` = die Datenbank kennt `geplant_bis` */
  geplantBis: string; setGeplantBis: (s: string) => void; mehrereTage: boolean; setMehrereTage: (b: boolean) => void; bisDa: boolean;
  notiz: string; setNotiz: (s: string) => void;
  alsNachtrag: boolean; setAlsNachtrag: (b: boolean) => void;
  nachtragText: string; setNachtragText: (s: string) => void;
  kundeMail: string; setKundeMail: (s: string) => void; setKundeMailBeruehrt: (b: boolean) => void;
  mailVorschlaege: string[];
  fehler: string; setFehler: (s: string) => void;
  rueckmeldung: Rueckmeldung | null; speichert: boolean; speichern: () => Promise<void>;
  /** «Weiter ›» aufgeklappt — in Zusatzauftrag.tsx gehalten, damit es den Wechsel Handy ↔ PC übersteht (E-26) */
  aufgeklappt: boolean; setAufgeklappt: (b: boolean) => void;
}

export interface PcListe {
  offene: Auftrag[]; erledigte: Auftrag[]; lokal: LokalerAuftrag[]; baustellen: Baustelle[];
  zeigeErledigte: boolean; setZeigeErledigte: (b: boolean) => void;
  listeFehler: string; nachtraege: Record<string, NachtragInfo>; heuteIso: string; hervor: string | null;
  /** Die aufgeklappte Tabellenzeile — ebenfalls in Zusatzauftrag.tsx gehalten (E-26) */
  offenId: string | null; setOffenId: (id: string | null) => void;
  /** Team hat normal (ohne Überstunden) gemeldet — dieselbe Quelle wie die Handy-Karte (E-25) */
  normalGemeldet: Record<string, { datum: string; team: string; link: string }>;
  /** E-28: erst nach dem Laden der Meldungen einen Meldungshinweis zeigen */
  meldungenGeladen: boolean;
  anpassenOeffnen: (a: Auftrag, n: NachtragInfo | undefined) => void;
  pdfOeffnen: (pfad: string) => Promise<void>;
  ohneRegieErledigen: (a: Auftrag, grund: string) => Promise<void>;
}

export interface PcTeile {
  merkmale: (a: Auftrag) => { n: NachtragInfo | undefined; offen: boolean; vorUnterschrift: boolean; unterschrieben: boolean };
  quelle: (a: Auftrag) => ReactNode;
  aktionen: (a: Auftrag) => ReactNode;
  neuSendenBox: (a: Auftrag, rahmen?: string) => ReactNode;
  erledigenBox: (a: Auftrag, rahmen?: string) => ReactNode;
  loeschLeiste: (a: Auftrag, rahmen?: string) => ReactNode;
  unterschriftZeile: (a: Auftrag) => ReactNode;
}

// Masse aus dem Konzept (konzepte.html, Klassen .b, .neu, .f, .fl, .seg, .pill, .steps, .gh, .btn)
const FL = 'mb-1.5 block text-xs font-semibold text-ink2';
const KNOPF_ROT = 'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-mittel px-[18px] py-[11px] text-sm font-bold text-white transition hover:brightness-105 active:translate-y-px disabled:opacity-60 ';
const ROT = 'bg-[linear-gradient(#ef4a35,#d4271a)] shadow-[0_8px_18px_-8px_rgb(224_48_30/0.6)]';
const GRUEN = 'bg-[linear-gradient(#3fc27a,#1f9d55)] shadow-[0_8px_18px_-8px_rgb(31_157_85/0.6)]';
const GH = 'inline-flex items-center gap-1 whitespace-nowrap rounded-mittel border border-[#dcd8d0] bg-white px-[13px] py-2 text-[13px] font-semibold text-ink2 transition hover:border-line-strong hover:text-ink';
const TH = 'px-3 py-3 min-[1400px]:px-4 text-left text-[11px] font-bold uppercase tracking-[0.07em] text-ink3';
const TD = 'px-3 py-3.5 align-top min-[1400px]:px-4';
const PUNKT: Record<StandPunkt, string> = { amber: 'bg-amber', steel: 'bg-[#2f62c9]', good: 'bg-good-deep', grau: 'bg-ink3' };

/** Ab 1280 px alle sechs Spalten; darunter (1024–1279) steht die Baustelle unter dem Auftrag und die Unterschrift unter
 * dem Stand. Per JS statt CSS: bei fester Tabellenbreite zählte eine aufgeklappte Zeile (colSpan) sonst auch die
 * ausgeblendeten Spalten mit und drückte «Auftrag» zusammen. */
const XL = '(min-width: 1280px)';
function abonnierenXl(cb: () => void) {
  const m = typeof window !== 'undefined' ? window.matchMedia?.(XL) : undefined;
  m?.addEventListener('change', cb);
  return () => m?.removeEventListener('change', cb);
}
const istXl = () => typeof window !== 'undefined' && !!window.matchMedia?.(XL).matches;

/** Umschalter wie überall (seit T-47 Stil U_A: graue Spur, gewählt weiss), Klasse `schiene` in index.css. */
function Segment<T extends string | boolean>({ werte, wert, aendern, label }: {
  werte: readonly (readonly [T, ReactNode])[]; wert: T; aendern: (w: T) => void; label: string;
}) {
  return (
    <div className="inline-flex max-w-full overflow-x-auto schiene" role="group" aria-label={label}>
      {werte.map(([w, inhalt]) => {
        const an = w === wert;
        return (
          <button key={String(w)} type="button" onClick={() => aendern(w)} aria-pressed={an}
            className={'text-[13.5px] ' + (an ? 'schiene-an' : '')}>
            {inhalt}
          </button>
        );
      })}
    </div>
  );
}

/**
 * «Was ist zu tun?» als Auswahl mit den sechs Tätigkeiten und ihren Zeichen (dieselben Werte wie am Handy).
 * Tastatur (E-27): Pfeil runter/hoch, Enter oder Leertaste öffnen; in der Liste Pfeile/Pos1/Ende wählen, Enter/Leertaste
 * übernimmt, Esc oder Tab schliesst. Der Fokus geht in die Liste (aria-activedescendant zeigt den aktiven Eintrag).
 */
function TaetigkeitWahl({ wert, aendern }: { wert: string; aendern: (w: string) => void }) {
  const [offen, setOffen] = useState(false);
  const [aktiv, setAktiv] = useState(0);
  const rahmen = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);
  const liste = useRef<HTMLUListElement>(null);
  const oeffnen = () => { setAktiv(Math.max(0, TAETIGKEITEN.findIndex(([w]) => w === wert))); setOffen(true); };
  const schliessen = () => { setOffen(false); knopf.current?.focus(); };
  useEffect(() => {
    if (!offen) return;
    liste.current?.focus();
    const draussen = (e: Event) => { if (!rahmen.current?.contains(e.target as Node)) setOffen(false); };
    document.addEventListener('mousedown', draussen);
    return () => document.removeEventListener('mousedown', draussen);
  }, [offen]);
  return (
    <div ref={rahmen} className="relative">
      <button ref={knopf} id="taetigkeit" type="button" onClick={() => (offen ? setOffen(false) : oeffnen())} aria-haspopup="listbox" aria-expanded={offen}
        aria-controls="taetigkeit-liste"
        onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); oeffnen(); } }}
        className={'field flex items-center gap-1.5 text-left ' + (offen ? 'field-offen' : '')}>
        <span className="truncate text-ink">{TAETIGKEIT_LABEL[wert] ?? wert}</span>
        <ChevronDown size={13} strokeWidth={2.4} className="shrink-0 text-ink3" aria-hidden="true" />
      </button>
      {offen && (
        <ul ref={liste} id="taetigkeit-liste" role="listbox" aria-label="Was ist zu tun?" tabIndex={-1}
          aria-activedescendant={`taetigkeit-${TAETIGKEITEN[aktiv]?.[0]}`}
          onKeyDown={(e) => {
            if (e.key === 'Escape') { e.preventDefault(); schliessen(); return; }
            if (e.key === 'Tab') { setOffen(false); return; }
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); aendern(TAETIGKEITEN[aktiv][0]); schliessen(); return; }
            const n = listenSchritt(e.key, aktiv, TAETIGKEITEN.length);
            if (n !== null) { e.preventDefault(); setAktiv(n); }
          }}
          className="absolute left-0 top-full z-30 mt-1.5 w-full min-w-[220px] rounded-gross border border-line bg-white p-1.5 shadow-[0_16px_40px_-12px_rgb(17_17_19/0.25)] outline-none">
          {TAETIGKEITEN.map(([w, label], i) => {
            const Icon = TAETIGKEIT_ICON[w] ?? Ellipsis;
            const an = w === wert;
            return (
              <li key={w} id={`taetigkeit-${w}`} role="option" aria-selected={an}
                onClick={() => { aendern(w); schliessen(); }} onMouseEnter={() => setAktiv(i)}
                className={'flex w-full cursor-pointer items-center gap-2.5 rounded-mittel px-3 py-2 text-left text-[13.5px] transition '
                  + (an ? 'font-semibold text-ink' : 'text-ink')
                  + (i === aktiv ? ' bg-surface-3' : an ? ' bg-ground' : '')}>
                <Icon size={16} strokeWidth={2} className={an ? 'text-ink' : 'text-ink3'} aria-hidden="true" />
                {label}
                {an && <Check size={14} strokeWidth={2.6} className="ml-auto text-accent" aria-hidden="true" />}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * «Wann?» — ein eigener Block mit der Termin-Wahl aus T-25 (ein Tag oder mehrere Tage). Der Umschalter «mehrere Tage»
 * sitzt klein neben der Beschriftung, damit die Formularzeile schlank bleibt; bei mehreren Tagen steht der Block in einer
 * zweiten Zeile (von und bis nebeneinander).
 */
function WannFeld({ f, nachtrag, kurz }: { f: PcFormular; nachtrag: boolean; kurz: boolean }) {
  const zeitraum = f.bisDa && f.mehrereTage;
  return (
    <div className={'min-w-0 ' + (zeitraum ? 'order-last col-span-3 w-full max-w-[560px]' : '')}>
      <div className="flex items-baseline justify-between gap-2">
        <span className={FL}>Wann?</span>
        {f.bisDa && (
          <button type="button" aria-pressed={zeitraum}
            onClick={() => { f.setMehrereTage(!zeitraum); if (zeitraum) f.setGeplantBis(''); f.setFehler(''); }}
            className="link mb-1.5 whitespace-nowrap text-xs">
            {zeitraum ? 'ein Tag' : 'mehrere Tage'}
          </button>
        )}
      </div>
      <TerminWahl von={f.geplant} bis={f.geplantBis} aendernVon={(t) => { f.setGeplant(t); f.setFehler(''); }} aendernBis={(t) => { f.setGeplantBis(t); f.setFehler(''); }}
        mehrere={f.mehrereTage} setMehrere={f.setMehrereTage} mitBis={f.bisDa} ohneSchalter platzhalter={kurz ? 'Tag' : undefined}
        label={nachtrag ? 'Gewünschter Termin (freiwillig)' : 'Geplant für'} />
    </div>
  );
}

export function ZusatzauftragPc({ regie, mitNachtrag, nachtragJetzt, formular: f, liste: l, teile: t }: {
  regie: boolean; mitNachtrag: boolean; nachtragJetzt: boolean; formular: PcFormular; liste: PcListe; teile: PcTeile;
}) {
  const { aufgeklappt, setAufgeklappt } = f;
  const { offenId, setOffenId } = l;
  const xl = useSyncExternalStore(abonnierenXl, istXl, () => true);
  // Trefferliste Baustelle und Vorschlag Bauleitung: per Esc geschlossen (bis wieder getippt wird) und aktiver Eintrag
  const [bsZu, setBsZu] = useState(false);
  const [bsAktiv, setBsAktiv] = useState(-1);
  const [werFokus, setWerFokus] = useState(false);
  const [werZu, setWerZu] = useState(false);
  const [werAktiv, setWerAktiv] = useState(false);

  const sichtbar = l.zeigeErledigte ? l.erledigte : l.offene;
  const anzahlOffen = l.offene.length + l.lokal.length;
  // Unterschrift-Spalte nur, wo es Nachträge gibt (Regie + Schalter) — sonst stünde überall «—»
  const mitUnterschrift = mitNachtrag || sichtbar.some((a) => a.nachtrag_stand);
  const spalten = 4 + (xl ? 1 : 0) + (xl && mitUnterschrift ? 1 : 0);
  const vorschlag = f.gewaehlt?.kunde?.ansprechperson?.trim() ?? '';
  const bsOffen = f.treffer.length > 0 && !bsZu;
  // Nach der Wahl weiter zum nächsten Feld (E-28) — das Suchfeld verschwindet, der Fokus fiele sonst auf die Seite
  const waehleBaustelle = (b: Baustelle) => { f.setGewaehlt(b); setBsAktiv(-1); requestAnimationFrame(() => document.getElementById('taetigkeit')?.focus()); };
  const werOffen = werFokus && !werZu && !!vorschlag && f.besteller.trim() !== vorschlag;

  return (
    <div>
      {/* ── Kopf ─────────────────────────────────────────────────────────────── */}
      <header className="mb-[22px] flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] text-ink3">Tagesgeschäft</p>
          <h1 className="mt-0.5 text-[26px] font-bold leading-[1.15] tracking-[-0.02em]">Zusatzaufträge</h1>
        </div>
        <Segment label="Auswahl" wert={l.zeigeErledigte} aendern={l.setZeigeErledigte}
          werte={[[false, <>Offen <span className="zahl">{anzahlOffen}</span></>], [true, <>Erledigt <span className="zahl">{l.erledigte.length}</span></>]] as const} />
      </header>

      {/* ── Formular als schlanke Zeile ─────────────────────────────────────── */}
      <section className="card mb-[18px] p-0 [&_.field]:py-[10px] [&_.field]:text-[13.5px]" aria-label="Neuer Auftrag">
        {/* Mehrere Tage: zwei Datumsfelder passen nicht in die schlanke Zeile — «Wann?» rutscht in eine zweite Zeile */}
        <div className={'grid items-start gap-3 px-5 py-[18px] ' + (f.bisDa && f.mehrereTage ? 'grid-cols-[1.3fr_1fr_1.2fr_auto]' : 'grid-cols-[1.3fr_1fr_1.2fr_.9fr_auto]')}>
          <div className="min-w-0">
            <label className={FL} htmlFor="baustelle-suche">Baustelle</label>
            {f.gewaehlt ? (
              <button type="button" onClick={() => { f.setGewaehlt(null); f.setSuche(''); }} title="Andere Baustelle wählen"
                className="field flex items-center gap-2 text-left">
                <span className="hak h-4 w-4" aria-hidden="true"><Check size={10} strokeWidth={3} /></span>
                <span className="min-w-0 flex-1 truncate font-medium text-ink"><Daten>{f.gewaehlt.bezeichnung ?? f.gewaehlt.konto_nr}</Daten></span>
                <span className="knr shrink-0">{f.gewaehlt.konto_nr}</span>
                <X size={14} className="shrink-0 text-ink3" aria-label="ändern" />
              </button>
            ) : (
              <div className="relative">
                {/* Combobox (E-27): Pfeile wählen, Enter übernimmt, Esc schliesst die Trefferliste; der Fokus bleibt im Feld */}
                <input id="baustelle-suche" value={f.suche} onChange={(e) => { f.setSuche(e.target.value); setBsZu(false); setBsAktiv(-1); }}
                  placeholder={xl ? 'Name, Strasse, Konto-Nr.' : 'Baustelle …'} className="field" autoComplete="off"
                  role="combobox" aria-autocomplete="list" aria-expanded={bsOffen} aria-controls="baustelle-treffer"
                  aria-activedescendant={bsOffen && bsAktiv >= 0 ? `baustelle-treffer-${bsAktiv}` : undefined}
                  onBlur={() => setBsZu(true)} onFocus={() => setBsZu(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && bsOffen) { e.preventDefault(); setBsZu(true); setBsAktiv(-1); return; }
                    if (e.key === 'Enter' && bsOffen && bsAktiv >= 0 && bsAktiv < f.treffer.length) { e.preventDefault(); waehleBaustelle(f.treffer[bsAktiv]); return; }
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
                    e.preventDefault();
                    if (!bsOffen) { setBsZu(false); return; }
                    const n = listenSchritt(e.key, bsAktiv, f.treffer.length);
                    if (n !== null) setBsAktiv(n);
                  }} />
                {bsOffen && (
                  <ul id="baustelle-treffer" role="listbox" aria-label="Baustellen"
                    className="absolute left-0 top-full z-30 mt-1.5 w-full min-w-[340px] overflow-hidden rounded-gross border border-line bg-white shadow-[0_16px_40px_-12px_rgb(17_17_19/0.25)]">
                    {f.treffer.map((b, i) => (
                      <li key={b.id} id={`baustelle-treffer-${i}`} role="option" aria-selected={i === bsAktiv}
                        onMouseDown={(e) => e.preventDefault()} onClick={() => waehleBaustelle(b)} onMouseEnter={() => setBsAktiv(i)}
                        className={'flex w-full cursor-pointer items-center gap-2.5 px-3.5 py-2.5 text-left text-sm ' + (i === bsAktiv ? 'bg-ground' : '')}>
                        <span className="knr">{b.konto_nr}</span>
                        <span className="truncate font-medium"><Daten>{b.bezeichnung}</Daten></span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="min-w-0">
            <label className={FL} htmlFor="taetigkeit">Was ist zu tun?</label>
            <TaetigkeitWahl wert={f.taetigkeit} aendern={f.setTaetigkeit} />
          </div>

          <div className="min-w-0">
            <label className={FL} htmlFor="besteller">Wer verlangt es?</label>
            <div className="relative">
              {/* Combobox mit einem Vorschlag (E-27): Pfeil runter wählt ihn, Enter übernimmt, Esc schliesst */}
              <input id="besteller" value={f.besteller} onChange={(e) => { f.setBesteller(e.target.value); setWerZu(false); }}
                placeholder={xl ? 'z. B. M. Huber, Bauleitung' : 'z. B. M. Huber'} className="field" autoComplete="off"
                role="combobox" aria-autocomplete="list" aria-expanded={werOffen} aria-controls="besteller-vorschlag"
                aria-activedescendant={werOffen && werAktiv ? 'besteller-vorschlag-0' : undefined}
                onFocus={() => { setWerFokus(true); setWerZu(false); }} onBlur={() => { setWerFokus(false); setWerAktiv(false); }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && werOffen) { e.preventDefault(); setWerZu(true); setWerAktiv(false); return; }
                  if (e.key === 'Enter' && werOffen && werAktiv) { e.preventDefault(); f.setBesteller(vorschlag); setWerAktiv(false); return; }
                  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && werOffen) { e.preventDefault(); setWerAktiv(true); }
                }} />
              {/* Bauleitung des Kunden als Vorschlag (am Handy der Chip über dem Feld) */}
              {werOffen && (
                <ul id="besteller-vorschlag" role="listbox" aria-label="Vorschlag"
                  className="absolute left-0 top-full z-30 mt-1.5 w-full min-w-[240px] rounded-gross border border-line bg-white p-1.5 shadow-[0_16px_40px_-12px_rgb(17_17_19/0.25)]">
                  <li id="besteller-vorschlag-0" role="option" aria-selected={werAktiv}
                    onMouseDown={(e) => { e.preventDefault(); f.setBesteller(vorschlag); }} onMouseEnter={() => setWerAktiv(true)}
                    title={f.gewaehlt?.kunde?.email ?? undefined}
                    className={'flex w-full cursor-pointer items-center gap-1.5 rounded-mittel px-3 py-2 text-left text-[13.5px] ' + (werAktiv ? 'bg-ground' : '')}>
                    <span className="text-ink3">Bauleitung:</span><span className="truncate font-medium text-ink">{vorschlag}</span>
                  </li>
                </ul>
              )}
            </div>
          </div>

          <WannFeld f={f} nachtrag={nachtragJetzt} kurz={!xl} />

          <div>
            {/* Platzhalter in Höhe der Beschriftung: der Knopf steht auf der Linie der Felder */}
            <span className={FL + ' invisible'} aria-hidden="true">&nbsp;</span>
            {aufgeklappt ? (
              <button type="button" onClick={() => setAufgeklappt(false)} className={GH + ' min-w-[104px] justify-center py-[11px]'} aria-expanded="true" aria-controls="auftrag-rest">
                <ChevronUp size={14} strokeWidth={2.4} aria-hidden="true" />Weniger
              </button>
            ) : (
              <button type="button" onClick={() => setAufgeklappt(true)} className={KNOPF_ROT + ROT + ' min-w-[104px]'} aria-expanded="false" aria-controls="auftrag-rest">
                Weiter ›
              </button>
            )}
          </div>
        </div>

        {!aufgeklappt && f.fehler && <p className="-mt-2 px-5 pb-4 text-sm font-semibold text-accent-deep" role="alert">{f.fehler}</p>}

        {aufgeklappt && (
          <div id="auftrag-rest" className="border-t border-line px-5 pb-5 pt-[18px]">
            <div className="grid grid-cols-2 gap-x-6 gap-y-4">
              <div>
                <span className={FL}>Wie bestellt?</span>
                <Segment label="Wie bestellt" wert={f.kanal} aendern={f.setKanal}
                  werte={KANAELE.map(([w, label]) => { const Icon = KANAL_ICON[w]; return [w as string, <><Icon size={14} aria-hidden="true" />{label}</>] as const; })} />
              </div>
              {mitNachtrag ? (
                <div>
                  <span className={FL}>Unterschrift vom Kunden</span>
                  <Segment label="Unterschrift vom Kunden" wert={f.alsNachtrag} aendern={(w) => { f.setAlsNachtrag(w); f.setFehler(''); }}
                    werte={[[true, 'Ja, vor der Arbeit'], [false, 'Nein, nur erfassen']] as const} />
                </div>
              ) : (
                <div>
                  <label className={FL} htmlFor="notiz-pc">Notiz (freiwillig)</label>
                  <input id="notiz-pc" value={f.notiz} onChange={(e) => f.setNotiz(e.target.value)} placeholder="z. B. Ecke Süd, 2 Felder" className="field" />
                </div>
              )}

              {mitNachtrag && (nachtragJetzt ? (
                <>
                  <div>
                    <label className={FL} htmlFor="nachtrag-text">Text für den Kunden — das liest und unterschreibt er</label>
                    <textarea id="nachtrag-text" value={f.nachtragText} onChange={(e) => { f.setNachtragText(e.target.value); f.setFehler(''); }} rows={3} maxLength={1000}
                      placeholder="z. B. Konsole Ostseite für den Dachdecker, 3 Felder" className="field resize-none" />
                  </div>
                  <div>
                    <label className={FL} htmlFor="nachtrag-mail">E-Mail des Kunden</label>
                    <input id="nachtrag-mail" type="email" inputMode="email" autoComplete="off" value={f.kundeMail}
                      onChange={(e) => { f.setKundeMail(e.target.value); f.setKundeMailBeruehrt(true); f.setFehler(''); }}
                      placeholder="bauleitung@kunde.ch" className="field" />
                    {f.mailVorschlaege.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {f.mailVorschlaege.map((m) => (
                          <button key={m} type="button" onClick={() => { f.setKundeMail(m); f.setKundeMailBeruehrt(true); f.setFehler(''); }}
                            className={'chip px-3 py-1 text-xs ' + (f.kundeMail.trim().toLowerCase() === m ? 'chip-on' : '')}>
                            {m}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="mt-1.5 text-[11px] text-ink3">Dorthin geht der Link. Erst mit der Unterschrift ist der Auftrag fürs Team freigegeben.</p>
                  </div>
                </>
              ) : (
                <div className="col-span-2">
                  <label className={FL} htmlFor="notiz-pc">Notiz (freiwillig)</label>
                  <input id="notiz-pc" value={f.notiz} onChange={(e) => f.setNotiz(e.target.value)} placeholder="z. B. Ecke Süd, 2 Felder" className="field" />
                </div>
              ))}
            </div>

            <div className="mt-5 flex items-center justify-between gap-4 border-t border-line pt-4">
              <p className="flex min-w-0 items-center gap-1.5 text-xs text-ink3">
                {nachtragJetzt
                  ? <><FileSignature size={13} aria-hidden="true" />Der Kunde bekommt einen Link und unterschreibt am Handy oder Computer.</>
                  : <><CloudOff size={13} aria-hidden="true" />Ohne Netz wird lokal gespeichert und gesendet, sobald Empfang da ist.</>}
              </p>
              <div className="flex shrink-0 items-center gap-3">
                {f.fehler && <p className="max-w-[420px] text-right text-sm font-semibold text-accent-deep" role="alert">{f.fehler}</p>}
                {f.rueckmeldung?.art === 'wartet' && (
                  <p role="status" className="max-w-[420px] rounded-mittel bg-amber-soft px-3 py-2 text-sm font-semibold text-amber-deep">{f.rueckmeldung.text}</p>
                )}
                <button type="button" onClick={() => void f.speichern()} disabled={f.speichert}
                  className={KNOPF_ROT + (f.rueckmeldung?.art === 'gesendet' ? GRUEN : ROT) + ' min-w-[160px]'}>
                  {f.speichert ? (nachtragJetzt ? 'Sendet …' : 'Speichert …') : f.rueckmeldung?.art === 'gesendet' ? f.rueckmeldung.text : nachtragJetzt ? 'Nachtrag senden' : 'Erfassen'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {l.listeFehler && <p className="mb-3 rounded-mittel border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">{l.listeFehler}</p>}

      {/* ── Tabelle ──────────────────────────────────────────────────────────── */}
      <section className="card overflow-hidden p-0" aria-label={l.zeigeErledigte ? 'Erledigte Aufträge' : 'Offene Aufträge'}>
        {/* Feste Breiten (T-26): Wer · Wann, Stand, Unterschrift und Knopf brechen nie um — der Rest geht an Auftrag und
            Baustelle. Im Konzept brachen «Marco Huber» und das Datum bei 1440 um. */}
        <table className="w-full table-fixed border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className={TH}>Auftrag</th>
              {xl && <th scope="col" className={TH + ' w-[18%]'}>Baustelle</th>}
              <th scope="col" className={TH + ' w-[176px] whitespace-nowrap'}>Wer · Wann</th>
              <th scope="col" className={TH + ' w-[192px] min-[1400px]:w-[200px]'}>Stand</th>
              {xl && mitUnterschrift && <th scope="col" className={TH + ' w-[108px]'}>Unterschrift</th>}
              <th scope="col" className={TH + (regie ? ' w-[124px]' : ' w-[210px]')}><span className="sr-only">Aktion</span></th>
            </tr>
          </thead>
          <tbody>
            {!l.zeigeErledigte && l.lokal.map((e) => {
              const p = e.payload as LokalPayload;
              const b = l.baustellen.find((x) => x.id === p.baustelle_id);
              return (
                <tr key={e.client_uuid} className="border-b border-line bg-amber-soft/30 last:border-0">
                  <td className={TD}>
                    <div className="font-semibold leading-snug">{auftragTitel(null, p.taetigkeit ?? 'anderes')}</div>
                    {!xl && <div className="mt-1 truncate text-[12.5px] text-ink2"><Daten>{b?.bezeichnung ?? 'Baustelle'}</Daten> {b && <span className="knr">{b.konto_nr}</span>}</div>}
                  </td>
                  {xl && (
                    <td className={TD}>
                      <div><Daten>{b?.bezeichnung ?? 'Baustelle'}</Daten></div>
                      {b && <div className="knr">{b.konto_nr}</div>}
                    </td>
                  )}
                  <td className={TD}><div className="truncate whitespace-nowrap">{p.besteller_name ?? '—'}</div></td>
                  <td className={TD}>
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber/40 bg-white px-[9px] py-0.5 text-xs font-semibold text-amber-deep">
                      <CloudOff size={12} aria-hidden="true" />wartet auf Netz
                    </span>
                  </td>
                  {xl && mitUnterschrift && <td className={TD}><span className="text-ink3">—</span></td>}
                  <td className={TD} />
                </tr>
              );
            })}

            {sichtbar.length === 0 && (l.zeigeErledigte || l.lokal.length === 0) && (
              <tr>
                <td colSpan={spalten} className="px-4 py-8 text-center text-sm text-ink3">
                  {l.zeigeErledigte ? 'Noch nichts erledigt.' : l.erledigte.length > 0 ? 'Nichts offen — alles im Regierapport oder beim Kunden.' : 'Noch keine — der nächste Kundenanruf landet hier.'}
                </td>
              </tr>
            )}

            {sichtbar.map((a) => {
              const { n, offen, vorUnterschrift, unterschrieben } = t.merkmale(a);
              const s = standAnzeige(a.stand, a.nachtrag_stand, regie);
              const fertig = s.stufe === 4;
              const auf = offenId === a.id;
              const unter = auftragUnterzeile(a.notiz, a.taetigkeit, !!a.nachtrag_stand);
              const baustelle = a.baustelle_bezeichnung ?? a.konto_nr;
              const termin = auftragTermin(a.geplant_fuer, a.geplant_bis, l.heuteIso);
              // E-25: dieselbe Quelle wie die Handy-Karte — «keine Meldung» nur ohne jede Meldung
              const meldung = meldungHinweis(a.stand, a.ohne_meldung, l.normalGemeldet[a.id], istZeitraum(a.geplant_fuer, a.geplant_bis), l.meldungenGeladen);
              const unterschrift = unterschrieben && n?.unterschrieben_von ? (
                <span className="inline-flex flex-col items-start">
                  <span className="inline-flex max-w-full items-center gap-1 whitespace-nowrap text-[13px] text-good-deep" title={`Unterschrieben von ${n.unterschrieben_von}`}>
                    <Check size={13} strokeWidth={2.6} className="shrink-0" aria-hidden="true" /><span className="truncate"><Daten>{kurzName(n.unterschrieben_von)}</Daten></span>
                  </span>
                  {n.pdf_pfad && (
                    <button type="button" onClick={() => void l.pdfOeffnen(n.pdf_pfad as string)} className="mt-0.5 text-[12.5px] font-semibold text-[#2f62c9] hover:underline">PDF ›</button>
                  )}
                </span>
              ) : a.stand === 'abgelehnt' ? <span className="text-[13px] text-amber-deep">abgelehnt</span> : <span className="text-ink3">—</span>;
              return (
                <Fragment key={a.id}>
                  <tr id={`auftrag-${a.id}`}
                    // Amir 06.12.2026: ein Klick irgendwo auf die Zeile klappt auf/zu — Knöpfe und Links in der Zeile tun weiter ihr Eigenes
                    onClick={(ev) => { if ((ev.target as HTMLElement).closest('a,button,input,select,textarea,label')) return; if (window.getSelection()?.toString()) return; setOffenId(auf ? null : a.id); }}
                    className={'cursor-pointer transition-[background-color] hover:bg-[#fbfaf7] ' + (auf ? 'bg-[#fbfaf7] ' : 'border-b border-line last:border-0 ')
                      + (l.hervor === a.id ? 'shadow-[inset_3px_0_0_var(--color-steel)] ' : '')}>
                    <td className={TD}>
                      <div className="line-clamp-2 font-semibold leading-snug" title={a.notiz ?? undefined}><Daten>{auftragTitel(a.notiz, a.taetigkeit)}</Daten></div>
                      {unter && <div className="mt-[3px] text-[12.5px] text-ink3">{unter}</div>}
                      {!xl && <div className="mt-1 truncate text-[12.5px] text-ink2"><Daten>{baustelle}</Daten> <span className="knr">{a.konto_nr}</span></div>}
                    </td>
                    {xl && (
                      <td className={TD}>
                        <div className="leading-snug"><Daten>{baustelle}</Daten></div>
                        <div className="knr mt-0.5">{a.konto_nr}</div>
                      </td>
                    )}
                    <td className={TD}>
                      <div className="truncate whitespace-nowrap" title={a.besteller_name}>{a.besteller_name}</div>
                      <div className="whitespace-nowrap text-[12.5px] text-ink3">{termin}</div>
                      {meldung && (
                        <div className={'truncate whitespace-nowrap text-[12px] ' + (meldung.warn ? 'font-semibold text-amber-deep' : 'text-ink3')} title={meldung.titel}>
                          {meldung.text}
                        </div>
                      )}
                    </td>
                    <td className={TD}>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-white px-[9px] py-0.5 text-xs font-semibold text-ink2">
                        <span className={'h-1.5 w-1.5 rounded-full ' + PUNKT[s.punkt]} aria-hidden="true" />{s.text}
                      </span>
                      {s.stufe !== null && (
                        <div className="mt-2 flex max-w-[163px] gap-1" role="img" aria-label={`Stand: ${s.stufe + 1} von 5 Stufen (Bestellt, Gemeldet, Rapport, Kunde, Bestätigt)`}>
                          {[0, 1, 2, 3, 4].map((i) => (
                            <i key={i} className={'h-1 flex-1 rounded-[3px] ' + (i <= s.stufe! ? (fertig ? 'bg-good' : 'bg-[#2f62c9]') : 'bg-line')} />
                          ))}
                        </div>
                      )}
                      {!xl && mitUnterschrift && (unterschrieben || a.stand === 'abgelehnt') && <div className="mt-2">{unterschrift}</div>}
                    </td>
                    {xl && mitUnterschrift && <td className={TD}>{unterschrift}</td>}
                    <td className={TD + ' text-right'}>
                      <span className="inline-flex items-center gap-1.5">
                        {/* Ohne Regie: abhaken mit einem Klick, auch ohne aufzuklappen */}
                        {!regie && offen && (
                          <button type="button" onClick={() => void l.ohneRegieErledigen(a, 'sorba')} title="Erledigt — in SORBA rapportiert"
                            className="inline-flex items-center gap-1 whitespace-nowrap rounded-mittel bg-good px-3 py-2 text-[13px] font-semibold text-white transition hover:bg-good-deep">
                            <Check size={13} strokeWidth={3} aria-hidden="true" />Erledigt
                          </button>
                        )}
                        {a.stand === 'abgelehnt' && !auf ? (
                          <button type="button" onClick={() => { setOffenId(a.id); l.anpassenOeffnen(a, n); }} className={GH} aria-expanded={false}>Anpassen</button>
                        ) : (
                          <button type="button" onClick={() => setOffenId(auf ? null : a.id)} className={GH} aria-expanded={auf} aria-controls={`auftrag-mehr-${a.id}`}>
                            {auf ? 'Schliessen' : 'Öffnen'}
                          </button>
                        )}
                      </span>
                    </td>
                  </tr>

                  {auf && (
                    <tr id={`auftrag-mehr-${a.id}`} className="border-b border-line bg-[#fbfaf7] last:border-0">
                      <td colSpan={spalten} className="px-4 pb-4 pt-0">
                        <AuftragMehr a={a} regie={regie} vorUnterschrift={vorUnterschrift} n={n} heuteIso={l.heuteIso} t={t} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink3">
        <span>{l.zeigeErledigte && l.erledigte.length >= ERLEDIGT_ANZAHL ? `Die letzten ${ERLEDIGT_ANZAHL} erledigten Aufträge.` : ''}</span>
        <span>{regie ? 'Der Stand ergibt sich aus Meldung und Regierapport.' : 'Abhaken, sobald die Arbeit gemacht und in SORBA rapportiert ist.'}</span>
      </div>
    </div>
  );
}

/** Aufgeklappte Zeile: alles, was am Handy und iPad in der Karte steht. */
function AuftragMehr({ a, regie, vorUnterschrift, n, heuteIso, t }: {
  a: Auftrag; regie: boolean; vorUnterschrift: boolean; n: NachtragInfo | undefined; heuteIso: string; t: PcTeile;
}) {
  const KanalIcon = KANAL_ICON[a.kanal] ?? Phone;
  const kanalText = KANAELE.find(([w]) => w === a.kanal)?.[1] ?? a.kanal;
  const termin = a.geplant_fuer ? terminText(a.geplant_fuer, a.geplant_bis) : 'ohne Termin';
  // Einplanen: in die Planungswoche des Termins (wie der Schritt «Nachtrag unterschrieben — einplanen» auf der Startseite)
  const planungWoche = isoDatum(montag(ausIso(a.geplant_fuer ?? heuteIso)));
  return (
    <div className="rounded-gross border border-line bg-white p-4">
      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-6">
        <div className="min-w-0">
          {a.notiz && (
            <>
              <p className="text-[11px] font-bold uppercase tracking-[0.07em] text-ink3">{a.nachtrag_stand ? 'Text für den Kunden' : 'Notiz'}</p>
              <p className="mt-1 whitespace-pre-line text-[13.5px] leading-snug text-ink"><Daten>{a.notiz}</Daten></p>
            </>
          )}
          <dl className={'grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px] ' + (a.notiz ? 'mt-3' : '')}>
            <dt className="text-ink3">Wer verlangt</dt>
            <dd className="inline-flex min-w-0 items-center gap-1.5 text-ink"><KanalIcon size={13} className="shrink-0 text-ink3" aria-hidden="true" /><span className="truncate">{a.besteller_name} · {kanalText}</span></dd>
            <dt className="text-ink3">Baustelle</dt>
            <dd className="min-w-0 text-ink"><Daten>{a.baustelle_bezeichnung ?? a.konto_nr}</Daten> <span className="knr">{a.konto_nr}</span>{a.kunde_name ? <span className="text-ink3"> · <Daten>{a.kunde_name}</Daten></span> : null}</dd>
            <dt className="text-ink3">Tätigkeit</dt>
            <dd className="text-ink">{TAETIGKEIT_LABEL[a.taetigkeit] ?? a.taetigkeit}{a.nachtrag_stand ? <span className="ml-2 inline-flex items-center gap-1 font-semibold text-steel"><FileSignature size={12} aria-hidden="true" />Nachtrag</span> : null}</dd>
            <dt className="text-ink3">{a.nachtrag_stand ? 'Gewünscht' : 'Termin'}</dt>
            <dd className="text-ink">{termin}</dd>
            <dt className="text-ink3">Bestellt am</dt>
            <dd className="text-ink">{kurz(new Date(a.bestellt_am))}</dd>
          </dl>
        </div>
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.07em] text-ink3">Stand</p>
          {/* Ohne Regie ist der Auftrag eine Notiz — kein Fortschritt über Rapport und Kunde */}
          {regie && a.stand !== 'erledigt_ohne_regie' && !vorUnterschrift && <Fortschritt stand={a.stand} />}
          {vorUnterschrift && <NachtragStand a={a} n={n} />}
          {t.unterschriftZeile(a)}
          <p className="mt-2.5 text-xs text-ink3">{t.quelle(a)}</p>
        </div>
      </div>

      {t.neuSendenBox(a, 'mt-4')}
      {t.erledigenBox(a, 'mt-4')}

      <div className="mt-4 flex flex-wrap items-center justify-end gap-1.5 border-t border-line pt-3 text-xs">
        {a.stand === 'bestellt' && (
          <Link to={`/planung?woche=${planungWoche}`} className="mr-auto rounded-full px-2.5 py-1.5 link transition hover:bg-surface-3">Einplanen ›</Link>
        )}
        {t.aktionen(a)}
      </div>
      {t.loeschLeiste(a, 'mt-3 rounded-mittel')}
    </div>
  );
}
