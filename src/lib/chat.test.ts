import { describe, expect, it } from 'vitest';
import {
  MAX_BYTES, absenderText, chatPfad, dateiPruefen, endung, groesseText, istBild, istEigene, listenZeit, nachTagen,
  spaeterGesendet, tagText, titelAusName, ungelesenSumme, unterlagePfad, vorschauText, zurueckziehbar, zusammenfuehren,
  type ChatNachricht,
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
    expect(listenZeit(new Date(2026, 11, 4, 7, 5).toISOString(), JETZT)).toBe('7:05');
    expect(listenZeit(new Date(2026, 11, 3, 7, 5).toISOString(), JETZT)).toBe('gestern');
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

  it('Summe der Ungelesenen', () => {
    expect(ungelesenSumme([{ ungelesen: 2 }, { ungelesen: 0 }, { ungelesen: 5 }])).toBe(7);
  });
});

describe('Posteingang: Eintrag «chat»', () => {
  const e = (inhalt: Record<string, unknown>): Eintrag => ({
    id: 'e1', an: 'buero', team_id: null, mitarbeiter_id: null, art: 'chat', tag: null, bezug_id: 'b1', inhalt,
    erstellt_am: JETZT.toISOString(), geaendert_am: JETZT.toISOString(), erledigt_am: null, gelesen: false,
  } as unknown as Eintrag);

  it('eine Nachricht: Baustelle im Titel, Absender und Text als Zeile, Ziel der Chat', () => {
    const t = eintragText(e({ konto_nr: '903015', baustelle: 'Kramgasse 41', von: 'Team 2', text: 'Kran ist da.' }), '2026-12-04');
    expect(t.titel).toBe('Neue Nachricht · 903015 Kramgasse 41');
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
