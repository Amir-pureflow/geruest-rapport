import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  anteilText, arbeitstagVon, meldungKurz, minutenBegrenzen, personenAusMeldung, positionenAusPersonen, rapportOhneMeldungAnlegen,
  stundenAendern, stundenLesen, summeMin, tagErlaubt, tarifText, type MeldungFuerRegie, type PersonZeile,
} from './regie_erstellen';
import { positionenAusEintraegen, summe } from './regie';
import { rund5, tarifNachCode } from './tarif';

const meldung = (x: Partial<MeldungFuerRegie> = {}): MeldungFuerRegie => ({
  id: 'm1', datum: '2026-12-03', normalfall: true, team: { id: 't2', bezeichnung: 'Team 2' }, regierapport: [],
  zeiteintrag: [
    { normal_min: 504, ueber_min: 90, mitarbeiter: { id: 'p1', name: 'Nuhi Vaiti', funktion: 'gruppe' } },
    { normal_min: 504, ueber_min: 90, mitarbeiter: { id: 'p2', name: 'Ismail Vaiti', funktion: 'mitarbeiter' } },
    { normal_min: 504, ueber_min: 0, mitarbeiter: { id: 'p3', name: 'Luan Berisha', funktion: 'monteur' } },
  ],
  ...x,
});

describe('Vorschlag aus der Meldung (Fall 1)', () => {
  it('«Team 2 war dort, 3 Leute, 28.2 h»: Leute = verschiedene Personen, Stunden = Normal + Über', () => {
    const k = meldungKurz(meldung());
    expect(k).toEqual({ team: 'Team 2', leute: 3, min: 504 * 3 + 180, ueber_min: 180 });
    expect((k.min / 60).toFixed(1)).toBe('28.2');
  });

  it('ganz übernehmen: jede Person mit ihren gemeldeten Stunden — Vorrechnung gleich wie aus der Meldung', () => {
    const p = personenAusMeldung(meldung());
    expect(p.map((z) => [z.name, z.min, z.gemeldet_min])).toEqual([['Nuhi Vaiti', 594, 594], ['Ismail Vaiti', 594, 594], ['Luan Berisha', 504, 504]]);
    const direkt = positionenAusEintraegen(meldung().zeiteintrag.map((e) => ({ normal_min: e.normal_min, ueber_min: e.ueber_min, mitarbeiter: e.mitarbeiter! })));
    expect(positionenAusPersonen(p)).toEqual(direkt);
    expect(anteilText(p)).toBe('ganz · 28.2 h');
  });

  it('nur die Überstunden: Personen ohne Überstunden stehen mit 0 da und erscheinen nicht auf dem Rapport', () => {
    const p = personenAusMeldung(meldung(), 'ueber');
    expect(p.map((z) => z.min)).toEqual([90, 90, 0]);
    const pos = positionenAusPersonen(p);
    expect(pos).toHaveLength(2);
    // 1.5 h Gruppenleiter + 1.5 h Gerüstbaumitarbeiter, Menge × Ansatz
    expect(pos[0]).toMatchObject({ tarif_code: 'gruppe', menge_hundertstel: 150, ansatz_rappen: tarifNachCode('gruppe').ansatz_rappen });
    expect(pos[0].betrag_rappen).toBe(Math.round(150 * tarifNachCode('gruppe').ansatz_rappen / 100));
    expect(pos[1]).toMatchObject({ tarif_code: 'mitarbeiter', menge_hundertstel: 150 });
    expect(anteilText(p)).toBe('3.0 von 28.2 h');
  });

  it('Teilstunden je Person: nie mehr als gemeldet, nie unter 0, Viertelstunden', () => {
    let z = personenAusMeldung(meldung())[2]; // 8.4 h gemeldet
    z = stundenAendern(z, 15);
    expect(z.min).toBe(504); // nicht über das Gemeldete
    z = stundenAendern({ ...z, min: 120 }, -15);
    expect(z.min).toBe(105);
    z = stundenAendern({ ...z, min: 10 }, -15);
    expect(z.min).toBe(0);
  });

  it('dieselbe Person zweimal in der Meldung → eine Zeile, Stunden zusammengezählt', () => {
    const m = meldung({ zeiteintrag: [
      { normal_min: 240, ueber_min: 0, mitarbeiter: { id: 'p1', name: 'A', funktion: 'monteur' } },
      { normal_min: 60, ueber_min: 30, mitarbeiter: { id: 'p1', name: 'A', funktion: 'monteur' } },
    ] });
    expect(personenAusMeldung(m)).toEqual([{ schluessel: 'p1', name: 'A', funktion: 'monteur', min: 330, gemeldet_min: 330 }]);
    expect(meldungKurz(m).leute).toBe(1);
  });
});

describe('Selbst eintragen (Fall 2)', () => {
  const zeilen: PersonZeile[] = [
    { schluessel: 'a', name: 'Chef', funktion: 'gruppe', min: 150 },
    { schluessel: 'b', name: 'Monteur', funktion: 'monteur', min: 150 },
    { schluessel: 'c', name: 'Sekretärin', funktion: 'buero', min: 60 },
  ];

  it('Funktion → Tarif, Büro fällt auf den Monteursansatz (wie jeder Regierapport)', () => {
    const pos = positionenAusPersonen(zeilen);
    expect(pos.map((p) => [p.tarif_code, p.menge_hundertstel, p.ansatz_rappen])).toEqual([
      ['gruppe', 250, tarifNachCode('gruppe').ansatz_rappen],
      ['monteur', 250, tarifNachCode('monteur').ansatz_rappen],
      ['buero', 100, tarifNachCode('monteur').ansatz_rappen],
    ]);
    expect(pos.map((p) => p.bezeichnung)).toEqual(['Chef · 2.5 h', 'Monteur · 2.5 h', 'Sekretärin · 1.0 h']);
    expect(tarifText('gruppe')).toBe('Gruppenleiter/in');
    expect(tarifText('buero')).toBe(tarifNachCode('monteur').bezeichnung);
  });

  it('Handrechnung: 2.5 h × 121.– + 2.5 h × 108.– + 1 h × 108.– = 680.50 → Total 680.50', () => {
    const ansatzG = tarifNachCode('gruppe').ansatz_rappen;
    const ansatzM = tarifNachCode('monteur').ansatz_rappen;
    const pos = positionenAusPersonen(zeilen);
    expect(summe(pos)).toBe(Math.round(250 * ansatzG / 100) + Math.round(250 * ansatzM / 100) + ansatzM);
    expect(rund5(summe(pos)) % 5).toBe(0);
    expect(summeMin(zeilen)).toBe(360);
  });

  it('24 h je Person höchstens, ohne Meldung keine Obergrenze darunter', () => {
    expect(stundenAendern({ schluessel: 'x', name: 'X', funktion: 'monteur', min: 1440 }, 15).min).toBe(1440);
    expect(minutenBegrenzen(37)).toBe(30);
    expect(minutenBegrenzen(38)).toBe(45);
    expect(minutenBegrenzen(Number.NaN)).toBe(0);
    expect(minutenBegrenzen(-60)).toBe(0);
  });

  it('getippte Stunden: «2.5», «2,25», «2:30»; Unsinn → null', () => {
    expect(stundenLesen('2.5')).toBe(150);
    expect(stundenLesen('2,25')).toBe(135);
    expect(stundenLesen('2:30')).toBe(150);
    expect(stundenLesen('8')).toBe(480);
    for (const x of ['', 'abc', '-1', '2.555', '1e3', '2:75']) expect(stundenLesen(x)).toBeNull();
  });
});

describe('Datum', () => {
  it('Tag: nicht in der Zukunft, höchstens ein Jahr zurück (wie die Datenbank)', () => {
    expect(tagErlaubt('2026-12-05', '2026-12-05')).toBe(true);
    expect(tagErlaubt('2026-12-06', '2026-12-05')).toBe(false);
    expect(tagErlaubt('2025-12-04', '2026-12-05')).toBe(true); // 366 Tage
    expect(tagErlaubt('2025-12-03', '2026-12-05')).toBe(false);
    expect(tagErlaubt('5.12.2026', '2026-12-05')).toBe(false);
  });

  it('Arbeitstag: Spalte, sonst Datum der Meldung, sonst keiner', () => {
    expect(arbeitstagVon({ arbeitstag: '2026-12-02', tagesmeldung: { datum: '2026-12-01' } })).toBe('2026-12-02');
    expect(arbeitstagVon({ arbeitstag: null, tagesmeldung: { datum: '2026-12-01' } })).toBe('2026-12-01');
    expect(arbeitstagVon({ tagesmeldung: null })).toBeNull();
  });
});

describe('Speichern ohne Meldung', () => {
  const client = (antwort: { data: unknown; error: { code?: string; message: string } | null }, mitschreiben?: (n: string, a: unknown) => void) =>
    ({ rpc: async (n: string, a: unknown) => { mitschreiben?.(n, a); return antwort; } }) as unknown as SupabaseClient;

  it('ruft regierapport_ohne_meldung mit id vom Gerät, Tag und Positionen', async () => {
    let aufruf: unknown = null;
    const pos = positionenAusPersonen([{ schluessel: 'a', name: 'A', funktion: 'monteur', min: 60 }]);
    const erg = await rapportOhneMeldungAnlegen(client({ data: 'r1', error: null }, (n, a) => { aufruf = { n, a }; }),
      { id: 'r1', baustelleId: 'b1', tag: '2026-12-03', positionen: pos, beschrieb: 'Gerüst versetzt', zusatzauftragId: null });
    expect(erg).toEqual({ id: 'r1' });
    expect(aufruf).toEqual({ n: 'regierapport_ohne_meldung', a: { p_id: 'r1', p_baustelle: 'b1', p_arbeitstag: '2026-12-03', p_positionen: pos, p_beschrieb: 'Gerüst versetzt', p_zusatzauftrag: null } });
  });

  it('Fehler der Datenbank kommen lesbar zurück; fehlt 0071, sagt es das', async () => {
    const opts = { id: 'r1', baustelleId: 'b1', tag: '2026-12-03', positionen: [], beschrieb: null, zusatzauftragId: null };
    expect(await rapportOhneMeldungAnlegen(client({ data: null, error: { code: '42501', message: 'Einen Regierapport erstellt nur das Büro.' } }), opts))
      .toEqual({ fehler: 'Einen Regierapport erstellt nur das Büro.' });
    expect(await rapportOhneMeldungAnlegen(client({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }), opts))
      .toEqual({ fehler: 'Diese Funktion ist noch nicht eingerichtet (Migration 0071).' });
  });
});

describe('Doppelte Verrechnung und Fehlertexte', () => {
  it('warnt bei bestehendem Rapport der Meldung und bei Büro-Rapporten mit denselben Leuten — ohne zu verbieten', async () => {
    const { doppeltePruefen } = await import('./regie_erstellen');
    const zeilen: PersonZeile[] = [
      { schluessel: 'p1', name: 'Nuhi Vaiti', funktion: 'gruppe', min: 60 },
      { schluessel: 'x9', name: 'Neu Person', funktion: 'monteur', min: 60 },
    ];
    const mitRapport = meldung({ regierapport: [{ id: 'r1', nummer: 'RR-1', status: 'entwurf' }] });
    const w = doppeltePruefen(zeilen, [mitRapport], [{ id: 'r2', nummer: 'RR-2', status: 'versendet', positionen: [{ bezeichnung: 'Neu Person · 2.0 h' }, { bezeichnung: 'Andere · 1.0 h' }] }]);
    expect(w).toEqual([
      { id: 'r1', nummer: 'RR-1', status: 'entwurf', gleiche: ['Nuhi Vaiti'] },
      { id: 'r2', nummer: 'RR-2', status: 'versendet', gleiche: ['Neu Person'] },
    ]);
    // Meldung ohne Rapport, keine Büro-Rapporte → nichts zu warnen
    expect(doppeltePruefen(zeilen, [meldung()], [])).toEqual([]);
  });

  it('Netzfehler auf Deutsch, andere Fehler unverändert', async () => {
    const { regieFehlerText } = await import('./regie_erstellen');
    expect(regieFehlerText('AbortError: Failed to fetch (kein Netz)')).toMatch(/^Keine Verbindung zum Server/);
    expect(regieFehlerText('TypeError: Failed to fetch')).toMatch(/^Keine Verbindung/);
    expect(regieFehlerText('Einen Regierapport erstellt nur das Büro.')).toBe('Einen Regierapport erstellt nur das Büro.');
  });
});
