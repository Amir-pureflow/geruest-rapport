import { describe, expect, it } from 'vitest';
import { bisGrenze, bisVorschlag, isoWochentag, plusMonate, regelFehler, regelText, serienTage, tageZwischen, tagText, vorschau, vorschauText, type SerienRegel } from './serie';

// Die Rechnung muss in der Zeitzone der Firmen stimmen (Sommerzeit Ende März / Ende Oktober)
(globalThis as unknown as { process: { env: Record<string, string> } }).process.env.TZ = 'Europe/Zurich';

const regel = (r: Partial<SerienRegel>): SerienRegel => ({ wochentage: [5], intervall: 1, von: '2026-12-11', bis: '2027-02-05', ...r });

describe('serienTage', () => {
  it('jeden Freitag vom 11.12. bis 5.2. = 9 Einsätze (Beispiel aus dem Auftrag)', () => {
    const t = serienTage(regel({}));
    expect(t).toHaveLength(9);
    expect(t[0]).toBe('2026-12-11');
    expect(t[8]).toBe('2027-02-05');
    expect(t.every((d) => isoWochentag(d) === 5)).toBe(true);
  });

  it('beginnt der Zeitraum nach dem Wochentag, kommt der erste Tag erst in der nächsten Woche', () => {
    expect(serienTage(regel({ von: '2026-12-12', bis: '2026-12-31' }))).toEqual(['2026-12-18', '2026-12-25']);
  });

  it('mehrere Wochentage, aufsteigend', () => {
    expect(serienTage(regel({ wochentage: [3, 1], von: '2026-12-07', bis: '2026-12-16' }))).toEqual(['2026-12-07', '2026-12-09', '2026-12-14', '2026-12-16']);
  });

  it('alle 2 Wochen zählt ab der Woche des ersten Tages', () => {
    // von = Mi 9.12. → Woche 0 = 7.–13.12.; Montag 7.12. liegt vor «von», also erst Mo 21.12., dann 4.1.
    expect(serienTage(regel({ wochentage: [1, 5], intervall: 2, von: '2026-12-09', bis: '2027-01-10' })))
      .toEqual(['2026-12-11', '2026-12-21', '2026-12-25', '2027-01-04', '2027-01-08']);
  });

  it('alle 2 Wochen über den Jahreswechsel (KW 53 spielt keine Rolle)', () => {
    const t = serienTage(regel({ wochentage: [4], intervall: 2, von: '2026-12-24', bis: '2027-02-28' }));
    expect(t).toEqual(['2026-12-24', '2027-01-07', '2027-01-21', '2027-02-04', '2027-02-18']);
    for (let i = 1; i < t.length; i++) expect(tageZwischen(t[i - 1], t[i])).toBe(14);
  });

  it('Sommerzeit Ende März: kein Tag verrutscht', () => {
    const t = serienTage(regel({ wochentage: [6, 7, 1], von: '2027-03-20', bis: '2027-04-05' }));
    expect(t).toEqual(['2027-03-20', '2027-03-21', '2027-03-22', '2027-03-27', '2027-03-28', '2027-03-29', '2027-04-03', '2027-04-04', '2027-04-05']);
  });

  it('Winterzeit Ende Oktober: kein Tag doppelt, keiner fehlt', () => {
    const t = serienTage(regel({ wochentage: [1, 2, 3, 4, 5, 6, 7], von: '2027-10-29', bis: '2027-11-02' }));
    expect(t).toEqual(['2027-10-29', '2027-10-30', '2027-10-31', '2027-11-01', '2027-11-02']);
  });

  it('Monatsende: der 31. und der 1. liegen direkt nacheinander', () => {
    expect(serienTage(regel({ wochentage: [7, 1], von: '2027-01-31', bis: '2027-02-01' }))).toEqual(['2027-01-31', '2027-02-01']);
    expect(serienTage(regel({ wochentage: [1, 2, 3, 4, 5, 6, 7], von: '2028-02-28', bis: '2028-03-01' }))).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });

  it('leer bei ungültiger Regel', () => {
    expect(serienTage(regel({ wochentage: [] }))).toEqual([]);
    expect(serienTage(regel({ bis: '2026-12-01' }))).toEqual([]);
  });
});

describe('Grenzen', () => {
  it('plusMonate wie Postgres: Monatsende wird abgeschnitten', () => {
    expect(plusMonate('2027-01-31', 1)).toBe('2027-02-28');
    expect(plusMonate('2028-01-31', 1)).toBe('2028-02-29');
    expect(plusMonate('2028-02-29', 12)).toBe('2029-02-28');
    expect(plusMonate('2026-12-11', 12)).toBe('2027-12-11');
    expect(plusMonate('2026-03-31', 6)).toBe('2026-09-30');
  });

  it('Enddatum Pflicht, höchstens 12 Monate, nicht in der Vergangenheit', () => {
    const heute = '2026-12-04';
    expect(regelFehler(regel({}), heute)).toBeNull();
    expect(regelFehler(regel({ bis: '' }), heute)).toMatch(/Enddatum fehlt/);
    expect(regelFehler(regel({ bis: bisGrenze('2026-12-11') }), heute)).toBeNull();
    expect(regelFehler(regel({ bis: '2027-12-12' }), heute)).toMatch(/12 Monate.*11\.12\.2027/);
    expect(regelFehler(regel({ von: '2026-12-03' }), heute)).toMatch(/frühestens heute/);
    expect(regelFehler(regel({ wochentage: [] }), heute)).toMatch(/Wochentag/);
    expect(regelFehler(regel({ von: '2026-12-07', bis: '2026-12-10' }), heute)).toMatch(/kein Tag/);
    expect(regelFehler(regel({ bis: '2026-12-10' }), heute)).toMatch(/vor dem ersten Tag/);
  });

  it('Vorschlag fürs Enddatum: Sonntag acht Wochen später', () => {
    expect(bisVorschlag('2026-12-11')).toBe('2027-02-07');
    expect(serienTage(regel({ bis: bisVorschlag('2026-12-11') }))).toHaveLength(9);
  });
});

describe('Vorschau', () => {
  it('Feiertage und Wochenende werden angesagt, nicht weggelassen', () => {
    const v = vorschau(regel({ wochentage: [5, 6], von: '2026-12-25', bis: '2027-01-02' }), (d) => (d === '2027-01-01' ? ['Bahnhof Bern'] : []));
    expect(v.map((t) => t.datum)).toEqual(['2026-12-25', '2026-12-26', '2027-01-01', '2027-01-02']);
    expect(v[0]).toMatchObject({ feiertag: 'Weihnachten', wochenende: false, belegt: [] });
    expect(v[1]).toMatchObject({ feiertag: 'Stephanstag', wochenende: true });
    expect(v[2]).toMatchObject({ feiertag: 'Neujahr', belegt: ['Bahnhof Bern'] });
    expect(v[3]).toMatchObject({ feiertag: 'Berchtoldstag', wochenende: true });
  });

  it('Ostern wird berechnet (Karfreitag, Ostermontag 2027)', () => {
    const v = vorschau(regel({ wochentage: [1, 5], von: '2027-03-22', bis: '2027-03-29' }));
    expect(v.map((t) => [t.datum, t.feiertag])).toEqual([['2027-03-22', null], ['2027-03-26', 'Karfreitag'], ['2027-03-29', 'Ostermontag']]);
  });

  it('Text: kurz bei wenigen Tagen, sonst die ersten drei und der letzte', () => {
    expect(vorschauText(serienTage(regel({})))).toBe('ergibt 9 Einsätze: Fr 11.12., Fr 18.12., Fr 25.12., …, Fr 05.02.');
    expect(vorschauText(['2026-12-11'])).toBe('ergibt 1 Einsatz: Fr 11.12.');
    expect(vorschauText(['2026-12-11', '2026-12-18'])).toBe('ergibt 2 Einsätze: Fr 11.12., Fr 18.12.');
    expect(vorschauText([])).toBe('ergibt keinen Einsatz');
    expect(tagText('2027-03-01')).toBe('Mo 01.03.');
  });

  it('Regel in Worten', () => {
    expect(regelText({ wochentage: [5], intervall: 1, bis: '2027-02-05' })).toBe('jeden Freitag bis 05.02.2027');
    expect(regelText({ wochentage: [5], intervall: 2, bis: '2027-02-05' })).toBe('jeden zweiten Freitag bis 05.02.2027');
    expect(regelText({ wochentage: [3, 1], intervall: 2, bis: '2027-02-05' })).toBe('alle 2 Wochen Mo, Mi bis 05.02.2027');
    expect(regelText({ wochentage: [1, 3, 5], intervall: 1, bis: '' })).toBe('jede Woche Mo, Mi, Fr');
  });
});
