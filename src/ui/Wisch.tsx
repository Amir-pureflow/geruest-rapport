import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Waagrecht wischbare Reihe (T-36): Reiter der Verwaltung, Bereichsleiste am iPad. Läuft der Inhalt über, blendet der
 * Rand weich aus und ein kleiner Pfeil zeigt «hier geht es weiter» (Tippen schiebt weiter). Der gewählte Teil
 * (`[aria-selected=true]`, `[aria-current=page]`) wird beim Öffnen in die Mitte geholt. Die Seite scrollt nie seitlich.
 */
export function Wisch({ children, className = '', innen = '' }: { children: ReactNode; className?: string; innen?: string }) {
  const rahmen = useRef<HTMLDivElement>(null);
  const [rand, setRand] = useState({ links: false, rechts: false });

  useEffect(() => {
    const el = rahmen.current;
    if (!el) return;
    const messen = () => setRand({ links: el.scrollLeft > 2, rechts: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    const gewaehlt = el.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="page"]');
    if (gewaehlt && el.scrollWidth > el.clientWidth) {
      const r = gewaehlt.getBoundingClientRect(), e = el.getBoundingClientRect();
      if (r.left < e.left || r.right > e.right) el.scrollLeft += r.left - e.left - (e.width - r.width) / 2;
    }
    messen();
    el.addEventListener('scroll', messen, { passive: true });
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => { el.removeEventListener('scroll', messen); ro.disconnect(); };
  }, []);

  const schieben = (r: 1 | -1) => rahmen.current?.scrollBy({ left: r * rahmen.current.clientWidth * 0.7, behavior: 'smooth' });
  const maske = rand.links && rand.rechts ? 'wisch-beide' : rand.rechts ? 'wisch-rechts' : rand.links ? 'wisch-links' : '';
  return (
    <div className={'relative min-w-0 ' + className}>
      <div ref={rahmen} className={'overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ' + maske + ' ' + innen}>
        {children}
      </div>
      {rand.links && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => schieben(-1)} className="wisch-pfeil left-0"><ChevronLeft size={16} /></button>
      )}
      {rand.rechts && (
        <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => schieben(1)} className="wisch-pfeil right-0"><ChevronRight size={16} /></button>
      )}
    </div>
  );
}
