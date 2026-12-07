/**
 * «Neu in Rapporto» (T-21): die Einführung nach einem Update — am Handy als ganze Seite, am PC als ruhiges Fenster in
 * der Mitte. Je Funktion eine Karte (Bild, Titel, ein bis zwei Sätze), «Weiter», Punkte, «Überspringen», am Ende
 * «Los geht’s». Welche Karten, entscheidet `kartenFuer()` (lib/neu.ts) aus Ansicht und Firmen-Schaltern.
 *
 * Bedienung: Wischen am Handy, Pfeiltasten am PC, Escape schliesst; der Fokus bleibt im Fenster und kehrt danach dorthin
 * zurück, wo er war. «Weniger Bewegung» → kein Gleiten, keine Bildbewegung (index.css).
 * Erscheint von selbst einmal je Zugang und Version (nicht mitten in der Erfassung), sonst über «Was ist neu» im
 * Konto-Menü (`neuZeigen()`).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { ChevronRight, X } from 'lucide-react';
import { seitenFuer, useAnsicht } from '../lib/ansicht';
import { zugang } from '../lib/zugang';
import { NEU_ZEIGEN, ansehenZiel, gruppeVon, neuGesehen, neuGesehenSetzen, vonSelbstZeigen } from '../lib/neu';
import { useNeuKarten } from './neuKarten';
import { NeuBildAnzeige } from './NeuBilder';
import { Marke } from './Shell';
import { Daten } from './Daten';

const FOKUSSIERBAR = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Bild in die Bühne einpassen (E-15): die Bilder haben feste Masse (bis ~310 × 250 px). Auf kleinen Handys (360 × 640)
 * ist die Bühne niedriger — dann wird das Bild verkleinert statt den Text unter den Falz zu schieben. Nie vergrössert.
 */
function Einpassen({ children }: { children: ReactNode }) {
  const aussen = useRef<HTMLDivElement | null>(null);
  const innen = useRef<HTMLDivElement | null>(null);
  const [mass, setMass] = useState(1);
  useLayoutEffect(() => {
    const a = aussen.current, b = innen.current;
    if (!a || !b) return;
    const messen = () => {
      const w = b.offsetWidth, h = b.offsetHeight;
      if (!w || !h || !a.clientWidth || !a.clientHeight) return;
      setMass(Math.min(1, a.clientWidth / w, a.clientHeight / h));
    };
    messen();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(messen);
    ro.observe(a);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={aussen} className="relative h-full w-full min-w-0">
      <div ref={innen} className="absolute left-1/2 top-1/2 w-max" style={{ transform: `translate(-50%, -50%) scale(${mass})` }}>{children}</div>
    </div>
  );
}

export function NeuEinfuehrung() {
  const ansicht = useAnsicht();
  const { pathname } = useLocation();
  const karten = useNeuKarten();
  const gruppe = ansicht ? gruppeVon(ansicht) : null;
  const user = zugang()?.user ?? null;

  const [offen, setOffen] = useState(false);
  const [i, setI] = useState(0);
  /** +1 vorwärts, −1 zurück — bestimmt, von welcher Seite die neue Karte hereingleitet */
  const [richtung, setRichtung] = useState<1 | -1>(1);
  /** Finger zieht gerade: Versatz in px (folgt dem Finger, gebremst) */
  const [zug, setZug] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const fenster = useRef<HTMLDivElement | null>(null);
  const vorher = useRef<HTMLElement | null>(null);

  const oeffnen = useCallback(() => {
    if (karten.length === 0) return;
    vorher.current = document.activeElement as HTMLElement | null;
    setI(0);
    setRichtung(1);
    setOffen(true);
  }, [karten.length]);

  // Von selbst: einmal je Zugang, Gruppe und Version — kurz nach dem Seitenaufbau, nie in der Erfassung
  useEffect(() => {
    if (offen || !gruppe) return;
    if (!vonSelbstZeigen({ karten: karten.length, gesehen: neuGesehen(user, gruppe), pfad: pathname })) return;
    const t = setTimeout(oeffnen, 650);
    return () => clearTimeout(t);
  }, [offen, gruppe, user, karten.length, pathname, oeffnen]);

  // «Was ist neu» im Konto-Menü
  useEffect(() => {
    const zeigen = () => oeffnen();
    window.addEventListener(NEU_ZEIGEN, zeigen);
    return () => window.removeEventListener(NEU_ZEIGEN, zeigen);
  }, [oeffnen]);

  const schliessen = useCallback(() => {
    if (gruppe) neuGesehenSetzen(user, gruppe);
    setOffen(false);
    setZug(0);
    // Fokus dorthin zurück, wo er war (z. B. auf den Konto-Knopf)
    const ziel = vorher.current;
    setTimeout(() => { if (ziel && document.contains(ziel)) ziel.focus(); }, 0);
  }, [gruppe, user]);

  const gehe = useCallback((neu: number) => {
    if (neu < 0 || neu >= karten.length || neu === i) return;
    setRichtung(neu > i ? 1 : -1);
    setI(neu);
  }, [i, karten.length]);

  const weiter = useCallback(() => { if (i >= karten.length - 1) schliessen(); else gehe(i + 1); }, [i, karten.length, gehe, schliessen]);

  // Seite darunter steht still, solange die Einführung offen ist
  useEffect(() => {
    if (!offen) return;
    const alt = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = alt; };
  }, [offen]);

  // Beim Öffnen den Fokus ins Fenster (Bildschirmleser liest Titel und Text über aria-labelledby/-describedby). Nicht auf
  // «Weiter» — sonst stünde gleich der rote Fokusring da, obwohl niemand mit der Tastatur kam; Tab führt von hier hinein.
  useEffect(() => { if (offen) fenster.current?.focus({ preventScroll: true }); }, [offen]);

  // Ansicht gewechselt, abgemeldet, Karten weg: zu
  useEffect(() => { if (offen && karten.length === 0) setOffen(false); }, [offen, karten.length]);
  useEffect(() => { if (i >= karten.length && karten.length > 0) setI(karten.length - 1); }, [i, karten.length]);

  // Tasten im ganzen Dokument, solange offen — auch wenn der Fokus nach einem Klick auf das Bild beim Seitengrund liegt
  useEffect(() => {
    if (!offen) return;
    function tasten(e: KeyboardEvent) {
      if (e.key === 'Escape') { e.preventDefault(); schliessen(); return; }
      if (e.key === 'ArrowRight') { e.preventDefault(); gehe(i + 1); return; }
      if (e.key === 'ArrowLeft') { e.preventDefault(); gehe(i - 1); return; }
      if (e.key !== 'Tab' || !fenster.current) return;
      // Fokus-Falle: Tab läuft im Fenster im Kreis und findet von draussen wieder hinein
      const alle = [...fenster.current.querySelectorAll<HTMLElement>(FOKUSSIERBAR)].filter((el) => !el.closest('[inert]'));
      if (alle.length === 0) return;
      const erstes = alle[0], letztes = alle[alle.length - 1];
      const drin = fenster.current.contains(document.activeElement);
      if (!drin || (e.shiftKey && (document.activeElement === erstes || document.activeElement === fenster.current))) { e.preventDefault(); (e.shiftKey ? letztes : erstes).focus(); }
      else if (!e.shiftKey && document.activeElement === letztes) { e.preventDefault(); erstes.focus(); }
    }
    document.addEventListener('keydown', tasten);
    return () => document.removeEventListener('keydown', tasten);
  }, [offen, i, gehe, schliessen]);

  // Wischen (nur Finger/Stift — mit der Maus klickt man): der Inhalt folgt dem Finger, ab 56 px wechselt die Karte
  function runter(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === 'mouse') return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  }
  function ziehen(e: ReactPointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(zug) < 4) return; // senkrecht = scrollen
    const amRand = (dx > 0 && i === 0) || (dx < 0 && i === karten.length - 1);
    setZug(dx * (amRand ? 0.18 : 0.45));
  }
  function los(e: ReactPointerEvent<HTMLDivElement>) {
    const s = start.current;
    start.current = null;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x;
    setZug(0);
    if (dx <= -56) gehe(i + 1);
    else if (dx >= 56) gehe(i - 1);
  }

  if (!offen || karten.length === 0 || !ansicht) return null;
  const karte = karten[Math.min(i, karten.length - 1)];
  const letzte = i === karten.length - 1;
  const ziel = ansehenZiel(karte, seitenFuer(ansicht));
  const mehrere = karten.length > 1;

  return createPortal(
    <div className="neu-huelle fixed inset-0 z-[70] flex items-stretch justify-center sm:items-center sm:p-6">
      <div className="neu-schleier absolute inset-0 bg-ink/40 backdrop-blur-[3px]" onMouseDown={schliessen} aria-hidden="true" />
      <div
        ref={fenster}
        role="dialog"
        aria-modal="true"
        aria-roledescription="Einführung"
        aria-labelledby="neu-titel"
        aria-describedby="neu-text"
        tabIndex={-1}
        className="neu-fenster relative outline-none flex h-dvh w-full flex-col overflow-hidden bg-white sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:max-w-[560px] sm:rounded-[28px] sm:shadow-[0_40px_100px_-30px_rgb(17_17_19/0.55)]"
      >
        {/* Kopf: Marke links, «Überspringen» rechts */}
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 pb-1 pt-[max(env(safe-area-inset-top),1rem)] sm:px-7 sm:pt-6">
          <span className="flex items-center gap-2">
            <Marke className="h-6 w-6" />
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">Neu in Rapporto</span>
          </span>
          {letzte
            ? <button type="button" onClick={schliessen} aria-label="Schliessen" className="-mr-1.5 grid h-9 w-9 place-items-center rounded-full text-ink3 transition-colors hover:bg-surface-2 hover:text-ink"><X size={18} /></button>
            : <button type="button" onClick={schliessen} className="-mr-2 h-9 rounded-full px-3 text-[13px] font-semibold text-ink3 transition-colors hover:bg-surface-2 hover:text-ink">Überspringen</button>}
        </div>

        {/* Karte: Bild + Text. Wischen hier; neue Karte gleitet aus der Richtung herein */}
        <div
          className="flex min-h-0 flex-1 touch-pan-y flex-col overflow-y-auto px-5 sm:px-7"
          onPointerDown={runter}
          onPointerMove={ziehen}
          onPointerUp={los}
          onPointerCancel={() => { start.current = null; setZug(0); }}
        >
          <div
            key={karte.id}
            className={'flex flex-1 flex-col ' + (richtung === 1 ? 'neu-rein-vor' : 'neu-rein-zurueck')}
            style={zug ? { transform: `translateX(${zug}px)`, transition: 'none' } : { transition: 'transform 220ms cubic-bezier(0.2,0.7,0.2,1)' }}
          >
            {/* Bühne: Höhe nur aus der Bildschirmhöhe (springt zwischen den Karten nicht); auf kleinen Höhen niedriger,
                das Bild wird eingepasst — Titel, Text und «Ansehen» bleiben bis 360 × 640 ohne Scrollen sichtbar (E-15) */}
            <div className="neu-buehne relative mt-3 h-[clamp(150px,calc(100dvh-454px),420px)] shrink-0 overflow-hidden rounded-[22px] px-4 py-6 sm:mt-4 sm:h-[312px] sm:py-8" inert aria-hidden="true">
              <Einpassen><NeuBildAnzeige bild={karte.bild} /></Einpassen>
            </div>
            <div className="min-h-[214px] pb-2 pt-5 sm:pt-7">
              <p className="text-[12.5px] font-semibold text-accent-deep"><Daten>{karte.ort}</Daten></p>
              <h2 id="neu-titel" className="mt-1.5 text-[22px] font-semibold leading-[1.18] tracking-[-0.02em] text-ink sm:text-[24px]">{karte.titel}</h2>
              <p id="neu-text" className="mt-2.5 text-[15px] leading-[1.55] text-ink2">{karte.text}</p>
              {ziel && (
                <Link to={ziel} onClick={schliessen} className="mt-3 inline-flex items-center gap-0.5 rounded-md text-[14px] link">
                  Ansehen<ChevronRight size={15} strokeWidth={2.2} aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Fuss: Punkte und Knöpfe — am Handy untereinander, am PC nebeneinander */}
        <div className="flex shrink-0 flex-col gap-4 px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-4 sm:flex-row sm:items-center sm:justify-between sm:px-7 sm:pb-7 sm:pt-5">
          {mehrere ? (
            <div className="flex items-center justify-center gap-1.5 sm:justify-start" role="group" aria-label="Karten">
              {karten.map((k, n) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => gehe(n)}
                  aria-label={`Karte ${n + 1} von ${karten.length}: ${k.titel}`}
                  aria-current={n === i ? 'step' : undefined}
                  className="group grid h-6 place-items-center px-0.5"
                >
                  <span className={'neu-punkt block h-1.5 rounded-full ' + (n === i ? 'w-5 bg-accent' : 'w-1.5 bg-line-strong group-hover:bg-ink3')} />
                </button>
              ))}
            </div>
          ) : <span className="hidden sm:block" />}
          <span className="sr-only" aria-live="polite">{mehrere ? `Karte ${i + 1} von ${karten.length}` : ''}</span>
          <div className="flex items-center gap-2">
            {i > 0 && <button type="button" onClick={() => gehe(i - 1)} className="btn-ghost hidden px-5! py-2.5! text-[14px]! sm:inline-flex">Zurück</button>}
            <button type="button" onClick={weiter} className="cta cta-accent sm:w-auto! sm:min-w-[148px] sm:px-6!">
              {letzte ? 'Los geht’s' : 'Weiter'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
