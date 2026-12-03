import { describe, expect, it } from 'vitest';
import {
  MIN_BREITE_PX, MIN_LAENGE_PX, begrenzung, dataUrlBytes, demoStriche, fehltNoch, namePruefen, pngMasse, punktDazu,
  standText, strichLaenge, strichZeichnen, unterschriftPng, unterschriftStand, type Strich, type Zeichner,
} from './unterschrift';
import { demoDruckname } from './demo_regie';

const linie = (x0: number, y0: number, x1: number, y1: number, n = 10): Strich =>
  Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / n, y: y0 + ((y1 - y0) * i) / n }));

describe('Unterschriftsfeld: was als Unterschrift zählt', () => {
  it('Länge und Rechteck über alle Striche', () => {
    expect(strichLaenge([linie(0, 0, 30, 40)])).toBeCloseTo(50);
    expect(strichLaenge([linie(0, 0, 10, 0), linie(0, 10, 0, 30)])).toBeCloseTo(30);
    expect(begrenzung([linie(5, 7, 30, 40), [{ x: 100, y: 2 }]])).toEqual({ x: 5, y: 2, breite: 95, hoehe: 38 });
    expect(begrenzung([])).toBeNull();
    expect(begrenzung([[]])).toBeNull();
  });

  it('leer → «leer»; ein Tupfen, ein kurzer Haken, ein senkrechter Strich → «zu kurz»', () => {
    expect(unterschriftStand([])).toBe('leer');
    expect(unterschriftStand([[{ x: 10, y: 10 }]])).toBe('zu_kurz');
    expect(unterschriftStand([linie(10, 10, 40, 30)])).toBe('zu_kurz');                          // ~36 px
    expect(unterschriftStand([linie(50, 0, 50, 150)])).toBe('zu_kurz');                          // lang, aber 0 breit
    expect(unterschriftStand([linie(0, 0, MIN_BREITE_PX + 5, 0)])).toBe('zu_kurz');              // breit genug, zu kurz
  });

  it('eine richtige Unterschrift (lang und breit genug) → «gültig»', () => {
    expect(unterschriftStand([linie(0, 0, MIN_LAENGE_PX + 10, 20)])).toBe('gueltig');
    expect(unterschriftStand(demoStriche('Sandra Gerber'))).toBe('gueltig');
  });

  it('Texte unter dem Feld und «Es fehlt noch»', () => {
    expect(standText('leer')).toBe('Noch keine Unterschrift.');
    expect(standText('zu_kurz')).toMatch(/Zu kurz/);
    expect(standText('gueltig')).toBe('Unterschrift erfasst.');
    expect(fehltNoch('leer', '')).toEqual(['Unterschrift', 'Name in Druckschrift']);
    expect(fehltNoch('zu_kurz', 'Max Muster')).toEqual(['Unterschrift']);
    expect(fehltNoch('gueltig', ' M ')).toEqual(['Name in Druckschrift']);
    expect(fehltNoch('gueltig', 'Max Muster')).toEqual([]);
  });

  it('Name: dieselbe Regel wie auf dem Server', () => {
    expect(namePruefen('Max Muster')).toBeNull();
    expect(namePruefen('M')).not.toBeNull();
  });
});

describe('Unterschriftsfeld: glatte Linie', () => {
  it('Punkte, die fast aufeinander liegen, zählen nicht (weniger Zittern)', () => {
    const s: Strich = [];
    expect(punktDazu(s, { x: 0, y: 0 })).toBe(true);
    expect(punktDazu(s, { x: 0.2, y: 0.2 })).toBe(false);
    expect(punktDazu(s, { x: 3, y: 0 })).toBe(true);
    expect(s).toHaveLength(2);
  });

  it('gezeichnet wird in Kurven durch die Mitten, am Ende eine Linie zum letzten Punkt; ein Tupfen als Kreis', () => {
    const aufrufe: string[] = [];
    const z: Zeichner = {
      beginPath: () => aufrufe.push('begin'), moveTo: (x, y) => aufrufe.push(`move ${x},${y}`), lineTo: (x, y) => aufrufe.push(`line ${x},${y}`),
      quadraticCurveTo: (cx, cy, x, y) => aufrufe.push(`quad ${cx},${cy} ${x},${y}`), arc: (x, y, r) => aufrufe.push(`arc ${x},${y},${r}`),
      stroke: () => aufrufe.push('stroke'), fill: () => aufrufe.push('fill'),
    };
    strichZeichnen(z, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }], 2);
    expect(aufrufe).toEqual(['begin', 'move 0,0', 'quad 10,0 15,5', 'line 20,10', 'stroke']);
    aufrufe.length = 0;
    strichZeichnen(z, [{ x: 5, y: 5 }], 2);
    expect(aufrufe).toEqual(['begin', 'arc 5,5,1', 'fill']);
    aufrufe.length = 0;
    // Verschoben und vergrössert (für den Ausschnitt im PNG)
    strichZeichnen(z, [{ x: 10, y: 10 }, { x: 20, y: 10 }], 2, { x: 10, y: 10 }, 2);
    expect(aufrufe).toEqual(['begin', 'move 0,0', 'line 20,0', 'stroke']);
  });
});

describe('Unterschrift als PNG', () => {
  it('Ausschnitt um die Unterschrift mit Rand, scharf hochgerechnet, nie grösser als 1200 × 500', () => {
    const m = pngMasse([linie(100, 50, 300, 90)], 10, 2.5)!;
    expect(m.faktor).toBe(2.5);
    expect(m.ab.x).toBeLessThan(100);
    expect(m.breite).toBeGreaterThan(200 * 2.5);
    const breit = pngMasse([linie(0, 0, 2000, 10)])!;
    expect(breit.breite).toBeLessThanOrEqual(1200);
    const hoch = pngMasse([linie(0, 0, 50, 900)])!;
    expect(hoch.hoehe).toBeLessThanOrEqual(500);
    expect(pngMasse([])).toBeNull();
  });

  it('Grösse einer Data-URL', () => {
    expect(dataUrlBytes('data:image/png;base64,QUJD')).toBe(3);
    expect(dataUrlBytes('data:image/png;base64,QUI=')).toBe(2);
    expect(dataUrlBytes('data:image/png;base64,QQ==')).toBe(1);
  });

  it('ohne Browser (kein Canvas) gibt es kein PNG statt eines Fehlers', () => {
    expect(unterschriftPng(demoStriche('Max Muster'))).toBeNull();
  });
});

describe('Demo: Beispiel-Unterschrift', () => {
  it('gleicher Name = gleiche Linie, anderer Name = andere Linie; immer gültig und im Feld', () => {
    const a = demoStriche('Marco Huber');
    expect(demoStriche('Marco Huber')).toEqual(a);
    expect(demoStriche('Sandra Gerber')).not.toEqual(a);
    for (const n of ['Marco Huber', 'Sandra Gerber', 'Jürg von Allmen', 'Lukas Rüfenacht']) {
      const s = demoStriche(n);
      expect(unterschriftStand(s)).toBe('gueltig');
      const b = begrenzung(s)!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.breite).toBeLessThan(420);
    }
  });

  it('Name in Druckschrift aus «M. Huber» — erfunden wie die Demo-Kunden', () => {
    expect(demoDruckname('M. Huber')).toBe('Marco Huber');
    expect(demoDruckname('J. von Allmen')).toBe('Jürg von Allmen');
    expect(demoDruckname('Frau Muster')).toBe('Frau Muster');
    expect(namePruefen(demoDruckname('S. Gerber'))).toBeNull();
  });
});
