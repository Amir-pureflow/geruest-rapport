import { describe, it, expect } from 'vitest';
import { feiertag, feiertageBern, istArbeitstag, ostersonntag } from './feiertage';
import { iso } from './datum';

describe('ostersonntag', () => {
  it('bekannte Jahre', () => {
    expect(iso(ostersonntag(2026))).toBe('2026-04-05');
    expect(iso(ostersonntag(2027))).toBe('2027-03-28');
    expect(iso(ostersonntag(2028))).toBe('2028-04-16');
    expect(iso(ostersonntag(2019))).toBe('2019-04-21');
  });
});

describe('feiertageBern', () => {
  it('2026: neun Tage, bewegliche aus Ostern', () => {
    const m = feiertageBern(2026);
    expect(m.size).toBe(9);
    expect(m.get('2026-04-03')).toBe('Karfreitag');
    expect(m.get('2026-04-06')).toBe('Ostermontag');
    expect(m.get('2026-05-14')).toBe('Auffahrt');
    expect(m.get('2026-05-25')).toBe('Pfingstmontag');
    expect(m.get('2026-08-01')).toBe('Bundesfeier');
    expect(m.get('2026-12-25')).toBe('Weihnachten');
    expect(m.get('2026-12-26')).toBe('Stephanstag');
  });
  it('2027: Neujahr und Berchtoldstag, Karfreitag im März', () => {
    expect(feiertag('2027-01-01')).toBe('Neujahr');
    expect(feiertag('2027-01-02')).toBe('Berchtoldstag');
    expect(feiertag('2027-03-26')).toBe('Karfreitag');
    expect(feiertag('2027-05-06')).toBe('Auffahrt');
  });
  it('gewöhnlicher Tag: null', () => expect(feiertag('2026-10-27')).toBeNull());
});

describe('istArbeitstag', () => {
  it('Werktag ja, Wochenende und Feiertag nein', () => {
    expect(istArbeitstag('2026-10-27')).toBe(true);
    expect(istArbeitstag('2026-10-31')).toBe(false); // Samstag
    expect(istArbeitstag('2026-12-25')).toBe(false); // Weihnachten, Freitag
    expect(istArbeitstag('2026-12-28')).toBe(true);
  });
});

// T-2: mehrere Jahre gegen feste Kalenderdaten (bewusst ausgeschrieben, nicht aus Ostern nachgerechnet).
const ERWARTET: Record<number, Record<string, string>> = {
  2026: {
    '2026-01-01': 'Neujahr',
    '2026-01-02': 'Berchtoldstag',
    '2026-04-03': 'Karfreitag',
    '2026-04-06': 'Ostermontag',
    '2026-05-14': 'Auffahrt',
    '2026-05-25': 'Pfingstmontag',
    '2026-08-01': 'Bundesfeier',
    '2026-12-25': 'Weihnachten',
    '2026-12-26': 'Stephanstag',
  },
  2027: {
    '2027-01-01': 'Neujahr',
    '2027-01-02': 'Berchtoldstag',
    '2027-03-26': 'Karfreitag',
    '2027-03-29': 'Ostermontag',
    '2027-05-06': 'Auffahrt',
    '2027-05-17': 'Pfingstmontag',
    '2027-08-01': 'Bundesfeier',
    '2027-12-25': 'Weihnachten',
    '2027-12-26': 'Stephanstag',
  },
  2028: {
    '2028-01-01': 'Neujahr',
    '2028-01-02': 'Berchtoldstag',
    '2028-04-14': 'Karfreitag',
    '2028-04-17': 'Ostermontag',
    '2028-05-25': 'Auffahrt',
    '2028-06-05': 'Pfingstmontag',
    '2028-08-01': 'Bundesfeier',
    '2028-12-25': 'Weihnachten',
    '2028-12-26': 'Stephanstag',
  },
  2029: {
    '2029-01-01': 'Neujahr',
    '2029-01-02': 'Berchtoldstag',
    '2029-03-30': 'Karfreitag',
    '2029-04-02': 'Ostermontag',
    '2029-05-10': 'Auffahrt',
    '2029-05-21': 'Pfingstmontag',
    '2029-08-01': 'Bundesfeier',
    '2029-12-25': 'Weihnachten',
    '2029-12-26': 'Stephanstag',
  },
  2030: {
    '2030-01-01': 'Neujahr',
    '2030-01-02': 'Berchtoldstag',
    '2030-04-19': 'Karfreitag',
    '2030-04-22': 'Ostermontag',
    '2030-05-30': 'Auffahrt',
    '2030-06-10': 'Pfingstmontag',
    '2030-08-01': 'Bundesfeier',
    '2030-12-25': 'Weihnachten',
    '2030-12-26': 'Stephanstag',
  },
};

const OSTERN: [number, string][] = [
  [2026, '2026-04-05'],
  [2027, '2027-03-28'],
  [2028, '2028-04-16'],
  [2029, '2029-04-01'],
  [2030, '2030-04-21'],
];

describe('Feiertage Bern 2026–2030', () => {
  it.each(OSTERN)('Ostersonntag %i = %s', (jahr, datum) => {
    expect(iso(ostersonntag(jahr))).toBe(datum);
  });

  it.each(Object.keys(ERWARTET).map(Number))('%i: genau die neun Berner Feiertage', (jahr) => {
    expect(Object.fromEntries(feiertageBern(jahr))).toEqual(ERWARTET[jahr]);
  });

  it.each(Object.values(ERWARTET).flatMap((m) => Object.entries(m)))('feiertag(%s) = %s', (datum, name) => {
    expect(feiertag(datum)).toBe(name);
  });

  it('Tage neben den beweglichen Feiertagen sind keine Feiertage', () => {
    // Ostersonntag selbst, Pfingstsonntag und die Tage um Auffahrt gehören in Bern nicht dazu.
    expect(feiertag('2028-04-16')).toBeNull(); // Ostersonntag
    expect(feiertag('2028-06-04')).toBeNull(); // Pfingstsonntag
    expect(feiertag('2029-05-09')).toBeNull();
    expect(feiertag('2029-05-11')).toBeNull();
    expect(feiertag('2030-12-24')).toBeNull(); // Heiligabend
    expect(feiertag('2030-12-31')).toBeNull(); // Silvester
  });
});

describe('istArbeitstag 2026–2030', () => {
  it('Samstag und Sonntag: nein', () => {
    expect(istArbeitstag('2027-11-06')).toBe(false); // Samstag
    expect(istArbeitstag('2027-11-07')).toBe(false); // Sonntag
    expect(istArbeitstag('2030-03-02')).toBe(false); // Samstag
    expect(istArbeitstag('2030-03-03')).toBe(false); // Sonntag
  });

  it('Feiertage an Werktagen: nein', () => {
    expect(istArbeitstag('2030-01-02')).toBe(false); // Berchtoldstag, Mittwoch
    expect(istArbeitstag('2029-03-30')).toBe(false); // Karfreitag
    expect(istArbeitstag('2027-03-29')).toBe(false); // Ostermontag
    expect(istArbeitstag('2028-05-25')).toBe(false); // Auffahrt, Donnerstag
    expect(istArbeitstag('2030-06-10')).toBe(false); // Pfingstmontag
    expect(istArbeitstag('2029-08-01')).toBe(false); // Bundesfeier, Mittwoch
    expect(istArbeitstag('2028-12-26')).toBe(false); // Stephanstag, Dienstag
  });

  it('gewöhnliche Werktage: ja (auch als Date)', () => {
    expect(istArbeitstag('2027-11-10')).toBe(true); // Mittwoch
    expect(istArbeitstag('2028-05-26')).toBe(true); // Freitag nach Auffahrt
    expect(istArbeitstag('2029-04-03')).toBe(true); // Dienstag nach Ostermontag
    expect(istArbeitstag('2030-12-23')).toBe(true); // Montag
    expect(istArbeitstag(new Date(2029, 0, 3, 12))).toBe(true); // Mittwoch 3.1.2029
    expect(istArbeitstag(new Date(2028, 3, 14, 12))).toBe(false); // Karfreitag 2028 als Date
  });
});
