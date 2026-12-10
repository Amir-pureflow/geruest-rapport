/**
 * Zusatzfunktionen je Firma (Migration 0061): Standard, Laden, fehlende Spalten, Störung, Regie-Abhängigkeit, Setzen.
 * Regel aus CLAUDE.md: liefert die Datenbank nichts, bleibt der letzte bekannte Stand — nie ein Rückfall auf den Standard.
 * Der Datenbank-Client ist ein Ersatz im Speicher; jede Abfrage auf `firma` beantwortet `antwort()`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Antwort = { data: Record<string, unknown>[] | null; error: { message: string; code?: string } | null };

const h = vi.hoisted(() => {
  const speicher = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => speicher.get(k) ?? null,
    setItem: (k: string, v: string) => { speicher.set(k, v); },
    removeItem: (k: string) => { speicher.delete(k); },
    clear: () => speicher.clear(),
  };
  return {
    speicher,
    /** Spalten der Firmenzeile in der «Datenbank»; Spalten, die fehlen, gibt es nicht (Migration fehlt) */
    zeile: {} as Record<string, unknown>,
    /** Kein Netz: jede Abfrage scheitert wie fetch ohne Verbindung */
    netzWeg: { select: false, funk: false },
    /** Beliebiger Fehler nur für die Abfrage der Zusatzfunktionen */
    funkFehler: null as { message: string; code?: string } | null,
    /** Antwort auf ein Update (null = wie die Datenbank: Zeile ändern) */
    updateAntwort: null as Antwort | null,
    updates: [] as Record<string, unknown>[],
  };
});

function auswaehlen(spalten: string): Antwort {
  if (h.funkFehler && spalten.includes('funk_')) return { data: null, error: h.funkFehler };
  if (h.netzWeg.select || (h.netzWeg.funk && spalten.includes('funk_'))) return { data: null, error: { message: 'TypeError: Failed to fetch' } };
  const fehlt = spalten.split(',').find((s) => !(s in h.zeile));
  if (fehlt) return { data: null, error: { message: `column firma.${fehlt} does not exist`, code: '42703' } };
  return { data: [Object.fromEntries(spalten.split(',').map((s) => [s, h.zeile[s]]))], error: null };
}

vi.mock('./supabase', () => {
  const abfrage = (ergebnis: () => Antwort) => {
    const b = {
      eq: () => b,
      limit: () => b,
      select: () => b,
      then: <A>(ok: (x: Antwort) => A) => Promise.resolve(ergebnis()).then(ok),
    };
    return b;
  };
  return {
    supabase: {
      from: () => ({
        select: (spalten: string) => abfrage(() => auswaehlen(spalten)),
        update: (werte: Record<string, unknown>) => abfrage(() => {
          h.updates.push(werte);
          if (h.updateAntwort) return h.updateAntwort;
          Object.assign(h.zeile, werte);
          return { data: [{ id: h.zeile.id }], error: null };
        }),
      }),
    },
  };
});

/** Firmenzeile, wie sie nach Migration 0060 aussieht (ohne Zusatzfunktionen). */
const VOR_0061 = {
  id: 'f1', name: 'Testbau A AG', modus_erfassung: 'regie', modus_sekretariat: 'voll',
  briefkopf_name: null, briefkopf_slogan: null, briefkopf_adresse: null, briefkopf_tel: null, briefkopf_fax: null,
  briefkopf_mail: null, briefkopf_web: null, briefkopf_bank: null, briefkopf_mwst: null,
  normaltag_min: 492, markieren_ab_min: 540, znueni_von_min: 540, znueni_bis_min: 555, znueni_immer: true,
  lieferwagen_tag_rp: 10000, notiz_pflicht_ab_min: 540, arbeitsbeginn_min: 420, mittag_von_min: 720, mittag_bis_min: 780,
};
const AUS = { funk_unterschrift: false, funk_nachtrag: false, funk_material: false, funk_serien: false, funk_chat: false, funk_standort: false };

/** Modul frisch laden — der Zwischenspeicher liest localStorage beim Laden. */
async function laden() {
  vi.resetModules();
  return import('./einstellungen');
}

beforeEach(() => {
  h.speicher.clear();
  h.zeile = {};
  h.netzWeg = { select: false, funk: false };
  h.funkFehler = null;
  h.updateAntwort = null;
  h.updates = [];
});

describe('Standard: alles aus', () => {
  it('ohne geladene Einstellungen ist jede Zusatzfunktion aus', async () => {
    const e = await laden();
    expect(e.STANDARD.funktionen).toEqual({ unterschrift: false, nachtrag: false, material: false, serien: false, chat: false, standort: false, leitstand: false, hintergrund: false, bautagebuch: false });
    for (const f of e.ZUSATZFUNKTIONEN) expect(e.funktion(f)).toBe(false);
    expect(e.funktionenAusDatenbank()).toBeNull();
  });

  it('alle sechs in der Reihenfolge der Einstellungen-Seite', async () => {
    const e = await laden();
    expect(e.ZUSATZFUNKTIONEN).toEqual(['unterschrift', 'nachtrag', 'material', 'serien', 'chat', 'standort', 'leitstand', 'bautagebuch', 'hintergrund']);
  });

  it('Zwischenspeicher von vor 0061 (ohne Feld) → alle aus, die übrigen Einstellungen bleiben', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ erfassung: 'regie', sekretariat: 'voll', normaltagMin: 492 }));
    const e = await laden();
    expect(e.einstellungen().funktionen).toEqual(e.STANDARD.funktionen);
    expect(e.einstellungen().erfassung).toBe('regie');
    expect(e.normaltagMin()).toBe(492);
  });

  it('Unsinn im Zwischenspeicher zählt nicht als eingeschaltet — nur echtes true', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { chat: 'ja', serien: true, material: 1, standort: null } }));
    const e = await laden();
    expect(e.einstellungen().funktionen).toEqual({ unterschrift: false, nachtrag: false, material: false, serien: true, chat: false, standort: false, leitstand: false, hintergrund: false, bautagebuch: false });
  });
});

describe('Laden aus der Datenbank', () => {
  it('liest die sechs Spalten und merkt sie sich für den nächsten Start', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_material: true, funk_chat: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('material')).toBe(true);
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktion('serien')).toBe(false);
    expect(e.funktion('standort')).toBe(false);
    expect(e.funktionenAusDatenbank()).toBe(true);
    // Neustart offline: der Zwischenspeicher hat den Stand
    h.netzWeg.select = true;
    const nachher = await laden();
    expect(nachher.funktion('material')).toBe(true);
    expect(nachher.funktion('chat')).toBe(true);
  });

  it('Leitstand (0070) eingeschaltet: wirkt mit und ohne Regie', async () => {
    h.zeile = { ...VOR_0061, ...AUS, modus_erfassung: 'wochenblatt', funk_leitstand: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('leitstand')).toBe(true);
    expect(e.funktion('chat')).toBe(false);
  });

  it('nur 0070 fehlt: Leitstand aus, die Zusatzfunktionen aus 0061 bleiben gültig', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_chat: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('leitstand')).toBe(false);
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktionenAusDatenbank()).toBe(true);
  });

  it('kurz kein Netz beim Leitstand: der letzte bekannte Stand bleibt', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { leitstand: true } }));
    h.zeile = { ...VOR_0061, ...AUS, funk_leitstand: false };
    h.netzWeg.funk = true;
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('leitstand')).toBe(true);
  });

  it('Klassischer Hintergrund (0072) eingeschaltet: wirkt mit und ohne Regie, die übrigen bleiben aus', async () => {
    h.zeile = { ...VOR_0061, ...AUS, modus_erfassung: 'wochenblatt', funk_leitstand: false, funk_hintergrund_alt: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('hintergrund')).toBe(true);
    expect(e.funktion('leitstand')).toBe(false);
    expect(e.funktionenAusDatenbank()).toBe(true);
    // Neustart offline: der Zwischenspeicher hat den Stand — kein Aufblitzen des grauen Grunds
    h.netzWeg.select = true;
    const nachher = await laden();
    expect(nachher.funktion('hintergrund')).toBe(true);
  });

  it('nur 0072 fehlt: Hintergrund aus (App läuft weiter), Leitstand und 0061 bleiben gültig', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { hintergrund: true } }));
    h.zeile = { ...VOR_0061, ...AUS, funk_chat: true, funk_leitstand: true };
    const e = await laden();
    await expect(e.einstellungenLaden()).resolves.toBeTruthy();
    expect(e.funktion('hintergrund')).toBe(false);
    expect(e.funktion('leitstand')).toBe(true);
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktionenAusDatenbank()).toBe(true);
  });

  it('kurz kein Netz beim Hintergrund: der letzte bekannte Stand bleibt', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { hintergrund: true } }));
    h.zeile = { ...VOR_0061, ...AUS, funk_leitstand: false, funk_hintergrund_alt: false };
    h.netzWeg.funk = true;
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('hintergrund')).toBe(true);
  });

  it('Bautagebuch (0076) für sich gelesen: an, die übrigen bleiben, wie sie sind', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_chat: true, funk_leitstand: false, funk_hintergrund_alt: false, funk_bautagebuch: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('bautagebuch')).toBe(true);
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktion('leitstand')).toBe(false);
  });

  it('nur 0076 fehlt: Bautagebuch aus, alles andere gültig', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { bautagebuch: true } }));
    h.zeile = { ...VOR_0061, ...AUS, funk_material: true, funk_leitstand: true, funk_hintergrund_alt: false };
    const e = await laden();
    await expect(e.einstellungenLaden()).resolves.toBeTruthy();
    expect(e.funktion('bautagebuch')).toBe(false);
    expect(e.funktion('material')).toBe(true);
    expect(e.funktion('leitstand')).toBe(true);
  });

  it('Spalten fehlen (0061 nicht eingespielt): alles aus, ohne Fehler, die übrigen Einstellungen bleiben', async () => {
    // Vorher stand im Gerät etwas Eingeschaltetes — ohne Spalte kann in der Datenbank nichts eingeschaltet sein
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { chat: true } }));
    h.zeile = { ...VOR_0061 };
    const e = await laden();
    await expect(e.einstellungenLaden()).resolves.toBeTruthy();
    for (const f of e.ZUSATZFUNKTIONEN) expect(e.funktion(f)).toBe(false);
    expect(e.funktionenAusDatenbank()).toBe(false);
    expect(e.einstellungen().erfassung).toBe('regie');
    expect(e.einstellungen().sekretariat).toBe('voll');
    expect(e.normaltagMin()).toBe(492);
    expect(e.markierenAbMin()).toBe(540);
    expect(e.znueni()).toEqual({ von: 540, bis: 555, immer: true });
    expect(e.lieferwagenTagRp()).toBe(10000);
  });

  it('kurz kein Netz bei den Zusatzfunktionen: der letzte bekannte Stand bleibt, nie der Standard', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ erfassung: 'regie', funktionen: { serien: true, unterschrift: true } }));
    h.zeile = { ...VOR_0061, ...AUS };
    h.netzWeg.funk = true;
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('serien')).toBe(true);
    expect(e.funktion('unterschrift')).toBe(true);
    // Keine Aussage «Migration 0061 fehlt» — die Spalte ist ja da, nur das Netz war weg
    expect(e.funktionenAusDatenbank()).toBeNull();
  });

  it('andere Störung (Zeitlimit, Server 503): letzter Stand, keine Meldung «Migration fehlt»', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ funktionen: { chat: true } }));
    h.zeile = { ...VOR_0061, ...AUS };
    h.funkFehler = { message: 'upstream connect error', code: 'PGRST002' };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktionenAusDatenbank()).toBeNull();
  });

  it('erst kein Netz, dann wieder da: der Stand aus der Datenbank gilt und «gelesen» steht', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_serien: true };
    h.netzWeg.funk = true;
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktionenAusDatenbank()).toBeNull();
    h.netzWeg.funk = false;
    await e.einstellungenLaden();
    expect(e.funktionenAusDatenbank()).toBe(true);
    expect(e.funktion('serien')).toBe(true);
  });

  it('die Datenbank liefert gar nichts: der letzte bekannte Stand bleibt gültig', async () => {
    h.speicher.set('firma-einstellungen', JSON.stringify({ erfassung: 'regie', funktionen: { material: true, nachtrag: true } }));
    h.netzWeg.select = true;
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.schalterGelesen()).toBe(false);
    expect(e.funktion('material')).toBe(true);
    expect(e.funktion('nachtrag')).toBe(true);
  });
});

describe('Unterschrift und Nachtrag nur mit Regie', () => {
  it('Wochenblatt: beide aus, auch wenn der Schalter steht — die anderen wirken', async () => {
    h.zeile = { ...VOR_0061, modus_erfassung: 'wochenblatt', funk_unterschrift: true, funk_nachtrag: true, funk_material: true, funk_serien: true, funk_chat: true, funk_standort: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.einstellungen().funktionen.unterschrift).toBe(true); // so steht es in der Datenbank
    expect(e.funktion('unterschrift')).toBe(false);
    expect(e.funktion('nachtrag')).toBe(false);
    expect(e.funktion('material')).toBe(true);
    expect(e.funktion('serien')).toBe(true);
    expect(e.funktion('chat')).toBe(true);
    expect(e.funktion('standort')).toBe(true);
  });

  it('Regie: beide wirken', async () => {
    h.zeile = { ...VOR_0061, ...AUS, modus_erfassung: 'regie', funk_unterschrift: true, funk_nachtrag: true };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('unterschrift')).toBe(true);
    expect(e.funktion('nachtrag')).toBe(true);
    expect(e.funktion('material')).toBe(false);
  });

  it('Regie, aber Schalter aus: aus', async () => {
    h.zeile = { ...VOR_0061, ...AUS, modus_erfassung: 'regie' };
    const e = await laden();
    await e.einstellungenLaden();
    expect(e.funktion('unterschrift')).toBe(false);
    expect(e.funktion('nachtrag')).toBe(false);
  });
});

describe('funktionSetzen', () => {
  it('Demo-Firma: schreibt genau die eine Spalte und merkt sich den neuen Stand', async () => {
    h.zeile = { ...VOR_0061, ...AUS };
    const e = await laden();
    await e.einstellungenLaden();
    expect(await e.funktionSetzen('chat', true)).toBeNull();
    expect(h.updates).toEqual([{ funk_chat: true }]);
    expect(e.funktion('chat')).toBe(true);
    expect(JSON.parse(h.speicher.get('firma-einstellungen')!).funktionen.chat).toBe(true);
  });

  it('echte Firma: die Datenbank lehnt ab → Hinweis auf PureFlow, Stand bleibt', async () => {
    h.zeile = { ...VOR_0061, ...AUS };
    const e = await laden();
    await e.einstellungenLaden();
    h.updateAntwort = { data: null, error: { message: 'Zusatzfunktionen stellt nur PureFlow ein.', code: '42501' } };
    expect(await e.funktionSetzen('material', true)).toBe('Zusatzfunktionen stellt PureFlow ein.');
    expect(e.funktion('material')).toBe(false);
  });

  it('keine Zeile geändert (Chefmonteur, Monteur): Fehler statt stillem Erfolg', async () => {
    h.zeile = { ...VOR_0061, ...AUS };
    const e = await laden();
    await e.einstellungenLaden();
    h.updateAntwort = { data: [], error: null };
    expect(await e.funktionSetzen('serien', true)).toMatch(/nur das Büro/);
    expect(e.funktion('serien')).toBe(false);
  });

  it('Spalte fehlt: sagt, welche Migration fehlt', async () => {
    h.zeile = { ...VOR_0061 };
    const e = await laden();
    await e.einstellungenLaden();
    h.updateAntwort = { data: null, error: { message: "Could not find the 'funk_chat' column of 'firma' in the schema cache", code: 'PGRST204' } };
    expect(await e.funktionSetzen('chat', true)).toMatch(/Migration 0061 fehlt/);
  });

  it('Spalte des Hintergrunds fehlt: nennt 0072', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_leitstand: false };
    const e = await laden();
    await e.einstellungenLaden();
    h.updateAntwort = { data: null, error: { message: "Could not find the 'funk_hintergrund_alt' column of 'firma' in the schema cache", code: 'PGRST204' } };
    expect(await e.funktionSetzen('hintergrund', true)).toMatch(/Migration 0072 fehlt/);
  });

  it('Spalte des Bautagebuchs fehlt: nennt 0076; Demo-Büro schreibt funk_bautagebuch', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_leitstand: false, funk_hintergrund_alt: false };
    const e = await laden();
    await e.einstellungenLaden();
    h.updateAntwort = { data: null, error: { message: "Could not find the 'funk_bautagebuch' column of 'firma' in the schema cache", code: 'PGRST204' } };
    expect(await e.funktionSetzen('bautagebuch', true)).toMatch(/Migration 0076 fehlt/);
    h.updateAntwort = null;
    h.zeile = { ...h.zeile, funk_bautagebuch: false };
    expect(await e.funktionSetzen('bautagebuch', true)).toBeNull();
    expect(h.updates.at(-1)).toEqual({ funk_bautagebuch: true });
    expect(e.funktion('bautagebuch')).toBe(true);
  });

  it('Demo-Büro schaltet den Hintergrund: schreibt funk_hintergrund_alt', async () => {
    h.zeile = { ...VOR_0061, ...AUS, funk_leitstand: false, funk_hintergrund_alt: false };
    const e = await laden();
    await e.einstellungenLaden();
    expect(await e.funktionSetzen('hintergrund', true)).toBeNull();
    expect(h.updates.at(-1)).toEqual({ funk_hintergrund_alt: true });
    expect(e.funktion('hintergrund')).toBe(true);
  });
});

describe('Karte «Zusatzfunktionen» in den Einstellungen (T-40)', () => {
  const alleAus = { unterschrift: false, nachtrag: false, material: false, serien: false, chat: false, standort: false, leitstand: false, hintergrund: false, bautagebuch: false };

  it('echte Firma nur mit klassischem Hintergrund (Gerüst GmbH): keine Zeile, Karte bleibt versteckt', async () => {
    const e = await laden();
    expect(e.sichtbareZusatzfunktionen({ ...alleAus, hintergrund: true }, false)).toEqual([]);
  });

  it('echte Firma: der Hintergrund zählt nicht mit, andere eingeschaltete stehen da', async () => {
    const e = await laden();
    expect(e.sichtbareZusatzfunktionen({ ...alleAus, hintergrund: true, chat: true, leitstand: true }, false)).toEqual(['chat', 'leitstand']);
    expect(e.sichtbareZusatzfunktionen(alleAus, false)).toEqual([]);
  });

  it('Demo-Firma: alle Zeilen, auch «Klassischer Hintergrund» zum Umschalten', async () => {
    const e = await laden();
    expect(e.sichtbareZusatzfunktionen(alleAus, true)).toEqual([...e.ZUSATZFUNKTIONEN]);
    expect(e.sichtbareZusatzfunktionen(alleAus, true)).toContain('hintergrund');
  });
});
