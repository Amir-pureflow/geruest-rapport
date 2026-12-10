/** Beispieldaten für die Tests des Bautagebuchs (Modell und PDF) — erfunden, keine echten Kundendaten. */
import type { BautagebuchRoh, RohMeldung } from './bautagebuch';

export const T1 = 'team-1', T2 = 'team-2', T3 = 'team-3';

export function zeit(id: string, name: string, von: number, bis: number, normal = 480, ueber = 0, von2: number | null = null, bis2: number | null = null) {
  return { mitarbeiter_id: id, name, normal_min: normal, ueber_min: ueber, von_min: von, bis_min: bis, von2_min: von2, bis2_min: bis2, von3_min: null, bis3_min: null };
}
export function meldung(datum: string, team: string, zeiten: RohMeldung['zeiten'], extra: Partial<RohMeldung> = {}): RohMeldung {
  return { id: `${team}-${datum}`, datum, team_id: team, normalfall: true, abweichung_typ: null, transkript: null, transkript_sprache: null, audio: false, gemeldet_am: `${datum}T16:12:00+01:00`, zeiten, ...extra };
}

/** Woche Mo 30.11. – So 6.12.2026, heute = Mi 9.12.2026 */
export function roh(): BautagebuchRoh {
  return {
    baustelle: { id: 'b1', konto_nr: '903673', bezeichnung: 'Gerüst Kirchenfeldstrasse 12', strasse: 'Kirchenfeldstrasse 12', plz: '3005', ort: 'Bern' },
    kunde: { name: 'Wohnbau Aare AG', adresse: 'Marktgasse 1, 3011 Bern', ansprechperson: 'Frau Keller' },
    firma: { name: 'We-Plan', land: 'CH', regie: true, material: true, chat: true, nachtrag: true },
    erstellt_von: 'Sandra Brunner',
    // Alle Mitarbeitenden der Firma — auch Thomas Graf, der im Zeitraum nicht gemeldet ist
    namen: ['Marco Rossi', 'Luca Bianchi', 'Arben Krasniqi', 'Pedro Alves', 'Jonas Weber', 'Thomas Graf'],
    erste_meldung: '2026-11-30',
    letzte_meldung: '2026-12-04',
    teams: [{ id: T1, name: 'Team 1' }, { id: T2, name: 'Team 2' }, { id: T3, name: 'Team 3' }],
    meldungen: [
      meldung('2026-11-30', T1, [
        zeit('m1', 'Marco Rossi', 420, 1020, 504, 36, null, null),
        zeit('m2', 'Luca Bianchi', 420, 1020, 504, 36),
        zeit('m3', 'Arben Krasniqi', 420, 1020, 504, 36),
      ], {
        transkript: 'Fassade Nord eingerüstet. Marco hat die Netze montiert, Luca Bianchi war beim Kran.',
        transkript_sprache: 'it', audio: true,
      }),
      meldung('2026-12-01', T1, [zeit('m1', 'Marco Rossi', 420, 1020), zeit('m2', 'Luca Bianchi', 420, 1020)]),
      meldung('2026-12-01', T2, [zeit('m4', 'Pedro Alves', 420, 960, 480)], { normalfall: false, abweichung_typ: 'wartezeit' }),
      // Sturmtag: kurz gemeldet
      meldung('2026-12-03', T1, [zeit('m1', 'Marco Rossi', 420, 570, 150), zeit('m2', 'Luca Bianchi', 420, 570, 150)], {
        transkript: 'Sturmwarnung. Netze eingezogen, um halb zehn aufgehört.', transkript_sprache: 'de', audio: true,
      }),
      // Nachtarbeit (0059): 20:00 bis 04:00 am Folgetag = Ende 1680
      meldung('2026-12-04', T3, [zeit('m5', 'Jonas Weber', 1200, 1680, 480)]),
    ],
    einsaetze: [
      { team_id: T1, von: '2026-11-30', bis: '2026-12-04', beginn_min: 420, treffpunkt: 'baustelle', hinweis: 'Schlüssel bei Hauswart' },
      { team_id: T3, von: '2026-12-04', bis: '2026-12-04', beginn_min: 1200, treffpunkt: null, hinweis: 'Nachtarbeit Gleis' },
    ],
    wetter: [
      { datum: '2026-11-30', symbol: 2, tmax: 7, tmin: -3, regen_mm: 0, boe_kmh: 20 },
      { datum: '2026-12-01', symbol: 4, tmax: 8, tmin: 2, regen_mm: 0.2, boe_kmh: 25 },
      { datum: '2026-12-02', symbol: 17, tmax: 6, tmin: 3, regen_mm: 14, boe_kmh: 40 },
      { datum: '2026-12-03', symbol: 17, tmax: 9, tmin: 4, regen_mm: 21, boe_kmh: 96 },
      { datum: '2026-12-04', symbol: 5, tmax: 5, tmin: 1, regen_mm: 1, boe_kmh: 30 },
    ],
    fotos: [
      { pfad: 'f/1.jpg', datum: '2026-11-30', zeit: '2026-11-30T10:05:00+01:00', quelle: 'meldung', titel: null, team_id: T1 },
      { pfad: 'f/2.jpg', datum: '2026-12-03', zeit: '2026-12-03T09:20:00+01:00', quelle: 'chat', titel: 'Marco Rossi', team_id: T1 },
    ],
    material: [
      { tag: '2026-12-01', team_id: T1, bemerkung: null, erledigt: true, positionen: [{ bezeichnung: 'Gerüstnetz', menge: '6', erledigt: true }, { bezeichnung: 'Bordbretter', menge: '12', erledigt: true }] },
    ],
    auftraege: [
      {
        id: 'a1', taetigkeit: 'ergaenzen', notiz: 'Seitenschutz Dach zusätzlich', status: 'gemeldet', tag: '2026-12-01', geplant_bis: null,
        besteller_name: 'Herr Meier', besteller_rolle: 'Bauleiter', kanal: 'telefon', bestellt_am: '2026-11-30T15:00:00+01:00',
        nachtrag: { versendet_am: '2026-11-30T15:30:00+01:00', unterschrieben_am: '2026-11-30T17:02:00+01:00', unterschrieben_von: 'P. Meier', abgelehnt_am: null },
      },
    ],
    regie: [{ nummer: 'R-2026-014', tag: '2026-12-01', status: 'bestaetigt', beschrieb: 'Wartezeit Kran', bestaetigt_am: '2026-12-02T08:00:00+01:00', unterschrieben_von: 'P. Meier', vom_buero: false }],
    ausfaelle: [
      { datum: '2026-12-01', team_id: T1, mitarbeiter_id: 'm3', name: 'Arben Krasniqi', art: 'fehlt' },
    ],
  };
}

