/**
 * Bautagebuch als PDF (T-69) — im Browser, ohne Bibliothek.
 *
 * Warum ein eigener kleiner PDF-Schreiber: pdf-lib läuft bei uns nur in Deno (Edge Functions), eine Edge Function hat
 * ~2 s CPU und müsste alle Fotos nochmals laden. Das Bautagebuch braucht nur Text (Standardschriften Helvetica,
 * WinAnsi), Linien, Flächen, einfache Wetterzeichen und JPEG-Fotos (die PDF direkt als DCTDecode aufnimmt). Das sind
 * ein paar hundert Zeilen — schneller als jede Bibliothek, und das PDF entsteht dort, wo die Fotos schon sind.
 *
 * Aufbau: Deckblatt (Briefkopf wie im Regierapport, Baustelle, Auftraggeber, Zeitraum, Erstellt am/von, Kennzahlen,
 * Übersicht aller Tage), danach «Tag für Tag». Ein Tag wird nicht über einen Seitenumbruch zerrissen, solange er auf
 * eine Seite passt; sonst bricht er zwischen Teams/Hinweisen/Fotoreihen um und wiederholt den Kopf mit «(Fortsetzung)».
 * Fusszeile mit «Seite x von y» und «Quelle: MeteoSchweiz».
 *
 * Nur feste Vorlagentexte laufen durch `landText` — nie Daten (Namen, Notizen, Adressen): E-47.
 * Nirgends ein Geldbetrag: die Daten enthalten keine (bautagebuch_daten, 0076).
 */
import { HELVETICA, HELVETICA_BOLD, WINANSI_EXTRA } from './pdf_schrift';
import { begriffe, landText } from './land';
import { h as stundenText, zeitraumText, type Bautagebuch, type Tag, type TeamTag, type Hinweis, type FotoRef, type LeerBlock } from './bautagebuch';
import type { WetterArt } from './wetter';

export interface PdfFoto { jpeg: Uint8Array; breite: number; hoehe: number }
export interface PdfBriefkopf { name: string; slogan?: string; adresse?: string; tel?: string; fax?: string; mail?: string; web?: string }
export interface PdfEingabe {
  bt: Bautagebuch;
  briefkopf: PdfBriefkopf;
  erstelltAm: Date;
  /** Pfad → verkleinertes JPEG (4:3). Fehlt ein Foto, steht ein Platzhalter. */
  fotos?: Map<string, PdfFoto>;
}

// ── Text in WinAnsi ──────────────────────────────────────────────────────────────────────────────────────────────

const ERSATZ: Record<string, string> = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i', 'ø': 'o', ' ': ' ', ' ': ' ', ' ': ' ', '−': '-', '‐': '-', '‑': '-' };

/** Zeichen → WinAnsi-Code; was die Schrift nicht kennt, ohne Akzent oder als «?» */
export function winAnsi(s: string): number[] {
  const out: number[] = [];
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) { out.push(c); continue; }
    if (WINANSI_EXTRA[ch] !== undefined) { out.push(WINANSI_EXTRA[ch]); continue; }
    if (ch === '\n' || ch === '\t' || ch === '\r') { out.push(32); continue; }
    const ersatz = ERSATZ[ch] ?? ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const e = ersatz.codePointAt(0);
    if (ersatz.length === 1 && e !== undefined && ((e >= 32 && e <= 126) || (e >= 160 && e <= 255))) out.push(e);
    else if (/\p{M}/u.test(ch)) continue;
    else out.push(63);
  }
  return out;
}

export type Schnitt = 'n' | 'f' | 'k';
const SCHRIFT: Record<Schnitt, string> = { n: 'F1', f: 'F2', k: 'F3' };

export function textBreite(s: string, g: number, schnitt: Schnitt = 'n'): number {
  const t = schnitt === 'f' ? HELVETICA_BOLD : HELVETICA;
  let w = 0;
  for (const c of winAnsi(s)) w += t[c - 32] ?? 556;
  return (w * g) / 1000;
}

/** Text in Zeilen umbrechen (Wörter; zu lange Wörter hart) */
export function umbrechen(text: string, g: number, breite: number, schnitt: Schnitt = 'n'): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.split(/\r?\n/)) {
    let zeile = '';
    for (const wort0 of absatz.split(/\s+/).filter(Boolean)) {
      let wort = wort0;
      while (textBreite(wort, g, schnitt) > breite) {
        let i = wort.length - 1;
        while (i > 1 && textBreite(wort.slice(0, i), g, schnitt) > breite) i--;
        if (zeile) { zeilen.push(zeile); zeile = ''; }
        zeilen.push(wort.slice(0, i));
        wort = wort.slice(i);
      }
      const probe = zeile ? `${zeile} ${wort}` : wort;
      if (textBreite(probe, g, schnitt) <= breite) zeile = probe;
      else { if (zeile) zeilen.push(zeile); zeile = wort; }
    }
    zeilen.push(zeile);
  }
  while (zeilen.length > 1 && zeilen[zeilen.length - 1] === '') zeilen.pop();
  return zeilen;
}

/** Auf eine Breite kürzen, mit «…» */
export function kuerzen(text: string, g: number, breite: number, schnitt: Schnitt = 'n'): string {
  if (textBreite(text, g, schnitt) <= breite) return text;
  let s = text;
  while (s.length > 1 && textBreite(s + '…', g, schnitt) > breite) s = s.slice(0, -1);
  return s.trimEnd() + '…';
}

// ── Seiten ───────────────────────────────────────────────────────────────────────────────────────────────────────

type Farbe = readonly [number, number, number];
const hex = (h: string): Farbe => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
export const FARBE = {
  tinte: hex('#2b2926'), tinte2: hex('#4d4a45'), grau: hex('#8a867e'), linie: hex('#e9e6e0'), linieStark: hex('#d3cfc7'),
  flaeche: hex('#f1efea'), flaeche2: hex('#f7f6f3'), rot: hex('#e0301e'), rotSoft: hex('#fdecea'), amber: hex('#d9930f'),
  amberDeep: hex('#9a6508'), amberSoft: hex('#fff3d6'), blau: hex('#2b6cb0'), blauSoft: hex('#e7f0fb'), gruen: hex('#1f9d55'),
  gruenSoft: hex('#e3f5ea'), weiss: [1, 1, 1] as Farbe, wolke: hex('#9aa3ab'), sonne: hex('#f0a20b'),
} as const;

const A4B = 595.28, A4H = 841.89;
const L = 46, R = A4B - 46, BREITE = R - L;
const OBEN = 64, UNTEN = A4H - 58;
const n = (x: number) => (Math.round(x * 100) / 100).toString();

class Seite {
  ops: string[] = [];
  bilder = new Set<string>();
  f(c: Farbe) { this.ops.push(`${n(c[0])} ${n(c[1])} ${n(c[2])} rg`); }
  s(c: Farbe) { this.ops.push(`${n(c[0])} ${n(c[1])} ${n(c[2])} RG`); }
  text(t: string, x: number, y: number, o: { g?: number; s?: Schnitt; farbe?: Farbe; rechts?: boolean; mitte?: boolean } = {}) {
    if (!t) return;
    const g = o.g ?? 9, sch = o.s ?? 'n';
    const w = o.rechts || o.mitte ? textBreite(t, g, sch) : 0;
    const xx = o.rechts ? x - w : o.mitte ? x - w / 2 : x;
    const codes = winAnsi(t).map((c) => c.toString(16).padStart(2, '0')).join('');
    this.f(o.farbe ?? FARBE.tinte);
    this.ops.push(`BT /${SCHRIFT[sch]} ${n(g)} Tf ${n(xx)} ${n(A4H - y)} Td <${codes}> Tj ET`);
  }
  pfadRund(x: number, y: number, w: number, h: number, r: number) {
    r = Math.min(r, w / 2, h / 2);
    const k = 0.5523 * r, X = x, Y = A4H - y - h;
    this.ops.push([
      `${n(X + r)} ${n(Y)} m`, `${n(X + w - r)} ${n(Y)} l`, `${n(X + w - r + k)} ${n(Y)} ${n(X + w)} ${n(Y + r - k)} ${n(X + w)} ${n(Y + r)} c`,
      `${n(X + w)} ${n(Y + h - r)} l`, `${n(X + w)} ${n(Y + h - r + k)} ${n(X + w - r + k)} ${n(Y + h)} ${n(X + w - r)} ${n(Y + h)} c`,
      `${n(X + r)} ${n(Y + h)} l`, `${n(X + r - k)} ${n(Y + h)} ${n(X)} ${n(Y + h - r + k)} ${n(X)} ${n(Y + h - r)} c`,
      `${n(X)} ${n(Y + r)} l`, `${n(X)} ${n(Y + r - k)} ${n(X + r - k)} ${n(Y)} ${n(X + r)} ${n(Y)} c`, 'h',
    ].join(' '));
  }
  flaeche(x: number, y: number, w: number, h: number, c: Farbe, r = 0) {
    this.f(c);
    if (r > 0) { this.pfadRund(x, y, w, h, r); this.ops.push('f'); } else this.ops.push(`${n(x)} ${n(A4H - y - h)} ${n(w)} ${n(h)} re f`);
  }
  rahmen(x: number, y: number, w: number, h: number, c: Farbe, dicke = 0.6, r = 0) {
    this.s(c); this.ops.push(`${n(dicke)} w`);
    if (r > 0) { this.pfadRund(x, y, w, h, r); this.ops.push('S'); } else this.ops.push(`${n(x)} ${n(A4H - y - h)} ${n(w)} ${n(h)} re S`);
  }
  linie(x1: number, y1: number, x2: number, y2: number, c: Farbe = FARBE.linie, dicke = 0.6) {
    this.s(c); this.ops.push(`${n(dicke)} w 1 J ${n(x1)} ${n(A4H - y1)} m ${n(x2)} ${n(A4H - y2)} l S 0 J`);
  }
  kreis(cx: number, cy: number, r: number, c: Farbe) {
    const k = 0.5523 * r, X = cx, Y = A4H - cy;
    this.f(c);
    this.ops.push(`${n(X + r)} ${n(Y)} m ${n(X + r)} ${n(Y + k)} ${n(X + k)} ${n(Y + r)} ${n(X)} ${n(Y + r)} c ${n(X - k)} ${n(Y + r)} ${n(X - r)} ${n(Y + k)} ${n(X - r)} ${n(Y)} c ${n(X - r)} ${n(Y - k)} ${n(X - k)} ${n(Y - r)} ${n(X)} ${n(Y - r)} c ${n(X + k)} ${n(Y - r)} ${n(X + r)} ${n(Y - k)} ${n(X + r)} ${n(Y)} c f`);
  }
  vieleck(punkte: [number, number][], c: Farbe) {
    this.f(c);
    this.ops.push(punkte.map(([x, y], i) => `${n(x)} ${n(A4H - y)} ${i === 0 ? 'm' : 'l'}`).join(' ') + ' h f');
  }
  bild(name: string, x: number, y: number, w: number, h: number, rund = 4) {
    this.bilder.add(name);
    this.ops.push('q');
    this.pfadRund(x, y, w, h, rund);
    this.ops.push(`W n ${n(w)} 0 0 ${n(h)} ${n(x)} ${n(A4H - y - h)} cm /${name} Do Q`);
  }
}

// ── Wetterzeichen (eigene Formen — die Grafiken von MeteoSchweiz dürfen nicht verwendet werden) ─────────────────────

function wolke(s: Seite, x: number, y: number, g: number, c: Farbe) {
  s.kreis(x + g * 0.34, y + g * 0.56, g * 0.2, c);
  s.kreis(x + g * 0.56, y + g * 0.44, g * 0.26, c);
  s.kreis(x + g * 0.76, y + g * 0.6, g * 0.17, c);
  s.flaeche(x + g * 0.16, y + g * 0.56, g * 0.76, g * 0.21, c, g * 0.1);
}
function sonne(s: Seite, cx: number, cy: number, r: number) {
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    s.linie(cx + Math.cos(a) * r * 1.45, cy + Math.sin(a) * r * 1.45, cx + Math.cos(a) * r * 1.95, cy + Math.sin(a) * r * 1.95, FARBE.sonne, Math.max(0.7, r * 0.28));
  }
  s.kreis(cx, cy, r, FARBE.sonne);
}
export function wetterZeichen(s: Seite, art: WetterArt, x: number, y: number, g: number) {
  if (art === 'sonnig') { sonne(s, x + g / 2, y + g / 2, g * 0.22); return; }
  if (art === 'teils') { sonne(s, x + g * 0.66, y + g * 0.34, g * 0.15); wolke(s, x - g * 0.06, y + g * 0.1, g * 0.86, FARBE.wolke); return; }
  if (art === 'nebel') { for (const f of [0.32, 0.52, 0.72]) s.linie(x + g * 0.12, y + g * f, x + g * 0.88, y + g * f, FARBE.wolke, g * 0.09); return; }
  wolke(s, x, y - g * 0.14, g, FARBE.wolke);
  const unten = y + g * 0.72;
  if (art === 'regen' || art === 'schneeregen') for (const f of [0.3, 0.52, 0.74]) s.linie(x + g * f, unten, x + g * (f - 0.07), unten + g * 0.2, FARBE.blau, g * 0.08);
  if (art === 'schnee' || art === 'schneeregen') for (const f of art === 'schnee' ? [0.3, 0.52, 0.74] : [0.63]) s.kreis(x + g * f, unten + g * 0.12, g * 0.055, FARBE.blau);
  if (art === 'gewitter') s.vieleck([[x + g * 0.55, unten - g * 0.06], [x + g * 0.38, unten + g * 0.16], [x + g * 0.5, unten + g * 0.16], [x + g * 0.42, unten + g * 0.3], [x + g * 0.64, unten + g * 0.06], [x + g * 0.52, unten + g * 0.06]], FARBE.sonne);
}

// ── Aufbau ───────────────────────────────────────────────────────────────────────────────────────────────────────

interface Stueck { h: number; zeichne: (s: Seite, y: number) => void }

const datumKurz = (d: Date) => d.toLocaleDateString('de-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' });
const uhrKurz = (d: Date) => d.toLocaleTimeString('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' });

/** Das Bautagebuch als PDF (Bytes). Synchron; 30 Tage mit 120 Fotos dauern im Browser deutlich unter einer Sekunde. */
export function bautagebuchPdf(e: PdfEingabe): Uint8Array {
  const { bt } = e;
  const land = bt.land;
  const v = (t: string) => landText(t, land);
  const B = begriffe(land);
  const seiten: Seite[] = [];
  const fotoName = new Map<string, string>();
  for (const [pfad] of e.fotos ?? []) fotoName.set(pfad, `Im${fotoName.size + 1}`);
  let s = new Seite();
  seiten.push(s);
  let y = 0;

  const neueSeite = () => {
    s = new Seite();
    seiten.push(s);
    // Kopf der Folgeseiten
    s.text(kuerzen(e.briefkopf.name || 'Rapporto', 8, BREITE / 2 - 10, 'f'), L, 34, { g: 8, s: 'f', farbe: FARBE.grau });
    s.text(kuerzen(`Bautagebuch · ${bt.baustelle.name}`, 8, BREITE / 2 - 10), R, 34, { g: 8, farbe: FARBE.grau, rechts: true });
    s.linie(L, 42, R, 42, FARBE.linie);
    y = OBEN;
  };
  const platz = (hoehe: number) => { if (y + hoehe > UNTEN) neueSeite(); };

  // ── Deckblatt: Briefkopf wie im Regierapport ────────────────────────────────────────────────────────────────
  const bk = e.briefkopf;
  const firma = bk.name || 'Rapporto';
  y = 48;
  s.text(kuerzen(`${firma}${bk.slogan ? ' ' + bk.slogan : ''}`, 9, 300, 'f'), L, y, { g: 9, s: 'f', farbe: FARBE.grau });
  y += 12;
  for (const z of [
    bk.adresse,
    [bk.tel ? `Tel. ${bk.tel}` : '', bk.fax ? `Fax ${bk.fax}` : ''].filter(Boolean).join(' • '),
    [bk.mail, bk.web].filter(Boolean).join(' • '),
  ].filter((z): z is string => !!z && !!z.trim())) {
    s.text(kuerzen(z, 8, 300), L, y, { g: 8, farbe: FARBE.grau });
    y += 11;
  }
  s.rahmen(R - 170, 38, 170, 42, FARBE.rot, 1);
  let logoG = 16;
  while (logoG > 10 && textBreite(firma, logoG, 'f') > 150) logoG -= 0.5;
  s.text(kuerzen(firma, logoG, 150, 'f'), R - 160, 60, { g: logoG, s: 'f' });
  if (bk.slogan) s.text(kuerzen(bk.slogan, 9, 150), R - 160, 73, { g: 9, farbe: FARBE.grau });

  // Titel
  y = 128;
  s.text(v('BAUTAGEBUCH'), L, y, { g: 8.5, s: 'f', farbe: FARBE.rot });
  y += 24;
  for (const z of umbrechen(bt.baustelle.name, 22, BREITE, 'f').slice(0, 3)) { s.text(z, L, y, { g: 22, s: 'f' }); y += 26; }
  s.text(`${zeitraumText({ von: bt.zeitraum.von, bis: bt.zeitraumBisAnzeige })}${bt.zeitraumBisAnzeige < bt.zeitraum.bis ? ' (bis heute)' : ''}`, L, y - 4, { g: 11, farbe: FARBE.tinte2 });
  y += 22;

  // Angaben in zwei Spalten
  const spalte = (x: number, yy: number, titel: string, zeilen: string[], breite: number) => {
    s.text(v(titel), x, yy, { g: 7.5, s: 'f', farbe: FARBE.grau });
    let z = yy + 13;
    for (const t of zeilen) for (const u of umbrechen(t, 9.5, breite)) { s.text(u, x, z, { g: 9.5 }); z += 12.5; }
    return z;
  };
  const halb = BREITE / 2 - 10;
  s.linie(L, y, R, y, FARBE.linie);
  y += 16;
  const b1 = spalte(L, y, 'Baustelle', [bt.baustelle.name, bt.baustelle.adresse ?? '', `Konto ${bt.baustelle.kontoNr}`].filter(Boolean), halb);
  const kundeZeilen = bt.kunde ? [bt.kunde.name, ...(bt.kunde.adresse ?? '').split(/\r?\n/), bt.kunde.ansprechperson ? `z. H. ${bt.kunde.ansprechperson}` : ''].filter((z) => z.trim()) : ['—'];
  const b2 = spalte(L + BREITE / 2 + 10, y, 'Auftraggeber', kundeZeilen, halb);
  y = Math.max(b1, b2) + 8;
  const c1 = spalte(L, y, 'Zeitraum', [zeitraumText(bt.zeitraum)], halb);
  const c2 = spalte(L + BREITE / 2 + 10, y, 'Erstellt', [`${datumKurz(e.erstelltAm)}, ${uhrKurz(e.erstelltAm)} Uhr${bt.erstelltVon ? ` · ${bt.erstelltVon}` : ''}`], halb);
  y = Math.max(c1, c2) + 6;
  s.linie(L, y, R, y, FARBE.linie);
  y += 18;

  // Kennzahlen
  const z = bt.zusammenfassung;
  s.text(v('Zusammenfassung'), L, y, { g: 11, s: 'f' });
  y += 12;
  const kacheln: { zahl: string; text: string; ton?: Farbe; unter?: string }[] = [
    { zahl: String(z.arbeitstage), text: z.arbeitstage === 1 ? 'Arbeitstag mit Meldung' : 'Arbeitstage mit Meldung' },
    { zahl: stundenText(z.personenMin, land).replace(' h', ''), text: 'Personenstunden (gemeldet)' },
    { zahl: String(z.personen), text: z.personen === 1 ? 'Person' : 'Personen' },
    { zahl: String(z.teams.length), text: z.teams.length === 1 ? 'Team' : 'Teams', unter: z.teams.join(', ') },
    { zahl: String(z.tageRegen), text: 'Tage mit Regen', ton: z.tageRegen ? FARBE.blau : undefined },
    { zahl: String(z.tageSturm), text: 'Tage mit Sturm', ton: z.tageSturm ? FARBE.rot : undefined },
    { zahl: String(z.tageFrost + z.tageSchnee), text: z.tageSchnee ? 'Tage mit Frost/Schnee' : 'Tage mit Frost', ton: z.tageFrost + z.tageSchnee ? FARBE.blau : undefined },
    { zahl: String(z.fotos), text: 'Fotos' },
  ];
  if (bt.regie) {
    kacheln.push({ zahl: String(z.nachtraege + z.zusatzauftraege), text: 'Nachträge / Zusatzaufträge' });
    kacheln.push({ zahl: String(z.regierapporte), text: B.regierapporte });
  }
  if (z.tageOhneMeldungGeplant) kacheln.push({ zahl: String(z.tageOhneMeldungGeplant), text: z.tageOhneMeldungGeplant === 1 ? 'Tag ohne Meldung' : 'Tage ohne Meldung', unter: 'Team eingeplant, nichts gemeldet', ton: FARBE.amberDeep });
  const jeReihe = 4, kb = (BREITE - (jeReihe - 1) * 8) / jeReihe, kh = 50;
  kacheln.forEach((k, i) => {
    const x = L + (i % jeReihe) * (kb + 8), yy = y + Math.floor(i / jeReihe) * (kh + 8);
    s.flaeche(x, yy, kb, kh, FARBE.flaeche2, 7);
    s.text(k.zahl, x + 10, yy + 23, { g: 17, s: 'f', farbe: k.ton ?? FARBE.tinte });
    s.text(kuerzen(v(k.text), 7.5, kb - 20), x + 10, yy + 37, { g: 7.5, farbe: FARBE.tinte2 });
    if (k.unter) s.text(kuerzen(k.unter, 6.5, kb - 20), x + 10, yy + 45.5, { g: 6.5, farbe: FARBE.grau });
  });
  y += Math.ceil(kacheln.length / jeReihe) * (kh + 8) + 12;

  // Lesehilfe
  const hinweis = [
    'Zeiten und Stunden stehen so, wie die Teams sie in Rapporto gemeldet haben («Team meldet …»).',
    bt.wetterQuelle
      ? 'Wetter: Lokalprognose von MeteoSchweiz für den Ort der Baustelle am jeweiligen Tag (Quelle: MeteoSchweiz).'
      : 'Für diesen Zeitraum ist kein Wetter gespeichert.',
    'Sprachnotizen sind ins Deutsche übersetzt; die Originalsprache ist vermerkt.',
    bt.namenAusblenden ? 'Namen ausgeblendet: es stehen nur Teams und die Anzahl Personen.' : '',
  ].filter(Boolean).map(v).join(' ');
  for (const zz of umbrechen(hinweis, 7.5, BREITE)) { s.text(zz, L, y, { g: 7.5, farbe: FARBE.grau }); y += 10; }
  y += 14;

  // Übersicht: eine Zeile je Tag
  const SP = { datum: L + 4, wetter: L + 88, teams: L + 232, std: L + 352, verm: L + 364 };
  const kopfUebersicht = () => {
    s.flaeche(L, y, BREITE, 17, FARBE.flaeche, 4);
    s.text(v('Datum'), SP.datum, y + 11.5, { g: 7.5, s: 'f', farbe: FARBE.tinte2 });
    s.text(v('Wetter'), SP.wetter, y + 11.5, { g: 7.5, s: 'f', farbe: FARBE.tinte2 });
    s.text(v('Teams'), SP.teams, y + 11.5, { g: 7.5, s: 'f', farbe: FARBE.tinte2 });
    s.text(v('Std.'), SP.std, y + 11.5, { g: 7.5, s: 'f', farbe: FARBE.tinte2, rechts: true });
    s.text(v('Vermerke'), SP.verm, y + 11.5, { g: 7.5, s: 'f', farbe: FARBE.tinte2 });
    y += 19;
  };
  s.text(v('Übersicht'), L, y, { g: 11, s: 'f' });
  y += 10;
  kopfUebersicht();
  for (const eintrag of bt.eintraege) {
    if (y + 15 > UNTEN) { neueSeite(); kopfUebersicht(); }
    if (eintrag.art === 'leer') {
      s.text(kuerzen(`${eintrag.block.text} · ${eintrag.block.grund}`, 7.5, BREITE - 8), SP.datum, y + 10, { g: 7.5, farbe: FARBE.grau });
      y += 14;
      s.linie(L, y - 1.5, R, y - 1.5, FARBE.linie, 0.4);
      continue;
    }
    const t = eintrag.tag;
    if (t.wetterTag) s.flaeche(L, y, BREITE, 14, FARBE.amberSoft, 3);
    s.text(`${t.wochentagKurz} ${t.datumText}`, SP.datum, y + 10, { g: 8, s: t.teams.length ? 'f' : 'n' });
    if (t.wetter) {
      wetterZeichen(s, t.wetter.art, SP.wetter, y + 1.5, 11);
      const kurz = [t.wetter.temperatur, t.wetter.regenMm && t.wetter.regenMm >= 0.5 ? `${Math.round(t.wetter.regenMm)} mm` : '', t.wetter.boeKmh && t.wetter.boeKmh >= 50 ? `Böen ${Math.round(t.wetter.boeKmh)}` : ''].filter(Boolean).join(' · ');
      s.text(kuerzen(kurz, 7.5, SP.teams - SP.wetter - 22), SP.wetter + 15, y + 10, { g: 7.5, farbe: t.wetter.stark ? FARBE.amberDeep : FARBE.tinte2, s: t.wetter.stark ? 'f' : 'n' });
    } else s.text('—', SP.wetter, y + 10, { g: 7.5, farbe: FARBE.grau });
    const teams = t.teams.length ? t.teams.map((x) => `${x.team} (${x.anzahl})`).join(', ')
      : t.geplantOhneMeldung.length ? `${t.geplantOhneMeldung.join(', ')} eingeplant`
        : t.ausstehend.length ? 'Meldung folgt' : 'keine Meldung';
    s.text(kuerzen(teams, 7.5, SP.std - SP.teams - 30), SP.teams, y + 10, { g: 7.5, farbe: t.teams.length ? FARBE.tinte : FARBE.grau });
    if (t.personenMin) s.text(stundenText(t.personenMin, land).replace(' h', ''), SP.std, y + 10, { g: 7.5, rechts: true });
    const verm: string[] = [];
    if (t.wetter?.warnungen.some((w) => w.art === 'sturm')) verm.push('Sturm');
    if (t.geplantOhneMeldung.length && t.teams.length) verm.push('nicht alle gemeldet');
    if (t.teams.some((x) => x.notiz || x.nurAudio)) verm.push('Notiz');
    if (t.hinweise.some((x) => x.art === 'nachtrag')) verm.push('Nachtrag');
    if (t.hinweise.some((x) => x.art === 'auftrag')) verm.push('Zusatzauftrag');
    if (t.hinweise.some((x) => x.art === 'regie')) verm.push(B.regieKurz);
    if (t.hinweise.some((x) => x.art === 'material')) verm.push('Material');
    if (t.hinweise.some((x) => x.art === 'ausfall')) verm.push('Ausfall');
    if (t.fotos.length) verm.push(`${t.fotos.length} ${t.fotos.length === 1 ? 'Foto' : 'Fotos'}`);
    s.text(kuerzen(verm.map(v).join(' · '), 7.5, R - SP.verm - 4), SP.verm, y + 10, { g: 7.5, farbe: FARBE.tinte2 });
    y += 14;
    s.linie(L, y - 1.5, R, y - 1.5, FARBE.linie, 0.4);
  }

  // ── Tag für Tag ─────────────────────────────────────────────────────────────────────────────────────────────
  // Das Deckblatt bleibt für sich. Lief die Übersicht auf eine Folgeseite, geht es dort weiter (keine fast leere Seite).
  if (seiten.length === 1 || y + 160 > UNTEN) neueSeite();
  else y += 30;
  s.text(v('Tag für Tag'), L, y + 4, { g: 14, s: 'f' });
  y += 22;

  const kopfStueck = (t: Tag, fortsetzung = false): Stueck => {
    const warn = t.wetter?.warnungen ?? [];
    const hk = 26 + (warn.length && !fortsetzung ? 18 : 0);
    return {
      h: hk + 8,
      zeichne: (sx, yy) => {
        const ton = t.wetterTag ? FARBE.amberSoft : FARBE.flaeche;
        sx.flaeche(L, yy, BREITE, 26, ton, 6);
        if (t.wetterTag) sx.flaeche(L, yy, 3, 26, FARBE.amber, 1.5);
        const titel = `${t.wochentag}, ${t.datumText}`;
        sx.text(titel, L + 10, yy + 17, { g: 11, s: 'f' });
        let x = L + 10 + textBreite(titel, 11, 'f') + 8;
        const zusatz = [t.feiertag ? `Feiertag (${t.feiertag})` : '', fortsetzung ? '(Fortsetzung)' : ''].filter(Boolean).join(' · ');
        if (zusatz) { sx.text(v(zusatz), x, yy + 17, { g: 8.5, farbe: FARBE.grau }); x += textBreite(zusatz, 8.5) + 8; }
        if (t.wetter) {
          const wt = kuerzen(t.wetter.text + (t.wetter.gebiet ? ' (Region)' : ''), 8.5, R - x - 34);
          const wb = textBreite(wt, 8.5);
          sx.text(wt, R - 10, yy + 17, { g: 8.5, farbe: FARBE.tinte2, rechts: true });
          wetterZeichen(sx, t.wetter.art, R - 10 - wb - 18, yy + 6, 14);
        } else sx.text(v('kein Wetter gespeichert'), R - 10, yy + 17, { g: 8, farbe: FARBE.grau, rechts: true });
        if (warn.length && !fortsetzung) {
          let cx = L;
          for (const w of warn) {
            const tw = textBreite(w.text, 7.5, 'f') + 14;
            if (cx + tw > R) break;
            sx.flaeche(cx, yy + 30, tw, 13, w.stark ? FARBE.rotSoft : FARBE.amberSoft, 6.5);
            sx.text(w.text, cx + 7, yy + 39.5, { g: 7.5, s: 'f', farbe: w.stark ? FARBE.rot : FARBE.amberDeep });
            cx += tw + 5;
          }
        }
      },
    };
  };

  const teamStueck = (x: TeamTag): Stueck => {
    const notizZeilen = x.notiz ? umbrechen(x.notiz.text, 9, BREITE - 30, 'k') : [];
    const zeilen = x.personen.length;
    const h = 16 + zeilen * 14 + (zeilen ? 4 : 0) + (x.notiz ? 14 + notizZeilen.length * 12 + 6 : x.nurAudio ? 16 : 0) + 8;
    return {
      h,
      zeichne: (sx, yy) => {
        sx.text(x.satz, L + 2, yy + 10, { g: 10, s: 'f' });
        let xx = L + 2 + textBreite(x.satz, 10, 'f') + 8;
        if (x.abweichung) {
          const at = `${v('Abweichung')}: ${x.abweichung}`;
          const tw = textBreite(at, 7.5, 'f') + 12;
          sx.flaeche(xx, yy + 1.5, tw, 12, FARBE.amberSoft, 6);
          sx.text(at, xx + 6, yy + 10, { g: 7.5, s: 'f', farbe: FARBE.amberDeep });
          xx += tw;
        }
        if (x.gemeldetUm) sx.text(`gemeldet um ${x.gemeldetUm} Uhr`, R - 2, yy + 10, { g: 7.5, farbe: FARBE.grau, rechts: true });
        let z = yy + 16;
        for (const p of x.personen) {
          sx.text(kuerzen(p.name, 9, 180), L + 12, z + 10, { g: 9 });
          sx.text(kuerzen(p.zeiten ?? '—', 9, 220), L + 200, z + 10, { g: 9, farbe: FARBE.tinte2 });
          if (p.ueberMin > 0) sx.text(`davon ${stundenText(p.ueberMin, land)} über`, R - 52, z + 10, { g: 7.5, farbe: FARBE.grau, rechts: true });
          sx.text(stundenText(p.totalMin, land), R - 2, z + 10, { g: 9, rechts: true });
          z += 14;
          sx.linie(L + 12, z - 0.5, R, z - 0.5, FARBE.linie, 0.4);
        }
        if (zeilen) z += 4;
        if (x.notiz) {
          const label = x.notiz.uebersetzt && x.notiz.sprache ? `Sprachnotiz · übersetzt aus ${x.notiz.sprache}` : x.notiz.sprache ? 'Sprachnotiz' : 'Notiz';
          sx.text(v(label), L + 22, z + 9, { g: 7.5, s: 'f', farbe: FARBE.grau });
          sx.flaeche(L + 12, z + 2, 2, 12 + notizZeilen.length * 12, FARBE.linieStark, 1);
          z += 14;
          for (const nz of notizZeilen) { sx.text(nz, L + 22, z + 9, { g: 9, s: 'k', farbe: FARBE.tinte }); z += 12; }
        } else if (x.nurAudio) {
          sx.text(v('Sprachnotiz vorhanden (ohne Text)'), L + 12, z + 9, { g: 7.5, farbe: FARBE.grau });
        }
      },
    };
  };

  const TON: Record<NonNullable<Hinweis['ton']>, Farbe> = { gut: FARBE.gruen, warn: FARBE.amber, neutral: FARBE.linieStark };
  const hinweisStueck = (hw: Hinweis): Stueck => {
    const titel = v(hw.titel);
    const tb = Math.min(textBreite(titel, 8.5, 'f'), 190);
    const zeilen = umbrechen(hw.text, 8.5, BREITE - 24 - tb - 8);
    return {
      h: zeilen.length * 11.5 + 6,
      zeichne: (sx, yy) => {
        sx.kreis(L + 7, yy + 6.5, 2.6, TON[hw.ton ?? 'neutral']);
        sx.text(kuerzen(titel, 8.5, 190, 'f'), L + 16, yy + 9.5, { g: 8.5, s: 'f' });
        zeilen.forEach((zz, i) => sx.text(zz, L + 16 + tb + 8, yy + 9.5 + i * 11.5, { g: 8.5, farbe: FARBE.tinte2 }));
      },
    };
  };

  const FB = 4, FL = 8;
  const fw = (BREITE - (FB - 1) * FL) / FB, fh = fw * 0.75;
  const fotoReihe = (reihe: FotoRef[]): Stueck => ({
    h: fh + 20,
    zeichne: (sx, yy) => {
      reihe.forEach((f, i) => {
        const x = L + i * (fw + FL);
        const name = fotoName.get(f.pfad);
        if (name) sx.bild(name, x, yy, fw, fh, 5);
        else { sx.flaeche(x, yy, fw, fh, FARBE.flaeche, 5); sx.text(v('Foto nicht geladen'), x + fw / 2, yy + fh / 2 + 3, { g: 7.5, farbe: FARBE.grau, mitte: true }); }
        sx.text(kuerzen(f.text, 7, fw), x, yy + fh + 10, { g: 7, farbe: FARBE.grau });
      });
    },
  });

  const kompakt = (t: Tag): Stueck => {
    const warn = t.wetter?.warnungen ?? [];
    const zweite = t.wetterTag && warn.length;
    return {
      h: (zweite ? 34 : 22) + 6,
      zeichne: (sx, yy) => {
        const hh = zweite ? 34 : 22;
        sx.flaeche(L, yy, BREITE, hh, t.wetterTag ? FARBE.amberSoft : FARBE.flaeche2, 6);
        if (t.wetterTag) sx.flaeche(L, yy, 3, hh, FARBE.amber, 1.5);
        const titel = `${t.wochentag}, ${t.datumText}`;
        sx.text(titel, L + 10, yy + 14.5, { g: 9.5, s: 'f' });
        const plan = t.geplantOhneMeldung.length ? ` · ${t.geplantOhneMeldung.join(', ')} eingeplant` : '';
        const rest = t.ausstehend.length ? `Meldung von heute folgt · ${t.ausstehend.join(', ')} eingeplant`
          : `${t.feiertag ? `${t.feiertag} · ` : ''}keine Meldung${plan}`;
        sx.text(kuerzen(v(rest), 8.5, 230), L + 16 + textBreite(titel, 9.5, 'f'), yy + 14.5, { g: 8.5, farbe: t.geplantOhneMeldung.length ? FARBE.amberDeep : FARBE.grau });
        if (t.wetter) {
          const wt = kuerzen(t.wetter.text, 8, 190);
          sx.text(wt, R - 10, yy + 14.5, { g: 8, farbe: FARBE.tinte2, rechts: true });
          wetterZeichen(sx, t.wetter.art, R - 10 - textBreite(wt, 8) - 16, yy + 4.5, 12);
        }
        if (zweite) sx.text(kuerzen(warn.map((w) => w.text).join(' · '), 7.5, BREITE - 20, 'f'), L + 10, yy + 27, { g: 7.5, s: 'f', farbe: FARBE.amberDeep });
      },
    };
  };

  const leerStueck = (b: LeerBlock): Stueck => ({
    h: 18,
    zeichne: (sx, yy) => sx.text(`${b.text} · ${v(b.grund)} · keine Meldung`, L + 10, yy + 10, { g: 8, farbe: FARBE.grau }),
  });

  const setzen = (st: Stueck) => { st.zeichne(s, y); y += st.h; };

  for (const eintrag of bt.eintraege) {
    if (eintrag.art === 'leer') { platz(18); setzen(leerStueck(eintrag.block)); continue; }
    const t = eintrag.tag;
    const voll = t.teams.length > 0 || t.fotos.length > 0 || t.hinweise.some((x) => x.art !== 'plan');
    if (!voll) { const k = kompakt(t); platz(k.h); setzen(k); continue; }
    const teile: Stueck[] = [
      ...t.teams.map(teamStueck),
      ...t.hinweise.filter((x) => x.art !== 'plan' || t.teams.length > 0).map(hinweisStueck),
    ];
    for (let i = 0; i < t.fotos.length; i += FB) teile.push(fotoReihe(t.fotos.slice(i, i + FB)));
    const kopf = kopfStueck(t);
    const summe = kopf.h + teile.reduce((a, b) => a + b.h, 0) + 12;
    // Ganzer Tag passt auf eine frische Seite, aber nicht mehr auf diese: neue Seite
    if (y + summe > UNTEN && summe <= UNTEN - OBEN) neueSeite();
    // Kopf nie allein am Seitenende
    if (y + kopf.h + (teile[0]?.h ?? 0) > UNTEN) neueSeite();
    setzen(kopf);
    for (const st of teile) {
      if (y + st.h > UNTEN) { neueSeite(); setzen(kopfStueck(t, true)); }
      setzen(st);
    }
    y += 12;
  }

  // ── Fusszeilen ──────────────────────────────────────────────────────────────────────────────────────────────
  const anzahl = seiten.length;
  const fussLinks = kuerzen(`Bautagebuch · ${bt.baustelle.name} · ${zeitraumText(bt.zeitraum)}`, 7, BREITE - 90);
  const fuss2 = v(`Erstellt mit Rapporto am ${datumKurz(e.erstelltAm)}${bt.wetterQuelle ? ' · Wetter: Quelle MeteoSchweiz' : ''}`);
  seiten.forEach((sx, i) => {
    sx.linie(L, A4H - 44, R, A4H - 44, FARBE.linie);
    sx.text(fussLinks, L, A4H - 32, { g: 7, farbe: FARBE.grau });
    sx.text(fuss2, L, A4H - 22, { g: 7, farbe: FARBE.grau });
    sx.text(`Seite ${i + 1} von ${anzahl}`, R, A4H - 32, { g: 7.5, s: 'f', farbe: FARBE.tinte2, rechts: true });
  });

  return pdfSchreiben(seiten, e.fotos ?? new Map(), fotoName, `Bautagebuch ${bt.baustelle.name}`, firma);
}

// ── Datei schreiben ────────────────────────────────────────────────────────────────────────────────────────────

function utf16Hex(s: string): string {
  let out = 'FEFF';
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${out}>`;
}

function pdfSchreiben(seiten: Seite[], fotos: Map<string, PdfFoto>, namen: Map<string, string>, titel: string, autor: string): Uint8Array {
  const teile: Uint8Array[] = [];
  let laenge = 0;
  const ascii = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
  const schreib = (b: Uint8Array | string) => { const x = typeof b === 'string' ? ascii(b) : b; teile.push(x); laenge += x.length; };
  const versatz: number[] = [];
  const obj = (nr: number, inhalt: () => void) => { versatz[nr] = laenge; schreib(`${nr} 0 obj\n`); inhalt(); schreib('\nendobj\n'); };

  // Nummern: 1 Katalog, 2 Seiten, 3–5 Schriften, 6 Info, dann Bilder, dann je Seite Seite + Inhalt
  const bildNr = new Map<string, number>();
  let nr = 7;
  for (const [pfad, name] of namen) if (fotos.has(pfad)) bildNr.set(name, nr++);
  const seiteNr = seiten.map(() => { const a = nr; nr += 2; return a; });

  schreib('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, () => schreib('<< /Type /Catalog /Pages 2 0 R /Lang (de-CH) >>'));
  obj(2, () => schreib(`<< /Type /Pages /Count ${seiten.length} /Kids [${seiteNr.map((x) => `${x} 0 R`).join(' ')}] >>`));
  const schrift = (base: string) => `<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`;
  obj(3, () => schreib(schrift('Helvetica')));
  obj(4, () => schreib(schrift('Helvetica-Bold')));
  obj(5, () => schreib(schrift('Helvetica-Oblique')));
  obj(6, () => schreib(`<< /Title ${utf16Hex(titel)} /Author ${utf16Hex(autor)} /Creator (Rapporto) /Producer (Rapporto Bautagebuch) >>`));
  for (const [pfad, name] of namen) {
    const f = fotos.get(pfad);
    const b = bildNr.get(name);
    if (!f || !b) continue;
    obj(b, () => {
      schreib(`<< /Type /XObject /Subtype /Image /Width ${f.breite} /Height ${f.hoehe} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${f.jpeg.length} >>\nstream\n`);
      schreib(f.jpeg);
      schreib('\nendstream');
    });
  }
  seiten.forEach((sx, i) => {
    const pn = seiteNr[i];
    const bilder = [...sx.bilder].filter((b) => bildNr.has(b)).map((b) => `/${b} ${bildNr.get(b)} 0 R`).join(' ');
    obj(pn, () => schreib(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4B} ${A4H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >>${bilder ? ` /XObject << ${bilder} >>` : ''} >> /Contents ${pn + 1} 0 R >>`));
    const inhalt = sx.ops.join('\n');
    obj(pn + 1, () => { schreib(`<< /Length ${inhalt.length} >>\nstream\n`); schreib(inhalt); schreib('\nendstream'); });
  });
  const xref = laenge;
  let x = `xref\n0 ${nr}\n0000000000 65535 f \n`;
  for (let i = 1; i < nr; i++) x += `${String(versatz[i] ?? 0).padStart(10, '0')} 00000 n \n`;
  schreib(x);
  schreib(`trailer\n<< /Size ${nr} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(laenge);
  let o = 0;
  for (const t of teile) { out.set(t, o); o += t.length; }
  return out;
}
