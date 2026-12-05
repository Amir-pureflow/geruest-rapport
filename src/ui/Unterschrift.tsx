import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Eraser } from 'lucide-react';
import {
  STRICH_PX, TINTE, punktDazu, standText, strichZeichnen, unterschriftPng, unterschriftStand,
  type Punkt, type Strich, type UnterschriftStand,
} from '../lib/unterschrift';

/**
 * Unterschriftsfeld (T-8) — Finger, Stift oder Maus. Wiederverwendbar (Kundenlink, Nachtrag T-9).
 *
 * - Pointer Events mit allen Zwischenpunkten (`getCoalescedEvents`), Linie geglättet (Kurven durch die Mitten).
 * - Scharf auf jedem Bildschirm: Zeichenfläche = CSS-Grösse × devicePixelRatio; bei Grössenänderung neu gezeichnet.
 * - `touch-action: none` nur auf dem Feld: beim Unterschreiben scrollt die Seite nicht, daneben schon.
 * - Gibt nach jedem Strich das PNG zurück (`onChange`) — oder null, solange es leer oder zu kurz ist.
 * - Logik und Prüfung in `src/lib/unterschrift.ts` (getestet).
 */
export interface UnterschriftProps {
  /** Beschriftung über dem Feld (wird vorgelesen). */
  beschriftung?: string;
  /** Kleiner Satz darunter, z. B. wofür unterschrieben wird. */
  hinweis?: string;
  /** PNG als Data-URL, sobald die Unterschrift gültig ist; null bei leer/zu kurz/gelöscht. */
  onChange: (png: string | null) => void;
  deaktiviert?: boolean;
  /** Höhe des Feldes in CSS-Pixeln (Standard 190 — am Handy hochkant gut mit dem Daumen). */
  hoehe?: number;
}

export function Unterschrift({ beschriftung = 'Unterschrift', hinweis, onChange, deaktiviert = false, hoehe = 190 }: UnterschriftProps) {
  const kennung = useId();
  const rahmen = useRef<HTMLDivElement>(null);
  const flaeche = useRef<HTMLCanvasElement>(null);
  const striche = useRef<Strich[]>([]);
  const aktiv = useRef<{ id: number; strich: Strich } | null>(null);
  const [stand, setStand] = useState<UnterschriftStand>('leer');
  const meldenRef = useRef(onChange);
  meldenRef.current = onChange;

  /** Zeichenstift vorbereiten: Massstab = devicePixelRatio, runde Enden, Tintenfarbe. */
  const stift = useCallback(() => {
    const c = flaeche.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return null;
    const dpr = Number(c.dataset.dpr) || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = STRICH_PX;
    ctx.strokeStyle = TINTE;
    ctx.fillStyle = TINTE;
    return ctx;
  }, []);

  /** Alles neu zeichnen (nach Grössenänderung oder Löschen). */
  const neuZeichnen = useCallback(() => {
    const c = flaeche.current;
    const ctx = stift();
    if (!c || !ctx) return;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
    for (const s of striche.current) strichZeichnen(ctx, s, STRICH_PX);
  }, [stift]);

  // Zeichenfläche an die CSS-Grösse und die Pixeldichte anpassen — höchstens 3×, sonst wird sie unnötig gross
  useEffect(() => {
    const c = flaeche.current;
    const r = rahmen.current;
    if (!c || !r) return;
    const anpassen = () => {
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      const b = r.clientWidth;
      const w = Math.round(b * dpr);
      const h = Math.round(hoehe * dpr);
      if (c.width === w && c.height === h) return;
      c.width = w;
      c.height = h;
      c.style.width = `${b}px`;
      c.style.height = `${hoehe}px`;
      c.dataset.dpr = String(dpr);
      neuZeichnen();
    };
    anpassen();
    const beobachter = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(anpassen) : null;
    beobachter?.observe(r);
    window.addEventListener('resize', anpassen);
    return () => { beobachter?.disconnect(); window.removeEventListener('resize', anpassen); };
  }, [hoehe, neuZeichnen]);

  const punktVon = (e: PointerEvent | ReactPointerEvent<HTMLCanvasElement>): Punkt => {
    const b = flaeche.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };

  /** Nach jedem Strich: Stand neu bestimmen und das PNG (oder null) melden. */
  const melden = useCallback(() => {
    const neu = unterschriftStand(striche.current);
    setStand(neu);
    meldenRef.current(neu === 'gueltig' ? unterschriftPng(striche.current) : null);
  }, []);

  function runter(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (deaktiviert || aktiv.current) return; // ein Finger zeichnet, ein zweiter wird ignoriert
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const strich: Strich = [punktVon(e)];
    aktiv.current = { id: e.pointerId, strich };
    striche.current.push(strich);
    const ctx = stift();
    if (ctx) strichZeichnen(ctx, strich, STRICH_PX);
  }

  function bewegen(e: ReactPointerEvent<HTMLCanvasElement>) {
    const a = aktiv.current;
    if (!a || a.id !== e.pointerId) return;
    e.preventDefault();
    const ctx = stift();
    // Alle Zwischenpunkte, die der Browser seit dem letzten Ereignis gesammelt hat — sonst wird die Linie eckig
    const roh = e.nativeEvent as PointerEvent;
    const liste = typeof roh.getCoalescedEvents === 'function' ? roh.getCoalescedEvents() : [];
    for (const ev of liste.length ? liste : [roh]) {
      const s = a.strich;
      if (!punktDazu(s, punktVon(ev))) continue;
      // Nur das letzte Stück zeichnen: Kurve von der Mitte der vorletzten Strecke zur Mitte der letzten
      if (ctx && s.length >= 3) {
        const [p0, p1, p2] = s.slice(-3);
        ctx.beginPath();
        ctx.moveTo((p0.x + p1.x) / 2, (p0.y + p1.y) / 2);
        ctx.quadraticCurveTo(p1.x, p1.y, (p1.x + p2.x) / 2, (p1.y + p2.y) / 2);
        ctx.stroke();
      } else if (ctx && s.length === 2) {
        ctx.beginPath();
        ctx.moveTo(s[0].x, s[0].y);
        ctx.lineTo((s[0].x + s[1].x) / 2, (s[0].y + s[1].y) / 2);
        ctx.stroke();
      }
    }
  }

  function hoch(e: ReactPointerEvent<HTMLCanvasElement>) {
    const a = aktiv.current;
    if (!a || a.id !== e.pointerId) return;
    aktiv.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    neuZeichnen(); // sauberer Abschluss: der ganze Strich in einem Zug
    melden();
  }

  function loeschen() {
    striche.current = [];
    aktiv.current = null;
    neuZeichnen();
    melden();
  }

  const leer = stand === 'leer';
  return (
    <div role="group" aria-labelledby={`${kennung}-titel`} className="space-y-1.5 select-none [-webkit-touch-callout:none]">
      <div className="flex items-center justify-between gap-3">
        <p id={`${kennung}-titel`} className="lbl mb-0">{beschriftung}</p>
        <button
          type="button"
          onClick={loeschen}
          disabled={leer || deaktiviert}
          className="btn-ghost px-3 py-1 text-xs disabled:opacity-40"
          aria-label="Unterschrift löschen"
        >
          <Eraser size={14} aria-hidden="true" /> Löschen
        </button>
      </div>
      <div
        ref={rahmen}
        className={
          'relative overflow-hidden rounded-gross border bg-surface transition-colors ' +
          (stand === 'gueltig' ? 'border-good/60' : stand === 'zu_kurz' ? 'border-amber' : 'border-line-strong')
        }
        style={{ height: hoehe }}
      >
        {/* Linie und Kreuz wie auf Papier — rein zur Führung, nicht im PNG */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-5 flex items-end gap-2 text-ink3" style={{ top: Math.round(hoehe * 0.68) }}>
          <span className="-mb-1 font-display text-lg leading-none">×</span>
          <span className="h-px flex-1 bg-line-strong" />
        </div>
        {leer && (
          <p aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[34%] text-center text-sm text-ink3">
            Hier unterschreiben
          </p>
        )}
        <canvas
          ref={flaeche}
          role="img"
          aria-label={`${beschriftung}: ${standText(stand)}`}
          aria-describedby={hinweis ? `${kennung}-hinweis` : undefined}
          className="absolute inset-0 block select-none"
          style={{ touchAction: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none', cursor: deaktiviert ? 'not-allowed' : 'crosshair' } as CSSProperties}
          onPointerDown={runter}
          onPointerMove={bewegen}
          onPointerUp={hoch}
          onPointerCancel={hoch}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
      <p aria-live="polite" className={'text-xs ' + (stand === 'zu_kurz' ? 'font-semibold text-amber-deep' : stand === 'gueltig' ? 'text-good-deep' : 'text-ink3')}>
        {standText(stand)}
      </p>
      {hinweis && <p id={`${kennung}-hinweis`} className="text-[11px] text-ink3">{hinweis}</p>}
    </div>
  );
}
