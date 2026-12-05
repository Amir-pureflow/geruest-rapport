/**
 * Hinweis (T-37, Stil A «Farbe raus»): ruhige weisse Karte mit 1 px Linie, kleines Symbol vorne, Text grau.
 * Ersetzt die farbigen Hinweisflächen (bernstein, grün, blauer Verlauf). Die Variante zeigt sich nur in der Farbe des
 * Symbols: `info` grau, `achtung` bernstein, `ok` grün — die Fläche bleibt immer weiss.
 *
 * Optional ein fetter Titel (schwarz) über dem Text und rechts oder unten eine Handlung (Text-Knopf `.tbtn` oder
 * `.link`, nie ein zweiter Hauptknopf). `kompakt` für schmale Bänder (Offline-Hinweis, eine Zeile).
 */
import type { ReactNode } from 'react';
import { CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';

export type HinweisArt = 'info' | 'achtung' | 'ok';

const SYMBOL: Record<HinweisArt, { icon: LucideIcon; farbe: string }> = {
  info: { icon: Info, farbe: 'text-ink3' },
  achtung: { icon: TriangleAlert, farbe: 'text-amber' },
  ok: { icon: CircleCheck, farbe: 'text-good' },
};

export function Hinweis({ art = 'info', titel, children, aktion, symbol, kompakt = false, rolle, className = '' }: {
  art?: HinweisArt;
  titel?: ReactNode;
  children?: ReactNode;
  /** Handlung rechts (am Handy darunter): Text-Knopf oder Link */
  aktion?: ReactNode;
  /** Eigenes Symbol statt des Standards der Variante (Farbe bleibt die der Variante) */
  symbol?: LucideIcon;
  kompakt?: boolean;
  /** `status` für Rückmeldungen, die ein Vorlesegerät ansagen soll */
  rolle?: 'status' | 'alert';
  className?: string;
}) {
  const s = SYMBOL[art];
  const Icon = symbol ?? s.icon;
  return (
    <div
      role={rolle}
      data-hinweis={art}
      className={'flex items-start gap-3 rounded-gross border border-line bg-surface ' + (kompakt ? 'px-3.5 py-2.5 ' : 'px-4 py-3.5 ') + className}
    >
      <Icon size={kompakt ? 16 : 18} strokeWidth={2} className={'mt-px shrink-0 ' + s.farbe} aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-[14rem]">
          {titel && <p className="text-sm font-semibold leading-snug text-ink">{titel}</p>}
          {children && <div className={'text-[13px] leading-relaxed text-ink2 ' + (titel ? 'mt-0.5' : '')}>{children}</div>}
        </div>
        {aktion && <div className="shrink-0">{aktion}</div>}
      </div>
    </div>
  );
}
