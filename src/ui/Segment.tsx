import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';

/**
 * Segment-Umschalter (06.10.2026; seit 05.12.2026 Konzept A «grauer Schalter», T-34 — Klasse `schiene` in index.css):
 * graue Spur, die Wahl als weisses Feld — dieselbe Form wie in Planung und Verwaltung. Ersetzt lose Chips überall dort,
 * wo genau eine von wenigen Optionen gilt. `flach`: bleibt für alte Aufrufe, sieht heute gleich aus.
 */
export function Segment<T extends string | number>({
  optionen,
  wert,
  aendern,
  label,
  gross = false,
  flach = false,
  klein = false,
}: {
  /** `gesperrt`: Teil nicht wählbar (z. B. Rolle, die man nicht vergeben darf); `titel`: Hinweis beim Darüberfahren */
  optionen: { wert: T; text: ReactNode; gesperrt?: boolean; titel?: string }[];
  wert: T;
  aendern: (w: T) => void;
  label: string;
  gross?: boolean;
  flach?: boolean;
  /** Niedriger und kleinere Schrift — Filter über Listen (am Handy trotzdem 44 px) */
  klein?: boolean;
}) {
  return (
    <div className={'inline-flex max-w-full schiene' + (flach ? ' schiene-flach' : '') + (klein ? ' schiene-klein' : '')} role="group" aria-label={label}>
      {optionen.map((o) => {
        const an = wert === o.wert;
        return (
          <button
            key={String(o.wert)}
            type="button"
            aria-pressed={an}
            disabled={o.gesperrt}
            title={o.titel}
            onClick={() => aendern(o.wert)}
            className={(gross ? 'text-[15px] ' : klein ? 'text-xs ' : 'text-[13.5px] ') + (an ? 'schiene-an' : '')}
          >
            {o.text}
          </button>
        );
      })}
    </div>
  );
}

/** Zahl in einer Segment-Option («Lohnstunden 70») — leise grau, gewählt etwas dunkler (Konzept A: kein Rot). */
export function SegmentZahl({ n, an }: { n: number; an: boolean }) {
  return (
    <span className={'rounded-full px-[7px] py-px text-[11px] font-semibold tabular-nums ' + (an ? 'bg-[rgb(15_15_30/0.066)] text-ink' : 'bg-ink/[0.06] text-ink2')}>{n}</span>
  );
}

/**
 * Zeitraum blättern (Konzept C «eine Leiste», Amir 15.11.2026): eine weisse Leiste ‹ Titel › | Heute.
 * «KW 46 · 9.11. – 15.11.» — der Teil nach « · » steht grau. Mit `heute`: «Heute» am Ende der Leiste; ist man nicht
 * beim heutigen Zeitraum, bekommt es einen roten Punkt («hier zurück»).
 */
export function Blaettern({
  titel,
  zurueck,
  vor,
  labelZurueck = 'Zurück',
  labelVor = 'Weiter',
  vorGesperrt = false,
  zurueckGesperrt = false,
  heute,
  breite = 'min-w-[150px]',
  datumImmer = false,
}: {
  titel: string;
  zurueck: () => void;
  vor: () => void;
  labelZurueck?: string;
  labelVor?: string;
  vorGesperrt?: boolean;
  /** Am Anfang: Pfeil zurück gesperrt (Material, T-29) */
  zurueckGesperrt?: boolean;
  /** Teil nach « · » auch unter 400 px zeigen (Material, T-29: «Heute Mo 7.12.» wie Vorlage C) */
  datumImmer?: boolean;
  /** «Heute»-Knopf: `da` = man ist schon beim heutigen Zeitraum */
  heute?: { da: boolean; los: () => void };
  breite?: string;
}) {
  const [haupt, ...rest] = titel.split(' · ');
  return (
    <div className="leiste inline-flex max-w-full items-center">
      <button type="button" aria-label={labelZurueck} onClick={zurueck} disabled={zurueckGesperrt} className="leiste-pfeil disabled:opacity-30"><ChevronLeft size={17} /></button>
      <span className={'flex items-center justify-center gap-2 whitespace-nowrap px-2 text-sm font-bold tabular-nums text-ink ' + breite}>
        {haupt}
        {/* Unter 400 px nur «KW 48» — sonst ragte die Leiste mit Datum und «Heute» über den Rand (Prüfung 28.11.2026) */}
        {rest.length > 0 && <span className={'font-medium text-ink3 ' + (datumImmer ? 'inline' : 'hidden min-[400px]:inline')}>{rest.join(' · ')}</span>}
      </span>
      <button type="button" aria-label={labelVor} onClick={vor} disabled={vorGesperrt} className="leiste-pfeil disabled:opacity-30"><ChevronRight size={17} /></button>
      {heute && (
        <>
          <span className="mx-1 h-[22px] w-px bg-line" aria-hidden="true" />
          <button type="button" onClick={heute.los} disabled={heute.da}
            className={'leiste-heute ' + (heute.da ? 'text-ink2' : 'text-accent-deep')}>
            {!heute.da && <span className="h-1.5 w-1.5 rounded-full bg-accent shadow-[0_0_0_3px_rgb(224_48_30/0.15)]" aria-hidden="true" />}
            Heute
          </button>
        </>
      )}
    </div>
  );
}

/**
 * Kleine Aktions-Pille (11.10.2026): «+ Team 2», «+ Einsatz planen», Schnellwahl «Bis Freitag». `plus` setzt das Plus
 * im roten Hauch-Kreis davor, `an` markiert die gewählte (dunkel). Für Auswahl aus wenigen Werten lieber `Segment`.
 */
export function Pille({ children, onClick, plus = false, an, disabled = false, title }: {
  children: ReactNode;
  onClick: () => void;
  plus?: boolean;
  an?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} aria-pressed={an}
      className={'pille' + (plus ? ' pille-plus' : '') + (an ? ' pille-an' : '')}>
      {plus && <span className="pille-icon" aria-hidden="true"><Plus size={12} strokeWidth={2.8} /></span>}
      {children}
    </button>
  );
}
