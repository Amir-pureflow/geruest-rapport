/**
 * Anzeige online/offline in der Erfassung (T-39 N9, übernommen in T-44): Fehlerbild vorher — nach dem Netzverlust stand
 * auch nach 1.6 s noch «online», weil `navigator.onLine` nur beim zufälligen Neuzeichnen gelesen wurde. Jetzt meldet das
 * Abo das Ereignis sofort (synchron), und der Stand dahinter ist schon «offline».
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onlineAbonnieren, onlineStand } from './online';

let netz = true;

beforeEach(() => {
  netz = true;
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', { get onLine() { return netz; } });
});
afterEach(() => vi.unstubAllGlobals());

/** Wie der Browser: erst der Stand, dann das Ereignis */
function netzWeg() { netz = false; window.dispatchEvent(new Event('offline')); }
function netzDa() { netz = true; window.dispatchEvent(new Event('online')); }

describe('online/offline', () => {
  it('Netzverlust: das Abo meldet sofort, der Stand ist sofort «offline» — nicht erst nach dem nächsten Neuzeichnen', () => {
    const gesehen: boolean[] = [];
    onlineAbonnieren(() => gesehen.push(onlineStand()));
    expect(onlineStand()).toBe(true);
    netzWeg();
    expect(gesehen).toEqual([false]);
    expect(onlineStand()).toBe(false);
  });

  it('Netz wieder da: sofort «online»', () => {
    const gesehen: boolean[] = [];
    onlineAbonnieren(() => gesehen.push(onlineStand()));
    netzWeg();
    netzDa();
    expect(gesehen).toEqual([false, true]);
  });

  it('abbestellen: keine Meldungen mehr', () => {
    const los = vi.fn();
    const ab = onlineAbonnieren(los);
    ab();
    netzWeg();
    expect(los).not.toHaveBeenCalled();
  });
});
