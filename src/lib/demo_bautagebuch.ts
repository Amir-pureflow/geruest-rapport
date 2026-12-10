/**
 * Demo fürs Bautagebuch (T-69, 0076) — nur mit eingeschalteter Zusatzfunktion «Bautagebuch».
 *
 * Eine Baustelle bekommt zweieinhalb Wochen lückenlose Geschichte: die aktuelle Baustelle von Team 3. Das Team
 * arbeitet dort schon ab der vorletzten Woche (nicht erst ab der Vorwoche), und der Ablauf hat alles, was ein
 * Bautagebuch zeigen muss — alles erfunden, keine echten Kundendaten:
 *   - vorletzter Montag: Frost bis −5 °C, Gerüst vereist, erst um acht angefangen (Sprachnotiz)
 *   - vorletzter Freitag: Dauerregen (14 mm), um drei Schluss (Sprachnotiz)
 *   - Vorwoche Dienstag: Nachtrag «Konsole Ostseite», von der Bauleitung unterschrieben
 *   - Vorwoche Donnerstag: Sturm mit Böen bis 96 km/h, Arbeit um halb zehn eingestellt (Sprachnotiz, Fotos)
 *   - Vorwoche Freitag: Team eingeplant, aber keine Meldung (Sturm hält an)
 *   - diese Woche Montag: Schnee
 *   - Fotos an mehreren Tagen (im Browser gezeichnet), eine zusätzliche Materialliste, Wetter jeden Tag
 *
 * `bautagebuchDemoAnpassen` ändert den erzeugten Demo-Betrieb, bevor er gespeichert wird (rein, testbar);
 * `demoBautagebuchLaden` legt danach Wetter, Fotos, Materialliste und Nachtrag an. Jeder Schritt für sich:
 * scheitert einer (Migration fehlt, Browser kann nicht zeichnen), läuft die Demo ohne ihn weiter.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { addTage, iso, montag } from './datum';
import { aufteilen } from './zeiten';
import type { DemoBetrieb, Protokoll, TagesmeldungRow } from './demo';

type NotizSprache = 'de' | 'it' | 'fr' | 'pt' | 'pl';
type Notiz = Record<NotizSprache, string>;

const NOTIZ_FROST: Notiz = {
  de: 'Gerüst war vereist, Beläge zuerst abgestreut. Erst um acht angefangen.',
  it: 'Il ponteggio era ghiacciato, prima abbiamo sparso il sale sulle tavole. Abbiamo iniziato solo alle otto.',
  fr: "L'échafaudage était gelé, on a d'abord salé les planchers. Commencé seulement à huit heures.",
  pt: 'O andaime estava gelado, primeiro pusemos sal nas pranchas. Só começámos às oito.',
  pl: 'Rusztowanie było oblodzone, najpierw posypaliśmy pomosty. Zaczęliśmy dopiero o ósmej.',
};
const NOTIZ_REGEN: Notiz = {
  de: 'Ab Mittag Dauerregen, Beläge rutschig. Um drei Schluss gemacht, Material abgedeckt.',
  it: 'Dal mezzogiorno pioggia continua, tavole scivolose. Alle tre abbiamo smesso e coperto il materiale.',
  fr: 'Pluie continue dès midi, planchers glissants. Arrêté à trois heures, matériel bâché.',
  pt: 'Chuva contínua desde o meio-dia, pranchas escorregadias. Parámos às três e tapámos o material.',
  pl: 'Od południa ciągły deszcz, śliskie pomosty. O trzeciej skończyliśmy, materiał przykryty.',
};
const NOTIZ_STURM: Notiz = {
  de: 'Sturmwarnung. Netze eingezogen und Gerüst zusätzlich verankert, um halb zehn aufgehört.',
  it: 'Allerta tempesta. Abbiamo ritirato le reti e ancorato di più il ponteggio, alle nove e mezza abbiamo smesso.',
  fr: 'Alerte tempête. Filets rentrés et échafaudage ancré en plus, arrêté à neuf heures et demie.',
  pt: 'Alerta de tempestade. Recolhemos as redes e ancorámos mais o andaime, parámos às nove e meia.',
  pl: 'Ostrzeżenie przed wichurą. Zwinęliśmy siatki i dodatkowo zakotwiczyliśmy rusztowanie, o wpół do dziesiątej skończyliśmy.',
};

/** Wetter eines Tages wie aus der Lokalprognose (Symbole von MeteoSchweiz, siehe wetter.ts). */
export interface DemoWetterRow {
  baustelle_id: string; datum: string; symbol: number; tmax: number; tmin: number; regen_mm: number; boe_kmh: number;
  lauf: string; gebiet: boolean; quelle: 'demo';
}

export type FotoMotiv = 'frost' | 'aufbau' | 'netz' | 'konsole' | 'regen' | 'sturm' | 'material';
export interface DemoFoto { meldung_id: string; client_uuid: string; motiv: FotoMotiv; erstellt_am: string; erstellt_von: string }

export interface DemoBautagebuch {
  baustelle_id: string;
  team_id: string;
  wetter: DemoWetterRow[];
  fotos: DemoFoto[];
  /** Zusätzliche Materialliste in der vorletzten Woche (die übrigen legt demo_material an) */
  material: { tag: string; team_id: string } | null;
  /** Nachtrag «Konsole Ostseite» in der Vorwoche — nur, wenn die Baustelle einen Kunden hat */
  nachtrag: { bestellt: string; versendet: string; unterschrieben: string; geplant: string } | null;
}

function ts(tag: Date, h: number, m: number): string {
  const x = new Date(tag);
  x.setHours(h, m, 0, 0);
  return x.toISOString();
}

/** Wetter Tag für Tag ab dem vorletzten Montag (Index 0) — [Symbol, tmax, tmin, Regen mm, Böen km/h] */
const WETTER: [number, number, number, number, number][] = [
  [1, 2, -5, 0, 12],    // Mo −2: klar, Frost
  [2, 5, -2, 0, 15],    // Di
  [4, 7, 1, 0.4, 22],   // Mi
  [5, 8, 3, 1.2, 28],   // Do
  [17, 7, 4, 14, 34],   // Fr: Dauerregen
  [5, 6, 3, 3.5, 30],   // Sa
  [3, 5, 0, 0, 18],     // So
  [2, 6, -1, 0, 16],    // Mo −1
  [1, 8, 0, 0, 14],     // Di
  [4, 9, 4, 0.8, 55],   // Mi: windig
  [14, 8, 5, 8.5, 96],  // Do: Sturm
  [6, 6, 3, 6, 68],     // Fr: Sturm flaut ab, Regen
  [3, 4, 0, 0, 25],     // Sa
  [2, 3, -2, 0, 14],    // So
  [8, 0, -3, 6, 20],    // Mo 0: Schnee
  [4, 2, -1, 0.5, 16],  // Di
  [2, 4, -1, 0, 12],    // Mi
  [3, 5, 0, 0, 18],     // Do
  [4, 6, 1, 0.2, 20],   // Fr
];

/**
 * Ändert den Demo-Betrieb so, dass eine Baustelle die ganze Bautagebuch-Geschichte hat. Gibt zurück, was nach dem
 * Speichern noch anzulegen ist. Ohne Team 3 oder ohne dessen aktuelle Baustelle: null (Demo bleibt wie sie ist).
 */
export function bautagebuchDemoAnpassen(d: DemoBetrieb, heute: Date, normaltagMin = 504): DemoBautagebuch | null {
  const team = d.teams[2];
  if (!team) return null;
  const wochenStart = montag(heute);
  const mo = (w: number) => addTage(wochenStart, 7 * w);
  const heuteIso = iso(heute);
  const aktuell = d.jahresplan.find((j) => j.team_id === team.id && j.von === iso(mo(-1)));
  if (!aktuell) return null;
  const hauptId = aktuell.baustelle_id;
  const haupt = d.baustellen.find((b) => b.id === hauptId);
  if (!haupt) return null;

  // 1. Planung: das Team ist schon ab dem vorletzten Montag hier (der Einsatz davor endet eine Woche früher)
  const vorher = d.jahresplan.find((j) => j.team_id === team.id && j.von < aktuell.von && j.bis >= iso(mo(-2)));
  if (vorher) vorher.bis = iso(addTage(mo(-3), 4));
  aktuell.von = iso(mo(-2));
  // Ein Einsatz, der nun ganz vor seinem Beginn endet (nur bei sehr kurzer Demo), fällt weg
  d.jahresplan = d.jahresplan.filter((j) => j.von <= j.bis);

  // 2. Meldungen der vorletzten Woche gehören jetzt zu dieser Baustelle
  const vonIso = iso(mo(-2));
  const bisIso = iso(addTage(mo(-2), 6));
  const umziehen = new Set(d.meldungen.filter((m) => m.team_id === team.id && m.datum >= vonIso && m.datum <= bisIso).map((m) => m.id));
  for (const m of d.meldungen) if (umziehen.has(m.id)) m.baustelle_id = hauptId;
  for (const e of d.eintraege) if (umziehen.has(e.tagesmeldung_id)) { e.baustelle_id = hauptId; e.konto_nr = haupt.konto_nr; }

  const chef = d.mitarbeiter.find((m) => m.id === d.teamMitglieder.find((tm) => tm.team_id === team.id)?.mitarbeiter_id);
  const sprache: NotizSprache = chef && ['it', 'fr', 'pt', 'pl'].includes(chef.sprache) ? chef.sprache as NotizSprache : 'de';
  const meldungAm = (tag: Date) => d.meldungen.find((m) => m.team_id === team.id && m.datum === iso(tag));
  const notizSetzen = (m: TagesmeldungRow, n: Notiz, sekunden: number) => {
    m.transkript = n.de;
    m.transkript_quelle = sprache === 'de' ? null : n[sprache];
    m.transkript_sprache = sprache;
    m.audio_sekunden = sekunden;
  };
  /** Zeiten aller Leute einer Meldung neu setzen: ein Block oder Vormittag + Nachmittag */
  const zeitenSetzen = (m: TagesmeldungRow, von: number, bis: number, mittag = true) => {
    for (const e of d.eintraege.filter((x) => x.tagesmeldung_id === m.id)) {
      const zweiBloecke = mittag && von < 12 * 60 && bis > 13 * 60;
      const total = zweiBloecke ? (12 * 60 - von) + (bis - 13 * 60) : bis - von;
      const { normal_min, ueber_min } = aufteilen(total, normaltagMin);
      Object.assign(e, zweiBloecke
        ? { von_min: von, bis_min: 12 * 60, von2_min: 13 * 60, bis2_min: bis, normal_min, ueber_min }
        : { von_min: von, bis_min: bis, von2_min: null, bis2_min: null, normal_min, ueber_min });
    }
  };

  // 3. Frost-Montag: erst um acht angefangen
  const frost = meldungAm(mo(-2));
  if (frost) { notizSetzen(frost, NOTIZ_FROST, 14); zeitenSetzen(frost, 8 * 60, 16 * 60); }
  // 4. Regen-Freitag: um drei Schluss
  const regen = meldungAm(addTage(mo(-2), 4));
  if (regen) { notizSetzen(regen, NOTIZ_REGEN, 12); zeitenSetzen(regen, 7 * 60, 15 * 60); regen.erfasst_am = ts(addTage(mo(-2), 4), 15, 12); }
  // 5. Sturm-Donnerstag: um halb zehn eingestellt
  const sturmTag = addTage(mo(-1), 3);
  const sturm = iso(sturmTag) < heuteIso ? meldungAm(sturmTag) : undefined;
  if (sturm) { notizSetzen(sturm, NOTIZ_STURM, 17); zeitenSetzen(sturm, 7 * 60, 9 * 60 + 30, false); sturm.erfasst_am = ts(sturmTag, 9, 48); }
  // 6. Freitag danach: eingeplant, aber keine Meldung (Sturm hält an)
  const weg = meldungAm(addTage(mo(-1), 4));
  if (weg) {
    const eintraege = new Set(d.eintraege.filter((e) => e.tagesmeldung_id === weg.id).map((e) => e.id));
    d.freigaben = d.freigaben.filter((f) => !eintraege.has(f.zeiteintrag_id));
    d.eintraege = d.eintraege.filter((e) => e.tagesmeldung_id !== weg.id);
    d.meldungen = d.meldungen.filter((m) => m.id !== weg.id);
  }

  // 7. Wetter jeden Tag bis heute
  const lauf = (tag: Date) => ts(addTage(tag, -1), 17, 40);
  const wetter: DemoWetterRow[] = [];
  WETTER.forEach(([symbol, tmax, tmin, regen_mm, boe_kmh], i) => {
    const tag = addTage(mo(-2), i);
    if (iso(tag) > heuteIso) return;
    wetter.push({ baustelle_id: hauptId, datum: iso(tag), symbol, tmax, tmin, regen_mm, boe_kmh, lauf: lauf(tag), gebiet: haupt.lat == null, quelle: 'demo' });
  });

  // 8. Fotos (gezeichnet beim Laden): an den Tagen, an denen es etwas zu zeigen gibt
  const fotos: DemoFoto[] = [];
  const foto = (tag: Date, motiv: FotoMotiv, h: number, min: number) => {
    const m = iso(tag) <= heuteIso ? meldungAm(tag) : undefined;
    if (m) fotos.push({ meldung_id: m.id, client_uuid: m.client_uuid, motiv, erstellt_am: ts(tag, h, min), erstellt_von: m.erfasst_von });
  };
  foto(mo(-2), 'frost', 7, 52);
  foto(addTage(mo(-2), 1), 'aufbau', 15, 20);
  foto(addTage(mo(-2), 3), 'netz', 15, 45);
  foto(addTage(mo(-2), 4), 'regen', 14, 50);
  foto(addTage(mo(-1), 2), 'konsole', 15, 10);
  foto(sturmTag, 'sturm', 8, 40);
  foto(sturmTag, 'netz', 9, 20);
  foto(addTage(mo(-1), 1), 'material', 7, 15);

  const kunde = d.kunden.find((k) => k.id === haupt.kunde_id);
  const di = addTage(mo(-1), 1);
  return {
    baustelle_id: hauptId,
    team_id: team.id,
    wetter,
    fotos,
    material: { tag: iso(addTage(mo(-2), 1)), team_id: team.id },
    nachtrag: kunde && iso(di) < heuteIso
      ? { bestellt: ts(mo(-1), 16, 35), versendet: ts(mo(-1), 16, 50), unterschrieben: ts(di, 7, 25), geplant: iso(addTage(mo(-1), 2)) }
      : null,
  };
}

// ── Fotos zeichnen ───────────────────────────────────────────────────────────

/** Kleiner, fester Zufall — jedes Motiv sieht bei jeder Ladung gleich aus */
function zufall(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/**
 * Baustellenfoto als JPEG, im Browser gezeichnet: Fassade mit Fenstern, Fassadengerüst (Ständer, Riegel, Beläge,
 * Diagonalen, Bordbretter), je nach Motiv Netz, Reif, Regen, Sturmhimmel oder Material am Boden. Kein echtes Foto,
 * keine echten Personen. Ohne Canvas (Test, alter Browser): null.
 */
export async function demoFotoBlob(motiv: FotoMotiv, nr = 0, breite = 1200, hoehe = 900): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = breite; c.height = hoehe;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = zufall(motiv.length * 7919 + nr * 104729 + 17);
  const W = breite, H = hoehe;

  // Himmel
  const himmel: Record<FotoMotiv, [string, string]> = {
    frost: ['#c9d8e6', '#eef2f5'], aufbau: ['#7fa8d1', '#d4e3ef'], netz: ['#9db3c8', '#dde5ec'], konsole: ['#86aed4', '#dbe7f1'],
    regen: ['#6d757d', '#a9afb4'], sturm: ['#3b434c', '#7b848c'], material: ['#a9c3da', '#e4ecf2'],
  };
  const hg = g.createLinearGradient(0, 0, 0, H * 0.7);
  hg.addColorStop(0, himmel[motiv][0]); hg.addColorStop(1, himmel[motiv][1]);
  g.fillStyle = hg; g.fillRect(0, 0, W, H);
  if (motiv === 'sturm' || motiv === 'regen') {
    // Wolkenbänder
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(${motiv === 'sturm' ? '30,34,40' : '90,96,102'},${0.12 + r() * 0.18})`;
      g.beginPath(); g.ellipse(r() * W, r() * H * 0.35, 180 + r() * 260, 30 + r() * 40, 0, 0, Math.PI * 2); g.fill();
    }
  }

  // Nachbarhaus links, Boden
  const boden = H * 0.86;
  g.fillStyle = motiv === 'sturm' ? '#5b5650' : '#8b847b';
  g.fillRect(0, H * 0.34, W * 0.1, boden - H * 0.34);
  const bg = g.createLinearGradient(0, boden, 0, H);
  const nass = motiv === 'regen' || motiv === 'sturm';
  bg.addColorStop(0, motiv === 'frost' ? '#d9dde0' : nass ? '#4a4845' : '#7a746b');
  bg.addColorStop(1, motiv === 'frost' ? '#b8bec3' : nass ? '#34322f' : '#5d5850');
  g.fillStyle = bg; g.fillRect(0, boden, W, H - boden);

  // Fassade
  const fx = W * 0.14, fy = H * 0.16, fw = W * 0.8, fh = boden - fy;
  const fg = g.createLinearGradient(fx, 0, fx + fw, 0);
  fg.addColorStop(0, nass ? '#bfb5a4' : '#e4dccb'); fg.addColorStop(1, nass ? '#a99f8f' : '#d2c8b5');
  g.fillStyle = fg; g.fillRect(fx, fy, fw, fh);
  g.fillStyle = nass ? '#5c5149' : '#7a6a5c'; g.fillRect(fx - 12, fy - 18, fw + 24, 22); // Dachrand
  // Fenster
  const spalten = 6, reihen = 4;
  for (let rr = 0; rr < reihen; rr++) for (let s = 0; s < spalten; s++) {
    const wx = fx + 40 + s * (fw - 80) / spalten, wy = fy + 40 + rr * (fh - 60) / reihen;
    const ww = (fw - 80) / spalten * 0.5, wh = (fh - 60) / reihen * 0.55;
    g.fillStyle = '#f4f1ea'; g.fillRect(wx - 5, wy - 5, ww + 10, wh + 10);
    const gl = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
    gl.addColorStop(0, motiv === 'sturm' ? '#3c4650' : '#5d7487'); gl.addColorStop(1, motiv === 'sturm' ? '#262d33' : '#33424f');
    g.fillStyle = gl; g.fillRect(wx, wy, ww, wh);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(wx + ww * 0.1, wy, ww * 0.12, wh);
  }

  // Gerüst: Felder je 2.5 m, Lagen je 2 m
  const gx0 = fx - 30, felder = motiv === 'aufbau' ? 7 : 8, feld = (fw + 60) / 8, lage = fh / 5.2;
  const lagen = motiv === 'aufbau' ? 3 : 5;
  const rohr = (x1: number, y1: number, x2: number, y2: number, dicke = 6) => {
    g.strokeStyle = '#6f767c'; g.lineWidth = dicke; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.45)'; g.lineWidth = Math.max(1, dicke / 3); g.beginPath(); g.moveTo(x1 - 1, y1 - 1); g.lineTo(x2 - 1, y2 - 1); g.stroke();
  };
  const oben = boden - lagen * lage - 30;
  for (let i = 0; i <= felder; i++) rohr(gx0 + i * feld, boden, gx0 + i * feld, oben);
  for (let j = 1; j <= lagen; j++) {
    const y = boden - j * lage;
    // Belag (Holz bzw. Stahl), Bordbrett, Geländer
    g.fillStyle = motiv === 'frost' ? '#e7ecef' : '#a87d4f';
    g.fillRect(gx0, y - 8, felder * feld, 12);
    g.fillStyle = motiv === 'frost' ? '#f6f8f9' : '#c9974f';
    g.fillRect(gx0, y - 26, felder * feld, 14);
    rohr(gx0, y, gx0 + felder * feld, y, 7);
    rohr(gx0, y - lage * 0.5, gx0 + felder * feld, y - lage * 0.5, 4);
  }
  for (let j = 0; j < lagen; j++) for (const i of [0, 3, 6]) if (i < felder) rohr(gx0 + i * feld, boden - j * lage, gx0 + (i + 1) * feld, boden - (j + 1) * lage, 4);
  // Fussplatten
  g.fillStyle = '#4a4f54';
  for (let i = 0; i <= felder; i++) g.fillRect(gx0 + i * feld - 14, boden - 4, 28, 8);

  if (motiv === 'konsole') {
    // Konsole neu (hervorgehoben)
    const y = boden - 4 * lage;
    g.fillStyle = '#c0392b'; g.fillRect(gx0 + 4 * feld, y - 10, feld * 3, 14);
    rohr(gx0 + 4 * feld, y + 40, gx0 + 4 * feld + 50, y, 5);
  }
  if (motiv === 'aufbau') {
    // Ständer für die nächste Lage, Material oben
    g.fillStyle = '#9aa1a6';
    for (let k = 0; k < 5; k++) g.fillRect(gx0 + feld * (2 + k * 0.08), oben - 40 - k * 4, feld * 0.9, 5);
  }
  if (motiv === 'netz' || motiv === 'sturm') {
    // Gerüstnetz: halb durchsichtig, beim Sturm eingezogen (nur unten, zusammengerafft)
    const netzOben = motiv === 'sturm' ? boden - 1.3 * lage : oben;
    g.fillStyle = motiv === 'sturm' ? 'rgba(232,236,232,0.55)' : 'rgba(225,232,228,0.42)';
    g.fillRect(gx0 - 6, netzOben, felder * feld + 12, boden - netzOben);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 1;
    for (let x = gx0; x < gx0 + felder * feld; x += 9) { g.beginPath(); g.moveTo(x, netzOben); g.lineTo(x, boden); g.stroke(); }
    for (let y = netzOben; y < boden; y += 9) { g.beginPath(); g.moveTo(gx0, y); g.lineTo(gx0 + felder * feld, y); g.stroke(); }
    if (motiv === 'sturm') {
      g.strokeStyle = '#d9a21b'; g.lineWidth = 4;
      for (let i = 0; i < felder; i += 2) { g.beginPath(); g.moveTo(gx0 + i * feld + 20, netzOben); g.lineTo(gx0 + i * feld + 60, netzOben - 30); g.stroke(); }
    }
  }
  if (motiv === 'material') {
    // Paletten mit Belägen und Rahmen vor dem Gerüst
    for (let p = 0; p < 3; p++) {
      const px = W * 0.18 + p * W * 0.22, py = H - 40;
      g.fillStyle = '#8c6a42'; g.fillRect(px, py - 16, W * 0.17, 16);
      for (let s = 0; s < 9; s++) {
        g.fillStyle = p === 1 ? '#9aa1a6' : s % 2 ? '#b98a55' : '#a87d4f';
        g.fillRect(px + 4, py - 16 - (s + 1) * 11, W * 0.17 - 8, 9);
      }
    }
  }

  // Reif, Regen, Schnee
  if (motiv === 'frost') {
    for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.5})`; g.fillRect(r() * W, boden - r() * (boden - oben), 2, 2); }
  }
  if (motiv === 'regen' || motiv === 'sturm') {
    g.strokeStyle = 'rgba(220,228,235,0.35)'; g.lineWidth = 1.4;
    const schraeg = motiv === 'sturm' ? 38 : 10;
    for (let i = 0; i < 900; i++) { const x = r() * W, y = r() * H; g.beginPath(); g.moveTo(x, y); g.lineTo(x + schraeg, y + 46); g.stroke(); }
    // Pfützen
    g.fillStyle = 'rgba(160,170,180,0.25)';
    for (let i = 0; i < 6; i++) { g.beginPath(); g.ellipse(r() * W, boden + 20 + r() * (H - boden - 30), 60 + r() * 90, 6 + r() * 6, 0, 0, Math.PI * 2); g.fill(); }
  }

  // Foto-Anmutung: Korn und Vignette
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.06})`; g.fillRect(r() * W, r() * H, 2, 2); }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.38)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);

  return new Promise((ok) => c.toBlob((b) => ok(b), 'image/jpeg', 0.82));
}

// ── Laden ────────────────────────────────────────────────────────────────────

const fehlt = (e: { code?: string; message: string }) => /42P01|PGRST205|schema cache|does not exist/i.test(`${e.code ?? ''} ${e.message}`);

/** Nach dem Speichern des Demo-Betriebs: Wetter, Fotos, Materialliste, Nachtrag. Jeder Schritt für sich. */
export async function demoBautagebuchLaden(client: SupabaseClient, d: DemoBetrieb, plan: DemoBautagebuch, log: Protokoll, opts: { material: boolean; nachtrag: boolean }): Promise<void> {
  // Wetter
  {
    const { error } = await client.from('baustelle_wetter').insert(plan.wetter);
    log(error ? (fehlt(error) ? 'Bautagebuch-Wetter übersprungen — Migration 0076 fehlt noch' : 'Bautagebuch-Wetter: ' + error.message) : `baustelle_wetter: ${plan.wetter.length}`);
  }

  // Fotos: zeichnen, hochladen, an die Meldung hängen. Jede Ladung eigene Dateinamen (nie überschreiben).
  let fotos = 0;
  for (const [i, f] of plan.fotos.entries()) {
    const blob = await demoFotoBlob(f.motiv, i);
    if (!blob) { log('Bautagebuch-Fotos übersprungen — dieser Browser kann nicht zeichnen'); break; }
    const id = crypto.randomUUID();
    const pfad = `fotos/${f.client_uuid}/${id}.jpg`;
    const { error: e1 } = await client.storage.from('anhaenge').upload(pfad, blob, { contentType: 'image/jpeg', upsert: false });
    if (e1) { log('Bautagebuch-Foto: ' + e1.message); continue; }
    const { error: e2 } = await client.from('foto').insert({ id, tagesmeldung_id: f.meldung_id, pfad, erstellt_am: f.erstellt_am, erstellt_von: f.erstellt_von });
    if (e2) { log('Bautagebuch-Foto: ' + e2.message); continue; }
    fotos++;
  }
  if (plan.fotos.length) log(`Bautagebuch-Fotos: ${fotos}`);

  // Materialliste in der vorletzten Woche
  if (opts.material && plan.material) {
    const neu = () => crypto.randomUUID();
    const chefName = d.mitarbeiter.find((m) => m.id === d.teamMitglieder.find((tm) => tm.team_id === plan.material!.team_id)?.mitarbeiter_id)?.name;
    const fassung = {
      id: neu(), baustelle_id: plan.baustelle_id, team_id: plan.material.team_id, tag: plan.material.tag, bemerkung: 'Bitte bis 6:30 beim Tor bereitstellen',
      positionen: [['18', 'Rahmen 2.0 m'], ['24', 'Belag 3.0 m'], ['10', 'Geländer 3.0 m'], ['12', 'Gerüsthalter'], ['2 Rollen', 'Gerüstnetz']]
        .map(([menge, bezeichnung]) => ({ id: neu(), bezeichnung, menge })),
      ...(chefName ? { erstellt_von_name: chefName } : {}),
    };
    const { error } = await client.rpc('materialliste_speichern', { p: fassung });
    if (error) log('Bautagebuch-Materialliste: ' + error.message);
    else {
      const { error: e } = await client.rpc('material_abhaken', { p_liste: fassung.id, p_position: null, p_erledigt: true });
      log(e ? 'Bautagebuch-Materialliste: ' + e.message : 'Bautagebuch-Materialliste: 1');
    }
  }

  // Nachtrag «Konsole Ostseite», von der Bauleitung unterschrieben
  if (opts.nachtrag && plan.nachtrag) {
    const b = d.baustellen.find((x) => x.id === plan.baustelle_id);
    const k = d.kunden.find((x) => x.id === b?.kunde_id);
    if (b && k) {
      const { demoDruckname, demoNachtraegeLaden } = await import('./demo_regie');
      const id = crypto.randomUUID();
      const taetigkeit = 'ergaenzen';
      const text = 'Konsole auf der Ostseite für den Dachdecker, 3 Felder, Belag auf 7.5 m.';
      const { error } = await client.from('zusatzauftrag').insert({
        id, client_uuid: crypto.randomUUID(), baustelle_id: b.id, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung',
        bestellt_am: plan.nachtrag.bestellt, kanal: 'telefon', taetigkeit, geplant_fuer: plan.nachtrag.geplant, notiz: text, status: 'offen',
      });
      if (error) { log('Bautagebuch-Nachtrag: ' + error.message); return; }
      await demoNachtraegeLaden(client, [{
        zusatzauftrag_id: id, kunde_email: k.email,
        inhalt: {
          baustelle: b.bezeichnung, konto_nr: b.konto_nr,
          adresse: [b.strasse, [b.plz, b.ort].filter(Boolean).join(' ')].filter((x) => x && String(x).trim()).join('\n') || null,
          taetigkeit, text, besteller_name: k.ansprechperson, besteller_rolle: 'Bauleitung', kanal: 'telefon',
          bestellt_am: plan.nachtrag.bestellt, geplant_fuer: plan.nachtrag.geplant, firma: null, kunde: k.name,
        },
        versendet_am: plan.nachtrag.versendet,
        angesehen_am: plan.nachtrag.unterschrieben,
        verlauf: [{ ereignis: 'gesendet', zeit: plan.nachtrag.versendet, an: k.email, simuliert: true }],
        danach: { unterschrieben_am: plan.nachtrag.unterschrieben, unterschrieben_von: demoDruckname(k.ansprechperson) },
      }], log).catch((e: Error) => log('Bautagebuch-Nachtrag: ' + e.message));
    }
  }
}

/** «Alles leeren»: Demo-Wetter weg. Fehlt 0076, gibt es nichts zu leeren. */
export async function demoWetterLeeren(client: SupabaseClient, log: Protokoll): Promise<void> {
  const { error } = await client.from('baustelle_wetter').delete().not('baustelle_id', 'is', null);
  if (error && !fehlt(error)) log('Bautagebuch-Wetter nicht geleert: ' + error.message);
}
