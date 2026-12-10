/**
 * Bautagebuch als PDF (T-69): gültiger Aufbau, Text da (WinAnsi), keine Beträge, Seitenzahlen, Fotos eingebettet,
 * 30+ Tage mit vielen Fotos schnell, «Namen ausblenden» auch im PDF.
 */
import { describe, expect, it } from 'vitest';
import { bautagebuchBauen, type BautagebuchRoh, type Optionen } from './bautagebuch';
import { bautagebuchPdf, kuerzen, textBreite, umbrechen, winAnsi, type PdfFoto } from './bautagebuch_pdf';
import { roh, meldung, zeit, T1 } from './bautagebuch_testdaten';

const JPEG_B64 = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCWiiitzA//2Q==';
const jpeg = (): PdfFoto => ({ jpeg: Uint8Array.from(atob(JPEG_B64), (c) => c.charCodeAt(0)), breite: 8, hoehe: 6 });

const OPT: Optionen = { namenAusblenden: false, fotos: true, land: 'CH', heute: '2026-12-09' };
const WOCHE = { von: '2026-11-30', bis: '2026-12-06' };
const BK = { name: 'We-Plan Gerüstbau AG', slogan: 'sicher eingerüstet', adresse: 'Industriestrasse 4 • 3000 Bern', tel: '031 000 00 00', mail: 'info@we-plan.test' };
const ERSTELLT = new Date('2026-12-09T10:15:00+01:00');

/** Alle Texte des PDF (die Hex-Strings der Tj-Befehle, zurück nach WinAnsi) */
function pdfText(pdf: Uint8Array): string {
  const roh = new TextDecoder('latin1').decode(pdf);
  const ansi = new TextDecoder('windows-1252');
  return [...roh.matchAll(/<([0-9a-f]+)> Tj/g)].map((m) => ansi.decode(Uint8Array.from(m[1].match(/../g)!, (x) => parseInt(x, 16)))).join('\n');
}
const latin = (pdf: Uint8Array) => new TextDecoder('latin1').decode(pdf);

function pdfAus(r: BautagebuchRoh, opt: Optionen = OPT, zeitraum = WOCHE, fotos?: Map<string, PdfFoto>) {
  const bt = bautagebuchBauen(r, zeitraum, opt);
  return bautagebuchPdf({ bt, briefkopf: BK, erstelltAm: ERSTELLT, fotos });
}

describe('Text in WinAnsi', () => {
  it('Umlaute, Guillemets, Gedankenstrich, €-freie Sonderzeichen', () => {
    expect(winAnsi('Grüsse «Böen» – •')).toEqual([71, 114, 252, 115, 115, 101, 32, 171, 66, 246, 101, 110, 187, 32, 0x96, 32, 0x95]);
  });
  it('Polnisch und Kroatisch ohne Akzent, Unbekanntes als «?»', () => {
    expect(String.fromCharCode(...winAnsi('Łukasz Wiśniewski Đuro'))).toBe('Lukasz Wisniewski Duro');
    expect(String.fromCharCode(...winAnsi('محمد'))).toBe('????');
  });
  it('Breiten aus den AFM-Tabellen, Umbruch und Kürzen', () => {
    expect(textBreite('A', 10)).toBeCloseTo(6.67, 2);
    expect(textBreite('A', 10, 'f')).toBeCloseTo(7.22, 2);
    const z = umbrechen('Fassade Nord eingerüstet und Netze montiert', 10, 80);
    expect(z.length).toBeGreaterThan(1);
    for (const x of z) expect(textBreite(x, 10)).toBeLessThanOrEqual(80);
    expect(kuerzen('Gerüst Kirchenfeldstrasse 12, Bern', 10, 60).endsWith('…')).toBe(true);
  });
});

describe('PDF', () => {
  const pdf = pdfAus(roh(), OPT, WOCHE, new Map([['f/1.jpg', jpeg()]]));
  const text = pdfText(pdf);
  const datei = latin(pdf);

  it('gültiger Rahmen: Kopf, xref, trailer, %%EOF; Versatz stimmt', () => {
    expect(datei.startsWith('%PDF-1.4')).toBe(true);
    expect(datei.trimEnd().endsWith('%%EOF')).toBe(true);
    const start = Number(datei.match(/startxref\n(\d+)/)![1]);
    expect(datei.slice(start, start + 4)).toBe('xref');
    // Jeder Eintrag zeigt auf «n 0 obj»
    const eintraege = [...datei.slice(start).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
    eintraege.forEach((o, i) => expect(datei.slice(o, o + 12)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
  });

  it('Deckblatt: Briefkopf, Baustelle, Auftraggeber, Zeitraum, Erstellt', () => {
    for (const t of ['We-Plan Gerüstbau AG', 'BAUTAGEBUCH', 'Gerüst Kirchenfeldstrasse 12', 'Wohnbau Aare AG', '30.11.2026 – 06.12.2026', '09.12.2026, 10:15 Uhr', 'Zusammenfassung', 'Personenstunden (gemeldet)', 'Übersicht']) {
      expect(text).toContain(t);
    }
  });

  it('Tag für Tag: Datum, Team meldet, Zeiten, Notiz mit Sprache, Sturm, Nachtrag', () => {
    for (const t of ['Montag, 30.11.2026', 'Team 1 meldet 3 Personen · 27.0 h', '7:00–17:00', 'Sprachnotiz · übersetzt aus Italienisch', 'Sturm, Böen bis 96 km/h', 'Team 1 eingeplant', 'Nachtrag', 'Arben Krasniqi fehlt (vom Team gemeldet)', '20:00–4:00 (+1)']) {
      expect(text).toContain(t);
    }
  });

  it('Seitenzahlen «Seite x von y» auf jeder Seite, Quelle MeteoSchweiz', () => {
    const seiten = Number(datei.match(/\/Type \/Pages \/Count (\d+)/)![1]);
    expect(seiten).toBeGreaterThanOrEqual(2);
    for (let i = 1; i <= seiten; i++) expect(text).toContain(`Seite ${i} von ${seiten}`);
    expect(text).toContain('Quelle MeteoSchweiz');
  });

  it('keine Beträge, nirgends «korrekt»', () => {
    expect(text).not.toMatch(/\bFr\.\s?\d|CHF|€|\bEUR\b|Rappen/);
    expect(text).not.toMatch(/korrekt/i);
  });

  it('Foto eingebettet (DCTDecode), fehlendes Foto als Platzhalter', () => {
    expect(datei).toContain('/Filter /DCTDecode');
    expect(datei.match(/\/Subtype \/Image/g)).toHaveLength(1);
    expect(text).toContain('Foto nicht geladen');
  });

  it('Namen ausblenden gilt auch im PDF', () => {
    const t = pdfText(pdfAus(roh(), { ...OPT, namenAusblenden: true }));
    for (const n of ['Marco', 'Rossi', 'Bianchi', 'Krasniqi', 'Jonas', 'Keller', 'Meier', 'Brunner']) expect(t).not.toContain(n);
    expect(t.replace(/\n/g, ' ')).toContain('Namen ausgeblendet');
  });

  it('Demo-Wetter: im PDF «Beispielwetter (Demo)», nicht «Quelle MeteoSchweiz»', () => {
    const r = roh();
    r.wetter = r.wetter.map((w) => ({ ...w, quelle: 'demo' }));
    const t = pdfText(pdfAus(r)).replace(/\n/g, ' ');
    expect(t).toContain('Beispielwetter (Demo)');
    expect(t).not.toContain('MeteoSchweiz');
    expect(pdfText(pdfAus(roh()))).toContain('Quelle MeteoSchweiz');
  });

  it('DE: Stundenlohnzettel, Komma bei Stunden', () => {
    const t = pdfText(pdfAus(roh(), { ...OPT, land: 'DE' }));
    expect(t).toContain('Stundenlohnzettel');
    expect(t).not.toContain('Regierapport');
    expect(t).toContain('27,0 h');
  });

  it('leerer Zeitraum: trotzdem ein sauberes PDF', () => {
    const leer = { ...roh(), meldungen: [], einsaetze: [], wetter: [], fotos: [], material: [], auftraege: [], regie: [], ausfaelle: [] };
    const t = pdfText(pdfAus(leer));
    expect(t).toContain('keine Meldung');
    expect(t).toContain('Für diesen Zeitraum ist kein Wetter gespeichert.');
  });
});

describe('Last: 45 Tage, 4 Teams, 180 Fotos', () => {
  it('ist schnell und bricht sauber um', () => {
    const r = roh();
    r.meldungen = []; r.fotos = []; r.wetter = [];
    const fotos = new Map<string, PdfFoto>();
    const start = new Date(2026, 9, 1, 12);
    for (let i = 0; i < 45; i++) {
      const d = new Date(start); d.setDate(d.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (d.getDay() === 0 || d.getDay() === 6) continue;
      for (const team of ['team-1', 'team-2', 'team-3']) {
        r.meldungen.push(meldung(iso, team, [zeit(`${team}a`, `Person ${team}a`, 420, 1020), zeit(`${team}b`, `Person ${team}b`, 420, 1020), zeit(`${team}c`, `Person ${team}c`, 420, 1020)], { transkript: 'Gerüst Etappe weitergeführt, Netze montiert, Bordbretter ergänzt. '.repeat(3), transkript_sprache: 'it' }));
      }
      for (let f = 0; f < 6; f++) { const pfad = `f/${iso}-${f}.jpg`; r.fotos.push({ pfad, datum: iso, zeit: `${iso}T10:0${f}:00+01:00`, quelle: 'meldung', titel: null, team_id: T1 }); fotos.set(pfad, jpeg()); }
      r.wetter.push({ datum: iso, symbol: 17, tmax: 9, tmin: 2, regen_mm: 12, boe_kmh: 80 });
    }
    const t0 = performance.now();
    const pdf = pdfAus(r, { ...OPT, heute: '2026-12-09' }, { von: '2026-10-01', bis: '2026-11-14' }, fotos);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(3000);
    const datei = latin(pdf);
    expect(datei.match(/\/Subtype \/Image/g)!.length).toBe(fotos.size);
    const seiten = Number(datei.match(/\/Type \/Pages \/Count (\d+)/)![1]);
    expect(seiten).toBeGreaterThan(20);
    expect(pdfText(pdf)).toContain(`Seite ${seiten} von ${seiten}`);
  });
});
