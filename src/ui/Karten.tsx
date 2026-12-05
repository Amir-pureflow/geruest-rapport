import { Link } from 'react-router-dom';
import type { LucideIcon } from 'lucide-react';

/** Navigationskarte: Titel, ein Satz, Pfeil. Gleich auf allen Startseiten. */
export function NavKarte({ zu, titel, text }: { zu: string; titel: string; text: string }) {
  return (
    <Link to={zu} className="card flex items-center justify-between gap-3">
      <span>
        <span className="block text-[15px] font-semibold">{titel}</span>
        <span className="block text-sm text-ink3">{text}</span>
      </span>
      <span className="text-ink3" aria-hidden="true">›</span>
    </Link>
  );
}

export type KachelFarbe = 'neutral' | 'gruen' | 'gelb' | 'blau' | 'rot';

/**
 * Die grosse Zahl einer Kachel — in Übersicht und Export gleich (06.10.2026): 24/28 px, einzeilig.
 * Beträge «Fr. 3'904.81» bekommen das «Fr.» klein davor, damit sie nicht auf zwei Zeilen umbrechen.
 */
function KachelWert({ wert }: { wert: string }) {
  const fr = wert.startsWith('Fr. ');
  return (
    <span className="block whitespace-nowrap text-[24px] font-semibold leading-none tabular-nums tracking-tight text-ink lg:text-[28px]">
      {fr && <span className="mr-1 text-[15px] font-semibold text-ink3 lg:text-base">Fr.</span>}
      {fr ? wert.slice(4) : wert}
    </span>
  );
}

/**
 * Seit T-37 (Stil A «Farbe raus»): flache weisse Karte mit Linie, Symbol im grauen Quadrat mit dunklem Zeichen —
 * keine Vollfarbe im Chip, kein Verlauf. `farbe` bleibt als Prop (Aufrufer ändern nichts), färbt aber nichts mehr:
 * der Zustand steht im Text und im Bernstein-`hinweis`.
 */
const KACHEL_STIL: Record<KachelFarbe, { karte: string; chip: string }> = {
  neutral: { karte: 'bg-white', chip: 'bg-surface-3 text-ink' },
  gruen: { karte: 'bg-white', chip: 'bg-surface-3 text-ink' },
  gelb: { karte: 'bg-white', chip: 'bg-surface-3 text-ink' },
  blau: { karte: 'bg-white', chip: 'bg-surface-3 text-ink' },
  rot: { karte: 'bg-white', chip: 'bg-surface-3 text-ink' },
};

/** Fortschrittsbalken: eine ruhige dunkle Linie in grauer Spur (T-37). */
const BALKEN: Record<KachelFarbe, string> = {
  neutral: 'bg-ink',
  gruen: 'bg-ink',
  gelb: 'bg-ink',
  blau: 'bg-ink',
  rot: 'bg-ink',
};

/** Weiche Trennstellen (U+00AD) in langen Kacheltiteln: unsichtbar, bis das Wort nicht passt — dann «Zusatz-|aufträge». */
const TRENNSTELLEN: [RegExp, string][] = [
  [/Zusatzaufträge/g, 'Zusatz­aufträge'],
  [/Überstunden/g, 'Über­stunden'],
  [/Verschickt/g, 'Ver­schickt'],
  [/Bestätigt/g, 'Be­stätigt'],
];
function mitTrennstellen(titel: string): string {
  return TRENNSTELLEN.reduce((t, [muster, ersatz]) => t.replace(muster, ersatz), titel);
}

/**
 * Kennzahl-Kachel. `farbe` tönt die Fläche; «warn» schaltet auf Bernstein, wenn keine Farbe gesetzt ist.
 * `fortschritt` legt einen feinen Balken unter die Zahl — «1 von 20» sieht man dann, statt es zu lesen.
 * Alle Kacheln einer Reihe sind gleich hoch, der Text sitzt unten an.
 */
export function Kachel({
  zu,
  titel,
  wert,
  label,
  warn,
  farbe,
  fortschritt,
  hinweis,
  icon: Icon,
}: {
  zu: string;
  /** Kurzer Name der Kennzahl, steht neben dem Icon-Chip (Vorbild-Anatomie, 05.10.2026) */
  titel?: string;
  wert: string;
  label?: string;
  warn?: boolean;
  farbe?: KachelFarbe;
  fortschritt?: { von: number; bis: number };
  /**
   * Kleiner Bernstein-Hinweis unter dem Text, nur wenn etwas nicht stimmt («1 Frist abgelaufen», Konzept A 03.12.2026).
   * Ohne `hinweis` sieht die Kachel aus wie immer.
   */
  hinweis?: string;
  icon?: LucideIcon;
}) {
  const gewaehlt = farbe ?? (warn ? 'gelb' : 'neutral');
  const f = KACHEL_STIL[gewaehlt];
  const anteil = fortschritt && fortschritt.bis > 0 ? fortschritt.von / fortschritt.bis : 0;
  return (
    <Link to={zu} className={'card group flex h-full flex-col justify-between gap-3.5 ' + f.karte}>
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2.5">
          {Icon && (
            <span className={'grid h-9 w-9 flex-none place-items-center rounded-mittel ' + f.chip} aria-hidden="true">
              <Icon size={18} strokeWidth={2.2} />
            </span>
          )}
          {/* Umbrechen statt abschneiden («Beim K…», 08.10.2026): an Leerzeichen und an festen Trennstellen (TRENNSTELLEN) —
              nie mitten im Wort ohne Strich. Browser ohne deutsche Silbentrennung zerrissen sonst «Freigab|e». */}
          {titel && <span className="min-w-0 overflow-hidden text-sm font-semibold leading-tight text-ink [hyphens:manual]">{mitTrennstellen(titel)}</span>}
        </span>
        {/* Am Handy ohne Pfeil — dort ist die ganze Kachel der Knopf, und der Titel braucht den Platz */}
        <span className="hidden shrink-0 text-ink3 transition-transform duration-150 group-hover:translate-x-0.5 sm:inline" aria-hidden="true">→</span>
      </span>
      <span className="block">
        <KachelWert wert={wert} />
        {fortschritt && (
          <span className="mt-2.5 block h-1 w-full overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
            <span
              className={'block h-full rounded-full transition-[width] duration-500 ' + BALKEN[gewaehlt]}
              style={{ width: `${Math.max(anteil * 100, fortschritt.von > 0 ? 3 : 0)}%` }}
            />
          </span>
        )}
        {label && <span className="mt-1.5 block text-xs leading-snug text-ink2 lg:text-[13px]">{label}</span>}
        {hinweis && (
          <span className="mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-soft px-2.5 py-0.5 text-[11.5px] font-bold leading-snug text-amber-deep">
            <span className="h-1.5 w-1.5 flex-none rounded-full bg-amber" aria-hidden="true" />
            {hinweis}
          </span>
        )}
      </span>
    </Link>
  );
}

/**
 * Kennzahl im Seitenkopf (06.10.2026, ersetzt die flachen weissen Pillen): kleine Karte mit grauem
 * Icon-Chip (seit T-37), Zahl über dem Text — dieselbe Sprache wie die Kacheln der Übersicht, nur kompakt.
 */
export function KennzahlPille({
  wert,
  text,
  farbe = 'neutral',
  icon: Icon,
}: {
  wert?: string;
  text: string;
  farbe?: KachelFarbe;
  icon?: LucideIcon;
}) {
  const f = KACHEL_STIL[farbe];
  return (
    <span className={'inline-flex items-center gap-2.5 rounded-mittel border border-line py-1.5 pl-1.5 pr-4 ' + f.karte}>
      {Icon && (
        <span className={'grid h-8 w-8 flex-none place-items-center rounded-mittel ' + f.chip} aria-hidden="true">
          <Icon size={16} strokeWidth={2.3} />
        </span>
      )}
      <span className="flex flex-col leading-tight">
        {wert && <span className="text-[15px] font-semibold tabular-nums tracking-tight text-ink">{wert}</span>}
        <span className={wert ? 'text-[11.5px] text-ink3' : 'text-[13px] font-semibold text-ink2'}>{text}</span>
      </span>
    </span>
  );
}

export const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
