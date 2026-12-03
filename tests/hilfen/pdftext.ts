/**
 * Text aus einem echten PDF von pdf-lib lesen (für Prüfungen gegen die lokal laufenden Functions): Inhaltsströme
 * entpacken (FlateDecode) und die Text-Operanden einsammeln — pdf-lib schreibt Standardschriften als Hex-Strings
 * (WinAnsi), z. B. `<53616E647261> Tj`. Reicht, um zu prüfen, ob ein Wort im PDF steht; kein allgemeiner PDF-Leser.
 */
import { inflateSync } from 'node:zlib';

export function pdfText(bytes: Uint8Array): string {
  const roh = Buffer.from(bytes);
  const teile: string[] = [];
  let ab = 0;
  for (;;) {
    const s = roh.indexOf('stream', ab, 'latin1');
    if (s < 0) break;
    let start = s + 6;
    if (roh[start] === 0x0d) start += 1;
    if (roh[start] === 0x0a) start += 1;
    const e = roh.indexOf('endstream', start, 'latin1');
    if (e < 0) break;
    ab = e + 9;
    let inhalt: string;
    try { inhalt = inflateSync(roh.subarray(start, e)).toString('latin1'); } catch { continue; }
    for (const m of inhalt.matchAll(/<([0-9A-Fa-f\s]+)>\s*Tj/g)) teile.push(Buffer.from(m[1].replace(/\s/g, ''), 'hex').toString('latin1'));
    for (const m of inhalt.matchAll(/\(((?:\.|[^\)])*)\)\s*Tj/g)) teile.push(m[1]);
  }
  return teile.join('\n');
}
