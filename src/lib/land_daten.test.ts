/**
 * Deutschland-Fassung (T-54), Einwände E-47/E-49 — Prüfungen am Quelltext, weil es hier kein DOM und kein Deno gibt:
 *  - Daten (Baustellen-, Kundennamen, Beschrieb, Kommentar) stehen im Browser in `translate="no"` und werden vom
 *    Übersetzer übersprungen;
 *  - PDF und Mail schicken keine Kundendaten mehr durch landText;
 *  - der Kundenlink bekommt das Land auch bei 410/409.
 */
import { describe, expect, it } from 'vitest';
import { DATEN_SELEKTOR } from './uebersetzer';
import uebersetzerQ from './uebersetzer.ts?raw';
import regieListeQ from '../seiten/RegieListe.tsx?raw';
import regieDetailQ from '../seiten/RegieDetail.tsx?raw';
import bestaetigungQ from '../seiten/Bestaetigung.tsx?raw';
import auswertungQ from '../seiten/Auswertung.tsx?raw';
import pdfQ from '../../supabase/functions/_shared/rapport_pdf.ts?raw';
import sendenQ from '../../supabase/functions/regierapport-senden/index.ts?raw';
import bestaetigungFnQ from '../../supabase/functions/bestaetigung/index.ts?raw';

// Quelltext über Vites «?raw» (in src gibt es keine Node-Typen für fs)
const QUELLEN: Record<string, string> = {
  'src/lib/uebersetzer.ts': uebersetzerQ,
  'src/seiten/RegieListe.tsx': regieListeQ,
  'src/seiten/RegieDetail.tsx': regieDetailQ,
  'src/seiten/Bestaetigung.tsx': bestaetigungQ,
  'src/seiten/Auswertung.tsx': auswertungQ,
  'supabase/functions/_shared/rapport_pdf.ts': pdfQ,
  'supabase/functions/regierapport-senden/index.ts': sendenQ,
  'supabase/functions/bestaetigung/index.ts': bestaetigungFnQ,
};
const lies = (p: string): string => QUELLEN[p];

describe('Browser: Daten bleiben stehen (E-47)', () => {
  it('der Übersetzer überspringt translate="no", data-daten und data-bleibt-deutsch', () => {
    expect(DATEN_SELEKTOR).toContain('[translate="no"]');
    expect(DATEN_SELEKTOR).toContain('[data-daten]');
    expect(DATEN_SELEKTOR).toContain('[data-bleibt-deutsch]');
    const u = lies('src/lib/uebersetzer.ts');
    expect(u.match(/closest\(DATEN_SELEKTOR\)/g)?.length).toBe(2);
  });

  it.each([
    ['src/seiten/RegieListe.tsx', ['{z.baustelle?.bezeichnung', '{r.kommentar}']],
    ['src/seiten/RegieDetail.tsx', ['{rapport.baustelle?.bezeichnung', '{rf.detail.kommentar}', '{m.transkript}']],
    ['src/seiten/Bestaetigung.tsx', ['{daten.bezeichnung', '{daten.beschrieb}']],
    ['src/seiten/Auswertung.tsx', ['{z.bezeichnung}', '{k.kunde}']],
  ] as const)('%s: Namen und Freitext in translate="no"', (datei, stellen) => {
    const zeilen = lies(datei).split('\n');
    for (const s of stellen) {
      // Jede Stelle, an der der Wert als Text auf der Seite landet (nicht `${…}` in Code, nicht `title={…}`): das
      // Element auf derselben oder der Zeile davor trägt translate="no"
      const nackt = s.slice(1);
      const treffer = zeilen
        .map((z, i) => ({ z, i }))
        .filter(({ z }) => z.split(s).length > 1 && z.split(s).slice(0, -1).some((vor) => !/[$=]$/.test(vor)));
      expect(treffer.length, s).toBeGreaterThan(0);
      for (const { z, i } of treffer) {
        expect(z.includes('translate="no"') || zeilen[i - 1].includes('translate="no"'), `${datei}:${i + 1} ${nackt}`).toBe(true);
      }
    }
  });
});

describe('PDF und Mail: nur Vorlagentext durch landText (E-47)', () => {
  it('PDF: t() schreibt Text unverändert, Begriffe kommen aus land.ts', () => {
    const q = lies('supabase/functions/_shared/rapport_pdf.ts');
    expect(q).toContain('const s = sicher(text);');
    expect(q).not.toMatch(/sicher\(landText\(/);
    expect(q).not.toMatch(/t\(`Regierapport /);
  });

  it('Mail: Baustelle, Konto, Name, Beschrieb, Fusszeile gehen als Platzhalter durch', () => {
    const q = lies('supabase/functions/regierapport-senden/index.ts');
    expect(q).toContain('landVorlage(land)');
    expect(q).not.toMatch(/\$\{h\(bez\)\}|\$\{h\(knr\)\}|\$\{h\(fuss\)\}/);
    expect(q).not.toMatch(/auf \$\{bez\}|für \$\{bez\}/);
    expect(q).toContain('D(h(r.beschrieb)');
    expect(q).toContain("D(r.beschrieb)");
    expect(q.match(/subject: L\(betreffL\)/g)?.length).toBe(2);
  });
});

describe('Kundenlink: Land auch bei Fehlern (E-49)', () => {
  it('bestaetigung: jede 409/410-Antwort trägt das Land', () => {
    const q = lies('supabase/functions/bestaetigung/index.ts');
    const fehler = q.split('\n').filter((z) => /antwort\(4(09|10),/.test(z));
    expect(fehler.length).toBe(4);
    for (const z of fehler) expect(z).toMatch(/\bland\b/);
  });

  it('Bestaetigung.tsx stellt das Land nur aus der Antwort um, nie blind', () => {
    const q = lies('src/seiten/Bestaetigung.tsx');
    expect(q).not.toContain('landSetzen(j.land)');
    expect(q.match(/landAusAntwort\(/g)?.length).toBe(2);
  });
});
