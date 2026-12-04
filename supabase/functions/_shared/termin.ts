// Termin eines Zusatzauftrags: ein Tag oder «von – bis» (T-25, Migration 0069). Reine Funktionen ohne Deno-Bezug —
// genutzt von der App (`src/lib/termin.ts`), vom Kundenlink, der Mail und dem PDF des Nachtrags.
//
// Ein Tag:      «Mo 7.12.2026»
// Zeitraum:     «Mo 7.12. – Fr 11.12.2026» (über den Jahreswechsel beide mit Jahr: «Mo 28.12.2026 – Fr 8.1.2027»)
// `bis` leer, gleich oder vor `von` → ein Tag (die Datenbank lässt «vor» gar nicht zu, hier nur zur Sicherheit).

const TAGE = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

/** «2026-12-07» → [2026, 12, 7, Wochentag 0–6] — ohne Zeitzone (reines Kalenderdatum). */
function teile(isoTag: string): [number, number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoTag ?? '');
  if (!m) return null;
  const [j, mo, t] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(j, mo - 1, t));
  if (Number.isNaN(d.getTime()) || d.getUTCDate() !== t) return null;
  return [j, mo, t, d.getUTCDay()];
}

/** Ist es ein Zeitraum (mehr als ein Tag)? */
export function istZeitraum(von: string | null | undefined, bis: string | null | undefined): boolean {
  return !!von && !!bis && bis.slice(0, 10) > von.slice(0, 10) && !!teile(von) && !!teile(bis);
}

/** «Mo 7.12.2026» bzw. «Mo 7.12. – Fr 11.12.2026». Ohne ersten Tag: ''. */
export function terminText(von: string | null | undefined, bis?: string | null): string {
  const a = von ? teile(von) : null;
  if (!a) return '';
  const [j1, m1, t1, w1] = a;
  const b = istZeitraum(von, bis) ? teile(bis as string) : null;
  if (!b) return `${TAGE[w1]} ${t1}.${m1}.${j1}`;
  const [j2, m2, t2, w2] = b;
  return j1 === j2
    ? `${TAGE[w1]} ${t1}.${m1}. – ${TAGE[w2]} ${t2}.${m2}.${j2}`
    : `${TAGE[w1]} ${t1}.${m1}.${j1} – ${TAGE[w2]} ${t2}.${m2}.${j2}`;
}

/** Knapp für enge Stellen: «7.12.» bzw. «7.12.–11.12.». Ohne ersten Tag: ''. */
export function terminKurz(von: string | null | undefined, bis?: string | null): string {
  const a = von ? teile(von) : null;
  if (!a) return '';
  const b = istZeitraum(von, bis) ? teile(bis as string) : null;
  return b ? `${a[2]}.${a[1]}.–${b[2]}.${b[1]}.` : `${a[2]}.${a[1]}.`;
}

/** Letzter geplanter Tag (ISO): `bis`, sonst `von`. */
export function letzterTag(von: string | null | undefined, bis?: string | null): string | null {
  if (!von) return null;
  return istZeitraum(von, bis) ? (bis as string).slice(0, 10) : von.slice(0, 10);
}

/** Liegt `tag` (ISO) im geplanten Zeitraum (ein Tag: genau dieser)? */
export function imTermin(tag: string, von: string | null | undefined, bis?: string | null): boolean {
  const ende = letzterTag(von, bis);
  return !!von && !!ende && tag >= von.slice(0, 10) && tag <= ende;
}

/** Eingabe prüfen: `bis` darf leer sein, braucht aber einen ersten Tag und liegt nicht davor. Fehlertext oder null. */
export function terminFehler(von: string | null | undefined, bis: string | null | undefined): string | null {
  if (!bis) return null;
  if (!von) return 'Zuerst den ersten Tag wählen.';
  if (bis < von) return 'Der letzte Tag liegt vor dem ersten.';
  return null;
}
