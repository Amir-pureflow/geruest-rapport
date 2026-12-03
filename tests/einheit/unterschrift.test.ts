/**
 * Unterschrift im Kundenlink (T-8, Migration 0062) — die Prüfung auf dem Server und der Block im PDF.
 * Die Prüfung ist dieselbe Datei, die die Edge Function `bestaetigung` nutzt (supabase/functions/_shared/unterschrift.ts),
 * das PDF der echte Baustein (`pdfBauen`), nur das Zeichnen ist ersetzt (tests/ersatz/pdf-lib.ts).
 */
import { describe, expect, it } from 'vitest';
import {
  MAX_UNTERSCHRIFT_BYTES, namePruefen, nameBereinigen, unterschriftPfad, unterschriftPruefen, unterschriftVerlangt, zeitCh,
} from '../../supabase/functions/_shared/unterschrift';
import { bestaetigtPdfPfad, pdfBauen, rapportPdfErzeugen, type RapportDaten } from '../../supabase/functions/_shared/rapport_pdf';
import { protokoll, zeileMit } from '../ersatz/pdf-lib';
import { alsDataUrl, png } from '../hilfen/png';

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
function attrappe(stand: { versendet_von?: string | null; spalteFehlt?: boolean; hochladenScheitert?: boolean } = {}) {
  const hochgeladen: { pfad: string; upsert: boolean }[] = [];
  const geaendert: Record<string, unknown>[] = [];
  const kopf = {
    id: 'r1', nummer: 'R-1', betrag_rappen: 10800, beschrieb: null, erstellt_am: '2026-12-01T08:00:00Z', link_token: 't',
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

  it('ohne Pfad wie bisher: rapporte/<id>.pdf, eigene frühere Fassung überschreiben', async () => {
    const a = attrappe();
    await rapportPdfErzeugen(a.supa, 'r1', {});
    expect(a.hochgeladen).toEqual([{ pfad: 'rapporte/r1.pdf', upsert: true }]);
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
