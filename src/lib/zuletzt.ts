/**
 * «zuletzt heute 06:52» — letzte Anmeldung eines Kontos in der Mitarbeitenden-Tabelle am PC (T-30). Die Zeit kommt aus
 * `konten_der_firma()` (0034, `letzte_anmeldung`), Ortszeit. Heute und gestern in Worten, sonst «4.12.», ältere Jahre
 * mit Jahr.
 */
export function zuletztText(ts: string | null, jetzt: Date = new Date()): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const tag = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((tag(jetzt) - tag(d)) / 86400000);
  const zeit = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (diff === 0) return `zuletzt heute ${zeit}`;
  if (diff === 1) return `zuletzt gestern ${zeit}`;
  return d.getFullYear() === jetzt.getFullYear() ? `zuletzt ${d.getDate()}.${d.getMonth() + 1}.` : `zuletzt ${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
}
