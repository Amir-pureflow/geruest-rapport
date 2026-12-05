import { useCallback, useSyncExternalStore } from 'react';

/**
 * Bildschirmbreite als Hook (T-30): für Teile, die nicht nur CSS sind — eine Tabelle statt Karten ab lg, eine Spalte mehr
 * ab 1400 px. Per JS statt CSS, weil bei fester Tabellenbreite ausgeblendete Spalten sonst in `colSpan` mitzählen.
 */
export const PC = '(min-width: 1024px)';
export const XL = '(min-width: 1280px)';
export const SEHR_BREIT = '(min-width: 1400px)';

export function passt(abfrage: string): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.(abfrage).matches;
}

export function useBreite(abfrage: string): boolean {
  const abonnieren = useCallback((cb: () => void) => {
    const m = typeof window !== 'undefined' ? window.matchMedia?.(abfrage) : undefined;
    m?.addEventListener('change', cb);
    return () => m?.removeEventListener('change', cb);
  }, [abfrage]);
  return useSyncExternalStore(abonnieren, () => passt(abfrage), () => false);
}
