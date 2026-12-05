import type { ReactNode } from 'react';
import { DatumWahl } from './DatumWahl';
import { terminFehler, terminText } from '../lib/termin';

/**
 * «Wann?» eines Zusatzauftrags: ein Tag ODER mehrere Tage (T-25, Migration 0069). Absichtlich eine eigene kleine
 * Komponente — die Seite Zusatzauftrag wird nach einem neuen Konzept umgebaut, der Zeitraum soll mitwandern.
 *
 * - `mitBis` = die Datenbank kennt `geplant_bis` (0069). Sonst genau wie bisher: ein Datumsfeld, kein Umschalter.
 * - Umschalter «Ein Tag | Mehrere Tage» im Stil der übrigen Segment-Schalter der Seite. Zurück auf «Ein Tag» leert «bis».
 * - «bis» lässt im Kalender nichts vor dem ersten Tag zu; wird danach der erste Tag verschoben, steht ein Hinweis da.
 * - `daneben` (z. B. die Notiz): bei einem Tag rechts neben dem Datum (wie bisher), bei mehreren Tagen darunter.
 * - `ohneSchalter` (PC-Formularzeile, T-26): der Umschalter steht beim Aufrufer (neben «Wann?»), hier nur die Felder.
 */
export function TerminWahl({
  von, bis, aendernVon, aendernBis, mehrere, setMehrere, mitBis, label, daneben, ohneSchalter = false, platzhalter = 'Tag wählen',
}: {
  von: string;
  bis: string;
  aendernVon: (iso: string) => void;
  aendernBis: (iso: string) => void;
  mehrere: boolean;
  setMehrere: (an: boolean) => void;
  mitBis: boolean;
  label: string;
  daneben?: ReactNode;
  ohneSchalter?: boolean;
  /** Platzhalter für einen Tag (PC-Formularzeile 1024–1279 px: «Tag», sonst abgeschnitten) */
  platzhalter?: string;
}) {
  const zeitraum = mitBis && mehrere;
  const fehler = zeitraum ? terminFehler(von, bis) : null;
  const vonFeld = <DatumWahl wert={von} aendern={aendernVon} label={zeitraum ? `${label}: erster Tag` : label} platzhalter={zeitraum ? 'Erster Tag' : platzhalter} />;

  return (
    <div className="space-y-2">
      {mitBis && !ohneSchalter && (
        <div className="grid grid-cols-2 gap-0.5 rounded-[10px] bg-surface-3 p-[3px]" role="group" aria-label="Ein Tag oder mehrere">
          {([[false, 'Ein Tag'], [true, 'Mehrere Tage']] as const).map(([wert, text]) => {
            const an = mehrere === wert;
            return (
              <button key={text} type="button" aria-pressed={an}
                onClick={() => { setMehrere(wert); if (!wert) aendernBis(''); }}
                className={'h-10 rounded-[7px] text-xs font-medium transition sm:h-[34px] ' + (an ? 'fett-ohne-sprung bg-white text-ink shadow-[0_1px_2px_rgb(20_20_19/0.1),0_0_0_0.5px_rgb(20_20_19/0.08)]' : 'text-ink2 hover:text-ink')}>
                {text}
              </button>
            );
          })}
        </div>
      )}

      {zeitraum ? (
        <>
          {/* Am Handy untereinander: nebeneinander wären «Mo 7. …» und «Fr 11. D…» abgeschnitten */}
          <div className="grid gap-2 sm:grid-cols-2 sm:gap-3">
            {vonFeld}
            <DatumWahl wert={bis} aendern={aendernBis} label={`${label}: letzter Tag`} platzhalter="Letzter Tag" min={von || undefined} schnell={false} />
          </div>
          {fehler
            ? <p className="text-xs font-semibold text-amber-deep" role="alert">{fehler}</p>
            : von && bis && bis > von && <p className="text-xs text-ink3">{terminText(von, bis)}</p>}
          {daneben}
        </>
      ) : daneben ? (
        <div className="grid grid-cols-2 gap-3">
          {vonFeld}
          {daneben}
        </div>
      ) : vonFeld}
    </div>
  );
}
