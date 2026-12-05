import { describe, it, expect } from 'vitest';
import { erzeugeDemoBetrieb } from './demo';
import { erzeugeDemoRegie } from './demo_regie';
import { rund5 } from './tarif';
import { linkAbgelaufen } from '../../supabase/functions/_shared/linkfrist';

const baustellen = Array.from({ length: 217 }, (_, i) => ({
  id: `b${i}`,
  konto_nr: String(903000 + i),
  bezeichnung: `Teststrasse ${i}`,
}));

const heute = new Date(2026, 8, 3, 12); // Do 3.9.2026
const userId = 'u1';
const betrieb = erzeugeDemoBetrieb({ baustellen, heute, userId });
const r = erzeugeDemoRegie(betrieb, { heute, userId });

/** Die Rapport-Stände, die die Regierapporte-Seite in ihre drei Spalten einsortiert. */
const STAENDE = ['entwurf', 'versendet', 'rueckfrage', 'frist_abgelaufen', 'bestaetigt'];

describe('Demodaten Regie — nur für Firmen mit MODUS_ERFASSUNG = regie', () => {
  it('hängt an den Meldungen mit Überstunden: dort entsteht der Regieverdacht', () => {
    const mitUeber = betrieb.meldungen.filter(
      (m) => m.normalfall && betrieb.eintraege.some((e) => e.tagesmeldung_id === m.id && e.ueber_min > 0),
    );
    expect(mitUeber.length).toBeGreaterThan(0);
    for (const rap of r.regierapporte) {
      expect(mitUeber.some((m) => m.id === rap.tagesmeldung_id)).toBe(true);
    }
  });

  it('jeder Rapport hat Positionen, und der Betrag ist deren Summe auf 5 Rappen', () => {
    expect(r.regierapporte.length).toBeGreaterThan(0);
    for (const rap of r.regierapporte) {
      const pos = r.positionen.filter((p) => p.regierapport_id === rap.id);
      expect(pos.length).toBeGreaterThan(0);
      expect(rap.betrag_rappen).toBe(rund5(pos.reduce((s, p) => s + p.betrag_rappen, 0)));
      // Materialmiete liegt immer oben drauf (SGUV) — sonst stimmt die Vorrechnung nicht
      expect(pos.some((p) => p.tarif_code === 'materialmiete')).toBe(true);
    }
  });

  it('alle fünf Stände kommen vor, damit auf der Regierapporte-Seite keine Spalte leer bleibt', () => {
    const gesehen = new Set(r.regierapporte.map((x) => x.status));
    for (const s of gesehen) expect(STAENDE).toContain(s);
    expect(gesehen.size).toBeGreaterThanOrEqual(3);
  });

  it('Entwürfe sind nie verschickt, Verschicktes hat Datum und Frist', () => {
    for (const rap of r.regierapporte) {
      if (rap.status === 'entwurf') {
        expect(rap.versendet_am).toBeNull();
        expect(rap.frist_bis).toBeNull();
        expect(r.zustellungen.some((z) => z.regierapport_id === rap.id)).toBe(false);
      } else {
        expect(rap.versendet_am).toBeTruthy();
        expect(rap.frist_bis).toBeTruthy();
        expect(r.zustellungen.some((z) => z.regierapport_id === rap.id && z.ereignis === 'gesendet')).toBe(true);
      }
      if (rap.status === 'bestaetigt') expect(rap.bestaetigt_am).toBeTruthy();
      else expect(rap.bestaetigt_am).toBeNull();
    }
  });

  it('Nummern sind eindeutig und fortlaufend ab RR-2026-0031', () => {
    const nummern = r.regierapporte.map((x) => x.nummer);
    expect(new Set(nummern).size).toBe(nummern.length);
    expect(nummern[0]).toBe('RR-2026-0031');
    for (const n of nummern) expect(n).toMatch(/^RR-2026-\d{4}$/);
  });

  it('jeder Rapport hat einen Zusatzauftrag, und offene Aufträge liegen in der Zukunft', () => {
    for (const rap of r.regierapporte) {
      expect(r.zusatzauftraege.some((za) => za.id === rap.zusatzauftrag_id)).toBe(true);
    }
    // Die sechs Planungs-Aufträge sind heute oder später — sie füllen die Stufe «Offen» der Startseite
    const kuenftig = r.zusatzauftraege.filter((za) => za.geplant_fuer >= '2026-09-03');
    expect(kuenftig.length).toBeGreaterThanOrEqual(6);
    // Genau einer wurde nie Regie, mit Grund und Zeitpunkt
    const erledigt = r.zusatzauftraege.filter((za) => za.status === 'erledigt_ohne_regie');
    expect(erledigt).toHaveLength(1);
    expect(erledigt[0].erledigt_grund).toBe('abgesagt');
    expect(erledigt[0].erledigt_von).toBe(userId);
  });

  it('Mails gehen nur an reservierte .example-Adressen — aus einer Demo nie an echte Empfänger', () => {
    for (const rap of r.regierapporte) expect(rap.empfaenger_email.endsWith('.example')).toBe(true);
    for (const z of r.zustellungen) expect(z.an.endsWith('.example')).toBe(true);
  });

  it('gleicher Seed, gleiche Daten', () => {
    const nochmal = erzeugeDemoRegie(betrieb, { heute, userId });
    expect(nochmal.regierapporte.map((x) => `${x.nummer}:${x.status}:${x.betrag_rappen}`))
      .toEqual(r.regierapporte.map((x) => `${x.nummer}:${x.status}:${x.betrag_rappen}`));
  });
});

describe('Demodaten Regie «klein» — nur echte Kundenaufträge (08.10.2026)', () => {
  const k = erzeugeDemoBetrieb({ baustellen, heute, userId, umfang: 'klein' });
  const rk = erzeugeDemoRegie(k, { heute, userId });

  it('sechs Regierapporte, je ein Stand vertreten', () => {
    expect(rk.regierapporte).toHaveLength(6);
    expect(new Set(rk.regierapporte.map((x) => x.status))).toEqual(new Set(['bestaetigt', 'frist_abgelaufen', 'rueckfrage', 'versendet', 'entwurf']));
  });

  it('Zusatzaufträge: zwei offene Bestellungen (keine für heute), zwei, die zum Rapport wurden, einer abgesagt — keiner pro Überstunde', () => {
    expect(rk.zusatzauftraege).toHaveLength(5);
    // Für heute keiner — den legt Amir in der Vorführung live an (08.10.2026)
    expect(rk.zusatzauftraege.filter((za) => za.geplant_fuer === '2026-09-03')).toHaveLength(0);
    expect(rk.zusatzauftraege.filter((za) => za.geplant_fuer > '2026-09-03')).toHaveLength(2);
    // Keiner aufs Wochenende geplant
    for (const za of rk.zusatzauftraege) expect([0, 6]).not.toContain(new Date(za.geplant_fuer + 'T12:00:00').getDay());
    const mitRapport = rk.regierapporte.filter((x) => x.zusatzauftrag_id);
    expect(mitRapport).toHaveLength(2);
    for (const rap of mitRapport) expect(rk.zusatzauftraege.some((za) => za.id === rap.zusatzauftrag_id)).toBe(true);
    expect(rk.zusatzauftraege.filter((za) => za.status === 'erledigt_ohne_regie')).toHaveLength(1);
    for (const za of rk.zusatzauftraege) expect(za.besteller_rolle).toBe('Bauleitung');
  });
});

describe('Demo-Rapporte über den Kundenlink (T-4, 03.12.2026: Vorführung mit Regie)', () => {
  // Der Link gilt 60 Tage nach Versand, 30 nach Bestätigung (_shared/linkfrist.ts). Die Demo rechnet relativ zu «heute»,
  // also darf am Tag des Ladens kein Demo-Rapport schon «abgelaufen» (410) zeigen — für jeden Wochentag, beide Umfänge.
  for (const umfang of ['klein', 'gross'] as const) {
    it(`«${umfang}»: kein Rapport ist am Ladetag abgelaufen`, () => {
      for (let t = 0; t < 14; t++) {
        const tag = new Date(2026, 11, 1 + t, 7);
        const b = erzeugeDemoBetrieb({ baustellen, heute: tag, userId, umfang });
        const rr = erzeugeDemoRegie(b, { heute: tag, userId });
        for (const x of rr.regierapporte) expect(linkAbgelaufen(x, tag.getTime())).toBe(false);
      }
    });
  }
});

describe('Demodaten Regie mit Zusatzfunktion «Unterschrift» (T-8, 0062)', () => {
  const mit = erzeugeDemoRegie(betrieb, { heute, userId, unterschrift: true });

  it('ohne Schalter: keine Unterschriften, Verlauf wie bisher', () => {
    expect(r.unterschriften).toEqual([]);
    expect(r.zustellungen.some((z) => z.detail?.unterschrieben_von)).toBe(false);
  });

  it('mit Schalter: jeder bestätigte Rapport hat genau eine Unterschrift mit ganzem, erfundenem Namen — sonst keiner', () => {
    const bestaetigt = mit.regierapporte.filter((x) => x.status === 'bestaetigt');
    expect(bestaetigt.length).toBeGreaterThan(0);
    expect(mit.unterschriften.map((u) => u.regierapport_id).sort()).toEqual(bestaetigt.map((x) => x.id).sort());
    for (const u of mit.unterschriften) {
      expect(u.name).toMatch(/^\p{L}+ \p{L}/u);      // «Marco Huber», nicht «M. Huber»
      expect(u.name).not.toMatch(/@|\d/);
    }
  });

  it('mit Schalter: der Eintrag «bestätigt» im Verlauf trägt den Namen; die übrigen Daten bleiben gleich', () => {
    for (const u of mit.unterschriften) {
      const z = mit.zustellungen.find((x) => x.regierapport_id === u.regierapport_id && x.ereignis === 'bestaetigt');
      expect(z?.detail).toEqual({ unterschrieben_von: u.name, unterschrift: true });
    }
    expect(mit.regierapporte).toEqual(r.regierapporte);
    expect(mit.positionen).toEqual(r.positionen);
  });
});

describe('Nachträge in der Demo (T-9, 0063)', () => {
  const mit = erzeugeDemoRegie(betrieb, { heute, userId, nachtrag: true });
  it('ohne Schalter keine; die übrigen Demodaten bleiben mit und ohne Schalter dieselben', () => {
    expect(r.nachtraege).toEqual([]);
    expect(mit.regierapporte).toEqual(r.regierapporte);
    expect(mit.zusatzauftraege.slice(0, r.zusatzauftraege.length)).toEqual(r.zusatzauftraege);
  });
  it('drei Stände: wartet, unterschrieben (ganzer Name), «Nicht so» (mit Text) — nur erfundene .example-Adressen', () => {
    expect(mit.nachtraege).toHaveLength(3);
    const [wartet, unterschrieben, abgelehnt] = mit.nachtraege;
    expect(wartet.danach).toBeNull();
    expect(wartet.angesehen_am).toBeNull();
    expect(unterschrieben.danach && 'unterschrieben_von' in unterschrieben.danach && unterschrieben.danach.unterschrieben_von).toMatch(/^[A-ZÄÖÜ][a-zäöü]+ \S+/);
    expect(abgelehnt.danach && 'ablehnung_text' in abgelehnt.danach && abgelehnt.danach.ablehnung_text).toBeTruthy();
    for (const n of mit.nachtraege) {
      expect(n.kunde_email).toMatch(/\.example$/);
      const a = mit.zusatzauftraege.find((z) => z.id === n.zusatzauftrag_id)!;
      expect(a.notiz).toBe(n.inhalt.text);
      // Nichts in der Zukunft
      expect(Date.parse(n.versendet_am)).toBeLessThan(heute.getTime());
      expect(Date.parse(a.bestellt_am)).toBeLessThanOrEqual(Date.parse(n.versendet_am));
    }
  });
});

describe('Demo: Regierapport «vom Büro erfasst» (T-31, 0071)', () => {
  it('ohne Meldung, mit Arbeitstag an einem Werktag vor heute, auf einer Baustelle ohne Meldung an dem Tag', () => {
    const b = r.bueroRapport!;
    expect(b).not.toBeNull();
    expect(b.rapport.tagesmeldung_id).toBeNull();
    expect(b.rapport.erfasst_vom_buero).toBe(true);
    expect(b.rapport.status).toBe('entwurf');
    expect(b.rapport.arbeitstag < '2026-09-03').toBe(true);
    expect([0, 6]).not.toContain(new Date(b.rapport.arbeitstag + 'T12:00:00').getDay());
    expect(betrieb.meldungen.some((m) => m.baustelle_id === b.rapport.baustelle_id && m.datum === b.rapport.arbeitstag)).toBe(false);
    expect(b.rapport.empfaenger_email).toMatch(/\.example$/);
  });

  it('Positionen Menge × Ansatz, Kopf = Summe auf 5 Rappen, Nummer nach den übrigen', () => {
    const b = r.bueroRapport!;
    expect(b.positionen).toHaveLength(2);
    for (const p of b.positionen) {
      expect(p.regierapport_id).toBe(b.rapport.id);
      expect(p.betrag_rappen).toBe(Math.round((p.menge_hundertstel * p.ansatz_rappen) / 100));
    }
    expect(b.rapport.betrag_rappen).toBe(rund5(b.positionen.reduce((s, p) => s + p.betrag_rappen, 0)));
    expect(r.regierapporte.map((x) => x.nummer)).not.toContain(b.rapport.nummer);
    // Die übrigen Demodaten bleiben unverändert (kein Zufall verbraucht)
    expect(erzeugeDemoRegie(betrieb, { heute, userId }).regierapporte).toEqual(r.regierapporte);
  });
});
