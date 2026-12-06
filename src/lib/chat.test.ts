import { describe, expect, it } from 'vitest';
import {
  MAX_BYTES, absenderText, chatPfad, chatTeamsAus, dateiPruefen, endung, filterZahlen, fotosAus, gekuerzt,
  groesseText, heuteChip, leuteEinsetzen, listenTeamsAus, teamKurz, teamNamenText, teamsAus, teamText, teamWannText, istBild, istEigene, kuerzelVon, listeGruppieren, listenZeit, nachTagen, passtSuche,
  sichtbar, spaeterGesendet, tagText, titelAusName, tonVon, uhr, ungelesenSumme, unterlagePfad, vorschauText, zurueckziehbar, zusammenfuehren,
  type ChatNachricht, type ChatZeile, type TeamEinsatz,
} from './chat';
import { eintragText, type Eintrag } from './posteingang';
import { erzeugeDemoBetrieb } from './demo';
import { erzeugeDemoChat, planPdf } from './demo_chat';
import { MUSTER, WOERTER } from './albanisch_woerter';
import { textUebersetzen } from './uebersetzer';

const JETZT = new Date(2026, 11, 4, 14, 0); // Fr 4.12.2026, 14:00 Ortszeit

function n(t: Partial<ChatNachricht>): ChatNachricht {
  return {
    id: 'n1', baustelle_id: 'b1', seite: 'buero', team_id: null, team_name: null, absender_konto: 'k1', absender_name: 'Erin Keller',
    art: 'text', text: 'Hallo', datei_pfad: null, datei_name: null, datei_typ: null, datei_groesse: null,
    geschrieben_am: JETZT.toISOString(), erstellt_am: JETZT.toISOString(), zurueckgezogen_am: null,
    ...t,
  } as ChatNachricht;
}

describe('Dateien im Chat', () => {
  it('Endung klein, sonst «bin»', () => {
    expect(endung('Plan Ost.PDF')).toBe('pdf');
    expect(endung('foto.jpeg ')).toBe('jpeg');
    expect(endung('ohne')).toBe('bin');
    expect(endung('komisch.d/e')).toBe('bin');
  });

  it('Bilder werden Fotos (ausser HEIC), alles andere Datei', () => {
    expect(istBild('image/jpeg')).toBe(true);
    expect(istBild('', 'x.PNG')).toBe(true);
    expect(istBild('image/heic', 'x.heic')).toBe(false);
    expect(dateiPruefen({ name: 'a.jpg', size: 30 * 1024 * 1024, type: 'image/jpeg' })).toEqual({ ok: true, art: 'foto' });
    expect(dateiPruefen({ name: 'plan.pdf', size: 1000, type: 'application/pdf' })).toEqual({ ok: true, art: 'datei' });
  });

  it('sperrt leere, zu grosse und ausführbare Dateien', () => {
    expect(dateiPruefen({ name: 'a.pdf', size: 0 })).toMatchObject({ ok: false, fehler: 'Die Datei ist leer.' });
    expect(dateiPruefen({ name: 'a.pdf', size: MAX_BYTES + 1, type: 'application/pdf' })).toMatchObject({ ok: false, fehler: 'Zu gross (20.0 MB) — höchstens 20 MB.' });
    expect(dateiPruefen({ name: 'a.pdf', size: MAX_BYTES, type: 'application/pdf' }).ok).toBe(true);
    for (const name of ['x.exe', 'x.html', 'x.svg', 'x.js']) expect(dateiPruefen({ name, size: 10 }).ok).toBe(false);
    expect(dateiPruefen({ name: 'x.txt', size: 10, type: 'text/html' }).ok).toBe(false);
  });

  it('Grösse lesbar', () => {
    expect(groesseText(512)).toBe('512 B');
    expect(groesseText(820 * 1024)).toBe('820 KB');
    expect(groesseText(1.4 * 1024 * 1024)).toBe('1.4 MB');
    expect(groesseText(null)).toBe('0 B');
  });

  it('Pfade, wie 0066 sie prüft', () => {
    expect(chatPfad('b1', 'n1', 'd1', 'pdf')).toBe('baustellen/b1/chat/n1/d1.pdf');
    expect(unterlagePfad('b1', 'u1', 'pdf')).toBe('baustellen/b1/unterlagen/u1.pdf');
  });

  it('Titel aus dem Dateinamen', () => {
    expect(titelAusName('Plan_Ost-Fassade_v2.pdf')).toBe('Plan Ost-Fassade v2');
    expect(titelAusName('.pdf')).toBe('Unterlage');
  });
});

describe('Anzeige', () => {
  it('eigene Nachrichten: Büro = Büro-Seite, Team = nur das eigene Team', () => {
    expect(istEigene(n({ seite: 'buero' }), { seite: 'buero' })).toBe(true);
    expect(istEigene(n({ seite: 'team', team_id: 't1' }), { seite: 'buero' })).toBe(false);
    expect(istEigene(n({ seite: 'team', team_id: 't1' }), { seite: 'team', team: 't1' })).toBe(true);
    expect(istEigene(n({ seite: 'team', team_id: 't2' }), { seite: 'team', team: 't1' })).toBe(false);
    expect(istEigene(n({ seite: 'buero' }), { seite: 'team', team: 't1' })).toBe(false);
  });

  it('Absender: Team mit Vorname, Büro mit Namen', () => {
    expect(absenderText(n({ seite: 'team', team_name: 'Team 2', absender_name: 'Nuhi Berisha' }))).toBe('Team 2 · Nuhi');
    expect(absenderText(n({ seite: 'team', team_name: null, absender_name: null }))).toBe('Team');
    expect(absenderText(n({ seite: 'buero', absender_name: 'Erin Keller' }))).toBe('Erin Keller');
    expect(absenderText(n({ seite: 'buero', absender_name: ' ' }))).toBe('Büro');
  });

  it('Vorschau', () => {
    expect(vorschauText('foto', null, null)).toBe('Foto');
    expect(vorschauText('foto', ' Gerüst Ost ', null)).toBe('Foto · Gerüst Ost');
    expect(vorschauText('datei', null, 'Plan.pdf')).toBe('Plan.pdf');
    expect(vorschauText('text', ' Hallo ', null)).toBe('Hallo');
  });

  it('Tage und Zeiten', () => {
    expect(tagText(new Date(2026, 11, 4, 7, 5).toISOString(), JETZT)).toBe('Heute');
    expect(tagText(new Date(2026, 11, 3, 7, 5).toISOString(), JETZT)).toBe('Gestern');
    expect(tagText(new Date(2026, 11, 2, 7, 5).toISOString(), JETZT)).toBe('Mi 2.12.');
    expect(listenZeit(new Date(2026, 11, 4, 7, 5).toISOString(), JETZT)).toBe('07:05');
    expect(listenZeit(new Date(2026, 11, 3, 7, 5).toISOString(), JETZT)).toBe('Gestern');
  });

  it('neueste unten, nach Tagen gruppiert', () => {
    const g = nachTagen([
      n({ id: 'c', erstellt_am: new Date(2026, 11, 4, 9).toISOString() }),
      n({ id: 'a', erstellt_am: new Date(2026, 11, 3, 16).toISOString() }),
      n({ id: 'b', erstellt_am: new Date(2026, 11, 4, 8).toISOString() }),
    ], JETZT);
    expect(g.map((x) => x.tag)).toEqual(['Gestern', 'Heute']);
    expect(g[1].nachrichten.map((x) => x.id)).toEqual(['b', 'c']);
  });

  it('offline geschrieben: «geschrieben …» erst ab 10 Minuten Abstand', () => {
    const e = JETZT.toISOString();
    expect(spaeterGesendet({ geschrieben_am: new Date(JETZT.getTime() - 5 * 60000).toISOString(), erstellt_am: e })).toBe(false);
    expect(spaeterGesendet({ geschrieben_am: new Date(JETZT.getTime() - 11 * 60000).toISOString(), erstellt_am: e })).toBe(true);
  });

  it('zurückziehen: nur eigene, nur 5 Minuten, nicht wartende, nicht doppelt', () => {
    const vor = (min: number) => new Date(JETZT.getTime() - min * 60000).toISOString();
    expect(zurueckziehbar(n({ erstellt_am: vor(4) }), 'k1', JETZT)).toBe(true);
    expect(zurueckziehbar(n({ erstellt_am: vor(6) }), 'k1', JETZT)).toBe(false);
    expect(zurueckziehbar(n({ erstellt_am: vor(1) }), 'k2', JETZT)).toBe(false);
    expect(zurueckziehbar(n({ erstellt_am: vor(1) }), null, JETZT)).toBe(false);
    expect(zurueckziehbar(n({ erstellt_am: vor(1), lokal: {} }), 'k1', JETZT)).toBe(false);
    expect(zurueckziehbar(n({ erstellt_am: vor(1), zurueckgezogen_am: vor(0) }), 'k1', JETZT)).toBe(false);
  });

  it('Server und Gerät zusammen: angekommene Nachricht nur einmal', () => {
    const r = zusammenfuehren([n({ id: 'a' }), n({ id: 'b' })], [n({ id: 'b', lokal: {} }), n({ id: 'c', lokal: {} })]);
    expect(r.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(r[1].lokal).toBeUndefined();
  });

  it('T-50: zurückgezogen ist ganz weg — Text, Foto und Datei, eigene und fremde', () => {
    const zz = new Date(2026, 11, 4, 9, 3).toISOString();
    const liste = [
      n({ id: 'a', erstellt_am: new Date(2026, 11, 4, 9, 0).toISOString() }),
      n({ id: 'foto', art: 'foto', text: null, datei_pfad: 'baustellen/b1/chat/foto/x.jpg', datei_name: 'x.jpg', erstellt_am: new Date(2026, 11, 4, 9, 1).toISOString(), zurueckgezogen_am: zz }),
      n({ id: 'text', seite: 'team', team_id: 't2', team_name: 'Team 2', absender_konto: 'k9', erstellt_am: new Date(2026, 11, 4, 9, 2).toISOString(), zurueckgezogen_am: zz }),
      n({ id: 'datei', art: 'datei', text: null, datei_pfad: 'baustellen/b1/chat/datei/p.pdf', datei_name: 'p.pdf', erstellt_am: new Date(2026, 11, 4, 9, 2, 30).toISOString(), zurueckgezogen_am: zz }),
      n({ id: 'b', erstellt_am: new Date(2026, 11, 4, 9, 4).toISOString() }),
    ];
    expect(sichtbar(liste).map((x) => x.id)).toEqual(['a', 'b']);
    expect(zusammenfuehren(liste, []).map((x) => x.id)).toEqual(['a', 'b']);
    const g = nachTagen(liste, JETZT);
    expect(g).toHaveLength(1);
    expect(g[0].nachrichten.map((x) => x.id)).toEqual(['a', 'b']);
    // Fotos-Raster: das zurückgezogene Foto fehlt auch dort
    expect(fotosAus(zusammenfuehren(liste, []))).toEqual([]);
  });

  it('T-50: ein Tag mit nur Zurückgezogenem verschwindet samt Trenner', () => {
    const zz = JETZT.toISOString();
    const g = nachTagen([
      n({ id: 'gestern', erstellt_am: new Date(2026, 11, 3, 16).toISOString(), zurueckgezogen_am: zz }),
      n({ id: 'heute', erstellt_am: new Date(2026, 11, 4, 8).toISOString() }),
    ], JETZT);
    expect(g.map((x) => x.tag)).toEqual(['Heute']);
    expect(nachTagen([n({ id: 'nur', zurueckgezogen_am: zz })], JETZT)).toEqual([]);
  });

  it('T-50: alles zurückgezogen → leere Liste (Leerzustand «Noch keine Nachricht»)', () => {
    const zz = JETZT.toISOString();
    expect(zusammenfuehren([n({ id: 'a', zurueckgezogen_am: zz }), n({ id: 'b', art: 'foto', zurueckgezogen_am: zz })], [])).toEqual([]);
  });

  it('T-50: zurückgezogen auf dem Server, Kopie noch auf dem Gerät → erscheint nicht wieder', () => {
    const r = zusammenfuehren([n({ id: 'a', zurueckgezogen_am: JETZT.toISOString() })], [n({ id: 'a', lokal: {} }), n({ id: 'c', lokal: {} })]);
    expect(r.map((x) => x.id)).toEqual(['c']);
  });

  it('T-50: Kopf (Absender/Zeit) richtet sich nach der vorherigen SICHTBAREN Nachricht', () => {
    // Zwischen zwei Nachrichten von Erin stand eine zurückgezogene von Team 2 — danach folgen sie direkt aufeinander
    const g = nachTagen([
      n({ id: 'a', erstellt_am: new Date(2026, 11, 4, 9, 0, 10).toISOString() }),
      n({ id: 'x', seite: 'team', team_id: 't2', team_name: 'Team 2', erstellt_am: new Date(2026, 11, 4, 9, 0, 20).toISOString(), zurueckgezogen_am: JETZT.toISOString() }),
      n({ id: 'b', erstellt_am: new Date(2026, 11, 4, 9, 0, 30).toISOString() }),
    ], JETZT);
    const [vor, nach] = g[0].nachrichten;
    expect([vor.id, nach.id]).toEqual(['a', 'b']);
    expect(vor.seite === nach.seite && vor.absender_name === nach.absender_name && uhr(vor.erstellt_am) === uhr(nach.erstellt_am)).toBe(true);
  });

  it('Summe der Ungelesenen', () => {
    expect(ungelesenSumme([{ ungelesen: 2 }, { ungelesen: 0 }, { ungelesen: 5 }])).toBe(7);
  });
});

describe('Posteingang: Eintrag «chat»', () => {
  const e = (inhalt: Record<string, unknown>): Eintrag => ({
    id: 'e1', an: 'buero', team_id: null, mitarbeiter_id: null, art: 'chat', tag: null, bezug_id: 'b1', inhalt,
    erstellt_am: JETZT.toISOString(), geaendert_am: JETZT.toISOString(), erledigt_am: null, gelesen: false,
  } as unknown as Eintrag);

  it('eine Nachricht: Baustelle im Titel (ohne Konto-Nr.), Absender und Text als Zeile, Ziel der Chat', () => {
    const t = eintragText(e({ konto_nr: '903015', baustelle: 'Kramgasse 41', von: 'Team 2', text: 'Kran ist da.' }), '2026-12-04');
    expect(t.titel).toBe('Neue Nachricht · Kramgasse 41'); // T-24: Konto-Nr. nur im Fuss der Vorschau
    expect(t.zeilen).toEqual(['Team 2: Kran ist da.']);
    expect(t.ziel).toBe('/chat/b1');
  });

  it('mehrere: Anzahl im Titel', () => {
    expect(eintragText(e({ anzahl: 3, baustelle: 'Kramgasse 41' }), '2026-12-04').titel).toBe('3 neue Nachrichten · Kramgasse 41');
  });
});

describe('Albanisch für den Chefmonteur', () => {
  const sq = (t: string) => textUebersetzen(t, { woerter: WOERTER, muster: MUSTER });
  it('Oberfläche und Posteingang', () => {
    expect(sq('Baustellen-Chat')).toBe('Biseda e kantierit');
    expect(sq('Neue Nachricht · 903015 Kramgasse 41')).toBe('Mesazh i ri · 903015 Kramgasse 41');
    expect(sq('3 neue Nachrichten · Kramgasse 41')).toBe('3 mesazhe të reja · Kramgasse 41');
    expect(sq('Neue Nachricht · Kramgasse 41')).toBe('Mesazh i ri · Kramgasse 41');
    expect(sq('Alle 7 Baustellen ›')).toBe('Të gjithë 7 kantieret ›');
    expect(sq('1 Unterlage')).toBe('1 dokument');
    expect(sq('Verstanden')).toBe('Kuptova');
  });

  it('Stand einer Nachricht und Fehler beim Laden (E-12)', () => {
    expect(sq('2 ungelesen')).toBe('2 të palexuara');
    expect(sq('1 ungelesen')).toBe('1 e palexuar');
    expect(sq('geschrieben 7:26 ·')).toBe('shkruar 7:26 ·');
    expect(sq('Nicht gesendet: ')).toBe('Nuk u dërgua: ');
    expect(sq('· öffnen')).toBe('· hap');
    expect(sq('Liste konnte nicht geladen werden.')).toBe('Lista nuk mund të ngarkohej.');
    expect(sq('Chat konnte nicht geladen werden.')).toBe('Biseda nuk mund të ngarkohej.');
    // Der Grund steht als eigener Textknoten dahinter und wird für sich übersetzt
    expect(sq('Der Baustellen-Chat ist ausgeschaltet — die Nachricht bleibt auf dem Gerät.')).toBe('Biseda e kantierit është e fikur — mesazhi mbetet në pajisje.');
  });
});

describe('Demo: Beispiel-Chat', () => {
  const baustellen = Array.from({ length: 60 }, (_, i) => ({ id: `b${i}`, konto_nr: String(903000 + i), bezeichnung: `Teststrasse ${i}` }));
  const heute = new Date(2026, 11, 3, 12); // Do
  const d = erzeugeDemoBetrieb({ baustellen, heute, userId: 'u1' });
  let z = 0;
  const { nachrichten, unterlage } = erzeugeDemoChat(d, baustellen, heute, () => `id${z++}`);

  it('drei Baustellen mit heute eingeplantem Team, Team-Nachrichten mit Team und Chefmonteur', () => {
    const bs = new Set(nachrichten.map((x) => x.baustelle_id));
    expect(bs.size).toBe(3);
    for (const x of nachrichten) {
      const plan = d.jahresplan.filter((j) => j.baustelle_id === x.baustelle_id && j.von <= '2026-12-03' && j.bis >= '2026-12-03');
      expect(plan.length).toBeGreaterThan(0);
      if (x.seite === 'team') {
        expect(plan.some((j) => j.team_id === x.team_id)).toBe(true);
        expect(x.absender_person).toBe(d.teams.find((t) => t.id === x.team_id)?.chefmonteur_id);
      } else expect(x.team_id).toBeNull();
      expect(x.absender_konto).toBeNull();
      expect(new Date(x.erstellt_am).getTime()).toBeLessThan(heute.getTime());
    }
    expect(unterlage?.baustelle_id).toBe(nachrichten.find((x) => x.text.startsWith('Neuer Plan'))?.baustelle_id);
  });

  it('Plan als gültiges, kleines PDF', () => {
    const pdf = planPdf({ titel: 'Gerüstplan Nordfassade', konto: '903001', baustelle: 'Teststrasse (1)', datum: '3.12.2026' });
    const s = new TextDecoder().decode(pdf);
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(s).toContain('Ger\\374stplan');
    expect(s).toContain('Teststrasse \\(1\\)');
    expect(/[^\x00-\x7f]/.test(s)).toBe(false);
    expect(s).not.toContain('undefined');
    expect(s).toContain('\\340 2.50 m');
    // xref-Tabelle zeigt auf die Objekte
    const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(xref, xref + 4)).toBe('xref');
    const ersteLage = Number(/xref\n0 \d+\n0000000000 65535 f \n(\d{10})/.exec(s)![1]);
    expect(s.slice(ersteLage, ersteLage + 7)).toBe('1 0 obj');
    expect(pdf.byteLength).toBeLessThan(20000);
  });
});

// ── T-22: Liste in Gruppen, Filter, Infospalte ──────────────────────────────────────────────

function z(t: Partial<ChatZeile>): ChatZeile {
  return {
    baustelle_id: 'b', konto_nr: '900000', bezeichnung: 'Baustelle', adresse: null, letzte_am: null, letzte_art: null,
    letzte_text: null, letzte_von: null, letzte_seite: null, letzte_zurueck: null, ungelesen: 0, nachrichten: 0, unterlagen: 0,
    eingeplant: false, ...t,
  };
}

describe('Liste in Gruppen (T-22)', () => {
  const liste: ChatZeile[] = [
    z({ baustelle_id: 'alt', konto_nr: '901907', bezeichnung: 'Neubau Wankdorffeld', letzte_am: '2026-12-03T15:00:00+00:00', nachrichten: 3 }),
    z({ baustelle_id: 'leer2', konto_nr: '902476', bezeichnung: 'Gewerbehaus Liebefeld Süd' }),
    z({ baustelle_id: 'neu', konto_nr: '901974', bezeichnung: 'Dachsanierung Kramgasse 41', adresse: 'Kramgasse 41, 3011 Bern', letzte_am: '2026-12-04T08:42:00+00:00', ungelesen: 2, nachrichten: 5, eingeplant: true }),
    z({ baustelle_id: 'leer1', konto_nr: '901675', bezeichnung: 'Wohnüberbauung Brünnenpark' }),
    z({ baustelle_id: 'leerHeute', konto_nr: '903001', bezeichnung: 'Lagerhalle Ostring', eingeplant: true }),
    z({ baustelle_id: 'mitte', konto_nr: '902583', bezeichnung: 'Fassade Monbijoustrasse 55', letzte_am: '2026-12-04T07:15:00.5+00:00', ungelesen: 1, nachrichten: 1 }),
  ];

  it('Aktiv: neueste Nachricht zuoberst; ohne Gespräch: heute eingeplante zuerst, dann nach Konto-Nr.', () => {
    const g = listeGruppieren(liste);
    expect(g.aktiv.map((x) => x.baustelle_id)).toEqual(['neu', 'mitte', 'alt']);
    expect(g.ohne.map((x) => x.baustelle_id)).toEqual(['leerHeute', 'leer1', 'leer2']);
  });

  it('gleiche Zeit: nach Konto-Nr.; verschiedene Zeitzonen-Schreibweisen werden als Zeit verglichen', () => {
    const g = listeGruppieren([
      z({ baustelle_id: 'b', konto_nr: '2', letzte_am: '2026-12-04T09:00:00+01:00' }),
      z({ baustelle_id: 'a', konto_nr: '1', letzte_am: '2026-12-04T08:00:00Z' }),
      z({ baustelle_id: 'c', konto_nr: '3', letzte_am: '2026-12-04T08:30:00Z' }),
    ]);
    expect(g.aktiv.map((x) => x.baustelle_id)).toEqual(['c', 'a', 'b']);
  });

  it('Filter «Ungelesen» zeigt nur Gespräche mit Neuem, «Heute eingeplant» beide Gruppen, nur heute', () => {
    const u = listeGruppieren(liste, 'ungelesen');
    expect(u.aktiv.map((x) => x.baustelle_id)).toEqual(['neu', 'mitte']);
    expect(u.ohne).toEqual([]);
    const h = listeGruppieren(liste, 'heute');
    expect(h.aktiv.map((x) => x.baustelle_id)).toEqual(['neu']);
    expect(h.ohne.map((x) => x.baustelle_id)).toEqual(['leerHeute']);
    expect(filterZahlen(liste)).toEqual({ ungelesen: 3, heute: 2 });
  });

  it('Suche nach Konto-Nr., Name oder Adresse, Gross/Klein egal — zusammen mit dem Filter', () => {
    expect(listeGruppieren(liste, 'alle', '9019').aktiv.map((x) => x.baustelle_id)).toEqual(['neu', 'alt']);
    expect(listeGruppieren(liste, 'alle', 'BRÜNNEN').ohne.map((x) => x.baustelle_id)).toEqual(['leer1']);
    expect(listeGruppieren(liste, 'alle', '3011 bern').aktiv.map((x) => x.baustelle_id)).toEqual(['neu']);
    expect(listeGruppieren(liste, 'ungelesen', 'wankdorf').aktiv).toEqual([]);
    expect(passtSuche(z({ bezeichnung: null, adresse: null }), '  ')).toBe(true);
  });

  it('gibt die Eingabe nicht verändert zurück', () => {
    const vorher = liste.map((x) => x.baustelle_id);
    listeGruppieren(liste);
    expect(liste.map((x) => x.baustelle_id)).toEqual(vorher);
  });

  it('«+ n weitere»: kürzt erst, wenn mehr als einer fehlen würde', () => {
    const l = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(gekuerzt(l, 3, false)).toEqual({ zeigen: ['a', 'b', 'c'], weitere: 3 });
    expect(gekuerzt(l, 5, false)).toEqual({ zeigen: l, weitere: 0 }); // nicht «+ 1 weitere» statt der einen Zeile
    expect(gekuerzt(l, 3, true)).toEqual({ zeigen: l, weitere: 0 });
    expect(gekuerzt([], 3, false)).toEqual({ zeigen: [], weitere: 0 });
  });

  it('Kürzel und Farbe je Baustelle', () => {
    expect(kuerzelVon('Dachsanierung Kramgasse 41')).toBe('DK');
    expect(kuerzelVon('Siedlung Holenacker, Etappe 2')).toBe('SH');
    expect(kuerzelVon('Lagerhalle')).toBe('LA');
    expect(kuerzelVon('4. Etappe Überbauung Nord')).toBe('EÜ');
    expect(kuerzelVon(null, '903673')).toBe('73');
    expect(kuerzelVon('', '')).toBe('?');
    expect(tonVon('abc')).toBe(tonVon('abc'));
    expect(tonVon('abc')).toBeGreaterThanOrEqual(0);
    expect(tonVon('abc')).toBeLessThan(6);
  });
});

describe('Infospalte (T-22)', () => {
  it('Fotos: neueste zuerst, ohne zurückgezogene und ohne Text/Dateien; wartende vom Gerät zählen', () => {
    const f = fotosAus([
      n({ id: 'f1', art: 'foto', datei_pfad: 'p1', erstellt_am: '2026-12-04T08:00:00Z' }),
      n({ id: 't', art: 'text' }),
      n({ id: 'd', art: 'datei', datei_pfad: 'p2' }),
      n({ id: 'f2', art: 'foto', datei_pfad: 'p3', erstellt_am: '2026-12-04T09:00:00Z' }),
      n({ id: 'weg', art: 'foto', datei_pfad: 'p4', zurueckgezogen_am: '2026-12-04T09:01:00Z' }),
      n({ id: 'lokal', art: 'foto', datei_pfad: null, lokal: {}, erstellt_am: '2026-12-04T10:00:00Z' }),
    ]);
    expect(f.map((x) => x.id)).toEqual(['lokal', 'f2', 'f1']);
  });

  const plan = (team: string | null, von: string, bis: string, extra: Partial<TeamEinsatz> = {}): TeamEinsatz => ({
    team_id: team, von, bis, soll_leute: null, ...extra,
  });
  const TEAMS = new Map(['1', '2', '3', '4', '5', '9'].map((t) => [t, { team: `Team ${t}`, chef: `Chef ${t}` }]));
  // Sonntag 6.12.2026: heute, morgen Montag 7.12.
  const H = '2026-12-06';
  const M = '2026-12-07';

  it('Teams der Baustelle: heute/morgen zuerst, dann nächster, letzter Einsatz, dann nur im Chat — je Team einmal', () => {
    const t = teamsAus([
      plan('2', '2026-12-07', '2026-12-11'),
      plan('1', '2026-12-01', '2026-12-04', { soll_leute: 3 }),
      plan('1', '2026-12-06', '2026-12-08', { soll_leute: 4 }),
      plan('3', '2026-12-14', '2026-12-18', { soll_leute: 2 }),
      plan('3', '2026-12-09', '2026-12-10'),
      plan('4', '2026-11-23', '2026-11-27'),
      plan('4', '2026-11-30', '2026-12-04'),
      plan(null, '2026-12-06', '2026-12-06'),
    ], [{ team_id: '5', team: 'Team 5' }, { team_id: '1', team: 'Team 1' }], TEAMS, H, M);
    expect(t.map((x) => [x.team, x.wann, x.datum, x.tag])).toEqual([
      ['Team 1', 'jetzt', null, H], ['Team 2', 'jetzt', null, M], ['Team 3', 'bald', '2026-12-09', '2026-12-09'],
      ['Team 4', 'zuletzt', '2026-12-04', '2026-12-04'], ['Team 5', 'chat', null, null],
    ]);
    expect(t.map(teamWannText)).toEqual(['Heute und morgen', 'Morgen', 'ab Mi 9.12.', 'zuletzt Fr 4.12.', 'schreibt im Chat']);
    // Leute laut Plan nur aus dem aktuellen Einsatz (nicht 3 vom letzten)
    expect(t[0].soll_leute).toBe(4);
    expect(teamText(t[0])).toBe('Heute und morgen · 4 Leute');
    expect(teamText({ ...t[1], chef: null })).toBe('Morgen');
    expect(teamText(t[1])).toBe('Morgen · Chef 2');
    expect(heuteChip(t)).toBe('Heute: Team 1');
    expect(heuteChip(t.slice(1))).toBeNull();
    expect(teamsAus([], [], TEAMS, H, M)).toEqual([]);
    // Unbekanntes Team aus dem Chat: Name aus der Nachricht
    expect(teamsAus([], [{ team_id: 'x', team: 'Team Gast' }], TEAMS, H, M)[0].team).toBe('Team Gast');
  });

  it('Leute je Team: Einsätze je Person für den Tag, sonst feste Besetzung, Chefmonteur zuerst', () => {
    const t = teamsAus([plan('1', H, M), plan('3', '2026-12-09', '2026-12-10')], [{ team_id: '5', team: 'Team 5' }], TEAMS, H, M);
    const fest = [
      { team_id: '1', id: 'kevin', name: 'Kevin Keller' }, { team_id: '1', id: 'gallo', name: 'Francesco Gallo' },
      { team_id: '1', id: 'ilir', name: 'Ilir Ademi' }, { team_id: '3', id: 'sandro', name: 'Sandro Meier' },
      { team_id: '3', id: 'luan', name: 'Luan Berisha' }, { team_id: '5', id: 'arben', name: 'Arben Krasniqi' },
    ];
    const versetzt = [
      { datum: H, mitarbeiter_id: 'ilir', team_id: '3', name: 'Ilir Ademi' }, // heute weg aus Team 1
      { datum: '2026-12-09', mitarbeiter_id: 'ilir', team_id: '3', name: 'Ilir Ademi' }, // am 9.12. bei Team 3
      { datum: H, mitarbeiter_id: 'gast', team_id: '1', name: 'Mehmet Gast' }, // ohne Team, heute bei Team 1
    ];
    const chefs = new Map([['1', 'gallo'], ['3', 'luan'], ['5', 'arben']]);
    const l = leuteEinsetzen(t, fest, versetzt, chefs);
    expect(l.map(teamNamenText)).toEqual([
      'Francesco Gallo (Chef) · Kevin Keller · Mehmet Gast',
      'Luan Berisha (Chef) · Ilir Ademi · Sandro Meier',
      'Arben Krasniqi (Chef)',
    ]);
    expect(teamText(l[0])).toBe('Heute und morgen · 3 Leute');
    expect(teamText(l[2])).toBe('schreibt im Chat · 1 Person');
    // Ohne bekannte Leute: der Chefmonteur aus dem Team, sonst nichts
    expect(teamNamenText({ ...l[0], namen: [] })).toBe('Chef 1 (Chef)');
    expect(teamNamenText({ ...l[0], namen: [], chef: null })).toBeNull();
  });

  it('Teams im Chat: je Team einmal, ohne Büro und ohne zurückgezogene', () => {
    const n = (id: string, seite: 'team' | 'buero', team: string | null, zurueck = false) =>
      ({ id, seite, team_id: team, team_name: team ? `Team ${team}` : null, zurueckgezogen_am: zurueck ? '2026-12-06T08:00:00Z' : null }) as ChatNachricht;
    expect(chatTeamsAus([n('a', 'team', '1'), n('b', 'buero', null), n('c', 'team', '1'), n('d', 'team', '2', true), n('e', 'team', '3')]))
      .toEqual([{ team_id: '1', team: 'Team 1' }, { team_id: '3', team: 'Team 3' }]);
  });

  it('Liste links: je Baustelle das erste Team, bei mehreren «+n», ohne Team nichts', () => {
    expect(teamKurz([])).toBeNull();
    const ein = [
      { ...plan('1', H, H), baustelle_id: 'a' }, { ...plan('2', '2026-12-01', '2026-12-04'), baustelle_id: 'a' },
      { ...plan('3', '2026-12-10', '2026-12-11'), baustelle_id: 'b' },
    ];
    const chat = [{ baustelle_id: 'c', team_id: '9', team_name: 'Team 9' }, { baustelle_id: 'b', team_id: null, team_name: null }];
    expect(listenTeamsAus(ein, chat, TEAMS, H, M)).toEqual({ a: 'Team 1 +1', b: 'Team 3', c: 'Team 9' });
  });

  it('Albanisch: Gruppen, Filter und «+ n weitere» für den Chefmonteur', () => {
    const sq = (t: string) => textUebersetzen(t, { woerter: WOERTER, muster: MUSTER });
    expect(sq('Aktiv')).toBe('Aktive');
    expect(sq('Noch kein Gespräch')).toBe('Ende asnjë bisedë');
    expect(sq('+ 14 weitere Baustellen')).toBe('+ 14 kantiere të tjerë');
    expect(sq('Heute eingeplant')).toBe('Planifikuar sot');
    expect(sq('Ungelesen')).toBe('Të palexuara');
    expect(sq('Alles gelesen.')).toBe('Të gjitha të lexuara.');
    expect(sq('· zurückgezogen')).toBe('· u tërhoq');
    expect(sq('Was hier steht, sieht das Büro sofort.')).toBe('Atë që shkruhet këtu, zyra e sheh menjëherë.');
  });
});
