import { describe, expect, it } from 'vitest';
import {
  abstandM, einwilligungZuruecknehmen, EINWILLIGUNG_KEY, fensterText, genauRunden, gueltigerFeierabend, HERZSCHLAG_MS, imFenster,
  PAUSE_KEY, pauseGilt, runden, sichtbareStandorte, sollSenden, standortZustand, veraltet, vorText,
} from './standort';
import { MUSTER, WOERTER } from './albanisch_woerter';
import { textUebersetzen } from './uebersetzer';

const F = { beginn: 7 * 60, feierabend: 18 * 60 };
/** Ortszeit (Gerät) — Do 03.12.2026 ist ein Arbeitstag */
const am = (tag: string, h: number, m = 0) => { const d = new Date(`${tag}T00:00:00`); d.setHours(h, m, 0, 0); return d; };

describe('imFenster — nur Arbeitstage, Arbeitsbeginn bis Feierabend', () => {
  it('Arbeitstag: ab Arbeitsbeginn, bis eine Minute vor Feierabend', () => {
    expect(imFenster(am('2026-12-03', 6, 59), F)).toBe(false);
    expect(imFenster(am('2026-12-03', 7, 0), F)).toBe(true);
    expect(imFenster(am('2026-12-03', 12, 30), F)).toBe(true);
    expect(imFenster(am('2026-12-03', 17, 59), F)).toBe(true);
    expect(imFenster(am('2026-12-03', 18, 0), F)).toBe(false);
    expect(imFenster(am('2026-12-03', 23, 0), F)).toBe(false);
  });
  it('Wochenende und Feiertage (Kanton Bern) nie', () => {
    expect(imFenster(am('2026-12-05', 10), F)).toBe(false); // Samstag
    expect(imFenster(am('2026-12-06', 10), F)).toBe(false); // Sonntag
    expect(imFenster(am('2026-12-25', 10), F)).toBe(false); // Weihnachten (Freitag)
    expect(imFenster(am('2026-12-26', 10), F)).toBe(false); // Stephanstag
    expect(imFenster(am('2027-01-02', 10), F)).toBe(false); // Berchtoldstag
    expect(imFenster(am('2027-01-04', 10), F)).toBe(true);  // Montag danach
  });
  it('Fenster der Firma zählt (z. B. 6:30–17:00)', () => {
    const g = { beginn: 6 * 60 + 30, feierabend: 17 * 60 };
    expect(imFenster(am('2026-12-03', 6, 30), g)).toBe(true);
    expect(imFenster(am('2026-12-03', 17, 0), g)).toBe(false);
    expect(fensterText(g)).toBe('6:30–17:00');
  });
  it('Feierabend gültig nur 15:00–22:00, ganze Minuten', () => {
    expect(gueltigerFeierabend(1080)).toBe(1080);
    expect(gueltigerFeierabend(900)).toBe(900);
    expect(gueltigerFeierabend(1320)).toBe(1320);
    expect(gueltigerFeierabend(899)).toBeNull();
    expect(gueltigerFeierabend(1321)).toBeNull();
    expect(gueltigerFeierabend(1080.5)).toBeNull();
    expect(gueltigerFeierabend('1080')).toBeNull();
    expect(gueltigerFeierabend(null)).toBeNull();
  });
});

describe('Rundung — nicht genauer als nötig', () => {
  it('auf 0.0005° (wie die Datenbank)', () => {
    expect(runden({ lat: 46.948123, lon: 7.447391 })).toEqual({ lat: 46.948, lon: 7.4475 });
    expect(runden({ lat: 46.94826, lon: 7.44724 })).toEqual({ lat: 46.9485, lon: 7.447 });
  });
  it('gerundeter Punkt liegt höchstens ~35 m vom echten entfernt', () => {
    for (const p of [{ lat: 46.94824, lon: 7.44749 }, { lat: 46.95111, lon: 7.43333 }, { lat: 47.0, lon: 7.0 }]) {
      expect(abstandM(p, runden(p))).toBeLessThan(35);
    }
  });
  it('zwei Orte auf derselben Baustelle (10 m auseinander) ergeben meist denselben Punkt — kein Bewegungsprofil im Kleinen', () => {
    const a = runden({ lat: 46.94810, lon: 7.44710 });
    const b = runden({ lat: 46.94818, lon: 7.44722 });
    expect(a).toEqual(b);
  });
  it('Genauigkeit auf 10 m, 10–2000', () => {
    expect(genauRunden(23)).toBe(20);
    expect(genauRunden(25)).toBe(30);
    expect(genauRunden(3)).toBe(10);
    expect(genauRunden(9000)).toBe(2000);
    expect(genauRunden(null)).toBeNull();
    expect(genauRunden(Number.NaN)).toBeNull();
  });
});

describe('Senden — bei Bewegung über 50 m oder alle 2 Minuten', () => {
  const bern = { lat: 46.948, lon: 7.4475 };
  it('Abstand (Haversine) stimmt ungefähr', () => {
    expect(abstandM(bern, bern)).toBe(0);
    // Bern → Thun ≈ 25 km
    expect(abstandM(bern, { lat: 46.758, lon: 7.628 })).toBeGreaterThan(24_000);
    expect(abstandM(bern, { lat: 46.758, lon: 7.628 })).toBeLessThan(27_000);
  });
  it('erstes Mal immer', () => {
    expect(sollSenden(null, bern, 0)).toBe(true);
  });
  it('kaum bewegt: erst nach dem Herzschlag', () => {
    const letzter = { punkt: bern, zeit: 0 };
    expect(sollSenden(letzter, { lat: 46.9481, lon: 7.4476 }, 60_000)).toBe(false);
    expect(sollSenden(letzter, { lat: 46.9481, lon: 7.4476 }, HERZSCHLAG_MS - 1)).toBe(false);
    expect(sollSenden(letzter, { lat: 46.9481, lon: 7.4476 }, HERZSCHLAG_MS)).toBe(true);
  });
  it('mehr als 50 m bewegt: sofort', () => {
    expect(sollSenden({ punkt: bern, zeit: 0 }, { lat: 46.9490, lon: 7.4475 }, 30_000)).toBe(true); // ~110 m
  });
});

describe('Veraltung — nach 15 Minuten nicht mehr zeigen', () => {
  const jetzt = new Date('2026-12-03T10:00:00Z').getTime();
  it('15 Min. ist noch frisch, 15 Min. + 1 s nicht', () => {
    expect(veraltet('2026-12-03T09:45:00Z', jetzt)).toBe(false);
    expect(veraltet('2026-12-03T09:44:59Z', jetzt)).toBe(true);
    expect(veraltet('2026-12-03T09:58:00Z', jetzt)).toBe(false);
  });
  it('ungültige Zeit = veraltet; leicht vorgehende Uhr = frisch', () => {
    expect(veraltet('Unsinn', jetzt)).toBe(true);
    expect(veraltet('2026-12-03T10:00:30Z', jetzt)).toBe(false);
  });
  it('«vor X Min.»', () => {
    expect(vorText('2026-12-03T09:59:40Z', jetzt)).toBe('gerade eben');
    expect(vorText('2026-12-03T10:00:20Z', jetzt)).toBe('gerade eben');
    expect(vorText('2026-12-03T09:59:00Z', jetzt)).toBe('vor 1 Min.');
    expect(vorText('2026-12-03T09:47:10Z', jetzt)).toBe('vor 12 Min.');
  });
  it('Büro sieht nur frische Punkte und pausierte Teams, nach Team sortiert, unbekannte Teams nicht', () => {
    const namen = new Map([['t1', 'Team 1'], ['t2', 'Team 2'], ['t10', 'Team 10'], ['t3', 'Team 3']]);
    const r = sichtbareStandorte([
      { team_id: 't10', lat: 46.9, lon: 7.4, genau_m: 30, pausiert: false, zeit: '2026-12-03T09:58:00Z' },
      { team_id: 't2', lat: 46.9, lon: 7.4, genau_m: 30, pausiert: false, zeit: '2026-12-03T09:40:00Z' }, // veraltet
      { team_id: 't3', lat: null, lon: null, genau_m: null, pausiert: true, zeit: '2026-12-03T08:00:00Z' },
      { team_id: 't1', lat: 46.9, lon: 7.4, genau_m: 30, pausiert: false, zeit: '2026-12-03T09:55:00Z' },
      { team_id: 'tX', lat: 46.9, lon: 7.4, genau_m: 30, pausiert: false, zeit: '2026-12-03T09:59:00Z' }, // fremdes/inaktives Team
    ], jetzt, (id) => namen.get(id) ?? null);
    expect(r.map((s) => `${s.team}${s.pausiert ? ' pausiert' : ''}`)).toEqual(['Team 1', 'Team 3 pausiert', 'Team 10']);
  });
  it('Pause gilt nur am Tag, an dem sie gesetzt wurde', () => {
    expect(pauseGilt('2026-12-03', '2026-12-03')).toBe(true);
    expect(pauseGilt('2026-12-02', '2026-12-03')).toBe(false);
    expect(pauseGilt(null, '2026-12-03')).toBe(false);
  });
});

describe('Einwilligung zurücknehmen — «Nicht mehr teilen» (E-14)', () => {
  const basis = { team: 't1', offen: true, einwilligung: 'ja' as string | null, ohneOrtung: false, blockiert: false, pausiert: false };
  const speicher = () => {
    const m = new Map<string, string>([[EINWILLIGUNG_KEY, 'ja'], [PAUSE_KEY, '2026-12-03']]);
    const reihe: string[] = [];
    const schreib = (k: string, v: string | null) => { reihe.push(`${k}=${v}`); if (v === null) m.delete(k); else m.set(k, v); };
    return { m, reihe, schreib };
  };

  it('Zustand: «teilt», nach dem Zurücknehmen «nein» (stille Zeile «Doch teilen»), nie wieder «fragen»', () => {
    expect(standortZustand(basis)).toBe('teilt');
    expect(standortZustand({ ...basis, pausiert: true })).toBe('pausiert');
    expect(standortZustand({ ...basis, einwilligung: 'nein' })).toBe('nein');
    expect(standortZustand({ ...basis, einwilligung: 'nein', pausiert: true })).toBe('nein');
    expect(standortZustand({ ...basis, einwilligung: null })).toBe('fragen');
    expect(standortZustand({ ...basis, offen: false })).toBe('warten');
    expect(standortZustand({ ...basis, team: null })).toBe('warten');
    expect(standortZustand({ ...basis, blockiert: true })).toBe('blockiert');
    expect(standortZustand({ ...basis, ohneOrtung: true })).toBe('ohne');
  });

  it('setzt die Einwilligung im Gerät auf «nein», hebt die Pause auf und löscht den Ort sofort über standort_pausieren', async () => {
    const s = speicher();
    const aufrufe: string[] = [];
    const hinweis = await einwilligungZuruecknehmen(s.schreib, 't1', async (team) => {
      // Das Gerät hat schon «nein», bevor die Datenbank gefragt wird — ohne Netz sendet es trotzdem nichts mehr
      aufrufe.push(`${team}:${s.m.get(EINWILLIGUNG_KEY)}`);
      return { ok: true };
    });
    expect(hinweis).toBeNull();
    expect(aufrufe).toEqual(['t1:nein']);
    expect(s.m.get(EINWILLIGUNG_KEY)).toBe('nein');
    expect(s.m.has(PAUSE_KEY)).toBe(false);
  });

  it('kein Netz: trotzdem «nein» im Gerät, Hinweis wie beim Pausieren; ausserhalb der Arbeitszeit still', async () => {
    const s = speicher();
    expect(await einwilligungZuruecknehmen(s.schreib, 't1', async () => ({ ok: false, grund: 'netz', text: 'Keine Verbindung.' })))
      .toBe('Kein Netz — das Büro sieht den letzten Ort noch höchstens 15 Minuten.');
    expect(s.m.get(EINWILLIGUNG_KEY)).toBe('nein');
    expect(await einwilligungZuruecknehmen(s.schreib, 't1', async () => ({ ok: false, grund: 'zeit', text: 'x' }))).toBeNull();
    expect(await einwilligungZuruecknehmen(s.schreib, 't1', async () => ({ ok: false, grund: 'recht', text: 'Den Standort sendet nur das Teamgerät.' })))
      .toBe('Den Standort sendet nur das Teamgerät.');
  });

  it('ohne Team: nur im Gerät, keine Anfrage', async () => {
    const s = speicher();
    let gefragt = false;
    expect(await einwilligungZuruecknehmen(s.schreib, null, async () => { gefragt = true; return { ok: true }; })).toBeNull();
    expect(gefragt).toBe(false);
    expect(s.m.get(EINWILLIGUNG_KEY)).toBe('nein');
  });
});

describe('Albanische Oberfläche: Live-Standort', () => {
  const sq = (t: string) => textUebersetzen(t, { woerter: WOERTER, muster: MUSTER });
  it('Anzeige und Einwilligung sind übersetzt', () => {
    expect(sq('Standort wird geteilt (Arbeitszeit)')).toBe('Vendndodhja po ndahet (orari i punës)');
    expect(sq('Standort fürs Büro teilen?')).toBe('Të ndahet vendndodhja me zyrën?');
    expect(sq('Arbeitszeit 7:00–18:00')).toBe('Orari i punës 7:00–18:00');
    expect(sq('bis 18:00')).toBe('deri në 18:00');
    expect(sq('Pausieren')).toBe('Ndalo');
    expect(sq('Standort im Browser blockiert')).toBe('Vendndodhja është e bllokuar në shfletues');
  });
  it('«Nicht mehr teilen» und die stille Zeile danach sind übersetzt', () => {
    expect(sq('Nicht mehr teilen')).toBe('Mos e ndaj më');
    expect(sq('Pausieren oder ganz aufhören geht jederzeit.')).toBe('Mund ta ndaloni përkohësisht ose plotësisht në çdo kohë.');
    expect(sq('Standort wird nicht geteilt.')).toBe('Vendndodhja nuk po ndahet.');
    expect(sq('Doch teilen')).toBe('Ndaje gjithsesi');
  });
});
