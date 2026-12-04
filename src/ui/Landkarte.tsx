/**
 * Landkarte mit MapLibre (BSD-3) und den Vektorkarten von swisstopo (frei, kein Schlüssel, «© swisstopo» sichtbar):
 * «Karte» = Basiskarte hell (ruhig, modern — 25.10.2026 von Amir im Vergleich gewählt, statt der grauen Landeskarte),
 * «Luftbild» = Luftbild mit Strassen und Namen. Nur auf der Tageskarte im Büro geladen (Seite wird nachgeladen).
 * Keine Google-Konten, kein Schlüssel, keine Standortabfrage. Braucht WebGL — ohne steht ein Hinweis da.
 * Mit Live-Standort (T-20, 0067) kommen die Teams als runde Punkte mit «vor X Min.» dazu — die Karte selbst fragt nie
 * einen Ort ab, sie zeichnet nur, was das Büro aus der Datenbank liest.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { kurzOrt, wegeAm, type KartenPunkt } from '../lib/karte';
import { teamKurz, teamTon } from '../lib/teamStil';
// Bibliothek, Worker und Kartenstile gemeinsam mit dem Ort der Baustelle (Verwaltung)
import { maplibregl, START, STIL_KARTE as KARTE, STIL_LUFTBILD as LUFTBILD } from './kartenstil';

const schutz = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Punkt einer Baustelle: Hülle ohne Grösse genau auf dem Ort (MapLibre verschiebt sie), darin die Fahne (`.rp-pin` in
 * index.css). T-23 (Konzept C, 04.12.2026): je Team ein Kreis in der Teamfarbe mit Kürzel — dieselbe Farbe wie das
 * Kürzel in der Liste —, dahinter der Ort kurz. Beginn und Leute stehen in der Liste und in der Blase.
 */
function pinElement(p: KartenPunkt, an: boolean, wahl: () => void): HTMLElement {
  const h = document.createElement('div');
  h.className = 'rp-icon';
  // Team auf mehreren Baustellen (21.11.2026): die Reihenfolge als kleine rote Zahl vor dem Kreis
  const teams = p.teams.map((t) =>
    (t.stopps && t.stopps > 1 && t.reihe ? `<span class="rp-pin-nr">${t.reihe}</span>` : '')
    + `<i class="rp-pin-kreis" style="background:${teamTon(t.team)}" title="${schutz(t.team)}">${schutz(teamKurz(t.team))}</i>`).join('');
  h.innerHTML = `<div class="rp-pin${an ? ' rp-pin-an' : ''}" title="${schutz(p.baustelle.bezeichnung ?? '')}"><span class="rp-pin-teams">${teams}</span>${schutz(kurzOrt(p.baustelle))}</div>`;
  h.addEventListener('click', (e) => { e.stopPropagation(); wahl(); });
  return h;
}

/** Gestrichelte Linie je Team mit mehreren Baustellen am Tag, in der Reihenfolge nach Beginn (21.11.2026) */
function wegeZeichnen(m: maplibregl.Map, punkte: KartenPunkt[]) {
  if (!m.isStyleLoaded()) return;
  const daten = {
    type: 'FeatureCollection' as const,
    features: wegeAm(punkte).map((w) => ({
      type: 'Feature' as const, properties: { team: w.team },
      geometry: { type: 'LineString' as const, coordinates: w.halte.map((h) => [h.punkt.baustelle.lon!, h.punkt.baustelle.lat!]) },
    })),
  };
  const quelle = m.getSource('rp-wege') as maplibregl.GeoJSONSource | undefined;
  if (quelle) { quelle.setData(daten); return; }
  m.addSource('rp-wege', { type: 'geojson', data: daten });
  m.addLayer({ id: 'rp-wege', type: 'line', source: 'rp-wege', layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#e0301e', 'line-width': 3, 'line-opacity': 0.75, 'line-dasharray': [0.1, 2.2] } });
}

function werkhofElement(): HTMLElement {
  const h = document.createElement('div');
  h.className = 'rp-icon';
  // Haus-Symbol (wie lucide «house»), damit der Werkhof sofort vom Baustellen-Punkt zu unterscheiden ist
  h.innerHTML = '<div class="rp-werkhof" title="Werkhof"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg></div>';
  return h;
}

/** Live-Standort eines Teams (0067): runder Punkt, daneben Team und «vor X Min.». Älter als 5 Min. = blasser. */
export interface TeamPunkt { id: string; team: string; lat: number; lon: number; text: string; alt: boolean }
function teamElement(t: TeamPunkt): HTMLElement {
  const h = document.createElement('div');
  h.className = 'rp-icon';
  h.innerHTML = `<div class="rp-team${t.alt ? ' rp-team-alt' : ''}" title="${schutz(`${t.team} · ${t.text}`)}"><span class="rp-team-punkt" style="background:${teamTon(t.team)}"></span><span class="rp-team-schild">${schutz(t.team)}<small>${schutz(t.text)}</small></span></div>`;
  return h;
}

function passenAuf(m: maplibregl.Map, a: { grenzen: maplibregl.LngLatBounds; anzahl: number } | null) {
  if (!a || a.anzahl === 0) return;
  if (a.anzahl === 1) m.jumpTo({ center: a.grenzen.getCenter(), zoom: 15 });
  else m.fitBounds(a.grenzen, { padding: 70, maxZoom: 15, duration: 0 });
}

/** Ausschnitt mit Werkhof und allen Punkten */
function ausschnittVon(punkte: KartenPunkt[], werkhof: { lat: number; lon: number } | null) {
  const grenzen = new maplibregl.LngLatBounds();
  let anzahl = 0;
  if (werkhof) { grenzen.extend([werkhof.lon, werkhof.lat]); anzahl++; }
  for (const p of punkte) { grenzen.extend([p.baustelle.lon!, p.baustelle.lat!]); anzahl++; }
  return { grenzen, anzahl };
}

const schluesselVon = (punkte: KartenPunkt[], werkhof: { lat: number; lon: number } | null) =>
  punkte.map((p) => p.baustelle.id).join(',') + '|' + (werkhof ? `${werkhof.lat},${werkhof.lon}` : '');

/**
 * Die Karte bleibt nach dem ersten Öffnen im Speicher (21.11.2026, Amir: «schneller laden»): Beim Verlassen der Seite wird
 * nur ihre Hülle aus der Seite genommen, nicht die Karte abgebaut. Wer zurückkommt, sieht sie sofort — Kacheln, Stil und
 * Schriften sind schon gezeichnet. Punkte, Blase und Ereignisse gehören je Besuch der Seite und werden neu gesetzt.
 */
let gemerkt: { m: maplibregl.Map; huelle: HTMLDivElement; luftbild: boolean } | null = null;

export function Landkarte({ punkte, werkhof, wartet = false, auswahl, onAuswahl, luftbild, blase, onSchliessen, teams = [] }: {
  punkte: KartenPunkt[];
  /** Live-Standort der Teams (0067) — nur, wenn die Firma ihn hat und heute gezeigt wird */
  teams?: TeamPunkt[];
  werkhof: { lat: number; lon: number; adresse: string | null } | null;
  /** Die Baustellen sind noch nicht geladen — die Karte lädt schon, wird aber erst mit den Punkten gezeigt */
  wartet?: boolean;
  auswahl: string | null;
  onAuswahl: (baustelleId: string) => void;
  luftbild: boolean;
  /** Inhalt der Blase über der gewählten Baustelle (wer im Team ist) — 25.10.2026, Amir: «auf der Karte sehen, wer im Team ist» */
  blase?: ReactNode;
  onSchliessen?: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const punkteJetzt = useRef(punkte);
  const karte = useRef<maplibregl.Map | null>(null);
  const marken = useRef<maplibregl.Marker[]>([]);
  const teamMarken = useRef<maplibregl.Marker[]>([]);
  const wahl = useRef(onAuswahl);
  useEffect(() => { wahl.current = onAuswahl; });
  const [ohneWebgl, setOhneWebgl] = useState(false);
  // Erst zeigen, wenn das erste vollständige Bild steht: sonst erscheint zuerst nur das Relief (graue Schatten, keine
  // Strassen) und die Karte baut sich vor den Augen auf (25.10.2026, Amir: «am Anfang nicht direkt clean»)
  const [bereit, setBereit] = useState(false);
  const wartetJetzt = useRef(wartet);
  // Ausschnitt mit allen Punkten — gilt, bis jemand selbst verschiebt oder zoomt
  const ausschnitt = useRef<{ grenzen: maplibregl.LngLatBounds; anzahl: number } | null>(null);
  const beruehrt = useRef(false);
  const letzterSchluessel = useRef('');
  const passen = (m: maplibregl.Map) => passenAuf(m, ausschnitt.current);
  // Blase: MapLibre-Popup über dem Punkt, der Inhalt kommt als React-Teil hinein (Portal)
  const blasenInhalt = useRef<HTMLDivElement>(document.createElement('div'));
  const popup = useRef<maplibregl.Popup | null>(null);
  const selbstZu = useRef(false);
  const schliessen = useRef(onSchliessen);
  useEffect(() => { schliessen.current = onSchliessen; });

  // Einmal anlegen; beim Verlassen der Seite nur die Hülle aus der Seite nehmen (siehe «gemerkt»)
  useEffect(() => {
    const kasten = box.current;
    if (!kasten) return;
    let m: maplibregl.Map;
    const a = ausschnittVon(punkte, werkhof);
    ausschnitt.current = a;
    letzterSchluessel.current = schluesselVon(punkte, werkhof);
    let frist: ReturnType<typeof setTimeout> | undefined;
    if (gemerkt) {
      // Zweiter Besuch: dieselbe Karte wieder einhängen und sofort zeigen
      m = gemerkt.m;
      kasten.appendChild(gemerkt.huelle);
      m.resize();
      passen(m);
      if (gemerkt.luftbild !== luftbild) { m.setStyle(luftbild ? LUFTBILD : KARTE); gemerkt.luftbild = luftbild; }
      setBereit(true);
    } else {
      // Gleich mit dem richtigen Ausschnitt starten — vorher erst Bern, dann der Sprung zu den Baustellen: die Kacheln
      // wurden zweimal geladen (30.10.2026, Amir: «warum braucht die Karte so lang»)
      const kamera = a.anzahl >= 2
        ? { bounds: a.grenzen, fitBoundsOptions: { padding: 70, maxZoom: 15 } }
        : { center: a.anzahl ? a.grenzen.getCenter() : START, zoom: a.anzahl ? 15 : 12 };
      const huelle = document.createElement('div');
      huelle.style.cssText = 'width:100%;height:100%';
      kasten.appendChild(huelle);
      try {
        m = new maplibregl.Map({
          container: huelle, style: luftbild ? LUFTBILD : KARTE, ...kamera,
          attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false,
        });
      } catch {
        kasten.removeChild(huelle);
        setOhneWebgl(true); // alter Rechner oder Grafik aus: lieber ein Satz als eine weisse Fläche
        return;
      }
      m.touchZoomRotate.disableRotation();
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
      gemerkt = { m, huelle, luftbild };
      // Einblenden beim ersten vollständigen Bild mit den Baustellen (Stil, Kacheln, Schrift da — wie «load») — nicht erst
      // bei «idle». Seit 21.11.2026: schon, sobald die Grundkarte (Strassen, Namen) steht — das Relief kam teils 1.5 s
      // später und wird nachgezeichnet. Spätestens nach 4 s (langsames Netz)
      const grundDa = () => {
        try {
          const id = Object.keys(m.getStyle()?.sources ?? {}).find((x) => x.startsWith('base'));
          return !!id && m.isSourceLoaded(id);
        } catch {
          return false;
        }
      };
      const zeigen = () => { if (!wartetJetzt.current && (m.loaded() || grundDa())) { setBereit(true); m.off('render', zeigen); } };
      m.on('render', zeigen);
      frist = setTimeout(() => setBereit(true), 4000);
    }
    karte.current = m;
    // Je Besuch: Wege nach jedem Stil neu (setStyle wirft eigene Ebenen weg), eigenes Verschieben merken, Grösse nachmessen
    const stilGeladen = () => wegeZeichnen(m, punkteJetzt.current);
    const bewegt = (e: { originalEvent?: unknown }) => { if (e.originalEvent) beruehrt.current = true; };
    m.on('style.load', stilGeladen);
    m.on('movestart', bewegt);
    // Die Karte sitzt in einem Raster, das sich nach dem ersten Zeichnen noch setzt — Grösse nachmessen und, solange
    // niemand selbst verschoben hat, alle Punkte wieder ins Bild holen (sonst lag ein Teil ausserhalb)
    const r = new ResizeObserver(() => { m.resize(); if (!beruehrt.current) passen(m); });
    r.observe(kasten);
    return () => {
      if (frist) clearTimeout(frist);
      r.disconnect();
      m.off('style.load', stilGeladen);
      m.off('movestart', bewegt);
      for (const x of marken.current) x.remove();
      marken.current = [];
      for (const x of teamMarken.current) x.remove();
      teamMarken.current = [];
      popup.current?.remove();
      popup.current = null;
      if (gemerkt?.huelle.parentElement === kasten) kasten.removeChild(gemerkt.huelle);
      karte.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- nur der Ausschnitt beim Anlegen, danach der Punkte-Effekt

  // Karte ↔ Luftbild: nur der Stil wechselt, die Punkte (eigene Elemente) bleiben
  const ersterStil = useRef(true);
  useEffect(() => {
    if (ersterStil.current) { ersterStil.current = false; return; }
    karte.current?.setStyle(luftbild ? LUFTBILD : KARTE);
    if (gemerkt) gemerkt.luftbild = luftbild;
  }, [luftbild]);

  // Punkte zeichnen; bei neuen Punkten (anderer Tag, andere Suche) den Ausschnitt anpassen
  const schluessel = schluesselVon(punkte, werkhof);
  useEffect(() => {
    const m = karte.current;
    if (!m) return;
    for (const x of marken.current) x.remove();
    marken.current = [];
    punkteJetzt.current = punkte;
    wegeZeichnen(m, punkte);
    if (werkhof) marken.current.push(new maplibregl.Marker({ element: werkhofElement() }).setLngLat([werkhof.lon, werkhof.lat]).addTo(m));
    for (const p of punkte) {
      const an = p.baustelle.id === auswahl;
      const el = pinElement(p, an, () => wahl.current(p.baustelle.id));
      // Über den Live-Punkten der Teams, die gewählte Baustelle über den anderen
      el.style.zIndex = an ? '2' : '1';
      marken.current.push(new maplibregl.Marker({ element: el }).setLngLat([p.baustelle.lon!, p.baustelle.lat!]).addTo(m));
    }
    if (schluessel !== letzterSchluessel.current) {
      letzterSchluessel.current = schluessel;
      ausschnitt.current = ausschnittVon(punkte, werkhof);
      beruehrt.current = false;
      passen(m);
    }
  }, [punkte, werkhof, auswahl, schluessel]);

  // Teams (Live-Standort) für sich: frischen jede Minute auf, ohne die Baustellen neu zu zeichnen oder den Ausschnitt zu ändern
  const teamSchluessel = teams.map((t) => `${t.id}:${t.lat},${t.lon}:${t.text}:${t.alt}`).join('|');
  useEffect(() => {
    const m = karte.current;
    if (!m) return;
    for (const x of teamMarken.current) x.remove();
    // Unter den Fahnen der Baustellen (T-23): steht das Team auf seiner Baustelle, zählt die Fahne — der Live-Status steht
    // in der Teamkarte links; nur ein Team anderswo ist als eigener Punkt zu sehen
    teamMarken.current = teams.map((t) => {
      const el = teamElement(t);
      el.style.zIndex = '0';
      return new maplibregl.Marker({ element: el }).setLngLat([t.lon, t.lat]).addTo(m);
    });
  }, [teamSchluessel]); // eslint-disable-line react-hooks/exhaustive-deps -- Schlüssel enthält alles, was gezeichnet wird

  // Baustellen da (nach dem Sprung oben): beim nächsten Bild prüfen, ob alles steht
  useEffect(() => {
    wartetJetzt.current = wartet;
    if (!wartet) karte.current?.triggerRepaint();
  }, [wartet]);

  // Gewählte Baustelle anfliegen — etwas unter die Mitte, damit die Blase darüber Platz hat
  useEffect(() => {
    const m = karte.current;
    const p = punkte.find((x) => x.baustelle.id === auswahl);
    if (!m || !p) return;
    beruehrt.current = true; // gewählte Baustelle bleibt im Bild, auch wenn sich die Grösse ändert
    m.flyTo({ center: [p.baustelle.lon!, p.baustelle.lat!], zoom: Math.max(m.getZoom(), 15), duration: 600, offset: [0, 140] });
  }, [auswahl]); // eslint-disable-line react-hooks/exhaustive-deps

  // Blase über dem Punkt öffnen bzw. schliessen
  useEffect(() => {
    const m = karte.current;
    const p = punkte.find((x) => x.baustelle.id === auswahl);
    const zu = () => { if (popup.current) { selbstZu.current = true; popup.current.remove(); selbstZu.current = false; } };
    if (!m || !p || !blase) { zu(); return; }
    if (!popup.current) {
      // Über der Fahne (sie sitzt mitten auf dem Ort, ~16 px hoch); schliessen per × oder Klick daneben
      popup.current = new maplibregl.Popup({ anchor: 'bottom', offset: [0, -20], closeButton: true, closeOnClick: true, maxWidth: '330px', className: 'rp-blase', focusAfterOpen: false })
        .setDOMContent(blasenInhalt.current);
      popup.current.on('close', () => { if (!selbstZu.current) schliessen.current?.(); });
    }
    popup.current.setLngLat([p.baustelle.lon!, p.baustelle.lat!]);
    if (!popup.current.isOpen()) popup.current.addTo(m);
  }, [auswahl, punkte, blase]);

  if (ohneWebgl) {
    return <p className="p-6 text-sm text-ink3">Die Karte braucht WebGL — auf diesem Gerät ausgeschaltet. Die Liste links zeigt alle Einsätze.</p>;
  }
  return (
    <div className="relative h-full w-full bg-[#fcfcfc]">
      {!bereit && <p className="absolute inset-0 flex items-center justify-center text-sm text-ink3" aria-live="polite">Karte lädt …</p>}
      <div ref={box} className={'h-full w-full transition-opacity duration-300 ' + (bereit ? 'opacity-100' : 'opacity-0')} role="region" aria-label="Karte der Baustellen" />
      {createPortal(blase ?? null, blasenInhalt.current)}
    </div>
  );
}
