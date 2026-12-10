/**
 * «Neu in Rapporto» (T-21): welche Karten wer sieht (Rolle, Firmen-Schalter, Seiten der Ansicht) und dass die Einführung
 * nur einmal je Zugang, Gruppe und Version von selbst erscheint.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ansicht } from './ansicht';
import type { Zusatzfunktion } from './einstellungen';
import { MAX_KARTEN, NEU_KARTEN, NEU_VERSION, ansehenZiel, gruppeVon, kartenFuer, neuGesehen, neuGesehenSetzen, vonSelbstZeigen, type NeuKontext } from './neu';
import { MUSTER, WOERTER } from './albanisch_woerter';
import { textUebersetzen } from './uebersetzer';
import { uebersetzen } from './englisch';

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

const ALLE: Zusatzfunktion[] = ['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort', 'leitstand'];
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
  return kartenFuer({ funktion: () => false, seiten: [], regie: false, standortGebaut: true, demo: true, ...k }).map((c) => c.id);
}

/** Die neuen Büro-Karten der zweiten Fassung, Neuestes zuerst */
const NEU_BUERO = ['leitstand', 'regie-erstellen', 'regie-tabelle', 'material', 'mehrere-tage', 'posteingang'];

describe('Version', () => {
  it('dritte Fassung (Bautagebuch, T-69): neue Version, damit die Einführung nochmals erscheint', () => {
    expect(NEU_VERSION).toBe('2026-12c');
    expect(NEU_VERSION).not.toBe('2026-12b');
    expect(NEU_VERSION).not.toBe('2026-12');
  });
  it('wer die zweite Fassung gesehen hat, sieht die dritte trotzdem', () => {
    speicher.clear();
    neuGesehenSetzen('u1', 'buero', '2026-12b');
    expect(neuGesehen('u1', 'buero')).toBe(false);
  });
  it('wer die Erstfassung gesehen hat, sieht die neue trotzdem', () => {
    speicher.clear();
    neuGesehenSetzen('u1', 'buero', '2026-12');
    expect(neuGesehen('u1', 'buero')).toBe(false);
  });
});

describe('Karten je Rolle und Schalter', () => {
  it('höchstens MAX_KARTEN je Gruppe, auch wenn alles an ist', () => {
    expect(MAX_KARTEN).toBe(7);
    const o = { regie: true, voll: true, material: true, chat: true };
    for (const a of ['bauf', 'sekretariat', 'chef', 'lager', 'monteur'] as Ansicht[]) {
      expect(ids({ ansicht: a, funktion: an(...ALLE), regie: true, seiten: seiten(a, o) }).length).toBeLessThanOrEqual(MAX_KARTEN);
    }
  });

  it('We-Plan (Regie, alles an ausser Standort): Bauführer sieht die sechs neuen Karten, eine ältere füllt auf', () => {
    const f = firma(true, 'unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'leitstand');
    const o = { regie: true, voll: true, material: true, chat: true };
    expect(ids({ ansicht: 'bauf', funktion: f, regie: true, seiten: seiten('bauf', o) })).toEqual([...NEU_BUERO, 'unterschrift']);
  });

  it('Bautagebuch (T-69): nur mit funk_bautagebuch und der Seite, zuerst; Bauführer und Sekretariat, nie die Baustelle', () => {
    const o = { regie: true, voll: true, material: true, chat: true };
    const mit = (a: Ansicht) => [...seiten(a, o), ...(a === 'bauf' || a === 'sekretariat' ? ['bautagebuch'] : [])];
    const f = firma(true, 'unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'leitstand', 'bautagebuch');
    expect(ids({ ansicht: 'bauf', funktion: f, regie: true, seiten: mit('bauf') })).toEqual(['bautagebuch', ...NEU_BUERO]);
    expect(ids({ ansicht: 'sekretariat', funktion: f, regie: true, seiten: mit('sekretariat') })[0]).toBe('bautagebuch');
    for (const a of ['chef', 'monteur', 'lager'] as Ansicht[]) expect(ids({ ansicht: a, funktion: f, regie: true, seiten: mit(a) })).not.toContain('bautagebuch');
    // Schalter aus: keine Karte, auch wenn die Seite da wäre; Schalter an ohne Seite: auch keine
    expect(ids({ ansicht: 'bauf', funktion: firma(true, 'leitstand'), regie: true, seiten: mit('bauf') })).not.toContain('bautagebuch');
    expect(ids({ ansicht: 'bauf', funktion: an('bautagebuch'), regie: true, seiten: seiten('bauf', o) })).not.toContain('bautagebuch');
    // Echte Firma mit nur dem Bautagebuch: die Karte erscheint (Schalter-Karte)
    expect(ids({ ansicht: 'bauf', demo: false, funktion: an('bautagebuch'), seiten: [...seiten('bauf'), 'bautagebuch'] })).toEqual(['bautagebuch', 'mehrere-tage', 'posteingang']);
  });

  it('T-44: keine Karten für zurückgenommene Funktionen (ruhige Optik)', () => {
    for (const weg of ['ruhiger', 'chef-ruhiger', 'lager-ruhiger', 'aufgeraeumt']) {
      expect(NEU_KARTEN.map((c) => c.id)).not.toContain(weg);
    }
  });

  it('Leitstand nur für den Bauführer und nur mit dem Schalter funk_leitstand; das Sekretariat bekommt dafür eine ältere Karte', () => {
    const o = { regie: true, voll: true, material: true, chat: true };
    const f = firma(true, 'unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'leitstand');
    const sek = ids({ ansicht: 'sekretariat', funktion: f, regie: true, seiten: seiten('sekretariat', o) });
    expect(sek).not.toContain('leitstand');
    expect(sek).toEqual(['regie-erstellen', 'regie-tabelle', 'material', 'mehrere-tage', 'posteingang', 'unterschrift', 'nachtrag']);
    const ohne = ids({ ansicht: 'bauf', funktion: firma(true, 'material'), regie: true, seiten: seiten('bauf', o) });
    expect(ohne).not.toContain('leitstand');
  });

  it('Regierapport erstellen und Regie-Tabelle nur im Regie-Modus (Seite «regie»)', () => {
    expect(ids({ ansicht: 'bauf', funktion: firma(false, ...ALLE), seiten: seiten('bauf', { material: true, chat: true }) })).not.toContain('regie-tabelle');
    const ohneRegie = ids({ ansicht: 'bauf', funktion: firma(false, ...ALLE), seiten: seiten('bauf', { material: true, chat: true }) });
    expect(ohneRegie).not.toContain('regie-erstellen');
    expect(ohneRegie).not.toContain('unterschrift');
    expect(ohneRegie).not.toContain('nachfrage');
    expect(ohneRegie).toEqual(['leitstand', 'material', 'mehrere-tage', 'posteingang', 'serien', 'chat', 'standort']);
    const mitRegie = ids({ ansicht: 'bauf', regie: true, seiten: seiten('bauf', { regie: true }) });
    expect(mitRegie).toEqual(['regie-erstellen', 'regie-tabelle', 'mehrere-tage', 'posteingang', 'nachfrage', 'betrag']);
  });

  it('Demo-Firma im Wochenblatt, alles aus: Büro sieht, was es dort wirklich gibt; Baustelle sieht nichts', () => {
    expect(ids({ ansicht: 'bauf', seiten: seiten('bauf') })).toEqual(['mehrere-tage', 'posteingang']);
    expect(ids({ ansicht: 'sekretariat', seiten: seiten('sekretariat') })).toEqual([]);
    for (const a of ['chef', 'monteur', 'lager'] as Ansicht[]) expect(ids({ ansicht: a, seiten: seiten(a) })).toEqual([]);
  });

  it('echte Firma (nicht Demo) ohne Firmen-Schalter: keine Karten — Gerüst GmbH sieht weiterhin nichts', () => {
    for (const a of ['bauf', 'sekretariat', 'chef', 'monteur', 'lager'] as Ansicht[]) {
      expect(ids({ ansicht: a, demo: false, seiten: seiten(a) })).toEqual([]);
      expect(ids({ ansicht: a, demo: false, regie: true, seiten: seiten(a, { regie: true, voll: true }) })).toEqual([]);
    }
  });

  it('echte Firma mit mindestens einer Schalter-Karte: die Karten ohne Schalter kommen mit', () => {
    expect(ids({ ansicht: 'bauf', demo: false, funktion: an('serien'), seiten: seiten('bauf') })).toEqual(['mehrere-tage', 'posteingang', 'serien']);
    expect(ids({ ansicht: 'chef', demo: false, funktion: an('chat'), seiten: seiten('chef', { chat: true }) })).toEqual(['chef-chat', 'chef-korrektur']);
    // Regie-Modus allein ist kein Schalter: echte Regie-Firma ohne funk_* sieht nichts
    expect(ids({ ansicht: 'chef', demo: false, regie: true, seiten: seiten('chef') })).toEqual([]);
    // Ein Schalter, dessen Karte für diese Ansicht nicht gilt, zählt nicht (Leitstand beim Sekretariat)
    expect(ids({ ansicht: 'sekretariat', demo: false, funktion: an('leitstand'), seiten: seiten('sekretariat', { voll: true }) })).toEqual([]);
  });

  it('keine Karte für eine ausgeschaltete Funktion', () => {
    const o = { regie: true, material: true, chat: true };
    const nurChat = ids({ ansicht: 'bauf', funktion: an('chat'), regie: true, seiten: seiten('bauf', o) });
    for (const weg of ['leitstand', 'material', 'unterschrift', 'nachtrag', 'serien', 'standort']) expect(nurChat).not.toContain(weg);
    // Seite fehlt, Schalter an: trotzdem keine Karte (Material braucht die Seite)
    expect(ids({ ansicht: 'bauf', funktion: an('material'), seiten: seiten('bauf') })).not.toContain('material');
  });

  it('ältere Karten füllen nur auf und kommen nach den neuen', () => {
    const k = NEU_KARTEN.filter((c) => c.gruppe === 'buero' && !c.begleitend);
    const ersteAlte = k.findIndex((c) => c.frueher);
    expect(k.slice(ersteAlte).every((c) => c.frueher)).toBe(true);
    expect(k.slice(0, ersteAlte).map((c) => c.id)).toEqual(['bautagebuch', ...NEU_BUERO]);
  });

  it('Sekretariat «nur Stunden»: nur Material', () => {
    expect(ids({ ansicht: 'sekretariat', funktion: an(...ALLE), regie: true, seiten: seiten('sekretariat', { regie: true, material: true, chat: true }) })).toEqual(['material']);
  });

  it('Posteingang-Karte nur mit Wochenübersicht (Büro mit Posteingang)', () => {
    expect(ids({ ansicht: 'sekretariat', seiten: seiten('sekretariat', { voll: true }) })).toEqual(['mehrere-tage', 'posteingang']);
    expect(ids({ ansicht: 'sekretariat', seiten: seiten('sekretariat') })).not.toContain('posteingang');
  });

  it('Live-Standort nur mit Schalter UND wenn die Funktion in dieser Fassung gebaut ist (T-20)', () => {
    const o = { regie: false };
    expect(ids({ ansicht: 'bauf', funktion: an('standort'), seiten: seiten('bauf', o), standortGebaut: true })).toContain('standort');
    expect(ids({ ansicht: 'bauf', funktion: an('standort'), seiten: seiten('bauf', o), standortGebaut: false })).not.toContain('standort');
    expect(ids({ ansicht: 'bauf', funktion: an(), seiten: seiten('bauf', o), standortGebaut: true })).not.toContain('standort');
    expect(ids({ ansicht: 'chef', funktion: an('standort'), seiten: seiten('chef'), standortGebaut: false })).toEqual([]);
    expect(ids({ ansicht: 'chef', funktion: an('standort'), seiten: seiten('chef'), standortGebaut: true })).toEqual(['chef-standort', 'chef-korrektur']);
  });

  it('Chefmonteur: neue Karten zuerst, «mehrere Tage» nur im Regie-Modus, nur eigene Karten', () => {
    const o = { material: true, chat: true };
    expect(ids({ ansicht: 'chef', funktion: an(...ALLE), regie: true, seiten: seiten('chef', o) }))
      .toEqual(['chef-mehrere-tage', 'chef-chat', 'chef-material', 'chef-standort', 'chef-korrektur']);
    expect(ids({ ansicht: 'chef', funktion: an(...ALLE), regie: false, seiten: seiten('chef', o) }))
      .toEqual(['chef-chat', 'chef-material', 'chef-standort', 'chef-korrektur']);
    expect(ids({ ansicht: 'chef', funktion: an('chat'), seiten: seiten('chef', { chat: true }) })).toEqual(['chef-chat', 'chef-korrektur']);
    // Regie-Firma ohne Zusatzfunktionen (Demo): «mehrere Tage» genügt, die Korrekturen kommen dazu
    expect(ids({ ansicht: 'chef', regie: true, seiten: seiten('chef') })).toEqual(['chef-mehrere-tage', 'chef-korrektur']);
  });

  it('Lagerist: Lieferschein; Monteur: nichts', () => {
    expect(ids({ ansicht: 'lager', funktion: an(...ALLE), regie: true, seiten: seiten('lager', { material: true, chat: true }) })).toEqual(['lager-material']);
    expect(ids({ ansicht: 'lager', funktion: an(), seiten: seiten('lager') })).toEqual([]);
    expect(ids({ ansicht: 'monteur', funktion: an(...ALLE), regie: true, seiten: seiten('monteur', { material: true, chat: true }), standortGebaut: true })).toEqual([]);
    expect(ids({ ansicht: 'kunde', funktion: an(...ALLE), seiten: [] })).toEqual([]);
  });

  it('Begleitende Karte (Korrektur-Tabelle) nie allein, immer am Schluss', () => {
    expect(ids({ ansicht: 'chef', seiten: seiten('chef') })).toEqual([]);
    expect(ids({ ansicht: 'sekretariat', seiten: seiten('sekretariat') })).toEqual([]);
    const k = ids({ ansicht: 'chef', funktion: an(...ALLE), regie: true, seiten: seiten('chef', { material: true, chat: true }) });
    expect(k[k.length - 1]).toBe('chef-korrektur');
  });

  it('jede Karte hat Titel und kurzen Text, die IDs sind eindeutig, Büro per Sie, Baustelle per du', () => {
    expect(new Set(NEU_KARTEN.map((c) => c.id)).size).toBe(NEU_KARTEN.length);
    for (const c of NEU_KARTEN) {
      expect(c.titel.length).toBeGreaterThan(5);
      expect(c.text.length, c.id).toBeLessThanOrEqual(170);
      expect(c.text).not.toMatch(/ß/); // Schweizer Schreibweise
      expect(c.titel).not.toMatch(/ß/);
      if (c.gruppe === 'buero') expect(c.text, c.id).not.toMatch(/\b(du|dein|deine|dir|dich)\b/i);
      else expect(c.text, c.id).not.toMatch(/\b(Sie|Ihr|Ihre|Ihnen)\b/);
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
    expect(ansehenZiel(karte('regie-erstellen'), ['regie'])).toBe('/regie/erstellen');
    expect(ansehenZiel(karte('regie-erstellen'), ['cockpit'])).toBeNull();
    expect(ansehenZiel(karte('posteingang'), ['cockpit'])).toBe('/posteingang');
    expect(ansehenZiel(karte('posteingang'), ['export', 'verwaltung'])).toBeNull();
    expect(ansehenZiel(karte('leitstand'), ['cockpit'])).toBeNull(); // die Startseite selbst: kein Link nötig
  });
  it('jedes Ziel ist eine Seite, die es gibt', () => {
    const seitenAlle = ['zusatzauftrag', 'erfassung', 'heute', 'cockpit', 'regie', 'auswertung', 'planung', 'verwaltung', 'material', 'chat', 'export', 'bautagebuch'];
    for (const c of NEU_KARTEN.filter((x) => x.ansehen)) expect(ansehenZiel(c, seitenAlle), c.id).not.toBeNull();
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

describe('Englisch (Demo-Firma): alle Karten und Knöpfe', () => {
  it('jeder Text ist übersetzt', () => {
    const texte = NEU_KARTEN.flatMap((c) => [c.ort, c.titel, c.text]);
    const gleich = new Set(['Material']); // heisst auf Englisch gleich
    for (const t of [...texte, 'Neu in Rapporto', 'Weiter', 'Überspringen', 'Los geht’s', 'Ansehen', 'Was ist neu', 'Zurück']) {
      if (!gleich.has(t)) expect(uebersetzen(t), t).not.toBeNull();
    }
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
