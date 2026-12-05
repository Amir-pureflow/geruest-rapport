/**
 * Kleiner Kartenausschnitt mit dem Punkt der Baustelle (Baustellen-Chat, Infospalte — T-22). Nur zum Anschauen:
 * dieselbe Kartenbibliothek und dieselbe swisstopo-Basiskarte wie beim «Ort von Hand» (`OrtWahl`), der Punkt als roter
 * Kreis mit Hof wie im Konzept B, ohne Verschieben. Verschoben wird der Punkt weiter in Verwaltung → Baustellen. Nachgeladen (nicht im
 * Vorab-Download der PWA, siehe `globIgnores`). Ohne WebGL steht ein Satz da.
 */
import { useEffect, useRef, useState } from 'react';
import { maplibregl, STIL_KARTE } from './kartenstil';

function punkt(): HTMLElement {
  const h = document.createElement('div');
  h.style.cssText = 'width:14px;height:14px;border-radius:50%;background:#e0301e;box-shadow:0 0 0 5px rgb(224 48 30 / 0.18)';
  return h;
}

export function OrtVorschau({ lat, lon, titel }: { lat: number; lon: number; titel?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const karte = useRef<maplibregl.Map | null>(null);
  const marke = useRef<maplibregl.Marker | null>(null);
  const [bereit, setBereit] = useState(false);
  const [ohneWebgl, setOhneWebgl] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    let m: maplibregl.Map;
    try {
      m = new maplibregl.Map({
        container: box.current, style: STIL_KARTE, center: [lon, lat], zoom: 15.5, interactive: false,
        // Nicht kompakt: «© swisstopo» steht immer lesbar da, ohne «i»-Knopf, der den kleinen Ausschnitt verdeckt
        attributionControl: { compact: false },
      });
    } catch {
      setOhneWebgl(true);
      return;
    }
    karte.current = m;
    marke.current = new maplibregl.Marker({ element: punkt(), anchor: 'center' }).setLngLat([lon, lat]).addTo(m);
    m.once('idle', () => setBereit(true));
    const frist = setTimeout(() => setBereit(true), 6000);
    const r = new ResizeObserver(() => m.resize());
    r.observe(box.current);
    return () => { clearTimeout(frist); r.disconnect(); marke.current = null; m.remove(); karte.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Andere Baustelle gewählt: Punkt und Ausschnitt nachziehen
  useEffect(() => {
    karte.current?.jumpTo({ center: [lon, lat] });
    marke.current?.setLngLat([lon, lat]);
  }, [lat, lon]);

  if (ohneWebgl) return <p className="text-[12px] text-ink3">Die Karte braucht WebGL — auf diesem Gerät ausgeschaltet.</p>;
  return (
    <div className="ort-vorschau relative h-[110px] overflow-hidden rounded-mittel bg-[#e9efe6]" title={titel}>
      {!bereit && <p className="absolute inset-0 flex items-center justify-center text-[12px] text-ink3" aria-live="polite">Karte lädt …</p>}
      <div ref={box} className={'h-full w-full transition-opacity duration-300 ' + (bereit ? 'opacity-100' : 'opacity-0')} role="img" aria-label="Ort der Baustelle auf der Karte" />
    </div>
  );
}
