/**
 * Deutschland-Fassung (T-54), Einwände E-47/E-49/E-50 — Prüfungen am Quelltext, weil es hier kein Deno gibt:
 *  - jeder Freitext und Name (Transkript, Kommentar, Notiz, Hinweis, Beschrieb, Bezeichnung, Kunde, Name, Adresse …)
 *    auf allen Seiten steht in `<Daten>` bzw. einem markierten Element — der Übersetzer lässt ihn bei DE stehen;
 *  - PDF und Mail schicken keine Kundendaten mehr durch landText;
 *  - der Kundenlink bekommt das Land auch bei 410/409.
 */
import ts from 'typescript';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BLEIBT_SELEKTOR, DATEN_SELEKTOR } from './uebersetzer';
import { ungeschuetzt } from './daten_pruefung';
import { landSetzen, landText } from './land';
import { Daten } from '../ui/Daten';
import uebersetzerQ from './uebersetzer.ts?raw';
import landQ from './land.ts?raw';
import pdfQ from '../../supabase/functions/_shared/rapport_pdf.ts?raw';
import sendenQ from '../../supabase/functions/regierapport-senden/index.ts?raw';
import bestaetigungFnQ from '../../supabase/functions/bestaetigung/index.ts?raw';
import bestaetigungQ from '../seiten/Bestaetigung.tsx?raw';

// Quelltext über Vites «?raw» (in src gibt es keine Node-Typen für fs)
const QUELLEN: Record<string, string> = {
  'src/lib/uebersetzer.ts': uebersetzerQ,
  'src/lib/land.ts': landQ,
  'src/seiten/Bestaetigung.tsx': bestaetigungQ,
  'supabase/functions/_shared/rapport_pdf.ts': pdfQ,
  'supabase/functions/regierapport-senden/index.ts': sendenQ,
  'supabase/functions/bestaetigung/index.ts': bestaetigungFnQ,
};
const lies = (p: string): string => QUELLEN[p];
/** Alle Seiten und Bausteine */
const ALLE = import.meta.glob<string>(['../**/*.tsx', '!../**/*.test.tsx'], { query: '?raw', import: 'default', eager: true });

describe('Browser: Freitexte und Namen bleiben stehen (E-47, E-50)', () => {
  it('der Übersetzer der Deutschland-Fassung überspringt data-daten; die Sprachen bleiben wie bisher', () => {
    expect(DATEN_SELEKTOR).toContain('[data-daten]');
    expect(DATEN_SELEKTOR).toContain('[data-bleibt-deutsch]');
    expect(BLEIBT_SELEKTOR).toBe('[data-bleibt-deutsch]');
    expect(lies('src/lib/uebersetzer.ts').match(/closest\(ausnahmen\)/g)?.length).toBe(2);
    expect(lies('src/lib/land.ts')).toMatch(/'de',\s*DATEN_SELEKTOR,/);
  });

  it('alle Seiten: kein Freitext / Name ausserhalb von <Daten> (Prüfung über den Syntaxbaum, nicht über Variablennamen)', () => {
    expect(Object.keys(ALLE).length).toBeGreaterThan(40);
    const offen = Object.entries(ALLE).flatMap(([datei, q]) => ungeschuetzt(ts, datei, q).map((f) => `${datei}:${f.zeile} ${f.text}`));
    expect(offen).toEqual([]);
  });

  it('die Prüfung findet ungeschützte Stellen wirklich (auch Varianten, die der Skeptiker nannte)', () => {
    const q = `export function X({ rf, l, a, m, t, p, kunde }: any) {
      return <div>
        <p>«{rf.kommentar}»</p>
        {l.detail?.kommentar && <p>{l.detail.kommentar}</p>}
        <p>{a.transkript}</p><p>{m.notiz}</p><p>{t.hinweis}</p><p>{p.baustelle?.bezeichnung ?? 'Baustelle'}</p>
        <p>{kunde}</p><p>{p.name.split(' ')[0]}</p><p>{[a.strasse, a.ort].join(', ')}</p>
        <p>{formatChf(summe(p.kunde))}</p><p>{SPRACHE[a.transkript_sprache]}</p><p>{hinweis}</p>
        <Daten>{a.notiz}</Daten><p data-daten="">{a.transkript}</p><p data-bleibt-deutsch>{a.nachricht}</p>
      </div>;
    }`;
    const f = ungeschuetzt(ts, 'x.tsx', q).map((x) => x.text);
    expect(f).toEqual(['{rf.kommentar}', '{l.detail.kommentar}', '{a.transkript}', '{m.notiz}', '{t.hinweis}', "{p.baustelle?.bezeichnung ?? 'Baustelle'}", '{kunde}', "{p.name.split(' ')[0]}", "{[a.strasse, a.ort].join(', ')}"]);
  });

  it('<Daten>: bei CH nur der Inhalt (kein zusätzliches Element), bei DE ein span mit data-daten', () => {
    landSetzen('CH');
    expect(renderToStaticMarkup(createElement('p', null, createElement(Daten, null, 'Theater Regie GmbH')))).toBe('<p>Theater Regie GmbH</p>');
    landSetzen('DE');
    expect(renderToStaticMarkup(createElement('p', null, createElement(Daten, null, 'Theater Regie GmbH')))).toBe('<p><span data-daten="">Theater Regie GmbH</span></p>');
    landSetzen('CH');
  });

  it('die drei Beispiele des Skeptikers: Datum, Uhrzeit, Firmenname werden nie zu Beträgen/Begriffen', () => {
    expect(landText('Fr. 12.30 Uhr', 'DE')).toBe('Fr. 12.30 Uhr');
    expect(landText('Theater Regie GmbH', 'DE')).toBe('Theater Regie GmbH');
    // «Regie» allein ist in einem Satz ein gewöhnliches Wort der Oberfläche — darum steht jeder Freitext in <Daten>
    // (Prüfung oben über alle Seiten); das Datum bleibt aber in jedem Fall ein Datum
    expect(landText('Die Regie am Fr. 4.12. stimmt nicht', 'DE')).toBe('Die Stundenlohnarbeiten am Fr. 4.12. stimmt nicht');
    expect(renderToStaticMarkup(createElement('p', null, '«', createElement(Daten, null, 'Die Regie am Fr. 4.12. stimmt nicht'), '»'))).toBe('<p>«Die Regie am Fr. 4.12. stimmt nicht»</p>');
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
