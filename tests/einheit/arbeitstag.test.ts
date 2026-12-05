/**
 * Arbeitstag auf PDF und Kundenlink (T-31, Migration 0071): Spalte `regierapport.arbeitstag` vor dem Datum der Meldung.
 * Ein Regierapport ohne Meldung («vom Büro erfasst») muss trotzdem «Arbeiten ausgeführt am …» tragen — mit dem echten
 * Baustein `rapportPdfErzeugen` und einer nachgebauten Datenbank (Zeichnen ersetzt, tests/ersatz/pdf-lib.ts).
 */
import { describe, expect, it } from 'vitest';
import { rapportPdfErzeugen } from '../../supabase/functions/_shared/rapport_pdf';
import { arbeitstagLaden, arbeitstagWaehlen } from '../../supabase/functions/_shared/arbeitstag';
import { protokoll } from '../ersatz/pdf-lib';

type Antwort = { data: unknown; error: unknown };

/** Nachgebaute Datenbank: Kopf des Rapports, die Spalte `arbeitstag` (oder Fehler, wenn 0071 fehlt), sonst leer. */
function attrappe(o: { tagesmeldung: { datum: string; client_uuid: string } | null; arbeitstag: Antwort }) {
  const kopf = {
    id: 'r1', status: 'entwurf', versendet_am: null, nummer: 'RR-2026-0040', betrag_rappen: 68050, beschrieb: 'Gerüst an der Westfassade versetzt.',
    erstellt_am: '2026-12-05T08:00:00Z', link_token: 't', tagesmeldung_id: o.tagesmeldung ? 'm1' : null,
    firma: { name: 'Testbau A AG' }, baustelle: { bezeichnung: 'Baustelle A', konto_nr: '900001', strasse: null, plz: null, ort: null, kunde: null },
    tagesmeldung: o.tagesmeldung,
  };
  const abfrage = (tabelle: string) => {
    let ergebnis: Antwort = { data: [], error: null };
    const q: Record<string, unknown> = {};
    const kette = () => q;
    Object.assign(q, {
      select: (f: string) => {
        if (tabelle !== 'regierapport') ergebnis = { data: [], error: null };
        else if (f.includes('nummer')) ergebnis = { data: kopf, error: null };
        else if (f.trim() === 'arbeitstag') ergebnis = o.arbeitstag;
        else ergebnis = { data: { status: 'entwurf', bestaetigt_am: null, unterschrieben_von: null, unterschrift_pfad: null, versendet_von: null }, error: null };
        return q;
      },
      eq: kette, or: kette, order: kette, limit: kette,
      update: () => { ergebnis = { data: null, error: null }; return q; },
      single: async () => ergebnis,
      maybeSingle: async () => ergebnis,
      then: (ok: (v: unknown) => unknown, nein?: (e: unknown) => unknown) => Promise.resolve(ergebnis).then(ok, nein),
    });
    return q;
  };
  const supa = { from: abfrage, storage: { from: () => ({ download: async () => ({ data: null }), upload: async () => ({ error: null }) }) } };
  return supa as unknown as Parameters<typeof rapportPdfErzeugen>[0];
}
const zeile = () => protokoll.map((p) => p.text).find((t) => t.startsWith('Arbeiten ausgeführt am')) ?? null;

describe('Arbeitstag wählen (Server)', () => {
  it('Spalte vor Meldung, nur echte Daten', () => {
    expect(arbeitstagWaehlen('2026-12-03', '2026-12-01')).toBe('2026-12-03');
    expect(arbeitstagWaehlen(null, '2026-12-01')).toBe('2026-12-01');
    expect(arbeitstagWaehlen(undefined, undefined)).toBeNull();
    expect(arbeitstagWaehlen('Unsinn', '2026-12-01')).toBe('2026-12-01');
  });

  it('Spalte fehlt (0071 nicht eingespielt) → null, kein Fehler', async () => {
    expect(await arbeitstagLaden(attrappe({ tagesmeldung: null, arbeitstag: { data: null, error: { code: '42703', message: 'column regierapport.arbeitstag does not exist' } } }), 'r1')).toBeNull();
  });
});

describe('PDF: «Arbeiten ausgeführt am …»', () => {
  it('ohne Meldung (vom Büro erfasst): Tag aus der Spalte', async () => {
    protokoll.length = 0;
    await rapportPdfErzeugen(attrappe({ tagesmeldung: null, arbeitstag: { data: { arbeitstag: '2026-12-03' }, error: null } }), 'r1', {});
    expect(zeile()).toBe('Arbeiten ausgeführt am 03.12.2026');
    // «vom Büro erfasst» ist intern — nicht auf dem Kunden-PDF
    expect(protokoll.some((p) => /Büro erfasst/i.test(p.text))).toBe(false);
  });

  it('mit Meldung und ohne 0071: wie bisher das Datum der Meldung', async () => {
    protokoll.length = 0;
    await rapportPdfErzeugen(attrappe({ tagesmeldung: { datum: '2026-12-01', client_uuid: 'u1' }, arbeitstag: { data: null, error: { code: '42703', message: 'x' } } }), 'r1', {});
    expect(zeile()).toBe('Arbeiten ausgeführt am 01.12.2026');
  });

  it('alter Rapport ohne Meldung und ohne Tag: keine Zeile — es wird kein Tag behauptet', async () => {
    protokoll.length = 0;
    await rapportPdfErzeugen(attrappe({ tagesmeldung: null, arbeitstag: { data: { arbeitstag: null }, error: null } }), 'r1', {});
    expect(zeile()).toBeNull();
  });
});
