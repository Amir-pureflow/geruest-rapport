/**
 * Termin eines Zusatzauftrags: ein Tag oder «von – bis» (T-25, Migration 0069). Dieselben Regeln wie im Kundenlink, in
 * der Mail und im PDF des Nachtrags — darum aus `supabase/functions/_shared/termin.ts` (wie `unterschrift.ts`).
 */
export { imTermin, istZeitraum, letzterTag, terminFehler, terminKurz, terminText } from '../../supabase/functions/_shared/termin';
