/**
 * Unterschrift im Kundenlink (T-8, Migration 0062) — die Prüfung auf dem Server und der Block im PDF.
 * Die Prüfung ist dieselbe Datei, die die Edge Function `bestaetigung` nutzt (supabase/functions/_shared/unterschrift.ts),
 * das PDF der echte Baustein (`pdfBauen`), nur das Zeichnen ist ersetzt (tests/ersatz/pdf-lib.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_UNTERSCHRIFT_BYTES, MIN_TINTE_PX, namePruefen, nameBereinigen, unterschriftPfad, unterschriftPruefen, unterschriftTinte, unterschriftVerlangt, zeitCh,
} from '../../supabase/functions/_shared/unterschrift';
import { bestaetigtPdfPfad, fassungPdfPfad, pdfBauen, pdfZiel, rapportPdfErzeugen, type RapportDaten } from '../../supabase/functions/_shared/rapport_pdf';
import { protokoll, zeileMit } from '../ersatz/pdf-lib';
import { alsDataUrl, png, pngBild } from '../hilfen/png';

describe('Unterschrift prüfen (Server)', () => {
  it('nimmt ein echtes PNG an — als Data-URL und als reines Base64', () => {
    const b = png(300, 120);
    const a = unterschriftPruefen(alsDataUrl(b));
    expect(a.ok).toBe(true);
    if (a.ok) { expect(a.breite).toBe(300); expect(a.hoehe).toBe(120); expect(a.bytes.length).toBe(b.length); }
    expect(unterschriftPruefen(b.toString('base64')).ok).toBe(true);
  });

  it('leer, kein Text, Unsinn → abgelehnt', () => {
    for (const x of [undefined, null, '', '   ', 42, {}, 'hallo', 'data:image/png;base64,', 'data:image/png;base64,@@@@']) {
      expect(unterschriftPruefen(x).ok).toBe(false);
    }
  });

  it('anderer Typ: JPEG-Bytes, GIF, SVG, falscher MIME-Typ → abgelehnt', () => {
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 7), Buffer.from([0xff, 0xd9])]);
    expect(unterschriftPruefen(alsDataUrl(jpeg))).toEqual({ ok: false, fehler: 'Die Unterschrift muss ein PNG-Bild sein.' });
    expect(unterschriftPruefen(alsDataUrl(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(300)]))).ok).toBe(false);
    expect(unterschriftPruefen(alsDataUrl(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script>' + ' '.repeat(200) + '</svg>'), 'image/svg+xml')).ok).toBe(false);
    // Echtes PNG, aber als JPEG ausgegeben: der Typ in der Data-URL muss stimmen
    expect(unterschriftPruefen(alsDataUrl(png(), 'image/jpeg')).ok).toBe(false);
  });

  it('zu gross (über 200 KB) → abgelehnt, ohne erst alles zu dekodieren', () => {
    const gross = png(400, 300, true);
    expect(gross.length).toBeGreaterThan(MAX_UNTERSCHRIFT_BYTES);
    expect(unterschriftPruefen(alsDataUrl(gross))).toEqual({ ok: false, fehler: 'Die Unterschrift ist zu gross.' });
    expect(unterschriftPruefen('A'.repeat(400_000)).ok).toBe(false);
  });

  it('abgeschnitten (kein IEND) oder unsinnige Masse → abgelehnt', () => {
    const b = png();
    expect(unterschriftPruefen(alsDataUrl(b.subarray(0, b.length - 12))).ok).toBe(false);
    expect(unterschriftPruefen(alsDataUrl(png(5, 5))).ok).toBe(false);          // zu klein
    expect(unterschriftPruefen(alsDataUrl(png(5000, 30))).ok).toBe(false);      // zu breit
  });

  it('Name in Druckschrift: Pflicht, 2–80 Zeichen, mindestens zwei Buchstaben', () => {
    expect(namePruefen('')).toMatch(/Namen/);
    expect(namePruefen('   ')).toMatch(/Namen/);
    expect(namePruefen('A')).toMatch(/Namen/);
    expect(namePruefen('12')).toMatch(/Namen/);
    expect(namePruefen(undefined)).toMatch(/Namen/);
    expect(namePruefen('x'.repeat(81))).toMatch(/zu lang/);
    expect(namePruefen('Li')).toBeNull();
    expect(namePruefen('Sandra Gerber-Müller')).toBeNull();
    expect(namePruefen('Zoë Ørsted')).toBeNull();
  });

  it('Name wird bereinigt: Leerzeichen zusammengezogen, Steuer- und Richtungszeichen weg', () => {
    expect(nameBereinigen('  Max   Muster  ')).toBe('Max Muster');
    expect(nameBereinigen('Max\nMuster\t')).toBe('Max Muster');
    expect(nameBereinigen('Max‮Muster')).toBe('Max Muster');
    expect(nameBereinigen(7)).toBe('');
  });

  it('Pfad liegt immer im Ordner des Rapports, ohne fremde Zeichen', () => {
    expect(unterschriftPfad('r1', 'ab-12')).toBe('rapporte/r1/unterschrift-ab-12.png');
    expect(unterschriftPfad('r1', '../../x/y')).toBe('rapporte/r1/unterschrift-xy.png');
  });

  it('verlangt nur mit Regie UND Schalter (die Firma des Rapports)', () => {
    expect(unterschriftVerlangt({ modus_erfassung: 'regie', funk_unterschrift: true })).toBe(true);
    expect(unterschriftVerlangt({ modus_erfassung: 'wochenblatt', funk_unterschrift: true })).toBe(false);
    expect(unterschriftVerlangt({ modus_erfassung: 'regie', funk_unterschrift: false })).toBe(false);
    expect(unterschriftVerlangt({ modus_erfassung: 'regie' })).toBe(false);   // Spalte fehlt (0061 nicht eingespielt)
    expect(unterschriftVerlangt(null)).toBe(false);
  });

  it('Zeit in Schweizer Zeit — Winter UTC+1, Sommer UTC+2', () => {
    expect(zeitCh('2026-12-03T13:32:00Z')).toBe('03.12.2026, 14:32');
    expect(zeitCh('2026-07-01T06:05:00Z')).toBe('01.07.2026, 08:05');
    expect(zeitCh('2026-12-31T23:30:00Z')).toBe('01.01.2027, 00:30');
    expect(zeitCh(null)).toBe('');
    expect(zeitCh('kein Datum')).toBe('');
  });
});

// ── PDF ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
function rapport(extra: Partial<RapportDaten> = {}): RapportDaten {
  return {
    nummer: 'R-0007', betrag_rappen: 10800, beschrieb: 'Gerüst versetzen', erstellt_am: '2026-12-01T10:00:00Z',
    frist_tage: 3, link: 'http://127.0.0.1:3000/b/test', arbeitsdatum: '2026-12-01',
    kunde: { name: 'Testkunde AG', adresse: 'Teststrasse 1, 3000 Bern', ansprechperson: 'Frau Muster' },
    baustelle: { bezeichnung: 'Testplatz 5', konto_nr: '900001', strasse: 'Testplatz 5', plz: '3000', ort: 'Bern' },
    sachbearbeiter: 'Test',
    positionen: [{ tarif_code: 'monteur', bezeichnung: 'X · 1.0 h', menge_hundertstel: 100, ansatz_rappen: 10800, betrag_rappen: 10800 }],
    firma: { FIRMA_NAME: 'Testbau A AG' },
    ...extra,
  };
}
const texte = () => protokoll.map((p) => p.text);

describe('PDF mit Unterschrift (0062)', () => {
  it('unterschrieben: Block «Bestätigt durch» mit Name, Datum und Uhrzeit (Schweizer Zeit) — keine leere Zeile zum Ausfüllen', async () => {
    await pdfBauen(rapport({ unterschrift: { name: 'Sandra Gerber', zeit: '2026-12-03T13:32:00Z', png: new Uint8Array(png()) } }));
    expect(texte()).toContain('Bestätigt durch');
    expect(texte()).toContain('Sandra Gerber');
    expect(texte()).toContain('Digital unterschrieben am 03.12.2026, 14:32 Uhr über den Bestätigungslink');
    expect(texte().some((t) => t.startsWith('Unterschrift Auftraggeber'))).toBe(false);
    expect(texte().some((t) => t.startsWith('Wir bitten Sie'))).toBe(false);
    // Name steht unter dem Titel, die Zeit darunter
    const y = (t: string) => protokoll.find((p) => p.text === t)!.y;
    expect(y('Bestätigt durch')).toBeGreaterThan(y('Sandra Gerber'));
    expect(zeileMit('Summe:')).toEqual(['Summe:', '108.00']);
  });

  it('ohne lesbares Bild: Name und Zeit trotzdem', async () => {
    await pdfBauen(rapport({ unterschrift: { name: 'Max Muster', zeit: '2026-12-03T13:32:00Z', png: null } }));
    expect(texte()).toContain('Max Muster');
    expect(texte()).toContain('Bestätigt durch');
  });

  it('ohne Unterschrift: wie bisher — Zeile zum Unterschreiben, Frist und Link', async () => {
    await pdfBauen(rapport());
    expect(texte().some((t) => t.startsWith('Unterschrift Auftraggeber'))).toBe(true);
    expect(texte().some((t) => t.startsWith('Wir bitten Sie, den Regierapport innert 3 Tagen'))).toBe(true);
    expect(texte()).not.toContain('Bestätigt durch');
  });

  it('viele Positionen: der Block rutscht auf die nächste Seite, statt in die Fusszeile', async () => {
    const viele = Array.from({ length: 48 }, (_, i) => ({ tarif_code: 'monteur', bezeichnung: `P${i}`, menge_hundertstel: 100, ansatz_rappen: 100 + i, betrag_rappen: 100 + i }));
    await pdfBauen(rapport({ positionen: viele, unterschrift: { name: 'Max Muster', zeit: '2026-12-03T13:32:00Z', png: null } }));
    const n = protokoll.find((p) => p.text === 'Max Muster')!;
    expect(n.y).toBeGreaterThan(56);
  });
});

/**
 * `rapportPdfErzeugen` mit einer nachgebauten Datenbank: welche Datei, welcher Sachbearbeiter (Entscheid Lead T-8 —
 * nach der Unterschrift erzeugt `bestaetigung` das PDF neu, ohne angemeldeten Aufrufer).
 */
function attrappe(stand: { versendet_von?: string | null; spalteFehlt?: boolean; hochladenScheitert?: boolean; status?: string; versendet_am?: string | null; vorhanden?: string[] } = {}) {
  const hochgeladen: { pfad: string; upsert: boolean }[] = [];
  const geaendert: Record<string, unknown>[] = [];
  const kopf = {
    id: 'r1', status: stand.status ?? 'entwurf', versendet_am: stand.versendet_am ?? null, nummer: 'R-1', betrag_rappen: 10800, beschrieb: null, erstellt_am: '2026-12-01T08:00:00Z', link_token: 't',
    tagesmeldung_id: null, firma: { name: 'Testbau A AG' }, baustelle: null, tagesmeldung: null,
  };
  const zweiter = stand.spalteFehlt
    ? { data: null, error: { code: '42703', message: 'column does not exist' } }
    : { data: { status: 'bestaetigt', bestaetigt_am: '2026-12-03T13:32:00Z', unterschrieben_von: 'Sandra Gerber', unterschrift_pfad: null, versendet_von: stand.versendet_von ?? null }, error: null };
  const abfrage = (tabelle: string) => {
    let felder = '';
    let ergebnis: { data: unknown; error: unknown } = { data: [], error: null };
    const q: Record<string, unknown> = {};
    const kette = () => q;
    Object.assign(q, {
      select: (f: string) => { felder = f; ergebnis = tabelle === 'regierapport' ? (felder.includes('nummer') ? { data: kopf, error: null } : zweiter) : { data: [], error: null }; return q; },
      eq: kette, or: kette, order: kette, limit: kette,
      update: (w: Record<string, unknown>) => { geaendert.push(w); ergebnis = { data: null, error: null }; return q; },
      single: async () => ergebnis,
      maybeSingle: async () => ergebnis,
      then: (ok: (v: unknown) => unknown, nein?: (e: unknown) => unknown) => Promise.resolve(ergebnis).then(ok, nein),
    });
    return q;
  };
  const supa = {
    from: abfrage,
    storage: {
      from: () => ({
        download: async () => ({ data: null }),
        upload: async (pfad: string, _b: Uint8Array, o: { upsert: boolean }) => {
          hochgeladen.push({ pfad, upsert: o.upsert });
          if (!o.upsert && stand.vorhanden?.includes(pfad)) return { error: { message: 'The resource already exists' } };
          return { error: stand.hochladenScheitert ? { message: 'exists' } : null };
        },
      }),
    },
  };
  return { supa: supa as unknown as Parameters<typeof rapportPdfErzeugen>[0], hochgeladen, geaendert };
}

describe('Unterschriebenes PDF nach der Bestätigung (Entscheid Lead T-8)', () => {
  it('neue Datei im Ordner des Rapports, nie überschreiben; pdf_pfad zeigt darauf', async () => {
    const a = attrappe({ versendet_von: 'Petra Keller' });
    const pfad = bestaetigtPdfPfad('r1', 'ab12-cd34');
    expect(pfad).toBe('rapporte/r1/bestaetigt-ab12-cd34.pdf');
    const erg = await rapportPdfErzeugen(a.supa, 'r1', { pfad });
    expect(erg.pfad).toBe(pfad);
    expect(a.hochgeladen).toEqual([{ pfad, upsert: false }]);
    expect(a.geaendert).toEqual([{ pdf_pfad: pfad }]);
    expect(texte()).toContain('Bestätigt durch');
  });

  it('ohne Pfad, nie versendet: rapporte/<id>.pdf — aber nie überschreiben (E-6)', async () => {
    const a = attrappe();
    await rapportPdfErzeugen(a.supa, 'r1', {});
    expect(a.hochgeladen).toEqual([{ pfad: 'rapporte/r1.pdf', upsert: false }]);
    expect(a.geaendert).toEqual([{ pdf_pfad: 'rapporte/r1.pdf' }]);
  });

  it('rapporte/<id>.pdf gibt es schon (z. B. versendet_am wurde geleert) → neue Fassung, Beleg bleibt (E-6)', async () => {
    const a = attrappe({ vorhanden: ['rapporte/r1.pdf'] });
    const erg = await rapportPdfErzeugen(a.supa, 'r1', {});
    expect(a.hochgeladen.map((h) => h.upsert)).toEqual([false, false]);
    expect(a.hochgeladen[0].pfad).toBe('rapporte/r1.pdf');
    expect(erg.pfad).toMatch(/^rapporte\/r1\/fassung-[0-9a-f-]{36}\.pdf$/);
    expect(a.geaendert).toEqual([{ pdf_pfad: erg.pfad }]);
  });

  it('ohne Pfad, versendet/bestätigt (Büro «PDF mit Unterschrift»): neue Datei, nie rapporte/<id>.pdf (E-4)', async () => {
    const v = attrappe({ status: 'versendet', versendet_am: '2026-12-01T08:00:00Z' });
    await rapportPdfErzeugen(v.supa, 'r1', {});
    expect(v.hochgeladen).toHaveLength(1);
    expect(v.hochgeladen[0].pfad).toMatch(/^rapporte\/r1\/fassung-[0-9a-f-]{36}\.pdf$/);
    expect(v.hochgeladen[0].upsert).toBe(false);
    const b = attrappe({ status: 'bestaetigt', versendet_am: '2026-12-01T08:00:00Z' });
    await rapportPdfErzeugen(b.supa, 'r1', { sachbearbeiter: 'Urs Büro' });
    expect(b.hochgeladen[0].pfad).toMatch(/^rapporte\/r1\/bestaetigt-[0-9a-f-]{36}\.pdf$/);
    expect(b.hochgeladen[0].upsert).toBe(false);
    expect(b.geaendert).toEqual([{ pdf_pfad: b.hochgeladen[0].pfad }]);
  });

  it('fremde oder umgebogene Pfade → Fehler, nichts hochgeladen', async () => {
    for (const p of ['rapporte/r2/bestaetigt-x.pdf', 'rapporte/r1/../r2.pdf', 'fotos/r1/bestaetigt-x.pdf', 'rapporte/r1/unterschrift-x.png']) {
      const a = attrappe();
      await expect(rapportPdfErzeugen(a.supa, 'r1', { pfad: p })).rejects.toThrow();
      expect(a.hochgeladen).toEqual([]);
    }
    expect(bestaetigtPdfPfad('r1', '../x/y')).toBe('rapporte/r1/bestaetigt-xy.pdf');
  });

  it('Hochladen scheitert → Fehler (die Function protokolliert ihn), pdf_pfad bleibt', async () => {
    const a = attrappe({ hochladenScheitert: true });
    await expect(rapportPdfErzeugen(a.supa, 'r1', { pfad: bestaetigtPdfPfad('r1', 'u1') })).rejects.toThrow(/nicht gespeichert/);
    expect(a.geaendert).toEqual([]);
  });

  it('Sachbearbeiter: Aufrufer vor gespeichertem Versender; ohne beides die Firma wie bisher', async () => {
    await rapportPdfErzeugen(attrappe({ versendet_von: 'Petra Keller' }).supa, 'r1', { pfad: bestaetigtPdfPfad('r1', 'u2') });
    expect(zeileMit('Sachbearbeiter:').slice(0, 2)).toEqual(['Sachbearbeiter:', 'Petra Keller']);
    await rapportPdfErzeugen(attrappe({ versendet_von: 'Petra Keller' }).supa, 'r1', { sachbearbeiter: 'Urs Büro' });
    expect(zeileMit('Sachbearbeiter:').slice(0, 2)).toEqual(['Sachbearbeiter:', 'Urs Büro']);
    await rapportPdfErzeugen(attrappe({ versendet_von: null }).supa, 'r1', {});
    expect(zeileMit('Sachbearbeiter:')[1]).toBe('Testbau A AG');
    // Ohne 0062 (Spalten fehlen): wie bisher, ohne Unterschriftsblock
    await rapportPdfErzeugen(attrappe({ spalteFehlt: true }).supa, 'r1', {});
    expect(zeileMit('Sachbearbeiter:')[1]).toBe('Testbau A AG');
    expect(texte()).not.toContain('Bestätigt durch');
  });
});

// ── Härtung nach der Prüfung T-8 ─────────────────────────────────────────────────────────────────────────────────
/** Schräge Linie wie ein Strich, 3 px dick, dunkle Tinte auf durchsichtigem Grund (so liefert es das Canvas). */
const strich = (b: number, h: number) => (x: number, y: number): [number, number, number, number] =>
  Math.abs(y - Math.round((x * (h - 1)) / (b - 1))) <= 1 ? [23, 36, 42, 255] : [0, 0, 0, 0];
const bytesVon = (b: Buffer) => new Uint8Array(b);

describe('Leere oder fast leere Unterschrift (Server zählt die Tinte im Bild)', () => {
  it('echter Strich: angenommen — mit jedem PNG-Filter gleich viel Tinte (Entpacken stimmt)', async () => {
    const zaehlungen: number[] = [];
    for (const filter of [0, 1, 2, 3, 4, 'wechselnd'] as const) {
      const t = await unterschriftTinte(bytesVon(pngBild(300, 120, strich(300, 120), { filter })));
      expect(t.ok, String(filter)).toBe(true);
      if (t.ok) zaehlungen.push(t.tinte);
    }
    expect(new Set(zaehlungen).size).toBe(1);
    expect(zaehlungen[0]).toBeGreaterThan(MIN_TINTE_PX);
  });

  it('Farbtypen: RGBA und Grau+Alpha zählen Deckung, RGB und Grau dunkle Pixel', async () => {
    for (const farbe of [6, 4] as const) {
      expect((await unterschriftTinte(bytesVon(pngBild(300, 120, strich(300, 120), { farbe, filter: 4 })))).ok, String(farbe)).toBe(true);
    }
    // Ohne Durchsichtigkeit: dunkler Strich auf weissem Grund
    const aufWeiss = (x: number, y: number): [number, number, number, number] => strich(300, 120)(x, y)[3] ? [20, 20, 20, 255] : [255, 255, 255, 255];
    for (const farbe of [2, 0] as const) {
      expect((await unterschriftTinte(bytesVon(pngBild(300, 120, aufWeiss, { farbe, filter: 'wechselnd' })))).ok, String(farbe)).toBe(true);
    }
    // Ganz weiss ohne Durchsichtigkeit → leer
    expect((await unterschriftTinte(bytesVon(pngBild(300, 120, () => [255, 255, 255, 255], { farbe: 2 })))).ok).toBe(false);
  });

  it('leeres Feld (durchsichtig, auch mit «Farbe» in unsichtbaren Pixeln) → abgelehnt, obwohl die Datei gross genug ist', async () => {
    const leer = pngBild(360, 140, () => [Math.floor(Math.random() * 256), 40, 90, 0]);
    expect(leer.length).toBeGreaterThan(120);
    const struktur = unterschriftPruefen(alsDataUrl(leer));
    expect(struktur.ok).toBe(true); // die Datei selbst ist ein gültiges PNG …
    const t = await unterschriftTinte(struktur.ok ? struktur.bytes : new Uint8Array());
    expect(t.ok).toBe(false); // … aber ohne Unterschrift darauf
    if (!t.ok) expect(t.fehler).toMatch(/leer oder zu kurz/);
  });

  it('nur ein Punkt oder ein kurzer Tupfer → abgelehnt', async () => {
    const punkt = (x: number, y: number): [number, number, number, number] => (Math.abs(x - 150) < 3 && Math.abs(y - 60) < 3 ? [0, 0, 0, 255] : [0, 0, 0, 0]);
    expect((await unterschriftTinte(bytesVon(pngBild(300, 120, punkt)))).ok).toBe(false);
    // Kompakter Fleck mit vielen Pixeln, aber kleiner als 30 px → abgelehnt
    const fleck = (x: number, y: number): [number, number, number, number] => (Math.abs(x - 150) < 10 && Math.abs(y - 60) < 10 ? [0, 0, 0, 255] : [0, 0, 0, 0]);
    expect((await unterschriftTinte(bytesVon(pngBild(300, 120, fleck)))).ok).toBe(false);
  });

  it('Bild der Test-Hilfe (Grau + Alpha, schräge Linie) bleibt gültig', async () => {
    expect((await unterschriftTinte(bytesVon(png(360, 140)))).ok).toBe(true);
    expect((await unterschriftTinte(bytesVon(png(200, 80)))).ok).toBe(true);
  });

  it('kaputte Bilddaten, 16 Bit, Palette, Interlace → abgelehnt statt Absturz', async () => {
    const gut = pngBild(300, 120, strich(300, 120));
    const kaputt = Buffer.from(gut);
    const idat = kaputt.indexOf('IDAT');
    for (let i = idat + 6; i < idat + 40; i++) kaputt[i] ^= 0x5a;
    expect((await unterschriftTinte(bytesVon(kaputt))).ok).toBe(false);
    for (const [o, w] of [[24, 16], [25, 3], [28, 1]] as const) {
      const b = Buffer.from(gut);
      b[o] = w;
      expect((await unterschriftTinte(bytesVon(b))).ok, `${o}=${w}`).toBe(false);
    }
  });
});

describe('Versandter Beleg wird nie überschrieben (Einwand E-4)', () => {
  it('nie versendet → rapporte/<id>.pdf (gibt es ihn schon: Fassung); danach immer eine neue Datei', () => {
    expect(pdfZiel('r1', { status: 'entwurf', versendet_am: null }, 'k')).toEqual({ pfad: 'rapporte/r1.pdf', ausweichen: 'rapporte/r1/fassung-k.pdf' });
    expect(pdfZiel('r1', { status: 'versendet', versendet_am: '2026-12-01T08:00:00Z' }, 'k')).toEqual({ pfad: fassungPdfPfad('r1', 'k'), ausweichen: null });
    // «Korrigieren» setzt auf Entwurf zurück, versendet_am bleibt — der erste Beleg bleibt trotzdem unangetastet
    expect(pdfZiel('r1', { status: 'entwurf', versendet_am: '2026-12-01T08:00:00Z' }, 'k').pfad).toBe('rapporte/r1/fassung-k.pdf');
    expect(pdfZiel('r1', { status: 'rueckfrage', versendet_am: '2026-12-01T08:00:00Z' }, 'k').pfad).toBe('rapporte/r1/fassung-k.pdf');
    expect(pdfZiel('r1', { status: 'bestaetigt', versendet_am: '2026-12-01T08:00:00Z' }, 'k')).toEqual({ pfad: bestaetigtPdfPfad('r1', 'k'), ausweichen: null });
  });
});
