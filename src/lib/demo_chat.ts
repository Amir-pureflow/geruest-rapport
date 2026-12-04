/**
 * Demo: Beispiel-Chat für «Demo laden» (T-19, nur mit `funk_chat`).
 *
 * Drei Baustellen, auf denen heute ein Team eingeplant ist: ein Gespräch über Kran und fehlenden Belag (die letzte
 * Nachricht vom Team ist für das Büro neu), ein neuer Plan vom Büro (für das Team neu, mit Unterlage als PDF) und eine
 * Rückfrage zur Konsole. Alles erfunden. Absender und Zeit darf nur die Demo-Firma setzen (Auslöser in 0066).
 * Dateien bleiben im Speicher, auch nach «Alles leeren» (Löschen ist dort für alle gesperrt) — sie hängen dann an
 * keiner Zeile mehr und sind für niemanden lesbar.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BaustelleQuelle, DemoBetrieb, Protokoll } from './demo';
import { iso } from './datum';
import { unterlagePfad } from './chat';

export interface DemoChatNachricht {
  id: string;
  baustelle_id: string;
  seite: 'buero' | 'team';
  team_id: string | null;
  absender_konto: null;
  absender_person: string | null;
  absender_name: string;
  art: 'text';
  text: string;
  geschrieben_am: string;
  erstellt_am: string;
}

export interface DemoUnterlage { id: string; baustelle_id: string; titel: string; konto_nr: string; bezeichnung: string; von_name: string; erstellt_am: string }

/** [Minuten vor jetzt, Seite, Text] je Gespräch */
type Satz = [number, 'buero' | 'team', string];
const GESPRAECHE: Satz[][] = [
  [
    [980, 'buero', 'Morgen kommt der Kran um 7:30 — bitte die Zufahrt Ost freihalten.'],
    [955, 'team', 'Verstanden'],
    [310, 'team', 'Kran ist da. Belag für Lage 3 fehlt noch, 12 Stück.'],
    [290, 'buero', 'Lieferung kommt gegen 10 Uhr, der Fahrer ruft vorher an.'],
    [35, 'team', 'Erledigt — Lage 3 steht, Belag ist drin.'],
  ],
  [
    [125, 'buero', 'Neuer Plan für die Nordseite liegt bei den Unterlagen. Bitte vor dem Aufbau anschauen — die Konsole ist neu bei Achse C.'],
  ],
  [
    [1720, 'team', 'Bauleitung möchte die Konsole auf der Südseite einen Meter tiefer. Machen wir das so?'],
    [1695, 'buero', 'Ja, so machen. Ich schicke dem Kunden den Nachtrag.'],
    [1410, 'team', 'Wir sind unterwegs'],
  ],
];

/** Deterministisch aus der Demo: heute eingeplante Teams, je Baustelle eines, höchstens drei. */
export function erzeugeDemoChat(d: DemoBetrieb, bs: BaustelleQuelle[], jetzt: Date, uuid: () => string = () => crypto.randomUUID()): { nachrichten: DemoChatNachricht[]; unterlage: DemoUnterlage | null } {
  const heute = iso(jetzt);
  const name = new Map(d.mitarbeiter.map((m) => [m.id, m.name]));
  const bauf = d.mitarbeiter.find((m) => m.funktion === 'bauf')?.name ?? 'Büro';
  const nachB = new Map(bs.map((b) => [b.id, b]));
  const gewaehlt: { baustelle: BaustelleQuelle; team: string; chef: string | null }[] = [];
  for (const j of [...d.jahresplan].sort((a, b) => a.team_id.localeCompare(b.team_id) || a.baustelle_id.localeCompare(b.baustelle_id))) {
    if (j.von > heute || j.bis < heute) continue;
    if (gewaehlt.some((g) => g.baustelle.id === j.baustelle_id || g.team === j.team_id)) continue;
    const b = nachB.get(j.baustelle_id);
    if (!b) continue;
    const t = d.teams.find((x) => x.id === j.team_id);
    gewaehlt.push({ baustelle: b, team: j.team_id, chef: t?.chefmonteur_id ?? null });
    if (gewaehlt.length === GESPRAECHE.length) break;
  }
  const zeit = (min: number) => new Date(jetzt.getTime() - min * 60 * 1000).toISOString();
  const nachrichten: DemoChatNachricht[] = [];
  gewaehlt.forEach((g, i) => {
    for (const [min, seite, text] of GESPRAECHE[i]) {
      nachrichten.push({
        id: uuid(), baustelle_id: g.baustelle.id, seite, team_id: seite === 'team' ? g.team : null,
        // Kein Konto: sonst zählte das Büro die Nachrichten des Teams als eigene (nicht ungelesen)
        absender_konto: null,
        absender_person: seite === 'team' ? g.chef : null,
        absender_name: seite === 'team' ? (g.chef ? name.get(g.chef) ?? 'Chefmonteur' : 'Chefmonteur') : bauf,
        art: 'text', text, geschrieben_am: zeit(min), erstellt_am: zeit(min),
      });
    }
  });
  const zwei = gewaehlt[1];
  const unterlage = zwei ? {
    id: uuid(), baustelle_id: zwei.baustelle.id, titel: 'Gerüstplan Nordfassade', konto_nr: zwei.baustelle.konto_nr,
    bezeichnung: zwei.baustelle.bezeichnung ?? zwei.baustelle.konto_nr, von_name: bauf, erstellt_am: zeit(128),
  } : null;
  return { nachrichten, unterlage };
}

// ── Ein Plan als PDF (Ansicht eines Fassadengerüsts), ohne Bibliothek ───────────────────────────

/** Text für PDF (WinAnsi): Umlaute als Oktal, Klammern und Backslash maskiert. */
function pdfText(s: string): string {
  const ersatz: Record<string, string> = { 'ä': '\\344', 'ö': '\\366', 'ü': '\\374', 'Ä': '\\304', 'Ö': '\\326', 'Ü': '\\334', 'é': '\\351', 'à': '\\340', '·': '\\267', '—': '-' };
  return s.replace(/[\\()]/g, (c) => '\\' + c).replace(/[äöüÄÖÜéà·—]/g, (c) => ersatz[c]);
}

/**
 * Einseitiges PDF (A4 quer): Fassade mit Gerüst — Ständer, fünf Lagen, Diagonalen, Konsole bei Achse C, Massketten und
 * Schriftfeld. Reine Vektoren, wenige KB.
 */
export function planPdf(o: { titel: string; konto: string; baustelle: string; datum: string }): Uint8Array {
  const W = 842, H = 595;
  const z: string[] = [];
  const linie = (x1: number, y1: number, x2: number, y2: number) => z.push(`${x1} ${y1} m ${x2} ${y2} l S`);
  const text = (x: number, y: number, gr: number, s: string, fett = false) => z.push(`BT /${fett ? 'F2' : 'F1'} ${gr} Tf ${x} ${y} Td (${pdfText(s)}) Tj ET`);
  // Rahmen
  z.push('0.15 0.15 0.15 RG 0.8 w', `28 28 ${W - 56} ${H - 56} re S`);
  // Fassade (grau gefüllt)
  const x0 = 90, y0 = 110, fb = 540, fh = 330;
  z.push('0.94 0.93 0.91 rg', `${x0} ${y0} ${fb} ${fh} re f`, '0.55 0.53 0.5 RG 0.6 w', `${x0} ${y0} ${fb} ${fh} re S`);
  // Fenster
  z.push('1 1 1 rg 0.7 0.68 0.65 RG 0.5 w');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) z.push(`${x0 + 30 + c * 85} ${y0 + 40 + r * 100} 40 55 re B`);
  // Gerüst: Ständer alle 2.5 m (75 pt), Lagen alle 2 m (66 pt)
  const gx0 = x0 - 10, feld = 75, felder = 7, lage = 66, lagen = 5, gy0 = y0 - 20;
  z.push('0.88 0.19 0.12 RG 1.6 w');
  for (let i = 0; i <= felder; i++) linie(gx0 + i * feld, gy0, gx0 + i * feld, gy0 + lagen * lage + 20);
  z.push('0.2 0.2 0.2 RG 1.2 w');
  for (let j = 1; j <= lagen; j++) linie(gx0, gy0 + j * lage, gx0 + felder * feld, gy0 + j * lage);
  z.push('0.45 0.45 0.45 RG 0.7 w [4 3] 0 d');
  for (let j = 0; j < lagen; j++) for (const i of [0, 3, 6]) linie(gx0 + i * feld, gy0 + j * lage, gx0 + (i + 1) * feld, gy0 + (j + 1) * lage);
  z.push('[] 0 d');
  // Konsole bei Achse C (neu, hervorgehoben)
  z.push('0.17 0.42 0.69 rg', `${gx0 + 2 * feld} ${gy0 + 3 * lage - 4} ${feld} 8 re f`);
  text(gx0 + 2 * feld + 6, gy0 + 3 * lage + 9, 8, 'Konsole neu (Achse C)', true);
  // Achsen und Lagen beschriften
  z.push('0.1 0.1 0.1 rg');
  'ABCDEFGH'.split('').forEach((a, i) => text(gx0 + i * feld - 3, gy0 - 16, 9, a, true));
  for (let j = 1; j <= lagen; j++) text(gx0 + felder * feld + 8, gy0 + j * lage - 3, 8, `Lage ${j} · +${(j * 2).toFixed(1)} m`);
  // Massketten
  z.push('0.3 0.3 0.3 RG 0.5 w');
  linie(gx0, gy0 - 34, gx0 + felder * feld, gy0 - 34);
  for (let i = 0; i <= felder; i++) linie(gx0 + i * feld, gy0 - 38, gx0 + i * feld, gy0 - 30);
  text(gx0 + felder * feld / 2 - 40, gy0 - 48, 8, '7 Felder à 2.50 m = 17.50 m');
  // Titel und Schriftfeld
  text(48, H - 62, 18, o.titel, true);
  text(48, H - 80, 9.5, `${o.konto} · ${o.baustelle}`);
  z.push('0.15 0.15 0.15 RG 0.6 w', `${W - 250} 40 210 64 re S`);
  text(W - 242, 88, 8.5, 'Fassadengerüst W09 · Lastklasse 3', true);
  text(W - 242, 74, 8, 'Belag Stahl 0.32 m · Seitenschutz 3-teilig');
  text(W - 242, 60, 8, `Massstab ca. 1:100 · Stand ${o.datum}`);
  text(W - 242, 46, 7.5, 'Beispiel-Plan (Demo) - erfunden');

  const inhalt = z.join('\n');
  const objekte = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${inhalt.length} >>\nstream\n${inhalt}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const lagen2: number[] = [];
  objekte.forEach((o2, i) => { lagen2.push(pdf.length); pdf += `${i + 1} 0 obj\n${o2}\nendobj\n`; });
  const xref = pdf.length;
  pdf += `xref\n0 ${objekte.length + 1}\n0000000000 65535 f \n` + lagen2.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objekte.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  // Nur ASCII (Umlaute sind oben als Oktal maskiert) — ein Zeichen = ein Byte, die Längen stimmen
  return new TextEncoder().encode(pdf);
}

/** Beispiel-Chat einfügen. Fehlt 0066 (Tabelle unbekannt), wird er übersprungen. */
export async function demoChatLaden(client: SupabaseClient, d: DemoBetrieb, bs: BaustelleQuelle[], log: Protokoll): Promise<number> {
  const jetzt = new Date();
  const { nachrichten, unterlage } = erzeugeDemoChat(d, bs, jetzt);
  if (nachrichten.length === 0) { log('chat: keine heute eingeplante Baustelle'); return 0; }
  const { error } = await client.from('chat_nachricht').insert(nachrichten);
  if (error) {
    if (error.code === '42P01' || error.code === 'PGRST205' || /chat_nachricht/.test(error.message) && /schema cache|does not exist/.test(error.message)) {
      log('chat: übersprungen (Migration 0066 fehlt)');
      return 0;
    }
    throw new Error('chat_nachricht: ' + error.message);
  }
  log(`chat_nachricht: ${nachrichten.length}`);
  if (unterlage) {
    const pfad = unterlagePfad(unterlage.baustelle_id, unterlage.id, 'pdf');
    const datei = planPdf({ titel: unterlage.titel, konto: unterlage.konto_nr, baustelle: unterlage.bezeichnung, datum: jetzt.toLocaleDateString('de-CH') });
    const { error: e1 } = await client.storage.from('anhaenge').upload(pfad, datei, { contentType: 'application/pdf', upsert: false });
    if (e1) { log('Unterlage nicht abgelegt: ' + e1.message); return nachrichten.length; }
    const { error: e2 } = await client.from('baustelle_unterlage').insert({
      id: unterlage.id, baustelle_id: unterlage.baustelle_id, titel: unterlage.titel, datei_pfad: pfad,
      datei_name: 'Geruestplan_Nordfassade.pdf', datei_typ: 'application/pdf', datei_groesse: datei.byteLength,
      von_konto: null, von_name: unterlage.von_name, erstellt_am: unterlage.erstellt_am,
    });
    if (e2) throw new Error('baustelle_unterlage: ' + e2.message);
    log('baustelle_unterlage: 1');
  }
  return nachrichten.length;
}

/** Chat und Unterlagen der Demo-Firma leeren (0066). Fehlt die Funktion, gibt es auch nichts zu leeren. */
export async function demoChatLeeren(client: SupabaseClient, log: Protokoll): Promise<void> {
  const { error } = await client.rpc('chat_demo_leeren');
  if (!error) return;
  if (/PGRST202|42883/.test(`${error.code}`)) return;
  log('Baustellen-Chat nicht geleert: ' + error.message);
}
