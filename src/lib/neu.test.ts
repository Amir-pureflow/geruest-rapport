/**
 * «Neu in Rapporto» (T-21): welche Karten wer sieht (Rolle, Firmen-Schalter, Seiten der Ansicht) und dass die Einführung
 * nur einmal je Zugang, Gruppe und Version von selbst erscheint.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ansicht } from './ansicht';
import type { Zusatzfunktion } from './einstellungen';
import { NEU_KARTEN, NEU_VERSION, ansehenZiel, gruppeVon, kartenFuer, neuGesehen, neuGesehenSetzen, vonSelbstZeigen, type NeuKontext } from './neu';
import { MUSTER, WOERTER } from './albanisch_woerter';
import { textUebersetzen } from './uebersetzer';

const speicher = vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  };
  return m;
});

const ALLE: Zusatzfunktion[] = ['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort'];
const an = (...f: Zusatzfunktion[]) => (x: Zusatzfunktion) => f.includes(x);
/** Wie `funktion()`: Unterschrift und Nachtrag gelten nur mit Regie */
const firma = (regie: boolean, ...f: Zusatzfunktion[]) => (x: Zusatzfunktion) => f.includes(x) && (regie || (x !== 'unterschrift' && x !== 'nachtrag'));

/** Seiten wie `seitenFuer()` für eine Firma — Regie, Sekretariat voll/stunden, Material und Chat */
function seiten(a: Ansicht, o: { regie?: boolean; voll?: boolean; material?: boolean; chat?: boolean } = {}): string[] {
  const s: string[] =
    a === 'bauf' ? (o.regie ? ['zusatzauftrag', 'erfassung', 'heute', 'cockpit', 'regie', 'auswertung', 'planung', 'verwaltung'] : ['zusatzauftrag', 'erfassung', 'heute', 'cockpit', 'planung', 'verwaltung'])
      : a === 'sekretariat' ? (o.voll ? (o.regie ? ['zusatzauftrag', 'heute', 'cockpit', 'regie', 'auswertung', 'export', 'planung', 'verwaltung'] : ['zusatzauftrag', 'heute', 'cockpit', 'export', 'planung', 'verwaltung']) : ['export', 'verwaltung'])
        : a === 'chef' ? ['erfassung'] : [];
  if (o.material && a !== 'monteur' && a !== 'kunde') s.push('material');
  if (o.chat && (a === 'bauf' || a === 'chef' || (a === 'sekretariat' && o.voll))) s.push('chat');
  return s;
}

function ids(k: Partial<NeuKontext> & { ansicht: Ansicht }): string[] {
  return kartenFuer({ funktion: () => false, seiten: [], standortGebaut: true, ...k }).map((c) => c.id);
}

describe('Karten je Rolle und Schalter', () => {
  it('Gerüst GmbH (Wochenblatt, alles aus): niemand sieht etwas — auch nicht die Auffrischung allein', () => {
    for (const a of ['bauf', 'sekretariat', 'chef', 'monteur', 'lager'] as Ansicht[]) {
      expect(ids({ ansicht: a, seiten: seiten(a) })).toEqual([]);
    }
  });

  it('We-Plan (Regie, Sekretariat voll, alles ausser Standort): Büro sieht alle Büro-Karten in fester Reihenfolge', () => {
    const f = firma(true, 'unterschrift', 'nachtrag', 'material', 'serien', 'chat');
    const o = { regie: true, voll: true, material: true, chat: true };
    const erwartet = ['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'nachfrage', 'betrag', 'aufgeraeumt'];
    expect(ids({ ansicht: 'bauf', funktion: f, seiten: seiten('bauf', o) })).toEqual(erwartet);
    expect(ids({ ansicht: 'sekretariat', funktion: f, seiten: seiten('sekretariat', o) })).toEqual(erwartet);
  });

  it('keine Karte für eine ausgeschaltete Funktion', () => {
    const o = { regie: true, material: true, chat: true };
    const nurChat = ids({ ansicht: 'bauf', funktion: an('chat'), seiten: seiten('bauf', o) });
    expect(nurChat).toContain('chat');
    for (const weg of ['unterschrift', 'nachtrag', 'material', 'serien', 'standort']) expect(nurChat).not.toContain(weg);
  });

  it('Regie-Karten (Nachfrage, Betrag, Unterschrift, Nachtrag) nur, wenn die Ansicht die Regie-Seiten hat', () => {
    const ohneRegie = ids({ ansicht: 'bauf', funktion: firma(false, ...ALLE), seiten: seiten('bauf', { material: true, chat: true }) });
    expect(ohneRegie).toEqual(['material', 'serien', 'chat', 'standort', 'aufgeraeumt']);
    // Seite fehlt, Schalter an: trotzdem keine Karte (Unterschrift braucht die Regierapporte)
    expect(ids({ ansicht: 'bauf', funktion: an('unterschrift'), seiten: seiten('bauf') })).toEqual([]);
    const mitRegie = ids({ ansicht: 'bauf', funktion: firma(true, ...ALLE), seiten: seiten('bauf', { regie: true, material: true, chat: true }) });
    expect(mitRegie).toEqual(['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort', 'nachfrage', 'betrag', 'aufgeraeumt']);
  });

  it('Regie-Firma ohne Zusatzfunktionen: Nachfrage und Betrag erscheinen (ohne Schalter für alle Büros)', () => {
    expect(ids({ ansicht: 'bauf', seiten: seiten('bauf', { regie: true }) })).toEqual(['nachfrage', 'betrag', 'aufgeraeumt']);
  });

  it('Sekretariat «nur Stunden»: nur, was es dort gibt (Material), keine Planung, kein Chat, keine Wochenübersicht', () => {
    const f = an(...ALLE);
    expect(ids({ ansicht: 'sekretariat', funktion: f, seiten: seiten('sekretariat', { regie: true, material: true, chat: true }) })).toEqual(['material']);
  });

  it('Live-Standort nur mit Schalter UND wenn die Funktion in dieser Fassung gebaut ist (T-20)', () => {
    const o = { regie: true };
    expect(ids({ ansicht: 'bauf', funktion: an('standort'), seiten: seiten('bauf', o), standortGebaut: true })).toContain('standort');
    expect(ids({ ansicht: 'bauf', funktion: an('standort'), seiten: seiten('bauf', o), standortGebaut: false })).not.toContain('standort');
    expect(ids({ ansicht: 'bauf', funktion: an(), seiten: seiten('bauf', o), standortGebaut: true })).not.toContain('standort');
    expect(ids({ ansicht: 'chef', funktion: an('standort'), seiten: seiten('chef'), standortGebaut: false })).toEqual([]);
    expect(ids({ ansicht: 'chef', funktion: an('standort'), seiten: seiten('chef'), standortGebaut: true })).toEqual(['chef-standort']);
  });

  it('Chefmonteur: Material, Chat, Standort — nur die eigenen Karten, keine Büro-Karten', () => {
    const k = ids({ ansicht: 'chef', funktion: an(...ALLE), seiten: seiten('chef', { material: true, chat: true }) });
    expect(k).toEqual(['chef-material', 'chef-chat', 'chef-standort']);
    expect(ids({ ansicht: 'chef', funktion: an('chat'), seiten: seiten('chef', { chat: true }) })).toEqual(['chef-chat']);
  });

  it('Lagerist: nur Material; Monteur: nichts (Chat und Material sind nicht für ihn)', () => {
    expect(ids({ ansicht: 'lager', funktion: an(...ALLE), seiten: seiten('lager', { material: true, chat: true }) })).toEqual(['lager-material']);
    expect(ids({ ansicht: 'monteur', funktion: an(...ALLE), seiten: seiten('monteur', { material: true, chat: true }), standortGebaut: true })).toEqual([]);
    expect(ids({ ansicht: 'kunde', funktion: an(...ALLE), seiten: [] })).toEqual([]);
  });

  it('«Aufgeräumter» nie allein, höchstens eine solche Karte', () => {
    expect(NEU_KARTEN.filter((c) => c.begleitend)).toHaveLength(1);
    expect(ids({ ansicht: 'bauf', seiten: seiten('bauf') })).toEqual([]); // nur Wochenübersicht → nichts
  });

  it('jede Karte hat Titel und kurzen Text, die IDs sind eindeutig', () => {
    expect(new Set(NEU_KARTEN.map((c) => c.id)).size).toBe(NEU_KARTEN.length);
    for (const c of NEU_KARTEN) {
      expect(c.titel.length).toBeGreaterThan(5);
      expect(c.text.length).toBeLessThanOrEqual(170);
      expect(c.text).not.toMatch(/ß/); // Schweizer Schreibweise
      expect(c.titel).not.toMatch(/ß/);
    }
  });
});

describe('«Ansehen ›»', () => {
  const karte = (id: string) => NEU_KARTEN.find((c) => c.id === id)!;
  it('nur, wenn die Ansicht die Seite hat', () => {
    expect(ansehenZiel(karte('chat'), ['chat'])).toBe('/chat');
    expect(ansehenZiel(karte('chat'), [])).toBeNull();
    expect(ansehenZiel(karte('standort'), ['planung'])).toBe('/karte');
    expect(ansehenZiel(karte('standort'), [])).toBeNull();
    expect(ansehenZiel(karte('chef-standort'), ['erfassung'])).toBeNull();
  });
});

describe('Einmal merken', () => {
  beforeEach(() => speicher.clear());

  it('je Zugang und Gruppe; Bauführer und Sekretariat teilen sich die Büro-Folge', () => {
    expect(gruppeVon('bauf')).toBe('buero');
    expect(gruppeVon('sekretariat')).toBe('buero');
    expect(gruppeVon('chef')).toBe('chef');
    expect(gruppeVon('kunde')).toBeNull();
    expect(neuGesehen('u1', 'buero')).toBe(false);
    neuGesehenSetzen('u1', 'buero');
    expect(neuGesehen('u1', 'buero')).toBe(true);
    expect(neuGesehen('u1', 'chef')).toBe(false); // Firmen-Zugang als Teamgerät: eigene Karten
    expect(neuGesehen('u2', 'buero')).toBe(false); // anderer Zugang auf demselben Gerät
    expect(speicher.get('neu-gesehen:u1:buero')).toBe(NEU_VERSION);
  });

  it('neue Version → erscheint wieder', () => {
    neuGesehenSetzen('u1', 'buero', '2026-12');
    expect(neuGesehen('u1', 'buero', '2026-12')).toBe(true);
    expect(neuGesehen('u1', 'buero', '2027-03')).toBe(false);
  });

  it('ohne Zugang zählt das Gerät', () => {
    neuGesehenSetzen(null, 'lager');
    expect(neuGesehen(null, 'lager')).toBe(true);
  });

  it('von selbst nur mit Karten, ungesehen und nicht in Erfassung, Ansichtswahl oder Kundenlink', () => {
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/' })).toBe(true);
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/cockpit' })).toBe(true);
    expect(vonSelbstZeigen({ karten: 0, gesehen: false, pfad: '/' })).toBe(false);
    expect(vonSelbstZeigen({ karten: 3, gesehen: true, pfad: '/' })).toBe(false);
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/erfassung' })).toBe(false);
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/ansicht' })).toBe(false);
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/b/abc' })).toBe(false);
    expect(vonSelbstZeigen({ karten: 3, gesehen: false, pfad: '/bestaetigung' })).toBe(true);
  });
});

describe('Albanisch (Chefmonteur, Lager)', () => {
  const sq = (t: string) => textUebersetzen(t, { woerter: WOERTER, muster: MUSTER });
  it('alle Texte der Baustellen-Karten und der Knöpfe sind übersetzt', () => {
    const texte = NEU_KARTEN.filter((c) => c.gruppe === 'chef' || c.gruppe === 'lager').flatMap((c) => [c.ort, c.titel, c.text]);
    for (const t of [...texte, 'Neu in Rapporto', 'Weiter', 'Überspringen', 'Los geht’s', 'Ansehen', 'Was ist neu']) {
      expect(sq(t), t).not.toBeNull();
    }
  });
});
