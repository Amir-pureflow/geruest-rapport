/**
 * Bautagebuch (T-69): Zeitraum, Tage, Summen, «Namen ausblenden», keine Beträge, Land, leere Daten, Nachtarbeit (0059),
 * Zeitraum ohne Meldungen.
 */
import { describe, expect, it } from 'vitest';
import {
  alleTexte, bautagebuchBauen, dateiName, ganzZuschneiden, namenErsetzen, ohneBetraege, zeitraumFehler, zeitraumFuer,
  type BautagebuchRoh, type Optionen,
} from './bautagebuch';
import { roh, T2 } from './bautagebuch_testdaten';
import { wetterHinweis, wetterFuss } from './bautagebuch';

const OPT: Optionen = { namenAusblenden: false, fotos: true, land: 'CH', heute: '2026-12-09' };
const WOCHE = { von: '2026-11-30', bis: '2026-12-06' };

describe('Zeitraum', () => {
  const heute = new Date(2026, 11, 9, 12); // Mi 9.12.2026
  it('Diese Woche, Letzte Woche, Dieser Monat', () => {
    expect(zeitraumFuer('woche', heute)).toEqual({ von: '2026-12-07', bis: '2026-12-13' });
    expect(zeitraumFuer('vorwoche', heute)).toEqual({ von: '2026-11-30', bis: '2026-12-06' });
    expect(zeitraumFuer('monat', heute)).toEqual({ von: '2026-12-01', bis: '2026-12-31' });
  });
  it('Sonntag gehört zur laufenden Woche', () => {
    expect(zeitraumFuer('woche', new Date(2026, 11, 13, 12))).toEqual({ von: '2026-12-07', bis: '2026-12-13' });
  });
  it('frei: verkehrt wird gekehrt, leer = heute', () => {
    expect(zeitraumFuer('frei', heute, { von: '2026-12-05', bis: '2026-12-01' })).toEqual({ von: '2026-12-01', bis: '2026-12-05' });
    expect(zeitraumFuer('frei', heute, {})).toEqual({ von: '2026-12-09', bis: '2026-12-09' });
  });
  it('Fehler bei zu langem oder leerem Zeitraum', () => {
    expect(zeitraumFehler({ von: '2026-01-01', bis: '2026-12-31' })).toBeNull();
    expect(zeitraumFehler({ von: '2020-01-01', bis: '2026-12-31' })).toMatch(/drei Jahre/);
    expect(zeitraumFehler({ von: '', bis: '2026-12-31' })).toMatch(/wählen/);
  });
  it('Ganze Baustelle: auf erste und letzte Meldung bzw. Einsatz zugeschnitten, nie über heute', () => {
    const r = roh();
    r.einsaetze.push({ team_id: T2, von: '2026-11-20', bis: '2026-12-20', beginn_min: null, treffpunkt: null, hinweis: null });
    expect(ganzZuschneiden(r, '2026-12-09')).toEqual({ von: '2026-11-20', bis: '2026-12-09' });
    const leer = { ...roh(), meldungen: [], einsaetze: [], erste_meldung: null, letzte_meldung: null };
    expect(ganzZuschneiden(leer, '2026-12-09')).toBeNull();
  });
});

describe('Tage', () => {
  const bt = bautagebuchBauen(roh(), WOCHE, OPT);

  it('chronologisch, Wochenende zusammengefasst, Datum dd.mm.yyyy mit Wochentag', () => {
    expect(bt.tage.map((t) => t.datum)).toEqual(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
    expect(bt.tage[0].wochentag).toBe('Montag');
    expect(bt.tage[0].datumText).toBe('30.11.2026');
    const leer = bt.eintraege.filter((e) => e.art === 'leer');
    expect(leer).toHaveLength(1);
    expect(leer[0].art === 'leer' && leer[0].block.text).toBe('Sa 05.12.2026 – So 06.12.2026');
  });

  it('Team meldet … — Zeiten wie gemeldet, Minuten als Integer', () => {
    const mo = bt.tage[0];
    expect(mo.teams).toHaveLength(1);
    expect(mo.teams[0].satz).toBe('Team 1 meldet 3 Personen · 27.0 h');
    expect(mo.teams[0].totalMin).toBe(1620);
    expect(Number.isInteger(mo.teams[0].totalMin)).toBe(true);
    expect(mo.teams[0].personen.map((p) => p.zeiten)).toEqual(['7:00–17:00', '7:00–17:00', '7:00–17:00']);
    expect(mo.teams[0].gemeldetUm).toBe('16:12');
    expect(alleTexte(bt)).not.toMatch(/korrekt/i);
  });

  it('Sprachnotiz mit Originalsprache', () => {
    const n = bt.tage[0].teams[0].notiz!;
    expect(n.sprache).toBe('Italienisch');
    expect(n.uebersetzt).toBe(true);
    expect(bt.tage[3].teams[0].notiz!.uebersetzt).toBe(false);
  });

  it('Abweichung, Material, Nachtrag, Regie, Ausfall erscheinen am richtigen Tag', () => {
    const di = bt.tage[1];
    expect(di.teams.find((t) => t.team === 'Team 2')!.abweichung).toBe('Wartezeit');
    const arten = di.hinweise.map((h) => h.art);
    expect(arten).toEqual(expect.arrayContaining(['material', 'nachtrag', 'regie', 'ausfall']));
    expect(di.hinweise.find((h) => h.art === 'material')!.text).toBe('6 Gerüstnetz, 12 Bordbretter (bereitgestellt)');
    expect(di.hinweise.find((h) => h.art === 'nachtrag')!.text).toMatch(/unterschrieben von P\. Meier/);
    expect(di.hinweise.find((h) => h.art === 'ausfall')!.text).toBe('Arben Krasniqi fehlt (vom Team gemeldet)');
    expect(di.hinweise.find((h) => h.art === 'regie')!.titel).toBe('Regierapport R-2026-014');
  });

  it('Einsatzhinweis nur am ersten Tag des Einsatzes', () => {
    expect(bt.tage[0].hinweise.find((h) => h.art === 'einsatz')!.text).toBe('Beginn 7:00 · Treffpunkt Baustelle · Schlüssel bei Hauswart');
    expect(bt.tage[1].hinweise.some((h) => h.art === 'einsatz')).toBe(false);
  });

  it('Werktag ohne Meldung kompakt — eingeplantes Team ohne Meldung sichtbar, Wetter hervorgehoben', () => {
    const mi = bt.tage[2];
    expect(mi.ohneMeldung).toBe(true);
    expect(mi.geplantOhneMeldung).toEqual(['Team 1']);
    expect(mi.wetterTag).toBe(true);
    expect(mi.wetter!.warnungen.map((w) => w.art)).toContain('starkregen');
    // Nie eine Ursache behaupten
    expect(alleTexte(bt)).not.toMatch(/wegen/i);
  });

  it('Sturmtag: Warnung Sturm und Wetter-Text', () => {
    const doTag = bt.tage[3];
    expect(doTag.wetterTag).toBe(true);
    expect(doTag.wetter!.warnungen[0]).toMatchObject({ art: 'sturm', stark: true });
    expect(doTag.wetter!.text).toBe('Regen · 4–9 °C · 21 mm Regen · Böen bis 96 km/h');
  });

  it('Nachtarbeit (0059): Ende über Mitternacht mit «(+1)», 8.0 h', () => {
    const fr = bt.tage[4];
    expect(fr.teams[0].personen[0].zeiten).toBe('20:00–4:00 (+1)');
    expect(fr.teams[0].satz).toBe('Team 3 meldet 1 Person · 8.0 h');
  });

  it('Fotos mit Quelle und Uhrzeit; ohne «Fotos mitnehmen» keine', () => {
    expect(bt.tage[0].fotos[0].text).toBe('Team 1 · 10:05');
    expect(bt.tage[3].fotos[0].text).toBe('Chat · Marco Rossi · 09:20');
    const ohne = bautagebuchBauen(roh(), WOCHE, { ...OPT, fotos: false });
    expect(ohne.tage.every((t) => t.fotos.length === 0)).toBe(true);
    expect(ohne.zusammenfassung.fotos).toBe(0);
  });
});

describe('Summen', () => {
  const s = bautagebuchBauen(roh(), WOCHE, OPT).zusammenfassung;
  it('Arbeitstage, Personenstunden, Personen, Teams', () => {
    expect(s.arbeitstage).toBe(4);
    expect(s.personenMin).toBe(1620 + 960 + 480 + 300 + 480);
    expect(s.personen).toBe(5);
    expect(s.teams).toEqual(['Team 1', 'Team 2', 'Team 3']);
  });
  it('Wettertage, Fotos, Nachträge, Regierapporte', () => {
    expect(s.tageRegen).toBe(2);
    expect(s.tageSturm).toBe(1);
    expect(s.tageFrost).toBe(1);
    expect(s.tageOhneMeldungGeplant).toBe(1);
    expect(s.fotos).toBe(2);
    expect(s.nachtraege).toBe(1);
    expect(s.zusatzauftraege).toBe(0);
    expect(s.regierapporte).toBe(1);
  });
});

describe('Namen ausblenden', () => {
  const bt = bautagebuchBauen(roh(), WOCHE, { ...OPT, namenAusblenden: true });
  const text = alleTexte(bt);
  it('nur Teams und Anzahl — kein einziger Name, auch nicht in Notiz, Chat-Foto oder Ausfall', () => {
    for (const n of ['Marco', 'Rossi', 'Luca', 'Bianchi', 'Arben', 'Krasniqi', 'Pedro', 'Jonas']) expect(text).not.toContain(n);
    expect(bt.tage[0].teams[0].personen).toEqual([]);
    expect(bt.tage[0].teams[0].satz).toBe('Team 1 meldet 3 Personen · 27.0 h');
    expect(bt.tage[0].teams[0].notiz!.text).toBe('Fassade Nord eingerüstet. [Name] hat die Netze montiert, [Name] war beim Kran.');
    expect(bt.tage[1].hinweise.find((h) => h.art === 'ausfall')!.text).toBe('1 Person fehlt (vom Team gemeldet)');
    expect(bt.tage[3].fotos[0].text).toBe('Team 1 · 09:20');
  });
  it('Kundenkontakte, Besteller, Unterschriften und «Erstellt» ohne Namen (E-87)', () => {
    for (const n of ['Keller', 'Meier', 'Sandra', 'Brunner']) expect(text).not.toContain(n);
    expect(bt.kunde!.ansprechperson).toBeNull();   // keine «z. H.»-Zeile
    expect(bt.erstelltVon).toBe('We-Plan');
    const alle = bt.tage.flatMap((t) => t.hinweise);
    const nachtrag = alle.find((h) => h.art === 'nachtrag')!;
    expect(nachtrag.text).toContain('Bestellt vom Kunden (Bauleiter)');
    expect(text).not.toContain('Besteller');
    expect(nachtrag.text).toContain('Nachtrag vom Kunden unterschrieben am 30.11.2026');
    expect(alle.find((h) => h.art === 'regie')!.text).toContain('vom Kunden bestätigt am 02.12.2026');
  });
  it('ersetzt alle Mitarbeitenden der Firma, auch wer im Zeitraum nicht gemeldet hat, und Kundenkontakte in Notizen', () => {
    const r = roh();
    r.meldungen[0].transkript = 'Thomas Graf hat den Kran geholt, Frau Keller und Herr Meier waren da. Frau Brunner rief an.';
    const b2 = bautagebuchBauen(r, WOCHE, { ...OPT, namenAusblenden: true });
    expect(b2.tage[0].teams[0].notiz!.text).toBe('[Name] hat den Kran geholt, [Name] und [Name] waren da. Frau [Name] rief an.');
  });
  it('ohne «Namen ausblenden» bleibt alles stehen', () => {
    const offen = bautagebuchBauen(roh(), WOCHE, OPT);
    expect(offen.kunde!.ansprechperson).toBe('Frau Keller');
    expect(offen.erstelltVon).toBe('Sandra Brunner');
    expect(alleTexte(offen)).toContain('unterschrieben von P. Meier');
  });
  it('Anreden allein werden nicht ersetzt', () => {
    expect(namenErsetzen('Frau Keller und eine Frau', [], ['Frau Keller'])).toBe('[Name] und eine Frau');
  });
  it('normale Wörter, die wie ein Name aussehen, bleiben stehen', () => {
    // Kundenkontakt «Frau Keller»: nur mit Anrede oder ganzem Namen
    expect(namenErsetzen('Netz im Keller verstaut, Keller war zu', [], ['Frau Keller'])).toBe('Netz im Keller verstaut, Keller war zu');
    expect(namenErsetzen('Hr. Keller und Fr. Keller kamen, dann Herr Keller', [], ['Frau Keller'])).toBe('Hr. [Name] und Fr. [Name] kamen, dann Herr [Name]');
    expect(namenErsetzen('Petra Keller rief an', [], ['Petra Keller'])).toBe('[Name] rief an');
    // Mitarbeitende: Vor- und Nachname immer, Nachname allein nur, wenn er kein normales Wort ist
    const ma = ['Hans Keller', 'Urs Bauer', 'Reto Meier', 'Anna Koch'];
    expect(namenErsetzen('Hans Keller und Urs Bauer kamen', ma)).toBe('[Name] und [Name] kamen');
    expect(namenErsetzen('Material im Keller, der Bauer half, Koch kam spät', ma)).toBe('Material im Keller, der Bauer half, Koch kam spät');
    expect(namenErsetzen('Meier hat Hans geholt', ma)).toBe('[Name] hat [Name] geholt');
    expect(namenErsetzen('Frau Koch rief an', ma)).toBe('Frau [Name] rief an');
    // Faustregel: nach Präposition mit Artikel kein Name
    expect(namenErsetzen('Gerüst beim Meier abgeholt, am Graben gearbeitet', ['Reto Meier', 'Lia Graben'])).toBe('Gerüst beim Meier abgeholt, am Graben gearbeitet');
    expect(namenErsetzen('Graben ist krank', ['Lia Graben'])).toBe('[Name] ist krank');
  });
  it('Kundenkontakt im Text: Notiz mit «Keller» als Wort bleibt, mit Anrede wird ersetzt', () => {
    const r = roh();
    r.meldungen[0].transkript = 'Netz im Keller verstaut. Frau Keller kam vorbei.';
    expect(bautagebuchBauen(r, WOCHE, { ...OPT, namenAusblenden: true }).tage[0].teams[0].notiz!.text)
      .toBe('Netz im Keller verstaut. [Name] kam vorbei.');
  });
  it('Summen bleiben gleich', () => {
    expect(bt.zusammenfassung.personenMin).toBe(bautagebuchBauen(roh(), WOCHE, OPT).zusammenfassung.personenMin);
  });
  it('namenErsetzen: ganze Wörter, keine Teilwörter', () => {
    expect(namenErsetzen('Marcos Hund und Marco Rossi', ['Marco Rossi'])).toBe('Marcos Hund und [Name]');
    expect(namenErsetzen('Ali kam', ['Ali Öztürk'])).toBe('[Name] kam');
    expect(namenErsetzen('nichts', [])).toBe('nichts');
  });
});

describe('keine Beträge', () => {
  it('nirgends Fr., CHF, € oder Rappen', () => {
    for (const land of ['CH', 'DE'] as const) expect(ohneBetraege(alleTexte(bautagebuchBauen(roh(), WOCHE, { ...OPT, land })))).toBe(true);
  });
  it('die Prüfung selbst erkennt Beträge', () => {
    expect(ohneBetraege('Total Fr. 1\'234.50')).toBe(false);
    expect(ohneBetraege('12.50 CHF')).toBe(false);
    expect(ohneBetraege('Fr 04.12.2026')).toBe(true);
  });
});

describe('Land', () => {
  it('DE: Stundenlohnzettel statt Regierapport', () => {
    const de = bautagebuchBauen(roh(), WOCHE, { ...OPT, land: 'DE' });
    expect(de.tage[1].hinweise.find((h) => h.art === 'regie')!.titel).toBe('Stundenlohnzettel R-2026-014');
    expect(alleTexte(de)).not.toMatch(/Regierapport/);
    expect(de.tage[0].teams[0].satz).toBe('Team 1 meldet 3 Personen · 27,0 h');
    expect(de.tage[1].teams.find((t) => t.team === 'Team 2')!.abweichung).toBe('Wartezeit');
  });
  it('Schweizer Schreibweise: nirgends ß', () => {
    expect(alleTexte(bautagebuchBauen(roh(), WOCHE, OPT))).not.toContain('ß');
  });
});

describe('leere Daten und Zeitraum ohne Meldungen', () => {
  const leer: BautagebuchRoh = {
    ...roh(), kunde: null, meldungen: [], einsaetze: [], wetter: [], fotos: [], material: [], auftraege: [], regie: [], ausfaelle: [],
    erste_meldung: null, letzte_meldung: null,
  };
  it('jeder Werktag erscheint kompakt als «keine Meldung», Summen 0', () => {
    const bt = bautagebuchBauen(leer, WOCHE, OPT);
    expect(bt.tage).toHaveLength(5);
    expect(bt.tage.every((t) => t.ohneMeldung && t.teams.length === 0 && t.wetter === null)).toBe(true);
    expect(bt.zusammenfassung).toMatchObject({ arbeitstage: 0, personenMin: 0, personen: 0, fotos: 0, tageRegen: 0 });
    expect(bt.kunde).toBeNull();
    expect(bt.wetterHerkunft).toBe('keins');
  });
  it('Zeitraum mit Daten, aber andere Woche: keine Meldung', () => {
    const bt = bautagebuchBauen(roh(), { von: '2026-11-16', bis: '2026-11-22' }, OPT);
    expect(bt.zusammenfassung.arbeitstage).toBe(0);
    expect(bt.tage.every((t) => t.teams.length === 0)).toBe(true);
  });
  it('Tage nach heute fallen weg', () => {
    const bt = bautagebuchBauen(roh(), { von: '2026-12-07', bis: '2026-12-13' }, OPT);
    expect(bt.tage.map((t) => t.datum)).toEqual(['2026-12-07', '2026-12-08', '2026-12-09']);
    expect(bt.zeitraumBisAnzeige).toBe('2026-12-09');
  });
  it('Feiertag ohne Daten wird zur kompakten Zeile mit Namen', () => {
    const bt = bautagebuchBauen(leer, { von: '2026-12-24', bis: '2026-12-28' }, { ...OPT, heute: '2026-12-31' });
    const texte = bt.eintraege.map((e) => (e.art === 'leer' ? e.block.grund : e.tag.datum));
    expect(texte).toContain('Weihnachten');
  });
  it('Dateiname ohne Sonderzeichen', () => {
    const bt = bautagebuchBauen(roh(), WOCHE, OPT);
    expect(dateiName(bt)).toBe('Bautagebuch_903673_2026-11-30_bis_2026-12-06.pdf');
  });
});

describe('Herkunft des Wetters (ehrlich benannt)', () => {
  it('nur MeteoSchweiz am Ort: «Lokalprognose für den Ort der Baustelle»', () => {
    const bt = bautagebuchBauen(roh(), WOCHE, OPT);
    expect(bt.wetterHerkunft).toBe('ort');
    expect(wetterHinweis(bt.wetterHerkunft, 'CH')).toContain('für den Ort der Baustelle');
    expect(wetterFuss(bt.wetterHerkunft)).toBe('Wetter: Quelle MeteoSchweiz');
  });
  it('Gebiet der Firma: nicht «für den Ort der Baustelle»', () => {
    const r = roh();
    r.wetter = r.wetter.map((w) => ({ ...w, gebiet: true }));
    const bt = bautagebuchBauen(r, WOCHE, OPT);
    expect(bt.wetterHerkunft).toBe('gebiet');
    expect(wetterHinweis(bt.wetterHerkunft, 'CH')).not.toContain('für den Ort der Baustelle');
    expect(bt.tage[0].wetter!.gebiet).toBe(true);
  });
  it('Demo-Wetter: «Beispielwetter (Demo)», nie «Quelle MeteoSchweiz»', () => {
    const r = roh();
    r.wetter = r.wetter.map((w) => ({ ...w, quelle: 'demo' }));
    const bt = bautagebuchBauen(r, WOCHE, OPT);
    expect(bt.wetterHerkunft).toBe('demo');
    expect(wetterFuss(bt.wetterHerkunft)).toBe('Wetter: Beispielwetter (Demo)');
    expect(wetterHinweis(bt.wetterHerkunft, 'CH')).not.toContain('MeteoSchweiz');
    expect(bt.tage[0].wetter!.demo).toBe(true);
  });
  it('ohne Wetter in DE: ehrlicher Hinweis', () => {
    const r = roh();
    r.wetter = [];
    const bt = bautagebuchBauen(r, WOCHE, { ...OPT, land: 'DE' });
    expect(bt.wetterHerkunft).toBe('keins');
    expect(wetterHinweis(bt.wetterHerkunft, 'DE')).toContain('nur für Orte in der Schweiz');
    expect(wetterFuss(bt.wetterHerkunft)).toBe('');
  });
});
