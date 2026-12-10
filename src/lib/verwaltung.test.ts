import { describe, expect, it } from 'vitest';
import { arbeitstagLeiste, briefkopfKurz, briefkopfSchritt, briefkopfStart, hashFuer, lieferwagenZeigen, ohneTechnik, reiterListe, zielAusHash, type BriefkopfAktion } from './verwaltung';

describe('Reiter der Verwaltung (T-70)', () => {
  it('echte Firma: genau fünf Reiter, ohne Kunden/Material/Demo', () => {
    const r = reiterListe({ demo: false });
    expect(r.map((x) => x.text)).toEqual(['Mitarbeitende', 'Teams', 'Abwesenheiten', 'Baustellen', 'Einstellungen']);
    expect(r.some((x) => x.zusatz)).toBe(false);
  });
  it('Demo-Firma: «Demo» als abgesetzter Zusatz am Schluss', () => {
    const r = reiterListe({ demo: true });
    expect(r).toHaveLength(6);
    expect(r[5]).toEqual({ id: 'demo', text: 'Demo', zusatz: true });
  });
});

describe('alte Links führen an den neuen Ort', () => {
  const echt = { demo: false, material: false };
  const demoMat = { demo: true, material: true };
  it('die fünf Reiter direkt', () => {
    for (const h of ['mitarbeiter', 'teams', 'abwesenheiten', 'einstellungen'] as const) {
      expect(zielAusHash('#' + h, echt)).toEqual({ reiter: h, teil: 'baustellen', anker: null });
    }
    expect(zielAusHash('#baustellen', echt)).toEqual({ reiter: 'baustellen', teil: 'baustellen', anker: null });
  });
  it('#kunden → Baustellen, Unterbereich Kunden', () => {
    expect(zielAusHash('#kunden', echt)).toEqual({ reiter: 'baustellen', teil: 'kunden', anker: null });
  });
  it('#material → Einstellungen, Material-Schnellwahl nur mit funk_material', () => {
    expect(zielAusHash('#material', demoMat)).toEqual({ reiter: 'einstellungen', teil: 'baustellen', anker: 'material' });
    expect(zielAusHash('#material', echt)).toEqual({ reiter: 'einstellungen', teil: 'baustellen', anker: null });
  });
  it('#demo nur in der Demo-Firma, sonst Mitarbeitende', () => {
    expect(zielAusHash('#demo', demoMat).reiter).toBe('demo');
    expect(zielAusHash('#demo', echt).reiter).toBe('mitarbeiter');
  });
  it('leer, unbekannt, Gross/Klein', () => {
    expect(zielAusHash('', echt).reiter).toBe('mitarbeiter');
    expect(zielAusHash('#gibtsnicht', echt).reiter).toBe('mitarbeiter');
    expect(zielAusHash('#Kunden', echt)).toMatchObject({ reiter: 'baustellen', teil: 'kunden' });
  });
  it('hashFuer ist die Umkehrung', () => {
    expect(hashFuer('baustellen', 'kunden')).toBe('#kunden');
    expect(hashFuer('baustellen')).toBe('#baustellen');
    expect(hashFuer('einstellungen')).toBe('#einstellungen');
    expect(zielAusHash(hashFuer('baustellen', 'kunden'), echt)).toMatchObject({ reiter: 'baustellen', teil: 'kunden' });
  });
});

describe('Lieferwagen nur, wenn es die Firma betrifft', () => {
  it('Spalte fehlt → nie', () => { expect(lieferwagenZeigen(null, 3)).toBe(false); });
  it('Betrag gesetzt → immer (sonst liesse er sich nicht ausschalten)', () => { expect(lieferwagenZeigen(10000, 0)).toBe(true); });
  it('aus und keine Externen → nicht', () => { expect(lieferwagenZeigen(0, 0)).toBe(false); });
  it('aus, aber Externe → ja', () => { expect(lieferwagenZeigen(0, 2)).toBe(true); });
  it('Externe unbekannt → lieber zeigen', () => { expect(lieferwagenZeigen(0, null)).toBe(true); });
});

describe('Fehler ohne Technik', () => {
  it('Migrationsnummern verschwinden', () => {
    const t = ohneTechnik('Die Datenbank kennt diese Einstellung noch nicht — Migration 0026 fehlt.');
    expect(t).not.toMatch(/Migration|00\d\d/);
    expect(t).toMatch(/PureFlow/);
    expect(ohneTechnik('Die Datenbank lässt das nicht zu. Entweder ist Migration 0019 noch nicht eingespielt, oder …')).not.toMatch(/0019/);
  });
  it('andere Fehler bleiben', () => {
    expect(ohneTechnik('Keine Verbindung.')).toBe('Keine Verbindung.');
  });
});

describe('Zeitleiste des Arbeitstags', () => {
  const a = { beginn: 420, mittagVon: 720, mittagBis: 780 };
  it('Gerüst GmbH: 7:00, Pause 9:00–9:15 immer abgezogen, 8.4 h → voll um 16:39', () => {
    const l = arbeitstagLeiste(a, { von: 540, bis: 555, immer: true }, 504);
    // Vormittag 4.75 h bezahlt, Rest 3.65 h = 219 Min. ab 13:00
    expect(l.voll).toBe(780 + 219);
    expect(l.teile.map((t) => t.art)).toEqual(['arbeit', 'pause', 'arbeit', 'mittag', 'arbeit']);
    expect(l.teile[1]).toEqual({ art: 'pause', von: 540, bis: 555, bezahlt: false });
    expect(l.von).toBe(420);
    expect(l.bis).toBe(l.voll);
  });
  it('Pause nur auf Knopfdruck: zählt als Arbeit, steht aber da', () => {
    const l = arbeitstagLeiste(a, { von: 540, bis: 570, immer: false }, 504);
    expect(l.voll).toBe(780 + 204); // 5 h am Morgen, 3.4 h am Nachmittag
    expect(l.teile[1].bezahlt).toBe(true);
  });
  it('späterer Feierabend (Live-Standort) verlängert die Leiste mit Überstunden', () => {
    const l = arbeitstagLeiste(a, { von: 540, bis: 555, immer: true }, 504, 1080);
    expect(l.bis).toBe(1080);
    expect(l.teile.at(-1)).toEqual({ art: 'ueber', von: 999, bis: 1080 });
  });
  it('kurzer Normaltag endet am Vormittag', () => {
    const l = arbeitstagLeiste({ beginn: 420, mittagVon: 840, mittagBis: 900 }, { von: 540, bis: 555, immer: true }, 360);
    expect(l.voll).toBe(420 + 360 + 15);
  });
  it('Teile lückenlos von Beginn bis Ende', () => {
    const l = arbeitstagLeiste(a, { von: 540, bis: 555, immer: true }, 504, 1080);
    for (let i = 1; i < l.teile.length; i++) expect(l.teile[i].von).toBe(l.teile[i - 1].bis);
    expect(l.teile[0].von).toBe(l.von);
    expect(l.teile.at(-1)!.bis).toBe(l.bis);
  });
});

describe('Briefkopf: Schliessen ohne Speichern (E-83)', () => {
  const alt = { name: 'We-Plan', adresse: 'Industriestrasse 12, 3052 Zollikofen', tel: '' };
  const lauf = (...aktionen: BriefkopfAktion<typeof alt>[]) => aktionen.reduce(briefkopfSchritt, briefkopfStart(alt));

  it('Name ändern, Schliessen → Rückfrage, Zeile zeigt weiter den gespeicherten Namen', () => {
    const z = lauf({ typ: 'oeffnen' }, { typ: 'aendern', feld: 'name', wert: 'Falsch AG' }, { typ: 'schliessen' });
    expect(z.fragen).toBe(true);
    expect(z.offen).toBe(true);
    expect(briefkopfKurz(z.gespeichert)).toBe('We-Plan · Industriestrasse 12, 3052 Zollikofen');
  });
  it('Verwerfen stellt den gespeicherten Stand wieder her — auch beim nächsten Öffnen', () => {
    const z = lauf({ typ: 'oeffnen' }, { typ: 'aendern', feld: 'name', wert: 'Falsch AG' }, { typ: 'schliessen' }, { typ: 'verwerfen' });
    expect(z.offen).toBe(false);
    expect(z.entwurf).toEqual(alt);
    expect(briefkopfSchritt(z, { typ: 'oeffnen' }).entwurf.name).toBe('We-Plan');
  });
  it('Weiter bearbeiten lässt den Entwurf stehen', () => {
    const z = lauf({ typ: 'oeffnen' }, { typ: 'aendern', feld: 'name', wert: 'Neu AG' }, { typ: 'schliessen' }, { typ: 'weiter' });
    expect(z).toMatchObject({ offen: true, fragen: false });
    expect(z.entwurf.name).toBe('Neu AG');
  });
  it('ohne Änderung klappt Schliessen gleich zu (auch wenn hin und zurück getippt)', () => {
    expect(lauf({ typ: 'oeffnen' }, { typ: 'schliessen' })).toMatchObject({ offen: false, fragen: false });
    expect(lauf({ typ: 'oeffnen' }, { typ: 'aendern', feld: 'name', wert: 'X' }, { typ: 'aendern', feld: 'name', wert: 'We-Plan' }, { typ: 'schliessen' }).offen).toBe(false);
  });
  it('nach dem Speichern ist der Entwurf der neue gespeicherte Stand', () => {
    const z = lauf({ typ: 'oeffnen' }, { typ: 'aendern', feld: 'name', wert: 'Neu AG' }, { typ: 'gespeichert' });
    expect(z.offen).toBe(false);
    expect(briefkopfKurz(z.gespeichert)).toBe('Neu AG · Industriestrasse 12, 3052 Zollikofen');
  });
  it('Kurzfassung leer, wenn nichts erfasst', () => {
    expect(briefkopfKurz({ name: ' ', adresse: '' })).toBe('');
  });
});
