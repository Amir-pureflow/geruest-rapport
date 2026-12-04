import { describe, expect, it } from 'vitest';
import { imTermin, istZeitraum, letzterTag, terminFehler, terminKurz, terminText } from './termin';

describe('terminText (T-25)', () => {
  it('ein Tag wie bisher mit Wochentag und Jahr', () => {
    expect(terminText('2026-12-07')).toBe('Mo 7.12.2026');
    expect(terminText('2026-12-07', null)).toBe('Mo 7.12.2026');
  });
  it('Zeitraum im selben Jahr: Jahr nur am Schluss', () => {
    expect(terminText('2026-12-07', '2026-12-11')).toBe('Mo 7.12. – Fr 11.12.2026');
  });
  it('über den Jahreswechsel beide mit Jahr', () => {
    expect(terminText('2026-12-28', '2027-01-08')).toBe('Mo 28.12.2026 – Fr 8.1.2027');
  });
  it('bis gleich oder vor von → ein Tag', () => {
    expect(terminText('2026-12-07', '2026-12-07')).toBe('Mo 7.12.2026');
    expect(terminText('2026-12-07', '2026-12-01')).toBe('Mo 7.12.2026');
  });
  it('ohne ersten Tag oder ungültig → leer', () => {
    expect(terminText(null, '2026-12-11')).toBe('');
    expect(terminText('')).toBe('');
    expect(terminText('2026-02-30')).toBe('');
  });
  it('nimmt auch Zeitstempel (nur der Tag zählt)', () => {
    expect(terminText('2026-12-07T00:00:00', '2026-12-08T00:00:00')).toBe('Mo 7.12. – Di 8.12.2026');
  });
});

describe('terminKurz, letzterTag, imTermin, istZeitraum', () => {
  it('kurz', () => {
    expect(terminKurz('2026-12-07')).toBe('7.12.');
    expect(terminKurz('2026-12-07', '2026-12-11')).toBe('7.12.–11.12.');
    expect(terminKurz(null)).toBe('');
  });
  it('letzter Tag', () => {
    expect(letzterTag('2026-12-07', '2026-12-11')).toBe('2026-12-11');
    expect(letzterTag('2026-12-07', null)).toBe('2026-12-07');
    expect(letzterTag(null, '2026-12-11')).toBeNull();
  });
  it('im Termin', () => {
    expect(imTermin('2026-12-09', '2026-12-07', '2026-12-11')).toBe(true);
    expect(imTermin('2026-12-11', '2026-12-07', '2026-12-11')).toBe(true);
    expect(imTermin('2026-12-12', '2026-12-07', '2026-12-11')).toBe(false);
    expect(imTermin('2026-12-07', '2026-12-07')).toBe(true);
    expect(imTermin('2026-12-08', '2026-12-07')).toBe(false);
    expect(imTermin('2026-12-08', null)).toBe(false);
  });
  it('ist Zeitraum', () => {
    expect(istZeitraum('2026-12-07', '2026-12-08')).toBe(true);
    expect(istZeitraum('2026-12-07', '2026-12-07')).toBe(false);
    expect(istZeitraum('2026-12-07', null)).toBe(false);
  });
});

describe('terminFehler', () => {
  it('bis leer ist erlaubt', () => expect(terminFehler('2026-12-07', '')).toBeNull());
  it('bis ohne von', () => expect(terminFehler('', '2026-12-07')).toMatch(/ersten Tag/));
  it('bis vor von', () => expect(terminFehler('2026-12-07', '2026-12-06')).toMatch(/vor dem ersten/));
  it('bis gleich von ist erlaubt (= ein Tag)', () => expect(terminFehler('2026-12-07', '2026-12-07')).toBeNull());
});
