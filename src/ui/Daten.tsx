/**
 * Daten statt Oberfläche (T-54, Einwand E-50): Namen von Kunden, Baustellen, Teams und Personen, Transkripte,
 * Kommentare, Notizen, Hinweise, Adressen. Bei einer deutschen Firma schreibt der Übersetzer im DOM die Oberfläche um
 * («Regie» → «Stundenlohnarbeiten») — was hier drin steht, bleibt, wie es ist («Theater Regie GmbH»).
 *
 * Bei CH gibt der Baustein nur seinen Inhalt zurück (kein zusätzliches Element): bestehende Firmen sehen genau
 * dieselbe Seite wie vorher. Bei DE ein `<span data-daten>`, den der Übersetzer überspringt (uebersetzer.ts).
 * Dass jeder Freitext so markiert ist, prüft land_daten.test.ts über alle Seiten (daten_pruefung.ts).
 */
import { useSyncExternalStore, type ReactNode } from 'react';
import { aktuellesLand, landAbonnieren } from '../lib/land';

export function Daten({ children }: { children?: ReactNode }) {
  const land = useSyncExternalStore(landAbonnieren, aktuellesLand, aktuellesLand);
  return land === 'DE' ? <span data-daten="">{children}</span> : <>{children}</>;
}
