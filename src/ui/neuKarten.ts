/**
 * Welche Karten «Neu in Rapporto» (T-21) hier zeigt — für die Einführung selbst und für «Was ist neu» im Konto-Menü
 * (der Eintrag erscheint nur, wenn es Karten gibt).
 */
import { useMemo } from 'react';
import { seitenFuer, useAnsicht } from '../lib/ansicht';
import { einstellungen, funktion } from '../lib/einstellungen';
import { kartenFuer, type NeuKarte } from '../lib/neu';
import { istDemoFirma } from '../lib/demo';

/**
 * Ist der Live-Standort (T-20) in dieser App-Fassung schon gebaut? Bis T-20 auf main ist, gibt es nur den Schalter —
 * eine Karte dafür würde etwas versprechen, das es nicht gibt. Vite sieht zur Bauzeit nach, ob es die Datei gibt; geladen
 * wird dadurch nichts.
 */
export const STANDORT_GEBAUT = Object.keys(import.meta.glob('./StandortTeilen.tsx')).length > 0;

/** Die Karten für die gewählte Ansicht — eine Funktion der Schalter, die nach der Anmeldung geladen sind. */
export function useNeuKarten(): NeuKarte[] {
  const ansicht = useAnsicht();
  return useMemo(
    () => (ansicht ? kartenFuer({ ansicht, funktion, seiten: seitenFuer(ansicht), regie: einstellungen().erfassung === 'regie', standortGebaut: STANDORT_GEBAUT, demo: istDemoFirma() }) : []),
    [ansicht],
  );
}
