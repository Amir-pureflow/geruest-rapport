/**
 * Echte kleine PNG-Dateien für die Tests der Unterschrift (T-8) — ohne Canvas, nur mit node:zlib.
 * `png(breite, hoehe)` zeichnet eine schräge Linie (Graustufe + Alpha), damit die Datei nicht leer ist.
 */
import { deflateSync } from 'node:zlib';

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function block(typ: string, daten: Uint8Array): Buffer {
  const kopf = Buffer.alloc(8);
  kopf.writeUInt32BE(daten.length, 0);
  kopf.write(typ, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([kopf.subarray(4), daten])), 0);
  return Buffer.concat([kopf, daten, crc]);
}

/** PNG (Graustufe mit Alpha, 8 Bit). `rauschen` füllt mit Zufall — so wird die Datei gross (für «zu gross»). */
export function png(breite = 300, hoehe = 120, rauschen = false): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8; ihdr[9] = 4; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const zeile = 1 + breite * 2;
  const roh = Buffer.alloc(zeile * hoehe);
  for (let y = 0; y < hoehe; y++) {
    roh[y * zeile] = 0;
    for (let x = 0; x < breite; x++) {
      const o = y * zeile + 1 + x * 2;
      if (rauschen) { roh[o] = Math.floor(Math.random() * 256); roh[o + 1] = Math.floor(Math.random() * 256); continue; }
      const aufLinie = Math.abs(y - Math.round((x * hoehe) / breite)) < 2;
      roh[o] = 20; roh[o + 1] = aufLinie ? 255 : 0;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    block('IHDR', ihdr),
    block('IDAT', deflateSync(roh, { level: rauschen ? 0 : 9 })),
    block('IEND', new Uint8Array(0)),
  ]);
}

export const alsDataUrl = (b: Buffer, typ = 'image/png') => `data:${typ};base64,${b.toString('base64')}`;

/**
 * PNG aus einer Pixel-Funktion — Farbtyp 6 (RGBA, wie das Canvas im Browser), 4 (Grau + Alpha), 2 (RGB) oder 0 (Grau),
 * jede Zeile mit dem angegebenen PNG-Filter (0–4) kodiert. So prüfen die Tests das Entpacken auf dem Server
 * (`unterschriftTinte`) mit allen Filtern, die ein Browser verwenden kann.
 */
export function pngBild(
  breite: number, hoehe: number,
  pixel: (x: number, y: number) => [number, number, number, number],
  { farbe = 6, filter = 0 }: { farbe?: 0 | 2 | 4 | 6; filter?: 0 | 1 | 2 | 3 | 4 | 'wechselnd' } = {},
): Buffer {
  const k = ({ 0: 1, 2: 3, 4: 2, 6: 4 } as const)[farbe];
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(breite, 0);
  ihdr.writeUInt32BE(hoehe, 4);
  ihdr[8] = 8; ihdr[9] = farbe; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const zeile = breite * k;
  const roh = Buffer.alloc((zeile + 1) * hoehe);
  let vorher = Buffer.alloc(zeile);
  for (let y = 0; y < hoehe; y++) {
    const akt = Buffer.alloc(zeile);
    for (let x = 0; x < breite; x++) {
      const [r, g, b, a] = pixel(x, y);
      const grau = Math.round((r * 299 + g * 587 + b * 114) / 1000);
      const werte = farbe === 6 ? [r, g, b, a] : farbe === 4 ? [grau, a] : farbe === 2 ? [r, g, b] : [grau];
      werte.forEach((w, i) => { akt[x * k + i] = w; });
    }
    const f = filter === 'wechselnd' ? (y % 5) : filter;
    roh[y * (zeile + 1)] = f;
    for (let i = 0; i < zeile; i++) {
      const a = i >= k ? akt[i - k] : 0, b = vorher[i], c = i >= k ? vorher[i - k] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      roh[y * (zeile + 1) + 1 + i] = (akt[i] - p) & 0xff;
    }
    vorher = akt;
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    block('IHDR', ihdr),
    block('IDAT', deflateSync(roh)),
    block('IEND', new Uint8Array(0)),
  ]);
}
