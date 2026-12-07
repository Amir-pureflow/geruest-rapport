import { afterEach, describe, expect, it } from 'vitest';
import {
  BEGRIFFE, ERSETZUNGEN_DE, aktuellesLand, begriffe, betragZahl, bruttoRappen, geld, geldKnapp, landAus, landDerFirma,
  landAusAntwort, landSetzen, landText, landUebersetzen, landVorlage, mwstRappen, mwstSatzText, rundTotal, t, zahlKnapp,
} from './land';
import { formatChf, rechneRegie, rund5, rundTotal as rundTotalTarif, totalAnzeige } from './tarif';

afterEach(() => landSetzen('CH'));

describe('Land (T-54)', () => {
  it('alles ausser «DE» ist Schweiz — fehlende Spalte, null, Unsinn', () => {
    expect(landAus('DE')).toBe('DE');
    for (const x of ['CH', undefined, null, '', 'de', 'AT', 1]) expect(landAus(x)).toBe('CH');
  });

  it('Standard ist CH, landSetzen ändert das aktuelle Land', () => {
    expect(aktuellesLand()).toBe('CH');
    landSetzen('DE');
    expect(aktuellesLand()).toBe('DE');
    landSetzen('irgendwas');
    expect(aktuellesLand()).toBe('CH');
  });

  it('Begriffe je Land', () => {
    expect(begriffe('CH').regierapport).toBe('Regierapport');
    expect(begriffe('CH').regie).toBe('Regie');
    expect(begriffe('DE').regierapport).toBe('Stundenlohnzettel');
    expect(begriffe('DE').regierapporte).toBe('Stundenlohnzettel');
    expect(begriffe('DE').regie).toBe('Stundenlohnarbeiten');
    expect(begriffe('DE').waehrungCode).toBe('EUR');
    expect(BEGRIFFE.CH.mwstNummer).toBe('MwSt-Nummer');
    expect(BEGRIFFE.DE.mwstNummer).toBe('USt-IdNr.');
  });
});

describe('Beträge', () => {
  it('DE: 1.234,50 € im deutschen Zahlenformat', () => {
    expect(geld(123450, 'DE')).toBe('1.234,50 €');
    expect(geld(1150000, 'DE')).toBe('11.500,00 €');
    expect(geld(95593, 'DE')).toBe('955,93 €');
    expect(geld(5, 'DE')).toBe('0,05 €');
    expect(geld(-500, 'DE')).toBe('-5,00 €');
    expect(geld(123456789, 'DE')).toBe('1.234.567,89 €');
    expect(betragZahl(369920, 'DE')).toBe('3.699,20');
    expect(geldKnapp(171100, 'DE')).toBe('1.711 €');
    expect(zahlKnapp(171149, 'DE')).toBe('1.711');
  });

  it('CH unverändert: genau wie formatChf vorher', () => {
    expect(geld(123450, 'CH')).toBe("Fr. 1'234.50");
    expect(geld(95593, 'CH')).toBe('Fr. 955.93');
    expect(geld(1150000, 'CH')).toBe("Fr. 11'500.00");
    expect(geld(-500, 'CH')).toBe('-Fr. 5.00');
    expect(betragZahl(369920, 'CH')).toBe("3'699.20");
    expect(geldKnapp(171100, 'CH')).toBe("Fr. 1'711");
    expect(zahlKnapp(171100, 'CH')).toBe("1'711");
  });

  it('formatChf folgt dem Land der Firma — CH wie bisher, DE in Euro', () => {
    expect(formatChf(95593)).toBe('Fr. 955.93');
    expect(formatChf(-500)).toBe('-Fr. 5.00');
    landSetzen('DE');
    expect(formatChf(95593)).toBe('955,93 €');
    expect(formatChf(1150000)).toBe('11.500,00 €');
  });
});

describe('MwSt', () => {
  it('Satz: CH 8.1 %, DE 19 %', () => {
    expect(mwstSatzText('CH')).toBe('8.1 %');
    expect(mwstSatzText('DE')).toBe('19 %');
  });
  it('Betrag auf den Rappen/Cent gerundet', () => {
    expect(mwstRappen(100000, 'CH')).toBe(8100);
    expect(mwstRappen(100000, 'DE')).toBe(19000);
    expect(mwstRappen(123450, 'DE')).toBe(23456); // 234.555 → 234.56
    expect(mwstRappen(123450, 'CH')).toBe(9999); // 99.9945 → 99.99
    expect(bruttoRappen(100000, 'DE')).toBe(119000);
    expect(mwstRappen(-100000, 'DE')).toBe(-19000);
  });
});

describe('Rundung des Totals', () => {
  it('CH auf 5 Rappen, DE auf den Cent', () => {
    expect(rundTotal(369919, 'CH')).toBe(369920);
    expect(rundTotal(95593, 'CH')).toBe(95595);
    expect(rundTotal(1202, 'CH')).toBe(1200);
    expect(rundTotal(369919, 'DE')).toBe(369919);
    expect(rundTotal(95593, 'DE')).toBe(95593);
  });

  it('CH: rundTotal der App = rund5 (unverändert)', () => {
    for (const x of [0, 1, 2, 3, 7, 1202, 95593, 369919, -1203]) expect(rundTotalTarif(x)).toBe(rund5(x));
  });

  it('DE: keine Rundung in App, Anzeige und PDF/Kundenlink', () => {
    landSetzen('DE');
    expect(rundTotalTarif(95593)).toBe(95593);
    expect(totalAnzeige(95593, null)).toBe(95593);
    const r = rechneRegie([{ code: 'monteur', bezeichnung: 'Monteur', mengeHundertstel: 133, ansatzRappen: 10800 }], { mitMaterialmiete: false });
    expect(r.totalRappen).toBe(r.zwischenRappen);
    // PDF/Kundenlink (totalAusZeilen): tests/einheit/regie.test.ts
  });
});

describe('Texte', () => {
  const FAELLE: [string, string][] = [
    ['Regierapporte', 'Stundenlohnzettel'],
    ['Regierapport erstellen', 'Stundenlohnzettel erstellen'],
    ['Regierapport RR-2026-0012', 'Stundenlohnzettel RR-2026-0012'],
    ['3 Regierapporte offen', '3 Stundenlohnzettel offen'],
    ['zu den Regierapporten', 'zu den Stundenlohnzetteln'],
    ['des Regierapports', 'des Stundenlohnzettels'],
    ['Regierapport-PDF', 'Stundenlohnzettel-PDF'],
    ['Regie', 'Stundenlohnarbeiten'],
    ['Regie je Monat', 'Stundenlohnarbeiten je Monat'],
    ['Regie und Zusatz', 'Stundenlohnarbeiten und Zusatz'],
    ['Regiearbeit', 'Stundenlohnarbeit'],
    ['Regiearbeiten', 'Stundenlohnarbeiten'],
    ['War das Regie?', 'Waren das Stundenlohnarbeiten?'],
    ['Regie-Modus', 'Stundenlohn-Modus'],
    ['Regieverdacht', 'Stundenlohnverdacht'],
    ['SGUV-Regietarife', 'SGUV-Stundenlohntarife'],
    ["Total Fr. 1'234.50", 'Total 1.234,50 €'],
    ['über Fr. 3\'699.20.', 'über 3.699,20 €.'],
    ['Fr. 955.93', '955,93 €'],
    ['-Fr. 5.00', '-5,00 €'],
    ["Fr. 1'200", '1.200 €'],
    ['Fr. 108.–', '108 €'],
    ['Entwurf CHF', 'Entwurf EUR'],
    ['Rundung auf 5 Rappen', 'Rundung auf den Cent'],
    ['Betrag Monteur in Franken', 'Betrag Monteur in Euro'],
    ['Regieverdachtsfälle', 'Stundenlohnverdachtsfälle'],
    ['Regie-Meldung', 'Stundenlohn-Meldung'],
    ['Znüni', 'Frühstückspause'],
    ['Natel', 'Handy'],
    ['in der Offerte / Pauschale drin', 'im Angebot / Pauschale drin'],
    ['innert 3 Tagen unterschrieben zu retournieren.', 'innerhalb von 3 Tagen unterschrieben zurückzusenden.'],
    ['Gemäss Vertrag ist der Rapport innert 3 Tagen gegenzuzeichnen', 'Gemäss Vertrag ist der Rapport innerhalb von 3 Tagen gegenzuzeichnen'],
  ];

  it.each(FAELLE)('DE: «%s» → «%s»', (ch, de) => {
    expect(landText(ch, 'DE')).toBe(de);
  });

  it('CH: jeder Text bleibt genau, wie er ist', () => {
    for (const [ch] of FAELLE) expect(landText(ch, 'CH')).toBe(ch);
    landSetzen('CH');
    expect(t('Regierapport erstellen')).toBe('Regierapport erstellen');
  });

  it('nur ganze Wörter: Namen und andere Wörter bleiben', () => {
    for (const s of ['Regierung', 'Kantonsregierung', 'Frisch', 'Fr', 'Fr.', 'Konto-Nr.', 'Rapport', 'Monatsrapport', 'Spital Tiefenau', 'Velo Müller', 'Gerüst GmbH', 'Zusatzauftrag']) {
      expect(landText(s, 'DE')).toBe(s);
    }
  });

  // Skeptiker E-47: Daten dürfen sich nie ändern — weder im PDF/Mail noch im Browser
  const DATEN = ['Fr. 12.30 Uhr', 'Fr. 4.12.', 'Treffpunkt Fr. 7.30h', 'Fr. 12.30–14.00', 'Theater Regie GmbH', 'Regie AG', 'Regie & Co', 'Bauhof Franken GmbH', 'Regiebau AG', 'Treffpunkt Fr. 7 Uhr', 'Fr. 4.12.2026', 'Termin Fr. 4.12.2026 um 7 Uhr', 'Regiebau-Müller', 'Fr. 7', 'Rappen & Co', 'Unterfranken'];
  it.each(DATEN)('DE: Daten «%s» bleiben unverändert', (s) => {
    expect(landText(s, 'DE')).toBe(s);
    expect(landUebersetzen(s)).toBeNull();
  });

  it('echte Oberflächentexte werden weiter ersetzt (E-47)', () => {
    expect(landText('Regierapporte', 'DE')).toBe('Stundenlohnzettel');
    expect(landText('Neuer Regierapport', 'DE')).toBe('Neuer Stundenlohnzettel');
    expect(landText('Regie-Modus ist aus', 'DE')).toBe('Stundenlohn-Modus ist aus');
    expect(landText("Offen: Fr. 2'799.43", 'DE')).toBe('Offen: 2.799,43 €');
    expect(landText('über Fr. 476.00.', 'DE')).toBe('über 476,00 €.');
    expect(landText('Rundung auf 5 Rappen', 'DE')).toBe('Rundung auf den Cent');
    expect(landText('Die Regie am Fr. 4.12. stimmt nicht', 'DE')).toBe('Die Stundenlohnarbeiten am Fr. 4.12. stimmt nicht');
    expect(landText('Total Fr. 12.30.', 'DE')).toBe('Total 12,30 €.'); // 30 ist kein Monat → Betrag
    expect(landText("Total Fr. 1'204.10.", 'DE')).toBe('Total 1.204,10 €.');
  });

  it('Vorlage mit Daten (Mail): nur der Vorlagentext wird umgeschrieben', () => {
    const v = landVorlage('DE');
    const s = `Regie ${v.d('Bauhof Franken GmbH')} · ${v.d('Regiebau AG')}: der Regierapport über Fr. 1'234.50 — ${v.d('Treffpunkt Fr. 7 Uhr, Fr. 4.12.2026')}`;
    expect(v.fertig(s)).toBe('Stundenlohnarbeiten Bauhof Franken GmbH · Regiebau AG: der Stundenlohnzettel über 1.234,50 € — Treffpunkt Fr. 7 Uhr, Fr. 4.12.2026');
    const c = landVorlage('CH');
    expect(c.fertig(`Regie ${c.d('Bauhof Franken GmbH')} über Fr. 5.00`)).toBe('Regie Bauhof Franken GmbH über Fr. 5.00');
  });

  it('t() folgt dem aktuellen Land', () => {
    landSetzen('DE');
    expect(t('Guten Tag, der Regierapport 7 ist noch offen.')).toBe('Guten Tag, der Stundenlohnzettel 7 ist noch offen.');
  });

  it('Ersetzungen sind wiederholbar (globale Muster ohne Rest-Zustand)', () => {
    expect(ERSETZUNGEN_DE.length).toBeGreaterThan(10);
    expect(landText('Regierapport', 'DE')).toBe(landText('Regierapport', 'DE'));
    expect(landText('Regie Regie', 'DE')).toBe('Stundenlohnarbeiten Stundenlohnarbeiten');
  });
});

describe('Übersetzer im DOM (nur bei DE eingeschaltet)', () => {
  it('schreibt Textknoten um, lässt anderes stehen (null), Leerraum aussen bleibt', () => {
    expect(landUebersetzen('Regierapport erstellen')).toBe('Stundenlohnzettel erstellen');
    expect(landUebersetzen(' Regie ')).toBe(' Stundenlohnarbeiten ');
    expect(landUebersetzen("Fr. 1'234.50")).toBe('1.234,50 €');
    expect(landUebersetzen('Wochenübersicht')).toBeNull();
    expect(landUebersetzen('')).toBeNull();
  });
});

describe('landDerFirma (Edge Functions)', () => {
  const leser = (antwort: { data: unknown; error: unknown } | Error) => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => (antwort instanceof Error ? Promise.reject(antwort) : Promise.resolve(antwort)) }) }) }),
  });
  it('liest DE, sonst CH — auch ohne Spalte oder bei Störung', async () => {
    expect(await landDerFirma(leser({ data: { land: 'DE' }, error: null }), 'f')).toBe('DE');
    expect(await landDerFirma(leser({ data: { land: 'CH' }, error: null }), 'f')).toBe('CH');
    expect(await landDerFirma(leser({ data: null, error: { code: '42703' } }), 'f')).toBe('CH');
    expect(await landDerFirma(leser(new Error('kein Netz')), 'f')).toBe('CH');
    expect(await landDerFirma(leser({ data: { land: 'DE' }, error: null }), null)).toBe('CH');
  });
});

describe('landAusAntwort (Kundenlink, E-49)', () => {
  it('übernimmt das Land auch aus Fehlerantworten (410/409)', () => {
    landSetzen('CH');
    expect(landAusAntwort({ fehler: 'Dieser Link ist abgelaufen.', land: 'DE' })).toBe(true);
    expect(aktuellesLand()).toBe('DE');
  });
  it('ohne Land (404, Netzfehler) bleibt das Land, wie es ist — nie blind auf CH', () => {
    landSetzen('DE');
    expect(landAusAntwort({ fehler: 'Dieser Link ist ungültig.' })).toBe(false);
    expect(landAusAntwort(null)).toBe(false);
    expect(landAusAntwort({ land: 'AT' })).toBe(false);
    expect(aktuellesLand()).toBe('DE');
    expect(landAusAntwort({ status: 'versendet', land: 'CH' })).toBe(true);
    expect(aktuellesLand()).toBe('CH');
  });
});
