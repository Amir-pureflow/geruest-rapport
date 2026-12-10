import { describe, it, expect } from 'vitest';
import { erzeugeDemoBetrieb, type DemoBetrieb } from './demo';
import { bautagebuchDemoAnpassen } from './demo_bautagebuch';
import { bautagebuchBauen, ganzZuschneiden, alleTexte, ohneBetraege, type BautagebuchRoh } from './bautagebuch';

const baustellen = Array.from({ length: 60 }, (_, i) => ({ id: `b${i}`, konto_nr: String(903000 + i), bezeichnung: `Teststrasse ${i}` }));
const heute = new Date(2026, 11, 10, 12); // Do 10.12.2026

function neu(): DemoBetrieb {
  return erzeugeDemoBetrieb({ baustellen, heute, userId: 'u1', umfang: 'klein' });
}

/** Rohdaten so, wie `bautagebuch_daten` sie aus dem gespeicherten Demo-Betrieb liefern würde */
function rohAus(d: DemoBetrieb, plan: NonNullable<ReturnType<typeof bautagebuchDemoAnpassen>>): BautagebuchRoh {
  const b = d.baustellen.find((x) => x.id === plan.baustelle_id)!;
  const meld = d.meldungen.filter((m) => m.baustelle_id === b.id);
  const name = (id: string) => d.mitarbeiter.find((m) => m.id === id)?.name ?? null;
  const teamIds = new Set([...meld.map((m) => m.team_id), ...d.jahresplan.filter((j) => j.baustelle_id === b.id).map((j) => j.team_id)]);
  const daten = meld.map((m) => m.datum).sort();
  return {
    baustelle: { id: b.id, konto_nr: b.konto_nr, bezeichnung: b.bezeichnung, strasse: b.strasse, plz: b.plz, ort: b.ort },
    kunde: null,
    firma: { name: 'We-Plan', land: 'CH', regie: false, material: false, chat: false, nachtrag: false },
    erstellt_von: 'Büro',
    erste_meldung: daten[0] ?? null,
    letzte_meldung: daten[daten.length - 1] ?? null,
    teams: d.teams.filter((t) => teamIds.has(t.id)).map((t) => ({ id: t.id, name: t.bezeichnung })),
    meldungen: meld.map((m) => ({
      id: m.id, datum: m.datum, team_id: m.team_id, normalfall: m.normalfall, abweichung_typ: m.abweichung_typ,
      transkript: m.transkript, transkript_sprache: m.transkript_sprache, transkript_quelle: m.transkript_quelle,
      audio: m.audio_sekunden != null, gemeldet_am: m.erfasst_am, status: m.status,
      zeiten: d.eintraege.filter((e) => e.tagesmeldung_id === m.id).map((e) => ({ ...e, name: name(e.mitarbeiter_id) })),
    })),
    einsaetze: d.jahresplan.filter((j) => j.baustelle_id === b.id).map((j) => ({ team_id: j.team_id, von: j.von, bis: j.bis, beginn_min: null, treffpunkt: null, hinweis: null })),
    wetter: plan.wetter,
    fotos: plan.fotos.map((f, i) => ({ pfad: `f/${i}.jpg`, datum: d.meldungen.find((m) => m.id === f.meldung_id)!.datum, zeit: f.erstellt_am, quelle: 'meldung' as const, titel: null, team_id: plan.team_id })),
    material: [], auftraege: [], regie: [], ausfaelle: [],
  };
}

describe('Demo fürs Bautagebuch', () => {
  it('Team 3 arbeitet ab dem vorletzten Montag auf seiner aktuellen Baustelle, ohne Doppelbelegung', () => {
    const d = neu();
    const plan = bautagebuchDemoAnpassen(d, heute)!;
    expect(plan).not.toBeNull();
    const team = d.teams[2];
    const einsaetze = d.jahresplan.filter((j) => j.team_id === team.id).sort((a, b) => a.von.localeCompare(b.von));
    const haupt = einsaetze.find((j) => j.baustelle_id === plan.baustelle_id && j.von === '2026-11-23');
    expect(haupt).toBeDefined();
    for (let i = 1; i < einsaetze.length; i++) expect(einsaetze[i].von > einsaetze[i - 1].bis).toBe(true);
    // Meldungen und Zeiten der vorletzten Woche hängen an der Baustelle (Konto mitgezogen)
    const vorletzte = d.meldungen.filter((m) => m.team_id === team.id && m.datum >= '2026-11-23' && m.datum <= '2026-11-27');
    expect(vorletzte.length).toBe(5);
    const konto = d.baustellen.find((b) => b.id === plan.baustelle_id)!.konto_nr;
    for (const m of vorletzte) {
      expect(m.baustelle_id).toBe(plan.baustelle_id);
      for (const e of d.eintraege.filter((x) => x.tagesmeldung_id === m.id)) { expect(e.baustelle_id).toBe(plan.baustelle_id); expect(e.konto_nr).toBe(konto); }
    }
  });

  it('Frost, Regen, Sturm und der Tag ohne Meldung stehen so im Bautagebuch', () => {
    const d = neu();
    const plan = bautagebuchDemoAnpassen(d, heute)!;
    const roh = rohAus(d, plan);
    const z = ganzZuschneiden(roh, '2026-12-10')!;
    expect(z.von).toBe('2026-11-23');
    const bt = bautagebuchBauen(roh, z, { namenAusblenden: false, fotos: true, land: 'CH', heute: '2026-12-10' });
    const tag = (iso: string) => bt.tage.find((t) => t.datum === iso)!;

    // Frost-Montag: Beginn 8:00, Sprachnotiz übersetzt aus dem Italienischen
    const frost = tag('2026-11-23');
    expect(frost.wetter?.warnungen.some((w) => w.art === 'frost')).toBe(true);
    expect(frost.teams[0].notiz?.text).toContain('vereist');
    // Regen-Freitag: Viel Regen, um drei Schluss
    const regen = tag('2026-11-27');
    expect(regen.wetter?.warnungen.some((w) => w.art === 'starkregen')).toBe(true);
    expect(regen.wetterTag).toBe(true);
    // Sturm-Donnerstag: 2.5 h je Person, Sturm hervorgehoben, zwei Fotos
    const sturm = tag('2026-12-03');
    expect(sturm.wetter?.warnungen[0].art).toBe('sturm');
    expect(sturm.wetterTag).toBe(true);
    expect(sturm.teams[0].notiz?.text).toContain('Sturmwarnung');
    expect(sturm.fotos.length).toBe(2);
    const personen = sturm.teams[0].personen.length;
    expect(sturm.personenMin).toBe(personen * 150);
    // Freitag danach: eingeplant, keine Meldung
    expect(tag('2026-12-04').geplantOhneMeldung).toEqual([d.teams[2].bezeichnung]);
    expect(tag('2026-12-04').teams).toHaveLength(0);
    // Heute ist noch nichts gemeldet — das ist keine Lücke, die Meldung kommt am Abend
    expect(tag('2026-12-10').geplantOhneMeldung).toEqual([]);
    expect(tag('2026-12-10').ausstehend).toEqual([d.teams[2].bezeichnung]);

    expect(bt.zusammenfassung.tageSturm).toBeGreaterThanOrEqual(1);
    expect(bt.zusammenfassung.tageFrost).toBeGreaterThanOrEqual(1);
    expect(bt.zusammenfassung.tageOhneMeldungGeplant).toBe(1);
    expect(bt.zusammenfassung.fotos).toBe(plan.fotos.length);
    expect(ohneBetraege(alleTexte(bt))).toBe(true);
  });

  it('Wetter jeden Tag bis heute, nie in der Zukunft; Fotos nur an Tagen mit Meldung', () => {
    const d = neu();
    const plan = bautagebuchDemoAnpassen(d, heute)!;
    expect(plan.wetter[0].datum).toBe('2026-11-23');
    expect(plan.wetter[plan.wetter.length - 1].datum).toBe('2026-12-10');
    expect(plan.wetter).toHaveLength(18);
    expect(plan.wetter.every((w) => w.quelle === 'demo')).toBe(true);
    const ids = new Set(d.meldungen.map((m) => m.id));
    expect(plan.fotos.length).toBeGreaterThanOrEqual(6);
    expect(plan.fotos.every((f) => ids.has(f.meldung_id))).toBe(true);
    // gelöschte Freitagsmeldung: keine Zeiten und keine Freigaben bleiben hängen
    const eintragIds = new Set(d.eintraege.map((e) => e.id));
    expect(d.eintraege.every((e) => ids.has(e.tagesmeldung_id))).toBe(true);
    expect(d.freigaben.every((f) => eintragIds.has(f.zeiteintrag_id))).toBe(true);
  });

  it('Montag am Wochenanfang: nichts in der Zukunft, kein Absturz', () => {
    const mo = new Date(2026, 11, 7, 7);
    const d = erzeugeDemoBetrieb({ baustellen, heute: mo, userId: 'u1', umfang: 'klein' });
    const plan = bautagebuchDemoAnpassen(d, mo)!;
    expect(plan.wetter.every((w) => w.datum <= '2026-12-07')).toBe(true);
    expect(plan.fotos.every((f) => f.erstellt_am < new Date(2026, 11, 8).toISOString())).toBe(true);
  });
});
