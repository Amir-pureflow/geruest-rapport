import { describe, expect, it } from 'vitest';
import { einzeiler, eintragText, empfaengerFuer, filterDa, FILTER_VON, ICH, istNeu, kannErledigen, kannRueckgaengig, offeneAnwenden, istVonHeute, listenZeit, naechsterSchritt, tagWort, vorschau, wannText, zeichenVon, zeitLang, type Eintrag, type PostArt } from './posteingang';

const HEUTE = '2026-10-23'; // Freitag

function eintrag(t: Partial<Eintrag>): Eintrag {
  return {
    id: 'e1', an: 'team', team_id: 't1', mitarbeiter_id: null, art: 'plan', tag: '2026-10-26', bezug_id: null,
    inhalt: {}, erstellt_am: '2026-10-23T14:00:00Z', geaendert_am: '2026-10-23T14:00:00Z', erledigt_am: null, gelesen: false,
    ...t,
  };
}

const ort = (baustelle: string, extra: Record<string, unknown> = {}) => ({ baustelle, ...extra });

describe('tagWort', () => {
  it('heute, morgen, sonst Wochentag mit Datum', () => {
    expect(tagWort('2026-10-23', HEUTE)).toBe('heute');
    expect(tagWort('2026-10-24', HEUTE)).toBe('morgen');
    expect(tagWort('2026-10-26', HEUTE)).toBe('Montag 26.10.');
  });
});

describe('eintragText · Plan des Teams', () => {
  it('andere Baustelle: «X statt Y» mit Beginn und Treffpunkt der neuen', () => {
    const t = eintragText(eintrag({ inhalt: { team: 'Team 1', posten: {
      'b:a': { titel: 'Brünnenpark', vorher: ort('Brünnenpark'), nachher: null, zeit: '1' },
      'b:b': { titel: 'Kramgasse 41', vorher: null, nachher: ort('Kramgasse 41', { beginn: 390, treffpunkt: 'werkhof' }), zeit: '2' },
    } } }), HEUTE);
    expect(t.titel).toBe('Plan für Montag 26.10. geändert');
    expect(t.zeilen).toEqual(['Kramgasse 41 statt Brünnenpark (ab 6:30, Treffpunkt Werkhof)']);
    expect(t.ziel).toBe('/');
  });

  it('neue und wegfallende Baustellen einzeln, wenn es nicht eins gegen eins ist', () => {
    const t = eintragText(eintrag({ tag: '2026-10-24', inhalt: { posten: {
      'b:a': { vorher: null, nachher: ort('Kramgasse 41') },
      'b:b': { vorher: null, nachher: ort('Monbijou') },
      'b:c': { vorher: ort('Brünnenpark'), nachher: null },
    } } }), HEUTE);
    expect(t.titel).toBe('Plan für morgen geändert');
    expect(t.zeilen).toEqual(['Neu: Kramgasse 41', 'Neu: Monbijou', 'Fällt weg: Brünnenpark']);
  });

  it('gleiche Baustelle: Beginn, Treffpunkt und Hinweis — ohne Namen, wenn es nur eine ist', () => {
    const t = eintragText(eintrag({ inhalt: { posten: {
      'b:a': { vorher: ort('Brünnenpark', { beginn: 390, treffpunkt: 'werkhof', hinweis: 'Kran um 9' }), nachher: ort('Brünnenpark', { beginn: 420, hinweis: 'Zufahrt hinten' }) },
    } } }), HEUTE);
    expect(t.zeilen).toEqual(['Beginn 7:00 statt 6:30', 'Treffpunkt auf der Baustelle statt Werkhof', 'Hinweis: «Zufahrt hinten»']);
  });

  it('Hinweis entfernt, Beginn wieder wie immer; bei zwei Baustellen mit Namen', () => {
    const t = eintragText(eintrag({ inhalt: { posten: {
      'b:a': { vorher: ort('Brünnenpark', { beginn: 390, hinweis: 'x' }), nachher: ort('Brünnenpark') },
      'b:b': { vorher: null, nachher: ort('Kramgasse 41') },
    } } }), HEUTE);
    expect(t.zeilen).toEqual(['Neu: Kramgasse 41', 'Brünnenpark: Beginn wieder wie immer', 'Brünnenpark: Hinweis entfernt']);
  });

  it('mehrere Baustellen nach Beginnzeit, nicht «Neu» zuerst', () => {
    const t = eintragText(eintrag({ inhalt: { posten: {
      'b:a': { vorher: null, nachher: ort('Stauffacherstrasse 62', { beginn: 780 }) },
      'b:b': { vorher: ort('Schosshaldenstrasse 44', { beginn: 390 }), nachher: ort('Schosshaldenstrasse 44', { beginn: 420 }) },
    } } }), HEUTE);
    expect(t.zeilen).toEqual(['Schosshaldenstrasse 44: Beginn 7:00 statt 6:30', 'Neu: Stauffacherstrasse 62 (ab 13:00)']);
  });

  it('Leute: dazu, weg, zurück, fehlt, doch da, nicht mehr eingeteilt', () => {
    const t = eintragText(eintrag({ inhalt: { posten: {
      'm:1': { titel: 'Marco Keller', vorher: { s: 'nicht' }, nachher: { s: 'da' }, zeit: '1' },
      'm:2': { titel: 'Pascal Müller', vorher: { s: 'da' }, nachher: { s: 'weg', nach: 'Team 3' }, zeit: '2' },
      'm:3': { titel: 'Arben Krasniqi', vorher: { s: 'weg', nach: 'Team 3' }, nachher: { s: 'da' }, zeit: '3' },
      'm:4': { titel: 'Dritan Berisha', vorher: { s: 'da' }, nachher: { s: 'abwesend', art: 'krank' }, zeit: '4' },
      'm:5': { titel: 'Luca Rossi', vorher: { s: 'abwesend', art: 'ferien' }, nachher: { s: 'da' }, zeit: '5' },
      'm:6': { titel: 'Tom Frei', vorher: { s: 'da' }, nachher: { s: 'nicht' }, zeit: '6' },
    } } }), HEUTE);
    expect(t.zeilen).toEqual([
      'Marco Keller kommt dazu', 'Pascal Müller ist bei Team 3', 'Arben Krasniqi ist wieder bei euch',
      'Dritan Berisha fehlt (krank)', 'Luca Rossi ist doch da', 'Tom Frei ist nicht mehr eingeteilt',
    ]);
  });

  it('Reihenfolge nach Zeit der Änderung, Baustellen vor Leuten', () => {
    const t = eintragText(eintrag({ inhalt: { posten: {
      'm:1': { titel: 'Marco Keller', vorher: { s: 'nicht' }, nachher: { s: 'da' }, zeit: '2026-10-23T10:00:00Z' },
      'b:a': { vorher: null, nachher: ort('Kramgasse 41'), zeit: '2026-10-23T11:00:00Z' },
    } } }), HEUTE);
    expect(t.zeilen).toEqual(['Neu: Kramgasse 41', 'Marco Keller kommt dazu']);
  });
});

describe('eintragText · eigene Einteilung', () => {
  it('anderes Team mit Baustelle, statt dem bisherigen', () => {
    const t = eintragText(eintrag({ an: 'person', team_id: null, mitarbeiter_id: 'm1', inhalt: { name: 'Marco Keller', posten: {
      team: { vorher: { team: 'Team 6' }, nachher: { team: 'Team 1', baustelle: 'Brünnenpark' } },
    } } }), HEUTE);
    expect(t.titel).toBe('Einteilung für Montag 26.10. geändert');
    expect(t.zeilen).toEqual(['Du bist bei Team 1 · Brünnenpark (statt Team 6)']);
  });
});

describe('eintragText · Korrektur', () => {
  const inhalt = { name: 'Piotr Zieliński', datum: '2026-10-21', grund: 'Pause nicht abgezogen', posten: {
    normal_min: { vorher: '480', nachher: '465' }, zeiten: { vorher: '07:00–16:30', nachher: '07:00–16:15' },
  } };
  it('Team: Name und Tag, Stunden statt Minuten, Grund zuletzt', () => {
    const t = eintragText(eintrag({ art: 'korrektur', tag: '2026-10-21', inhalt }), HEUTE);
    expect(t.titel).toBe('Stunden korrigiert: Piotr Zieliński, Mi 21.10.');
    expect(t.zeilen).toEqual(['Normal 8.0 h → 7.75 h', 'Zeiten 07:00–16:30 → 07:00–16:15', 'Grund: Pause nicht abgezogen']);
  });
  it('Person: «Deine Stunden»', () => {
    expect(eintragText(eintrag({ art: 'korrektur', an: 'person', tag: '2026-10-21', inhalt }), HEUTE).titel).toBe('Deine Stunden vom Mi 21.10. korrigiert');
  });
});

describe('eintragText · Büro', () => {
  it('Rückfrage mit Kommentar, führt zum Rapport', () => {
    const t = eintragText(eintrag({ an: 'buero', team_id: null, art: 'rueckfrage', tag: null, bezug_id: 'r1', inhalt: { nummer: 'RR-2026-0053', baustelle: 'Lorrainestrasse 18', von: 'bauleitung@example.ch', kommentar: 'Warum 3 h?' } }), HEUTE);
    expect(t).toEqual({ titel: 'Rückfrage zu RR-2026-0053', zeilen: ['Lorrainestrasse 18', '«Warum 3 h?»', 'von bauleitung@example.ch'], ziel: '/regie/r1' });
  });
  it('bestätigt und Frist', () => {
    expect(eintragText(eintrag({ an: 'buero', art: 'bestaetigt', bezug_id: 'r1', inhalt: { nummer: 'RR-1' } }), HEUTE).titel).toBe('RR-1 bestätigt');
    const f = eintragText(eintrag({ an: 'buero', art: 'frist', bezug_id: 'r1', inhalt: { nummer: 'RR-1', frist_bis: '2026-10-20' } }), HEUTE);
    expect(f.titel).toBe('Frist abgelaufen: RR-1');
    expect(f.zeilen).toEqual(['Frist bis Di 20.10. — noch nicht bestätigt']);
  });
  it('Abweichung: Team, Art, wer, Text — und direkt in die Wochenübersicht', () => {
    const t = eintragText(eintrag({ an: 'buero', team_id: null, art: 'abweichung', tag: '2026-10-21', bezug_id: 'tm1',
      inhalt: { team: 'Team 2', team_id: 't2', baustelle: 'Kramgasse 41', typ: 'zusaetzlich', wer: 'kunde', text: 'Zwei Lagen mehr' } }), HEUTE);
    expect(t.titel).toBe('Team 2 meldet: Zusatzarbeit');
    expect(t.zeilen).toEqual(['Kramgasse 41 · Mi 21.10.', 'Vom Kunden gewollt', '«Zwei Lagen mehr»']);
    expect(t.ziel).toBe('/cockpit?woche=2026-10-19&tag=2026-10-21&team=t2&meldung=tm1');
  });
});

describe('istNeu und wannText', () => {
  it('neu = ungelesen und nicht erledigt', () => {
    expect(istNeu(eintrag({}))).toBe(true);
    expect(istNeu(eintrag({ gelesen: true }))).toBe(false);
    expect(istNeu(eintrag({ erledigt_am: '2026-10-23T15:00:00Z' }))).toBe(false);
  });
  it('gerade eben, Minuten, Uhrzeit, gestern, Datum', () => {
    const jetzt = new Date(2026, 9, 23, 16, 0);
    expect(wannText(new Date(2026, 9, 23, 15, 59, 40).toISOString(), jetzt)).toBe('gerade eben');
    expect(wannText(new Date(2026, 9, 23, 15, 35).toISOString(), jetzt)).toBe('vor 25 Min.');
    expect(wannText(new Date(2026, 9, 23, 8, 5).toISOString(), jetzt)).toBe('8:05');
    expect(wannText(new Date(2026, 9, 22, 17, 30).toISOString(), jetzt)).toBe('gestern 17:30');
    expect(wannText(new Date(2026, 9, 19, 9, 0).toISOString(), jetzt)).toBe('Mo 19.10.');
  });
});

describe('empfaengerFuer', () => {
  const lies = (werte: Record<string, string>) => (k: string) => werte[k] ?? null;
  it('Bauführer liest das Büro, Kunde nichts', () => {
    expect(empfaengerFuer('bauf', lies({}))).toEqual({ art: 'buero' });
    expect(empfaengerFuer('kunde', lies({}))).toBeNull();
    expect(empfaengerFuer(null, lies({}))).toBeNull();
  });
  it('Teamgerät mit Firmen-Zugang: das gewählte Team, keine Person', () => {
    expect(empfaengerFuer('chef', lies({ 'teamgeraet-team-id': 't1', 'monteur-id': 'm9' }))).toEqual({ art: 'baustelle', team: 't1', person: null });
  });
  it('Monteur: die gewählte Person', () => {
    expect(empfaengerFuer('monteur', lies({ 'monteur-id': 'm9', 'teamgeraet-team-id': 't1' }))).toEqual({ art: 'baustelle', team: null, person: 'm9' });
  });
});

describe('eintragText · Fehlt gemeldet (0053)', () => {
  it('Büro: Team, Name, Tag — und in die Planung der Woche', () => {
    const t = eintragText(eintrag({ an: 'buero', team_id: null, art: 'fehlt', tag: '2026-10-26', bezug_id: 'f1',
      inhalt: { name: 'Pascal Müller', team: 'Team 1', team_id: 't1', gemeldet_am: new Date(2026, 9, 26, 6, 45).toISOString() } }), HEUTE);
    expect(t.titel).toBe('Team 1: Pascal Müller fehlt Montag 26.10.');
    expect(t.zeilen).toEqual(['Vom Team gemeldet um 6:45', 'Ersatz vorschlagen und eintragen →']);
    expect(t.ziel).toBe('/planung?woche=2026-10-26');
  });
});

describe('eintragText · Nachtrag (0063)', () => {
  it('unterschrieben: einplanen, mit Baustelle, Arbeit und Name — führt zum Auftrag', () => {
    const t = eintragText(eintrag({ an: 'buero', team_id: null, art: 'nachtrag', tag: null, bezug_id: 'z1',
      inhalt: { baustelle: 'Neubau Seeblick', taetigkeit: 'ergaenzen', ergebnis: 'unterschrieben', von: 'Marco Huber' } }), HEUTE);
    expect(t.titel).toBe('Nachtrag unterschrieben');
    expect(t.zeilen).toEqual(['Neubau Seeblick · ergänzen', 'unterschrieben von Marco Huber', 'Jetzt einplanen →']);
    expect(t.ziel).toBe('/zusatzauftrag?auftrag=z1');
  });
  it('abgelehnt: Text des Kunden, anrufen; nach dem erneuten Senden erledigt', () => {
    const e = eintrag({ an: 'buero', team_id: null, art: 'nachtrag', tag: null, bezug_id: 'z1',
      inhalt: { baustelle: 'Neubau Seeblick', taetigkeit: 'versetzen', ergebnis: 'abgelehnt', text: 'Bitte nur 2 Felder' } });
    const t = eintragText(e, HEUTE);
    expect(t.titel).toBe('Nachtrag abgelehnt');
    expect(t.zeilen).toEqual(['Neubau Seeblick · versetzen', '«Bitte nur 2 Felder»', 'Kunde anrufen, anpassen und neu senden →']);
    expect(eintragText({ ...e, erledigt_am: '2026-10-23T15:00:00Z' }, HEUTE).zeilen.at(-1)).toBe('Neu gesendet');
    expect(istNeu({ ...e, erledigt_am: '2026-10-23T15:00:00Z' })).toBe(false);
  });
});

describe('Liste und Vorschau (T-23, Konzept A)', () => {
  it('Filter-Einteilung nach Art: Regie / Team / Chat / Plan', () => {
    const erwartet: Record<PostArt, string> = {
      rueckfrage: 'regie', bestaetigt: 'regie', frist: 'regie', nachtrag: 'regie',
      fehlt: 'team', abweichung: 'team', korrektur: 'team', chat: 'chat', plan: 'plan',
    };
    expect(FILTER_VON).toEqual(erwartet);
  });

  it('nur die Filter, zu denen es Einträge gibt — in fester Reihenfolge', () => {
    expect(filterDa([])).toEqual([]);
    expect(filterDa([{ art: 'plan' }, { art: 'chat' }, { art: 'rueckfrage' }, { art: 'frist' }])).toEqual(['regie', 'chat', 'plan']);
    expect(filterDa([{ art: 'fehlt' }, { art: 'korrektur' }])).toEqual(['team']);
  });

  it('Zeichen je Art: Nachtrag abgelehnt rot, unterschrieben grün', () => {
    expect(zeichenVon({ art: 'rueckfrage', inhalt: {} })).toBe('regie');
    expect(zeichenVon({ art: 'nachtrag', inhalt: { ergebnis: 'abgelehnt' } })).toBe('abgelehnt');
    expect(zeichenVon({ art: 'nachtrag', inhalt: { ergebnis: 'unterschrieben' } })).toBe('ok');
    expect(zeichenVon({ art: 'chat', inhalt: {} })).toBe('chat');
  });

  it('Zeit in der Zeile: heute «09:42», «Gestern», diese Woche «Mi», älter «2.11.»', () => {
    const jetzt = new Date(2026, 11, 4, 10, 0); // Freitag 4.12.
    expect(listenZeit(new Date(2026, 11, 4, 9, 42).toISOString(), jetzt)).toBe('09:42');
    expect(listenZeit(new Date(2026, 11, 3, 16, 5).toISOString(), jetzt)).toBe('Gestern');
    expect(listenZeit(new Date(2026, 11, 2, 7, 0).toISOString(), jetzt)).toBe('Mi');
    expect(listenZeit(new Date(2026, 10, 2, 7, 0).toISOString(), jetzt)).toBe('2.11.');
    expect(zeitLang(new Date(2026, 11, 4, 8, 51).toISOString(), jetzt)).toBe('heute 08:51');
    expect(zeitLang(new Date(2026, 11, 2, 7, 5).toISOString(), jetzt)).toBe('Mi 2.12. 07:05');
    expect(istVonHeute({ geaendert_am: new Date(2026, 11, 4, 0, 5).toISOString() }, jetzt)).toBe(true);
    expect(istVonHeute({ geaendert_am: new Date(2026, 11, 3, 23, 55).toISOString() }, jetzt)).toBe(false);
  });

  it('Rückfrage: eine Zeile «Von: «…»», Vorschau mit «… schreibt», Knopf zum Rapport', () => {
    const e = eintrag({ an: 'buero', art: 'rueckfrage', bezug_id: 'r1', tag: null, inhalt: { nummer: 'RR-2026-0032', baustelle: 'Dachsanierung Kramgasse 41', von: 'Marco Huber', kommentar: 'Position 3 – 6 oder 8 Stunden?' } });
    const t = eintragText(e, HEUTE);
    expect(einzeiler(e, t)).toBe('Marco Huber: «Position 3 – 6 oder 8 Stunden?»');
    expect(vorschau(e, t)).toEqual({ kopf: 'Marco Huber schreibt', zeilen: ['«Position 3 – 6 oder 8 Stunden?»'], konto: null, fuss: ['Dachsanierung Kramgasse 41'] });
    expect(naechsterSchritt(e)).toBe('Rapport öffnen und korrigieren');
    expect(t.ziel).toBe('/regie/r1');
  });

  it('Chat: Konto-Nr. und Baustelle im Fuss, Knopf «Antworten»', () => {
    const e = eintrag({ an: 'buero', art: 'chat', bezug_id: 'b1', inhalt: { anzahl: 3, baustelle: 'Kramgasse 41', konto_nr: '901974', von: 'Team 4', person: 'Drilon', text: 'Gerüst steht' } });
    const t = eintragText(e, HEUTE);
    // T-24: Titel ohne Konto-Nr. (wie Konzept A), die Nummer steht nur im Fuss
    expect(t.titel).toBe('3 neue Nachrichten · Kramgasse 41');
    expect(t.titel).not.toContain('901974');
    expect(einzeiler(e, t)).toBe('Team 4: Gerüst steht');
    const v = vorschau(e, t);
    expect(v).toMatchObject({ kopf: 'Drilon schreibt', zeilen: ['Gerüst steht'], konto: '901974' });
    expect(v.fuss).toEqual(['Kramgasse 41', 'Team 4', 'Mo 26.10.']);
    expect(naechsterSchritt(e)).toBe('Antworten');
  });

  it('fehlt: Vorschau ohne den «→»-Hinweis (das macht der Knopf), Team und Tag im Fuss', () => {
    const e = eintrag({ an: 'buero', art: 'fehlt', tag: HEUTE, inhalt: { team: 'Team 2', name: 'Luan Berisha', gemeldet_am: '2026-10-23T05:05:00Z' } });
    const t = eintragText(e, HEUTE);
    const v = vorschau(e, t);
    expect(v.zeilen.some((z) => z.endsWith('→'))).toBe(false);
    expect(v.fuss).toEqual(['Team 2', 'Fr 23.10.']);
    expect(naechsterSchritt(e)).toBe('Planung öffnen');
  });
});

describe('einzeiler ohne «→»-Hinweis', () => {
  it('Nachtrag: Baustelle · Arbeit · unterschrieben von …', () => {
    const e = eintrag({ an: 'buero', art: 'nachtrag', inhalt: { baustelle: 'Fassade Monbijoustrasse 55', taetigkeit: 'ergaenzen', ergebnis: 'unterschrieben', von: 'Marco Huber' } });
    expect(einzeiler(e, eintragText(e, HEUTE))).toBe('Fassade Monbijoustrasse 55 · ergänzen · unterschrieben von Marco Huber');
  });
});

describe('Als erledigt markieren (T-24, 0068)', () => {
  const JETZT = new Date('2026-12-04T09:00:00Z');

  it('Knopf nur bei offenen Einträgen, «Rückgängig» nur bei von Hand erledigten', () => {
    expect(kannErledigen(eintrag({ erledigt_am: null }))).toBe(true);
    expect(kannErledigen(eintrag({ erledigt_am: '2026-12-04T08:00:00Z' }))).toBe(false);
    // von der Datenbank erledigt (Rückfrage beantwortet, Nachtrag neu gesendet …): bleibt erledigt
    expect(kannRueckgaengig(eintrag({ erledigt_am: '2026-12-04T08:00:00Z', erledigt_von: null }))).toBe(false);
    expect(kannRueckgaengig(eintrag({ erledigt_am: '2026-12-04T08:00:00Z' }))).toBe(false);
    expect(kannRueckgaengig(eintrag({ erledigt_am: '2026-12-04T08:00:00Z', erledigt_von: 'u1' }))).toBe(true);
    expect(kannRueckgaengig(eintrag({ erledigt_am: null, erledigt_von: null }))).toBe(false);
  });

  it('erledigt zählt nicht mehr für die Glocke', () => {
    const [e] = offeneAnwenden([eintrag({ id: 'a' })], { a: 'erledigt' }, JETZT);
    expect(e.erledigt_am).toBe(JETZT.toISOString());
    expect(e.erledigt_von).toBe(ICH);
    expect(istNeu(e)).toBe(false);
  });

  it('noch nicht gespeichert (ohne Netz): bleibt nach dem Laden, wie getippt', () => {
    const geladen = [eintrag({ id: 'a' }), eintrag({ id: 'b', erledigt_am: '2026-12-04T08:00:00Z', erledigt_von: 'u1' }), eintrag({ id: 'c' })];
    const r = offeneAnwenden(geladen, { a: 'erledigt', b: 'offen' }, JETZT);
    expect(r.map((x) => !!x.erledigt_am)).toEqual([true, false, false]);
    expect(r[1].erledigt_von).toBeNull();
    expect(r[2]).toBe(geladen[2]);
  });

  it('Rückgängig ändert nichts an einem von der Datenbank erledigten Eintrag; schon erledigt bleibt, wie es war', () => {
    const sys = eintrag({ id: 's', erledigt_am: '2026-12-04T07:00:00Z', erledigt_von: null });
    const hand = eintrag({ id: 'h', erledigt_am: '2026-12-04T07:00:00Z', erledigt_von: 'u2' });
    const r = offeneAnwenden([sys, hand], { s: 'offen', h: 'erledigt' }, JETZT);
    expect(r[0]).toBe(sys);
    expect(r[1]).toBe(hand);
  });

  it('nichts offen: dieselbe Liste', () => {
    const l = [eintrag({})];
    expect(offeneAnwenden(l, {})).toBe(l);
  });
});

describe('Erledigt genau einmal, keine falsche Systemhandlung (E-23, E-24)', () => {
  const ERL = '2026-10-23T15:00:00Z';
  const abgelehnt = (t: Partial<Eintrag>) => eintrag({ an: 'buero', art: 'nachtrag', bezug_id: 'z1', inhalt: { baustelle: 'Kramgasse 41', taetigkeit: 'ergaenzen', ergebnis: 'abgelehnt', text: 'Zu teuer' }, ...t });

  it('Nachtrag abgelehnt, von Hand erledigt: kein «Neu gesendet» (nichts gesendet)', () => {
    const e = abgelehnt({ erledigt_am: ERL, erledigt_von: 'u1' });
    const t = eintragText(e, HEUTE);
    expect(t.zeilen).not.toContain('Neu gesendet');
    expect(t.zeilen.some((z) => z.endsWith('→'))).toBe(false);
    expect(einzeiler(e, t)).toBe('Kramgasse 41 · ergänzen · «Zu teuer»');
    expect(vorschau(e, t).zeilen).not.toContain('Neu gesendet');
  });

  it('Nachtrag abgelehnt, von der Datenbank erledigt (neu gesendet): «Neu gesendet» bleibt', () => {
    const e = abgelehnt({ erledigt_am: ERL, erledigt_von: null });
    expect(eintragText(e, HEUTE).zeilen.at(-1)).toBe('Neu gesendet');
  });

  it('fehlt erledigt: keine Zeile «Erledigt» (der Zustand steht schon in Liste und Vorschau)', () => {
    for (const von of [null, 'u1']) {
      const e = eintrag({ an: 'buero', art: 'fehlt', tag: HEUTE, erledigt_am: ERL, erledigt_von: von, inhalt: { team: 'Team 2', name: 'Luan Berisha' } });
      const t = eintragText(e, HEUTE);
      expect(t.zeilen).toEqual(['Vom Team gemeldet']);
      expect(einzeiler(e, t)).toBe('Vom Team gemeldet');
      expect(vorschau(e, t).zeilen).toEqual(['Vom Team gemeldet']);
    }
  });

  it('Frist erledigt: nicht mehr «noch nicht bestätigt»', () => {
    for (const von of [null, 'u1']) {
      const e = eintrag({ an: 'buero', art: 'frist', erledigt_am: ERL, erledigt_von: von, inhalt: { nummer: 'RR-2026-0028', frist_bis: '2026-10-20' } });
      expect(eintragText(e, HEUTE).zeilen).toEqual(['Frist bis Di 20.10.']);
    }
  });

  it('keine Art schreibt «Erledigt» als Zeile — der Zustand steht nur einmal', () => {
    const arten: PostArt[] = ['plan', 'korrektur', 'rueckfrage', 'bestaetigt', 'frist', 'abweichung', 'fehlt', 'nachtrag', 'chat'];
    for (const art of arten) for (const von of [null, 'u1']) {
      const t = eintragText(eintrag({ an: 'buero', art, tag: HEUTE, erledigt_am: ERL, erledigt_von: von, inhalt: { ergebnis: 'abgelehnt' } }), HEUTE);
      expect(t.zeilen.map((z) => z.toLowerCase())).not.toContain('erledigt');
    }
  });
});

describe('vorschau: Baustelle nicht doppelt', () => {
  it('Nachtrag: Baustelle nur im Fuss, nicht am Anfang der Zeile', () => {
    const e = {
      id: 'n1', an: 'buero', team_id: null, mitarbeiter_id: null, art: 'nachtrag', tag: null, bezug_id: null,
      inhalt: { baustelle: 'Skeptikerweg 1, Bern', taetigkeit: 'aufbau', ergebnis: 'abgelehnt', text: 'Hand-Test' },
      erstellt_am: '2026-12-04T12:53:00Z', geaendert_am: '2026-12-04T12:53:00Z', erledigt_am: null, erledigt_von: null, gelesen: false,
    } as unknown as Eintrag;
    const v = vorschau(e, eintragText(e, '2026-12-04'));
    expect(v.fuss).toContain('Skeptikerweg 1, Bern');
    expect(v.zeilen.join(' ')).not.toContain('Skeptikerweg');
  });
});
