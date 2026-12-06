import { useSyncExternalStore } from 'react';

/**
 * Netz da? (T-39, N9; übernommen in T-44) — `navigator.onLine`, aber mit Neuzeichnen bei den Ereignissen `online`/`offline`.
 * Vorher las die Erfassung `navigator.onLine` nur beim Zeichnen: nach einem Netzverlust stand bis zum nächsten zufälligen
 * Neuzeichnen (gemessen ~1.5 s) noch «online».
 */
export function onlineAbonnieren(los: () => void): () => void {
  window.addEventListener('online', los);
  window.addEventListener('offline', los);
  return () => {
    window.removeEventListener('online', los);
    window.removeEventListener('offline', los);
  };
}

export const onlineStand = () => navigator.onLine;
const standServer = () => true;

export function useOnline(): boolean {
  return useSyncExternalStore(onlineAbonnieren, onlineStand, standServer);
}
