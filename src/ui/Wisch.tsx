import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Waagrecht wischbare Reihe (T-36): Reiter der Verwaltung, Bereichsleiste am iPad, Wochenraster der Planung. Läuft der
 * Inhalt über, blendet der Rand weich aus und ein kleiner Pfeil zeigt «hier geht es weiter» (Tippen schiebt weiter).
 * Der gewählte Teil (`ziel`, Standard `[aria-selected=true]`/`[aria-current=page]`) wird beim Öffnen und bei jedem
 * neuen `schluessel` ins Bild geholt. `links`: Breite einer festen (sticky) Spalte links — Maske und Pfeil beginnen
 * erst danach. Die Seite scrollt nie seitlich.
 */
export function Wisch({ children, className = '', innen = '', links = '0px', ziel = '[aria-selected="true"], [aria-current="page"]', schluessel }: {
  children: ReactNode;
  className?: string;
  innen?: string;
  links?: string;
  ziel?: string;
  schluessel?: string | number;
}) {
  const rahmen = useRef<HTMLDivElement>(null);
  const [rand, setRand] = useState({ links: false, rechts: false });

  useEffect(() => {
    const el = rahmen.current;
    if (!el) return;
    const messen = () => setRand({ links: el.scrollLeft > 2, rechts: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    messen();
    el.addEventListener('scroll', messen, { passive: true });
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', messen); ro.disconnect(); };
  }, []);

  useEffect(() => {
    const el = rahmen.current;
    if (!el) return;
    const holen = () => {
      const gewaehlt = el.querySelector<HTMLElement>(ziel);
      if (!gewaehlt || el.scrollWidth <= el.clientWidth) return;
      const fest = parseFloat(getComputedStyle(el).getPropertyValue('--wl')) || 0;
      const r = gewaehlt.getBoundingClientRect(), e = el.getBoundingClientRect();
      const sichtLinks = e.left + fest;
      if (r.left < sichtLinks || r.right > e.right) el.scrollLeft += r.left - sichtLinks - (e.right - sichtLinks - r.width) / 2;
    };
    holen();
    // Inhalt kommt oft erst nach dem Laden — einmal nachfassen
    const t = window.setTimeout(holen, 400);
    return () => window.clearTimeout(t);
  }, [ziel, schluessel]);

  const schieben = (r: 1 | -1) => rahmen.current?.scrollBy({ left: r * rahmen.current.clientWidth * 0.6, behavior: 'smooth' });
  const maske = rand.links && rand.rechts ? 'wisch-beide' : rand.rechts ? 'wisch-rechts' : rand.links ? 'wisch-links' : '';
  const stil = { '--wl': links } as CSSProperties;
  return (
    <div className={'relative isolate min-w-0 ' + className} style={stil}>
      <div ref={rahmen} className={'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ' + maske + ' ' + innen}>
        {children}
      </div>
      {rand.links && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => schieben(-1)} className="wisch-pfeil" style={{ left: `calc(${links} + 4px)` }}><ChevronLeft size={16} /></button>
      )}
      {rand.rechts && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => schieben(1)} className="wisch-pfeil right-1"><ChevronRight size={16} /></button>
      )}
    </div>
  );
}
