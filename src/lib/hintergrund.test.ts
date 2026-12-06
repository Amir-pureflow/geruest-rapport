/**
 * Klassischer Hintergrund (T-40, 0072): Klasse an <html> nach dem Schalter der Firma — nie auf den Kundenlinks.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ an: false }));
vi.mock('./einstellungen', () => ({ funktion: (f: string) => f === 'hintergrund' && h.an }));

import { HINTERGRUND_KLASSE, hintergrundAlt, hintergrundAnwenden, hintergrundEntfernen, istKundenlink } from './hintergrund';

/** Ersatz für document.documentElement — nur classList. */
function wurzel() {
  const klassen = new Set<string>();
  return {
    klassen,
    classList: {
      toggle(k: string, an?: boolean) {
        const neu = an ?? !klassen.has(k);
        if (neu) klassen.add(k); else klassen.delete(k);
        return neu;
      },
    },
  };
}

beforeEach(() => { h.an = false; });

describe('Klassischer Hintergrund', () => {
  it('Kundenlinks /b/ und /n/ erkennen, sonst nicht', () => {
    expect(istKundenlink('/b/abc')).toBe(true);
    expect(istKundenlink('/n/abc')).toBe(true);
    expect(istKundenlink('/')).toBe(false);
    expect(istKundenlink('/verwaltung')).toBe(false);
    expect(istKundenlink('/bestaetigung')).toBe(false);
  });

  it('nur mit Schalter und nie im Kundenlink', () => {
    expect(hintergrundAlt(true, '/')).toBe(true);
    expect(hintergrundAlt(true, '/erfassung')).toBe(true);
    expect(hintergrundAlt(true, '/b/tok')).toBe(false);
    expect(hintergrundAlt(true, '/n/tok')).toBe(false);
    expect(hintergrundAlt(false, '/')).toBe(false);
  });

  it('setzt die Klasse bei eingeschaltetem Schalter und nimmt sie wieder weg', () => {
    const w = wurzel();
    h.an = true;
    expect(hintergrundAnwenden(w, '/')).toBe(true);
    expect(w.klassen.has(HINTERGRUND_KLASSE)).toBe(true);
    h.an = false;
    expect(hintergrundAnwenden(w, '/')).toBe(false);
    expect(w.klassen.has(HINTERGRUND_KLASSE)).toBe(false);
  });

  it('Schalter aus (Standard, auch wenn 0072 fehlt): keine Klasse', () => {
    const w = wurzel();
    expect(hintergrundAnwenden(w, '/')).toBe(false);
    expect(w.klassen.size).toBe(0);
  });

  it('Kundenlink: keine Klasse, auch mit Schalter', () => {
    const w = wurzel();
    h.an = true;
    expect(hintergrundAnwenden(w, '/b/tok')).toBe(false);
    expect(w.klassen.size).toBe(0);
  });

  it('Klassenname passt zu index.css', () => {
    expect(HINTERGRUND_KLASSE).toBe('hintergrund-alt');
  });

  it('Abmelden: Klasse wird entfernt, auch wenn der Schalter noch im Speicher stand', () => {
    const w = wurzel();
    h.an = true;
    hintergrundAnwenden(w, '/');
    hintergrundEntfernen(w);
    expect(w.klassen.has(HINTERGRUND_KLASSE)).toBe(false);
  });
});
